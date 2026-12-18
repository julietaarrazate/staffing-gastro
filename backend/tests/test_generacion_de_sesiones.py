"""La generación de sesiones de una cuenta (ADR-0041).

Cerrar todas las sesiones de una cuenta (contraseña nueva, reclamo con
Google, suspensión, reuso de un token, alta de los dos pasos) y abrir una
nueva se coordinan con un número en la cuenta: el cierre lo sube, y una
sesión se guarda —y un token vale— sólo en la generación en la que se validó
su credencial.

Estos tests cruzan cada forma de abrir una sesión con un cierre que cae en
el medio, después de validar la credencial y antes de guardar la sesión.
SQLite escribe de a uno, así que el cruce se arma frenando un pedido en ese
punto; las dos transacciones solapadas de verdad están en
`test_generacion_de_sesiones_postgres.py`.
"""

import asyncio
from collections.abc import AsyncIterator
from contextlib import asynccontextmanager
from datetime import datetime, timedelta, timezone
from uuid import uuid4

import pytest
from httpx import AsyncClient, Response
from sqlalchemy import func, select
from sqlalchemy.ext.asyncio import AsyncSession, async_sessionmaker

from app.core.security import create_access_token, create_refresh_token, decode_token
from app.main import app
from app.modules.identity.api.dependencies import get_google_verifier
from app.modules.identity.application.services import IdentityService
from app.modules.identity.application.two_factor import TwoFactorService
from app.modules.identity.domain.entities import RefreshSession
from app.modules.identity.domain.google_verifier import GoogleIdentity, GoogleTokenVerifier
from app.modules.identity.infrastructure.generation import generation_lock
from app.modules.identity.infrastructure.models import RefreshSessionModel, UserModel
from app.modules.identity.infrastructure.repositories import (
    SqlAlchemyRefreshSessionRepository,
)
from app.modules.notification.api.dependencies import get_email_sender
from app.modules.notification.infrastructure.fake_email_sender import FakeEmailSender
from tests.conftest import (
    APP_MARK,
    DEFAULT_PASSWORD,
    TEST_GUEST_PIN,
    access_token_of,
    current_totp,
    enroll_admin,
    login,
    make_admin,
    new_client,
    pasar_la_ventana_de_gracia,
    promote_to_admin,
    refresh_with_cookie,
    register_user,
)
from tests.test_password_reset import _extract_token

pytestmark = pytest.mark.asyncio

API = "/api/v1"
EMAIL = "cuenta@staffya.com"
COOKIE = "staffya_refresh"
CLAVE_NUEVA = "la-clave-nueva-de-la-prueba"
Fabrica = async_sessionmaker[AsyncSession]


# --- Lo que arma cada test ---------------------------------------------------


@pytest.fixture
def correo():
    fake = FakeEmailSender()
    app.dependency_overrides[get_email_sender] = lambda: fake
    yield fake
    app.dependency_overrides.pop(get_email_sender, None)


class _Google(GoogleTokenVerifier):
    def __init__(self, email: str) -> None:
        self._identity = GoogleIdentity(email=email, email_verified=True, full_name="Dueña")

    async def verify(self, id_token: str) -> GoogleIdentity:
        return self._identity


@pytest.fixture
def google_de():
    def _usar(email: str) -> None:
        app.dependency_overrides[get_google_verifier] = lambda: _Google(email)

    yield _usar
    app.dependency_overrides.pop(get_google_verifier, None)


async def _cuenta(session_factory: Fabrica, email: str = EMAIL) -> UserModel:
    async with session_factory() as base:
        encontrada = await base.execute(select(UserModel).where(UserModel.email == email))
        return encontrada.scalar_one()


async def _generacion(session_factory: Fabrica, email: str = EMAIL) -> int:
    return (await _cuenta(session_factory, email)).session_generation


async def _sesiones_vivas(session_factory: Fabrica, email: str = EMAIL) -> int:
    cuenta = await _cuenta(session_factory, email)
    async with session_factory() as base:
        contadas = await base.execute(
            select(func.count())
            .select_from(RefreshSessionModel)
            .where(
                RefreshSessionModel.user_id == cuenta.id,
                RefreshSessionModel.revoked_at.is_(None),
            )
        )
        return contadas.scalar_one()


async def _esta_viva(session_factory: Fabrica, cookie: str) -> bool:
    async with session_factory() as base:
        sesion = await SqlAlchemyRefreshSessionRepository(base).get_by_jti(
            decode_token(cookie)["jti"]
        )
        return sesion is not None and not sesion.is_revoked


def _bearer(token: str) -> dict:
    return {"Authorization": f"Bearer {token}"}


async def _me(access_token: str) -> Response:
    async with new_client() as otro:
        return await otro.get(f"{API}/auth/me", headers=_bearer(access_token))


async def _ingresar(email: str = EMAIL, password: str = DEFAULT_PASSWORD) -> Response:
    """Un ingreso desde un navegador sin sesión previa."""
    async with new_client() as otro:
        return await otro.post(f"{API}/auth/login", json={"email": email, "password": password})


async def _entrar_con_google(**extra) -> Response:
    async with new_client() as otro:
        return await otro.post(f"{API}/auth/google", json={"id_token": "de-google", **extra})


async def _pedir_enlace(client: AsyncClient, correo: FakeEmailSender, email: str = EMAIL) -> str:
    pedido = await client.post(f"{API}/auth/forgot-password", json={"email": email})
    assert pedido.status_code == 202
    return _extract_token(correo.sent[-1].html)


async def _poner_clave_nueva(token: str, clave: str = CLAVE_NUEVA) -> None:
    async with new_client() as otro:
        cambio = await otro.post(
            f"{API}/auth/reset-password", json={"token": token, "new_password": clave}
        )
        assert cambio.status_code == 204, cambio.text


class _Freno:
    """Frena al primer pedido que llega a `IdentityService.<metodo>`."""

    def __init__(self) -> None:
        self.llego = asyncio.Event()
        self.seguir = asyncio.Event()

    async def esperar_que_llegue(self) -> None:
        await asyncio.wait_for(self.llego.wait(), 10)


@asynccontextmanager
async def _frenado_en(monkeypatch, objeto, metodo: str) -> AsyncIterator[_Freno]:
    """El primer pedido que llega a `objeto.metodo` se queda ahí hasta que el
    test lo suelte; los siguientes pasan de largo. Con `_issue_tokens` del
    servicio, el pedido frenado ya validó su credencial y todavía no guardó
    la sesión: el hueco donde antes entraba un cierre sin que se notara."""
    freno = _Freno()
    original = getattr(objeto, metodo)
    primero = True

    async def frenado(self, *args, **kwargs):
        nonlocal primero
        if primero:
            primero = False
            freno.llego.set()
            await freno.seguir.wait()
        return await original(self, *args, **kwargs)

    monkeypatch.setattr(objeto, metodo, frenado)
    try:
        yield freno
    finally:
        freno.seguir.set()
        monkeypatch.setattr(objeto, metodo, original)


def _antes_de_guardar_la_sesion(monkeypatch):
    return _frenado_en(monkeypatch, IdentityService, "_issue_tokens")


# --- El ingreso con contraseña, cruzado con cada cierre -----------------------


async def test_un_ingreso_que_cruza_un_reclamo_no_deja_sesion(
    client: AsyncClient, session_factory: Fabrica, google_de, monkeypatch
):
    """Alguien registró la cuenta con un email ajeno y nunca lo confirmó. Su
    ingreso valida la contraseña y, antes de que guarde la sesión, la dueña
    del email entra con Google y reclama la cuenta. Ese ingreso se validó
    contra una contraseña que ya no existe: no abre sesión."""
    await register_user(client, email=EMAIL)
    await client.post(f"{API}/auth/logout", headers=APP_MARK)
    google_de(EMAIL)

    async with _antes_de_guardar_la_sesion(monkeypatch) as freno:
        ingreso = asyncio.create_task(_ingresar())
        await freno.esperar_que_llegue()
        reclamo = await _entrar_con_google()
        assert reclamo.status_code == 200, reclamo.text
        freno.seguir.set()
        respuesta = await ingreso

    assert respuesta.status_code == 401
    assert "set-cookie" not in respuesta.headers
    # Queda una sola sesión, la de la dueña, y sirve.
    assert await _sesiones_vivas(session_factory) == 1
    assert (await _me(access_token_of(reclamo))).status_code == 200


async def test_un_ingreso_que_cruza_una_contrasena_nueva_no_deja_sesion(
    client: AsyncClient, session_factory: Fabrica, correo, monkeypatch
):
    await register_user(client, email=EMAIL)
    token = await _pedir_enlace(client, correo)

    async with _antes_de_guardar_la_sesion(monkeypatch) as freno:
        ingreso = asyncio.create_task(_ingresar())
        await freno.esperar_que_llegue()
        await _poner_clave_nueva(token)
        freno.seguir.set()
        respuesta = await ingreso

    # Entró con la contraseña anterior, que dejó de valer mientras tanto.
    assert respuesta.status_code == 401
    assert "set-cookie" not in respuesta.headers
    assert await _sesiones_vivas(session_factory) == 0
    # Con la nueva se entra normalmente.
    assert (await _ingresar(password=CLAVE_NUEVA)).status_code == 200


async def test_un_ingreso_que_cruza_una_suspension_no_deja_sesion(
    client: AsyncClient, session_factory: Fabrica, monkeypatch
):
    admin = await make_admin(client, session_factory, "admin-gen@staffya.com")
    async with new_client() as otro:
        await register_user(otro, email=EMAIL)
    cuenta = await _cuenta(session_factory)

    async with _antes_de_guardar_la_sesion(monkeypatch) as freno:
        ingreso = asyncio.create_task(_ingresar())
        await freno.esperar_que_llegue()
        async with new_client() as panel:
            suspendida = await panel.post(
                f"{API}/admin/users/{cuenta.id}/suspend", headers=admin
            )
            assert suspendida.status_code == 200, suspendida.text
        freno.seguir.set()
        respuesta = await ingreso

    assert respuesta.status_code == 403
    assert respuesta.json()["detail"]["code"] == "account_suspended"
    assert await _sesiones_vivas(session_factory) == 0


async def test_un_ingreso_que_cruza_un_cierre_por_reuso_entra_si_la_contrasena_sigue(
    client: AsyncClient, session_factory: Fabrica, monkeypatch
):
    """El cierre en bloque por un token reusado no cambia la contraseña: el
    ingreso que lo cruza relee la cuenta, ve que el hash que validó sigue
    siendo el guardado, y entra en la generación nueva. Sin esto, la persona
    recibía «credenciales inválidas» con la contraseña correcta."""
    await register_user(client, email=EMAIL)
    viejo = client.cookies.get(COOKIE)
    assert (await client.post(f"{API}/auth/refresh", headers=APP_MARK)).status_code == 200
    await pasar_la_ventana_de_gracia(session_factory)

    async with _antes_de_guardar_la_sesion(monkeypatch) as freno:
        ingreso = asyncio.create_task(_ingresar())
        await freno.esperar_que_llegue()
        assert (await refresh_with_cookie(viejo)).status_code == 401  # reuso: cierra todo
        assert await _generacion(session_factory) == 1
        freno.seguir.set()
        respuesta = await ingreso

    assert respuesta.status_code == 200, respuesta.text
    assert decode_token(access_token_of(respuesta))["gen"] == 1
    assert await _sesiones_vivas(session_factory) == 1
    assert (await _me(access_token_of(respuesta))).status_code == 200
    assert (await refresh_with_cookie(respuesta.cookies.get(COOKIE))).status_code == 200


# --- El alta, Google y los dos pasos ------------------------------------------


async def test_un_alta_que_cruza_un_reclamo_no_deja_sesion(
    client: AsyncClient, session_factory: Fabrica, google_de, monkeypatch
):
    """El alta crea la cuenta y, antes de abrirle la sesión, la dueña del
    email la reclama con Google. La cuenta ya no es de ese alta: contesta lo
    mismo que un email que ya estaba registrado, sin sesión."""
    google_de(EMAIL)

    async with _antes_de_guardar_la_sesion(monkeypatch) as freno:
        alta = asyncio.create_task(register_user(client, email=EMAIL))
        await freno.esperar_que_llegue()
        reclamo = await _entrar_con_google()
        assert reclamo.status_code == 200, reclamo.text
        freno.seguir.set()
        respuesta = await alta

    assert respuesta.status_code == 409
    assert "set-cookie" not in respuesta.headers
    assert await _sesiones_vivas(session_factory) == 1
    assert (await _me(access_token_of(reclamo))).status_code == 200


async def test_entrar_con_google_cruzado_con_una_contrasena_nueva_abre_en_la_generacion_nueva(
    client: AsyncClient, session_factory: Fabrica, correo, google_de, monkeypatch
):
    """Google prueba quién entra sin mirar la contraseña: que cambie en el
    medio no invalida ese ingreso. La sesión se abre en la generación que
    dejó el cierre, no en la que ya se cerró."""
    google_de(EMAIL)
    primera = await _entrar_con_google(
        role="worker", accepted_terms=True, birth_date="1995-05-20"
    )
    assert primera.status_code == 200, primera.text
    token = await _pedir_enlace(client, correo)

    async with _antes_de_guardar_la_sesion(monkeypatch) as freno:
        ingreso = asyncio.create_task(_entrar_con_google())
        await freno.esperar_que_llegue()
        await _poner_clave_nueva(token)
        freno.seguir.set()
        respuesta = await ingreso

    assert respuesta.status_code == 200, respuesta.text
    assert decode_token(access_token_of(respuesta))["gen"] == 1
    assert await _sesiones_vivas(session_factory) == 1
    assert (await _me(access_token_of(respuesta))).status_code == 200
    # Lo de antes del cierre quedó cerrado.
    assert (await _me(access_token_of(primera))).status_code == 401


async def test_el_codigo_de_dos_pasos_no_abre_sesion_si_la_cuenta_se_cerro_despues_de_la_contrasena(
    client: AsyncClient, session_factory: Fabrica, correo
):
    """El desafío guarda la generación que vio la contraseña. Con una
    contraseña nueva en el medio, el código (aunque sea bueno) ya no alcanza:
    hay que volver a poner la contraseña."""
    admin = await enroll_admin(client, session_factory, "admin-dos@staffya.com")
    desafio = await _ingresar("admin-dos@staffya.com")
    assert desafio.status_code == 200 and "challenge_token" in desafio.json()

    token = await _pedir_enlace(client, correo, "admin-dos@staffya.com")
    await _poner_clave_nueva(token)

    async with new_client() as otro:
        canje = await otro.post(
            f"{API}/auth/2fa/verify",
            json={
                "challenge_token": desafio.json()["challenge_token"],
                "code": current_totp(admin["secret"], steps_ahead=1),
            },
        )
    assert canje.status_code == 401
    assert canje.json()["detail"]["code"] == "two_factor_challenge_invalid"
    assert await _sesiones_vivas(session_factory, "admin-dos@staffya.com") == 0

    # Con la contraseña nueva entra (con un código de recuperación: el de
    # la app de recién ya se gastó, aunque el desafío no sirviera).
    de_nuevo = await _ingresar("admin-dos@staffya.com", CLAVE_NUEVA)
    async with new_client() as otro:
        canje = await otro.post(
            f"{API}/auth/2fa/verify",
            json={
                "challenge_token": de_nuevo.json()["challenge_token"],
                "code": admin["recovery_codes"][0],
            },
        )
    assert canje.status_code == 200, canje.text
    assert decode_token(access_token_of(canje))["gen"] == 2


async def test_activar_los_dos_pasos_deja_una_sesion_en_la_generacion_nueva(
    client: AsyncClient, session_factory: Fabrica
):
    """El alta de los dos pasos cierra todo y abre una sesión verificada: esa
    sesión es de la generación que dejó el cierre, y la anterior ya no sirve."""
    await register_user(client, email="admin-alta@staffya.com", role="employer")
    await promote_to_admin(session_factory, "admin-alta@staffya.com")
    antes = (await login(client, "admin-alta@staffya.com"))["access_token"]
    setup = await client.post(f"{API}/auth/2fa/setup", json={}, headers=_bearer(antes))
    async with new_client() as otro:
        confirma = await otro.post(
            f"{API}/auth/2fa/confirm",
            json={"code": current_totp(setup.json()["secret"])},
            headers=_bearer(antes),
        )
    assert confirma.status_code == 200, confirma.text
    assert await _generacion(session_factory, "admin-alta@staffya.com") == 1
    assert decode_token(access_token_of(confirma))["gen"] == 1
    assert (await _me(access_token_of(confirma))).status_code == 200
    assert (await _me(antes)).status_code == 401
    assert await _sesiones_vivas(session_factory, "admin-alta@staffya.com") == 1


async def test_confirmar_los_dos_pasos_con_una_sesion_ya_cerrada_no_abre_otra(
    client: AsyncClient, session_factory: Fabrica, correo, monkeypatch
):
    """La confirmación del alta de los dos pasos cierra las demás sesiones y
    abre una verificada. Si las sesiones de la cuenta se cerraron mientras
    llegaba (una contraseña nueva), el token que la trae ya no vale: no
    activa nada ni abre una sesión."""
    email = "admin-cruce@staffya.com"
    await register_user(client, email=email, role="employer")
    await promote_to_admin(session_factory, email)
    antes = (await login(client, email))["access_token"]
    setup = await client.post(f"{API}/auth/2fa/setup", json={}, headers=_bearer(antes))
    codigo = current_totp(setup.json()["secret"])

    async with _frenado_en(monkeypatch, TwoFactorService, "confirm_enrollment") as f:
        async with new_client() as otro:
            confirma = asyncio.create_task(
                otro.post(f"{API}/auth/2fa/confirm", json={"code": codigo}, headers=_bearer(antes))
            )
            await f.esperar_que_llegue()
            await _poner_clave_nueva(await _pedir_enlace(client, correo, email))
            f.seguir.set()
            respuesta = await confirma
    assert respuesta.status_code == 401, respuesta.text
    assert await _sesiones_vivas(session_factory, email) == 0
    assert await _generacion(session_factory, email) == 1
    # La verificación no quedó activada: con la contraseña nueva entra sin
    # desafío, a una sesión que sólo le deja activarla.
    entra = await _ingresar(email, CLAVE_NUEVA)
    assert entra.status_code == 200 and "challenge_token" not in entra.json()


async def test_un_ingreso_que_cruza_la_activacion_de_los_dos_pasos_recibe_el_desafio(
    client: AsyncClient, session_factory: Fabrica, monkeypatch
):
    """Activar los dos pasos cierra todas las sesiones. Un ingreso con la
    contraseña que venía en camino no se queda con una sesión sin código:
    al reintentar en la generación nueva, recibe el desafío."""
    email = "admin-en-camino@staffya.com"
    await register_user(client, email=email, role="employer")
    await promote_to_admin(session_factory, email)
    pendiente = (await login(client, email))["access_token"]
    setup = await client.post(f"{API}/auth/2fa/setup", json={}, headers=_bearer(pendiente))

    async with _antes_de_guardar_la_sesion(monkeypatch) as freno:
        ingreso = asyncio.create_task(_ingresar(email))
        await freno.esperar_que_llegue()
        confirma = await client.post(
            f"{API}/auth/2fa/confirm",
            json={"code": current_totp(setup.json()["secret"])},
            headers=_bearer(pendiente),
        )
        assert confirma.status_code == 200, confirma.text
        freno.seguir.set()
        respuesta = await ingreso
    assert respuesta.status_code == 200, respuesta.text
    assert "challenge_token" in respuesta.json()
    # La única sesión viva es la verificada de la confirmación.
    assert await _sesiones_vivas(session_factory, email) == 1


async def test_si_no_se_puede_abrir_la_sesion_google_e_invitado_contestan_401(
    client: AsyncClient, session_factory: Fabrica, google_de, monkeypatch
):
    """Si las sesiones de la cuenta se cierran una y otra vez justo al abrir
    una, el ingreso contesta «probá de nuevo», no un error del servidor."""
    async with new_client() as otro:
        await register_user(otro, email=EMAIL)
    google_de(EMAIL)

    async def nunca(self, *args, **kwargs):
        return None

    monkeypatch.setattr(IdentityService, "_issue_tokens", nunca)
    assert (await _entrar_con_google()).status_code == 401
    async with new_client() as otro:
        invitado = await otro.post(
            f"{API}/auth/guest", json={"pin": TEST_GUEST_PIN, "role": "worker"}
        )
    assert invitado.status_code == 401


# --- La renovación -------------------------------------------------------------


async def test_una_renovacion_que_cruza_una_contrasena_nueva_no_cierra_lo_que_se_abrio_despues(
    client: AsyncClient, session_factory: Fabrica, correo, monkeypatch
):
    """La renovación lee su sesión viva y, antes de rotarla, cae una
    contraseña nueva y la persona entra con ella. La renovación no rota (su
    generación se cerró) y tampoco se toma por robo: antes cerraba todo de
    nuevo, también la sesión recién abierta con la contraseña nueva."""
    await register_user(client, email=EMAIL)
    vieja = client.cookies.get(COOKIE)
    token = await _pedir_enlace(client, correo)

    async with _frenado_en(monkeypatch, SqlAlchemyRefreshSessionRepository, "rotate") as freno:
        renovacion = asyncio.create_task(refresh_with_cookie(vieja))
        await freno.esperar_que_llegue()
        await _poner_clave_nueva(token)
        nueva = await _ingresar(password=CLAVE_NUEVA)
        assert nueva.status_code == 200
        freno.seguir.set()
        respuesta = await renovacion

    assert respuesta.status_code == 401
    assert "staffya_refresh=" not in respuesta.headers.get("set-cookie", "")
    assert await _sesiones_vivas(session_factory) == 1
    assert (await _me(access_token_of(nueva))).status_code == 200
    assert (await refresh_with_cookie(nueva.cookies.get(COOKIE))).status_code == 200
    assert await _generacion(session_factory) == 1


async def test_el_token_de_una_generacion_cerrada_no_vuelve_a_cerrar_la_cuenta(
    client: AsyncClient, session_factory: Fabrica, correo
):
    """Contraseña nueva desde el celular; la compu, que quedó con su sesión
    anterior, renueva al despertar. Su token es de una generación cerrada:
    401 y nada más. Antes ese pedido se tomaba por robo y le cerraba al
    celular la sesión que acababa de abrir."""
    await register_user(client, email=EMAIL)
    de_la_compu = client.cookies.get(COOKIE)
    token = await _pedir_enlace(client, correo)
    await _poner_clave_nueva(token)
    celular = await _ingresar(password=CLAVE_NUEVA)
    assert celular.status_code == 200

    for _ in range(2):  # las veces que vuelva
        assert (await refresh_with_cookie(de_la_compu)).status_code == 401
    assert (await _me(access_token_of(celular))).status_code == 200
    assert (await refresh_with_cookie(celular.cookies.get(COOKIE))).status_code == 200
    assert await _generacion(session_factory) == 1


async def test_tras_un_reclamo_la_sesion_anterior_no_le_cierra_la_cuenta_a_la_duena(
    client: AsyncClient, session_factory: Fabrica, google_de
):
    await register_user(client, email=EMAIL)
    de_quien_la_creo = client.cookies.get(COOKIE)
    acceso_de_quien_la_creo = access_token_of(
        await client.post(f"{API}/auth/refresh", headers=APP_MARK)
    )
    de_quien_la_creo = client.cookies.get(COOKIE)
    google_de(EMAIL)
    duena = await _entrar_con_google()
    assert duena.status_code == 200

    # Ni el token de acceso (que antes servía 15 minutos más) ni la
    # renovación de quien la había creado valen, y no cierran nada.
    assert (await _me(acceso_de_quien_la_creo)).status_code == 401
    assert (await refresh_with_cookie(de_quien_la_creo)).status_code == 401
    assert (await _me(access_token_of(duena))).status_code == 200
    assert (await refresh_with_cookie(duena.cookies.get(COOKIE))).status_code == 200


async def test_el_token_de_una_cuenta_suspendida_se_entera_de_la_suspension(
    client: AsyncClient, session_factory: Fabrica
):
    """Suspender cierra la generación. Quien vuelve con su sesión se entera
    de que la cuenta está suspendida, no de que «la sesión venció»
    (ADR-0024, punto 8), y eso no vuelve a subir la generación."""
    admin = await make_admin(client, session_factory, "admin-susp@staffya.com")
    async with new_client() as otro:
        await register_user(otro, email=EMAIL)
        suya = otro.cookies.get(COOKIE)
    cuenta = await _cuenta(session_factory)
    async with new_client() as panel:
        await panel.post(f"{API}/admin/users/{cuenta.id}/suspend", headers=admin)

    respuesta = await refresh_with_cookie(suya)
    assert respuesta.status_code == 403
    assert respuesta.json()["detail"]["code"] == "account_suspended"
    assert await _generacion(session_factory) == 1


async def test_el_reuso_de_un_token_sigue_cerrando_todo_en_su_generacion(
    client: AsyncClient, session_factory: Fabrica
):
    """Lo que no cambia (ADR-0002): un token rotado que vuelve fuera de la
    ventana, con la cuenta todavía en su generación, es robo y cierra todo."""
    await register_user(client, email=EMAIL)
    viejo = client.cookies.get(COOKIE)
    otro_equipo = await _ingresar()
    assert (await client.post(f"{API}/auth/refresh", headers=APP_MARK)).status_code == 200
    await pasar_la_ventana_de_gracia(session_factory)

    assert (await refresh_with_cookie(viejo)).status_code == 401
    assert await _generacion(session_factory) == 1
    assert await _sesiones_vivas(session_factory) == 0
    assert (await _me(access_token_of(otro_equipo))).status_code == 401
    assert (await refresh_with_cookie(otro_equipo.cookies.get(COOKIE))).status_code == 401


# --- Los tokens ------------------------------------------------------------------


async def test_los_tokens_llevan_la_generacion_de_la_cuenta(client: AsyncClient):
    alta = await register_user(client, email=EMAIL)
    assert decode_token(access_token_of(alta))["gen"] == 0
    assert decode_token(client.cookies.get(COOKIE))["gen"] == 0
    renovada = await client.post(f"{API}/auth/refresh", headers=APP_MARK)
    assert decode_token(access_token_of(renovada))["gen"] == 0
    assert decode_token(client.cookies.get(COOKIE))["gen"] == 0
    async with new_client() as otro:
        pase = await otro.post(
            f"{API}/auth/ws-ticket", headers=_bearer(access_token_of(renovada))
        )
    assert pase.status_code == 200, pase.text
    assert decode_token(pase.json()["ticket"])["gen"] == 0


async def _sesion_de_antes_del_cambio(session_factory: Fabrica, email: str) -> tuple[str, str]:
    """Un par de tokens como los que emitía el servidor antes del ADR-0041:
    sin la generación. La fila de la sesión es igual a las de ahora."""
    cuenta = await _cuenta(session_factory, email)
    jti = str(uuid4())
    async with session_factory() as base:
        base.add(
            RefreshSessionModel(
                user_id=cuenta.id,
                jti=jti,
                expires_at=datetime.now(timezone.utc) + timedelta(days=30),
            )
        )
        await base.commit()
    acceso = create_access_token(str(cuenta.id), extra_claims={"role": cuenta.role})
    renovacion = create_refresh_token(str(cuenta.id), jti=jti)
    assert "gen" not in decode_token(acceso) and "gen" not in decode_token(renovacion)
    return acceso, renovacion


async def test_los_tokens_emitidos_antes_del_cambio_siguen_sirviendo(
    client: AsyncClient, session_factory: Fabrica
):
    """Nadie pierde la sesión por el despliegue: un token sin generación vale
    como de la 0, que es donde la migración deja a todas las cuentas. El de
    acceso sirve, y la renovación funciona y devuelve tokens que ya la traen."""
    await register_user(client, email=EMAIL)
    acceso, renovacion = await _sesion_de_antes_del_cambio(session_factory, EMAIL)

    assert (await _me(acceso)).status_code == 200
    renovada = await refresh_with_cookie(renovacion)
    assert renovada.status_code == 200, renovada.text
    assert decode_token(access_token_of(renovada))["gen"] == 0
    assert decode_token(renovada.cookies.get(COOKIE))["gen"] == 0
    assert (await refresh_with_cookie(renovada.cookies.get(COOKIE))).status_code == 200
    assert await _generacion(session_factory) == 0


async def test_un_token_de_antes_del_cambio_deja_de_servir_cuando_se_cierra_la_cuenta(
    client: AsyncClient, session_factory: Fabrica, correo
):
    await register_user(client, email=EMAIL)
    acceso, renovacion = await _sesion_de_antes_del_cambio(session_factory, EMAIL)
    await _poner_clave_nueva(await _pedir_enlace(client, correo))

    assert (await _me(acceso)).status_code == 401
    assert (await refresh_with_cookie(renovacion)).status_code == 401


@pytest.mark.parametrize("generacion", ["0", 0.0, True, None, [0]])
async def test_una_generacion_que_no_es_un_numero_entero_no_vale(
    client: AsyncClient, session_factory: Fabrica, generacion
):
    await register_user(client, email=EMAIL)
    cuenta = await _cuenta(session_factory)
    trucho = create_access_token(
        str(cuenta.id), extra_claims={"role": cuenta.role, "gen": generacion}
    )
    assert (await _me(trucho)).status_code == 401


async def test_el_token_de_acceso_deja_de_servir_en_el_acto_con_una_contrasena_nueva(
    client: AsyncClient, session_factory: Fabrica, correo
):
    """Antes seguía sirviendo hasta 15 minutos (ADR-0002, punto 5)."""
    acceso = access_token_of(await register_user(client, email=EMAIL))
    assert (await _me(acceso)).status_code == 200
    await _poner_clave_nueva(await _pedir_enlace(client, correo))
    assert (await _me(acceso)).status_code == 401


async def test_ver_como_lleva_la_generacion_de_la_cuenta_mirada(
    client: AsyncClient, session_factory: Fabrica, correo
):
    """El token de «Ver como» sirve para una cuenta que ya tuvo un cierre en
    bloque (lleva su generación), y deja de servir si la cuenta se cierra
    mientras la admin la mira."""
    admin = await make_admin(client, session_factory, "admin-ver@staffya.com")
    async with new_client() as otro:
        await register_user(otro, email=EMAIL)
    await _poner_clave_nueva(await _pedir_enlace(client, correo))
    cuenta = await _cuenta(session_factory)
    assert cuenta.session_generation == 1

    async with new_client() as panel:
        mirada = await panel.post(f"{API}/admin/users/{cuenta.id}/impersonate", headers=admin)
    assert mirada.status_code == 200, mirada.text
    token = mirada.json()["access_token"]
    assert decode_token(token)["gen"] == 1
    assert (await _me(token)).status_code == 200

    # Otro enlace: el anterior ya se gastó, así que el reenvío no espera.
    await _poner_clave_nueva(await _pedir_enlace(client, correo), "otra-clave-de-la-prueba")
    assert (await _me(token)).status_code == 401


async def test_ver_como_deja_de_servir_si_se_cierran_las_sesiones_de_la_admin(
    client: AsyncClient, session_factory: Fabrica, correo
):
    """El «Ver como» vale mientras valga la sesión de la admin que lo pidió:
    si se cierran todas las suyas (una contraseña nueva), también se cierra
    lo que estaba mirando, y el pase de los avisos en vivo lo sabe."""
    admin_email = "admin-mira@staffya.com"
    admin = await make_admin(client, session_factory, admin_email)
    async with new_client() as otro:
        await register_user(otro, email=EMAIL)
    cuenta = await _cuenta(session_factory)
    async with new_client() as panel:
        mirada = await panel.post(f"{API}/admin/users/{cuenta.id}/impersonate", headers=admin)
    assert mirada.status_code == 200, mirada.text
    token = mirada.json()["access_token"]
    assert decode_token(token)["igen"] == 1  # activar los dos pasos ya la cerró una vez
    assert (await _me(token)).status_code == 200
    async with new_client() as otro:
        pase = await otro.post(f"{API}/auth/ws-ticket", headers=_bearer(token))
    assert pase.status_code == 200, pase.text
    assert decode_token(pase.json()["ticket"])["igen"] == 1

    await _poner_clave_nueva(await _pedir_enlace(client, correo, admin_email))
    assert (await _me(token)).status_code == 401


async def test_ver_como_de_antes_del_cambio_vale_como_de_la_generacion_cero(
    client: AsyncClient, session_factory: Fabrica
):
    """Un token de «Ver como» emitido antes del ADR-0041 no trae la
    generación de la admin: vale como de la 0, igual que los demás."""
    async with new_client() as otro:
        await register_user(otro, email=EMAIL)
    await register_user(client, email="admin-vieja@staffya.com", role="employer")
    await promote_to_admin(session_factory, "admin-vieja@staffya.com")
    cuenta = await _cuenta(session_factory)
    admin = await _cuenta(session_factory, "admin-vieja@staffya.com")
    viejo = create_access_token(
        str(cuenta.id), extra_claims={"role": "worker", "imp": str(admin.id)}
    )
    assert (await _me(viejo)).status_code == 200
    # La admin pierde el rol: el «Ver como» que había pedido ya no vale.
    async with session_factory() as base:
        await base.execute(
            UserModel.__table__.update()
            .where(UserModel.id == admin.id)
            .values(role="employer")
        )
        await base.commit()
    assert (await _me(viejo)).status_code == 401


# --- La respuesta del ingreso que no llegó -----------------------------------------


async def test_si_la_respuesta_del_ingreso_se_pierde_la_renovacion_recupera_la_sesion(
    client: AsyncClient, session_factory: Fabrica
):
    """El navegador ya tenía una sesión de la cuenta, ingresa de nuevo y la
    respuesta no llega: se queda con la cookie anterior, que ese ingreso
    cerró. Su próxima renovación entra por la ventana de gracia: recibe un
    par nuevo, la sesión que nunca le llegó queda revocada y los demás
    dispositivos siguen como estaban. Antes se tomaba por robo y se cerraba
    la cuenta en todos lados."""
    await register_user(client, email=EMAIL)
    anterior = client.cookies.get(COOKIE)
    otro_equipo = await _ingresar()

    async with new_client(cookies={COOKIE: anterior}) as navegador:
        perdida = await navegador.post(
            f"{API}/auth/login", json={"email": EMAIL, "password": DEFAULT_PASSWORD}
        )
    assert perdida.status_code == 200
    la_que_no_llego = perdida.cookies.get(COOKIE)
    assert not await _esta_viva(session_factory, anterior)

    renovada = await refresh_with_cookie(anterior)
    assert renovada.status_code == 200, renovada.text
    assert not await _esta_viva(session_factory, la_que_no_llego)
    assert await _esta_viva(session_factory, renovada.cookies.get(COOKIE))
    assert (await refresh_with_cookie(otro_equipo.cookies.get(COOKIE))).status_code == 200
    assert await _generacion(session_factory) == 0
    # La ventana es de un solo uso: la cookie anterior, otra vez, es reuso.
    assert (await refresh_with_cookie(anterior)).status_code == 401
    assert await _sesiones_vivas(session_factory) == 0


async def test_pasada_la_ventana_la_sesion_reemplazada_que_vuelve_es_reuso(
    client: AsyncClient, session_factory: Fabrica
):
    """El mismo límite que una renovación cuya respuesta se pierde (ADR-0002):
    pasados los 30 s, el token anterior que vuelve cierra todo."""
    await register_user(client, email=EMAIL)
    anterior = client.cookies.get(COOKIE)
    ingreso = await client.post(
        f"{API}/auth/login", json={"email": EMAIL, "password": DEFAULT_PASSWORD}
    )
    assert ingreso.status_code == 200
    await pasar_la_ventana_de_gracia(session_factory)

    assert (await refresh_with_cookie(anterior)).status_code == 401
    assert await _sesiones_vivas(session_factory) == 0
    assert await _generacion(session_factory) == 1


# --- El repositorio -------------------------------------------------------------------


def _sesion_nueva(user_id) -> RefreshSession:
    return RefreshSession(
        user_id=user_id,
        jti=str(uuid4()),
        expires_at=datetime.now(timezone.utc) + timedelta(days=30),
    )


async def test_una_sesion_no_se_guarda_en_una_generacion_que_ya_se_cerro(
    client: AsyncClient, session_factory: Fabrica
):
    await register_user(client, email=EMAIL)
    cuenta = await _cuenta(session_factory)
    async with session_factory() as base:
        repo = SqlAlchemyRefreshSessionRepository(base)
        assert await repo.revoke_all_for_user(cuenta.id) == 1
        tardia = _sesion_nueva(cuenta.id)
        assert await repo.add(tardia, generation=0) is False
        assert await repo.get_by_jti(tardia.jti) is None
        al_dia = _sesion_nueva(cuenta.id)
        assert await repo.add(al_dia, generation=1) is True
        assert not (await repo.get_by_jti(al_dia.jti)).is_revoked

        # Rotar pide lo mismo: la generación del token que se renueva.
        sucesora = _sesion_nueva(cuenta.id)
        ahora = datetime.now(timezone.utc)
        assert await repo.rotate(al_dia.jti, ahora, sucesora, generation=0) is False
        assert not (await repo.get_by_jti(al_dia.jti)).is_revoked
        assert await repo.rotate(al_dia.jti, ahora, sucesora, generation=1) is True

        # La ventana de gracia también: con la generación cerrada, no hay par
        # nuevo para la copia del token rotado.
        rotada = await repo.get_by_jti(al_dia.jti)
        assert await repo.revoke_all_for_user(cuenta.id) == 2
        otra = _sesion_nueva(cuenta.id)
        assert await repo.use_rotation_grace(rotada, ahora, otra, generation=1) is False
        assert await repo.get_by_jti(otra.jti) is None


def test_el_candado_de_la_generacion_toma_la_fila_en_postgres():
    """Sin el `FOR SHARE`, comprobar la generación no frena a un cierre que
    llega al mismo tiempo, y en SQLite (CI) no se nota: esto lo mira en la
    consulta que se manda a Postgres."""
    from sqlalchemy.dialects import postgresql

    sql = str(generation_lock(uuid4(), 3).compile(dialect=postgresql.dialect()))
    assert sql.rstrip().endswith("FOR SHARE"), sql


async def test_cerrar_una_generacion_que_ya_se_cerro_no_toca_nada(
    client: AsyncClient, session_factory: Fabrica
):
    await register_user(client, email=EMAIL)
    cuenta = await _cuenta(session_factory)
    async with session_factory() as base:
        repo = SqlAlchemyRefreshSessionRepository(base)
        assert await repo.revoke_all_for_user(cuenta.id, if_generation=0) == 1
        nueva = _sesion_nueva(cuenta.id)
        assert await repo.add(nueva, generation=1) is True
        # Otro pedido que también quería cerrar la generación 0 llega tarde.
        assert await repo.revoke_all_for_user(cuenta.id, if_generation=0) is None
        assert not (await repo.get_by_jti(nueva.jti)).is_revoked
    assert await _generacion(session_factory) == 1


async def test_cerrar_las_sesiones_de_una_cuenta_que_no_existe_no_falla(
    session_factory: Fabrica,
):
    async with session_factory() as base:
        assert await SqlAlchemyRefreshSessionRepository(base).revoke_all_for_user(uuid4()) is None
