"""Tanda de capacidad del alta (ADR-0040).

- El alta abre la sesión: una sola pasada por bcrypt en vez de dos.
- Ningún hash corre con una conexión de la base tomada.
- Dos altas a la vez con el mismo email: una entra y la otra recibe 409.
- Las cuentas que no entran con contraseña (Google, invitada, reclamada) no
  pagan un hash: llevan una marca fija.
- El reclamo de una cuenta y la contraseña nueva se confirman enteros o nada.
- `/health/db` dice si la base contesta; `/health` sigue sin tocarla.

El tope de hashes a la vez tiene su archivo: `test_tope_de_hashes.py`.
"""

import asyncio
from collections.abc import AsyncGenerator
from datetime import datetime, timedelta, timezone
from types import SimpleNamespace

import pytest
from httpx import AsyncClient
from sqlalchemy import func, select
from sqlalchemy.exc import IntegrityError
from sqlalchemy.ext.asyncio import AsyncSession, async_sessionmaker

from app import main as main_module
from app.core import password_gate as gate_module
from app.core import security, turnstile
from app.core.config import settings
from app.core.database import get_session, release_connection
from app.core.password_gate import HashGate, HashWork, gate_from_settings
from app.core.rate_limit import reset_all_rate_limiters
from app.main import app
from app.modules.identity.api.dependencies import get_google_verifier
from app.modules.identity.application.dtos import RegisterCommand
from app.modules.identity.application.services import IdentityService
from app.modules.identity.domain.entities import UserRole
from app.modules.identity.domain.google_verifier import GoogleIdentity, GoogleTokenVerifier
from app.modules.identity.domain.value_objects import NO_PASSWORD_HASH
from app.modules.identity.infrastructure import repositories as identity_repositories
from app.modules.identity.infrastructure.models import (
    PasswordResetTokenModel,
    RefreshSessionModel,
    TermsAcceptanceModel,
    UserModel,
)
from app.modules.identity.infrastructure.repositories import (
    SqlAlchemyPasswordResetTokenRepository,
    SqlAlchemyUserRepository,
    _is_email_taken,
)
from app.modules.notification.api.dependencies import get_email_sender
from app.modules.notification.infrastructure.fake_email_sender import FakeEmailSender
from app.modules.shift.application import scheduler_signal
from tests.conftest import (
    APP_MARK,
    DEFAULT_PASSWORD,
    TEST_GUEST_PIN,
    access_token_of,
    count_queries,
    new_client,
    register_user,
)
from tests.test_password_reset import _extract_token

pytestmark = pytest.mark.asyncio

API = "/api/v1"
# Contraseñas de prueba: palabras con guiones, sin números (los detectores
# de secretos del repo toman por credencial cualquier otra cosa).
CLAVE_NUEVA = "otra-clave-distinta"
CLAVE_DEL_OTRO = "la-clave-del-otro"
CLAVE_EQUIVOCADA = "no-es-la-clave"
CLAVE_CORTA = "corta"
Fabrica = async_sessionmaker[AsyncSession]


# --- Ayudas -------------------------------------------------------------


class _Bcrypt:
    """Cuenta las pasadas reales por bcrypt y con qué se llamó a cada una."""

    def __init__(self, monkeypatch) -> None:
        self.hashes: list[str] = []
        self.verificaciones: list[tuple[str, str]] = []
        self.al_calcular: list = []
        hash_real, verify_real = security.hash_password, security.verify_password

        def hash_password(plain: str) -> str:
            self._aviso()
            self.hashes.append(plain)
            return hash_real(plain)

        def verify_password(plain: str, hashed: str) -> bool:
            self._aviso()
            self.verificaciones.append((plain, hashed))
            return verify_real(plain, hashed)

        monkeypatch.setattr(security, "hash_password", hash_password)
        monkeypatch.setattr(security, "verify_password", verify_password)

    def _aviso(self) -> None:
        for aviso in self.al_calcular:
            aviso()

    @property
    def pasadas(self) -> int:
        return len(self.hashes) + len(self.verificaciones)


@pytest.fixture
def bcrypt_contado(monkeypatch) -> _Bcrypt:
    return _Bcrypt(monkeypatch)


@pytest.fixture
def correo():
    fake = FakeEmailSender()
    app.dependency_overrides[get_email_sender] = lambda: fake
    yield fake
    app.dependency_overrides.pop(get_email_sender, None)


class _Google(GoogleTokenVerifier):
    def __init__(self, email: str, full_name: str = "Dueña") -> None:
        self._identity = GoogleIdentity(email=email, email_verified=True, full_name=full_name)

    async def verify(self, id_token: str) -> GoogleIdentity:
        return self._identity


@pytest.fixture
def con_google():
    def _usar(email: str) -> None:
        app.dependency_overrides[get_google_verifier] = lambda: _Google(email)

    yield _usar
    app.dependency_overrides.pop(get_google_verifier, None)


async def _usuario(session_factory: Fabrica, email: str) -> UserModel:
    async with session_factory() as session:
        result = await session.execute(select(UserModel).where(UserModel.email == email))
        return result.scalar_one()


async def _contar(session_factory: Fabrica, modelo, *donde) -> int:
    async with session_factory() as session:
        result = await session.execute(select(func.count()).select_from(modelo).where(*donde))
        return result.scalar_one()


def _atributos_de_cookie(response, nombre: str) -> set[str]:
    """Los atributos de una cookie (`HttpOnly`, `Path=…`, …) sin su valor."""
    for header in response.headers.get_list("set-cookie"):
        if header.startswith(f"{nombre}="):
            return {parte.strip().lower() for parte in header.split(";")[1:]}
    raise AssertionError(f"la respuesta no trae la cookie {nombre}")


async def _pedir_token_de_reset(client: AsyncClient, correo: FakeEmailSender, email: str) -> str:
    antes = len(correo.sent)
    response = await client.post(f"{API}/auth/forgot-password", json={"email": email})
    assert response.status_code == 202
    assert len(correo.sent) == antes + 1
    return _extract_token(correo.sent[-1].html)


# --- A. El alta abre la sesión ------------------------------------------


async def test_el_alta_abre_la_sesion_con_las_mismas_cookies_que_el_ingreso(
    client: AsyncClient,
):
    alta = await register_user(client, email="nueva@staffya.com", role="employer")
    assert alta.status_code == 201, alta.text
    cuerpo = alta.json()
    assert cuerpo["user"]["email"] == "nueva@staffya.com"
    assert cuerpo["user"]["role"] == "employer"
    assert cuerpo["user"]["is_verified"] is False
    # Los tokens viajan sólo en las cookies (ADR-0035), igual que al ingresar.
    assert "access_token" not in cuerpo and "refresh_token" not in cuerpo

    otro = new_client()
    async with otro:
        ingreso = await otro.post(
            f"{API}/auth/login",
            json={"email": "nueva@staffya.com", "password": DEFAULT_PASSWORD},
        )
    assert ingreso.status_code == 200
    assert set(cuerpo) == set(ingreso.json())
    for cookie in ("staffya_access", "staffya_refresh"):
        assert _atributos_de_cookie(alta, cookie) == _atributos_de_cookie(ingreso, cookie)
    nombres = lambda r: sorted(h.split("=", 1)[0] for h in r.headers.get_list("set-cookie"))  # noqa: E731
    assert nombres(alta) == nombres(ingreso)


async def test_la_sesion_del_alta_sirve_para_usar_la_app_y_para_renovarse(
    client: AsyncClient,
):
    alta = await register_user(client, email="adentro@staffya.com")
    assert alta.status_code == 201
    # Con las cookies que dejó el alta, sin pasar por /auth/login.
    yo = await client.get(f"{API}/auth/me", headers=APP_MARK)
    assert yo.status_code == 200
    assert yo.json()["email"] == "adentro@staffya.com"
    renovada = await client.post(f"{API}/auth/refresh", headers=APP_MARK)
    assert renovada.status_code == 200
    assert renovada.json()["user"]["email"] == "adentro@staffya.com"


async def test_un_alta_es_una_sola_pasada_por_bcrypt(client: AsyncClient, bcrypt_contado):
    alta = await register_user(client, email="un-hash@staffya.com")
    assert alta.status_code == 201
    assert bcrypt_contado.hashes == [DEFAULT_PASSWORD]
    assert bcrypt_contado.verificaciones == []


async def test_la_app_anterior_sigue_entrando_con_alta_y_despues_ingreso(
    client: AsyncClient,
):
    """Quien tiene abierta la versión anterior de la app llama al alta y
    enseguida al ingreso: las dos cosas tienen que seguir funcionando."""
    alta = await register_user(client, email="app-vieja@staffya.com")
    assert alta.status_code == 201
    ingreso = await client.post(
        f"{API}/auth/login",
        json={"email": "app-vieja@staffya.com", "password": DEFAULT_PASSWORD},
    )
    assert ingreso.status_code == 200
    assert ingreso.json()["user"]["email"] == "app-vieja@staffya.com"
    yo = await client.get(f"{API}/auth/me", headers=APP_MARK)
    assert yo.status_code == 200
    # La sesión que abrió el alta sigue siendo válida: no se pisan.
    con_la_del_alta = await client.get(
        f"{API}/auth/me", headers={"Authorization": f"Bearer {access_token_of(alta)}"}
    )
    assert con_la_del_alta.status_code == 200


async def test_el_alta_no_hereda_la_sesion_que_traia_el_navegador(client: AsyncClient):
    """Si el navegador ya tenía cookies de otra cuenta (o unas puestas por un
    tercero), el alta las reemplaza por las de la cuenta recién creada."""
    await register_user(client, email="primera@staffya.com")
    refresh_anterior = client.cookies.get("staffya_refresh")
    acceso_anterior = client.cookies.get("staffya_access")

    alta = await register_user(client, email="segunda@staffya.com")
    assert alta.status_code == 201
    assert client.cookies.get("staffya_refresh") != refresh_anterior
    assert client.cookies.get("staffya_access") != acceso_anterior
    yo = await client.get(f"{API}/auth/me", headers=APP_MARK)
    assert yo.json()["email"] == "segunda@staffya.com"


async def test_el_alta_publica_nunca_crea_una_cuenta_admin(
    client: AsyncClient, session_factory: Fabrica
):
    alta = await register_user(client, email="quiere-admin@staffya.com", role="admin")
    assert alta.status_code == 422
    assert "set-cookie" not in alta.headers
    assert await _contar(session_factory, UserModel) == 0

    # Y si alguien llamara al servicio salteando el esquema de la API, la
    # guarda corta antes de tocar nada (por eso alcanza con un servicio vacío).
    servicio = object.__new__(IdentityService)
    comando = RegisterCommand(
        email="quiere-admin@staffya.com",
        password=DEFAULT_PASSWORD,
        full_name="Admin Falso",
        role=UserRole.ADMIN,
        accepted_terms=True,
    )
    with pytest.raises(ValueError):
        await servicio.register_and_sign_in(comando)


@pytest.mark.parametrize(
    "cambios",
    [
        {"accepted_terms": False},
        {"birth_date": None},
        {"birth_date": "2015-01-01"},
        {"password": CLAVE_CORTA},
    ],
)
async def test_un_alta_rechazada_no_abre_sesion_ni_crea_cuenta(
    client: AsyncClient, session_factory: Fabrica, cambios
):
    alta = await register_user(client, email="rechazada@staffya.com", **cambios)
    assert alta.status_code == 422, alta.text
    assert "set-cookie" not in alta.headers
    assert await _contar(session_factory, UserModel) == 0
    assert await _contar(session_factory, RefreshSessionModel) == 0


async def test_el_email_repetido_recibe_409_sin_sesion_y_sin_hash(
    client: AsyncClient, session_factory: Fabrica, bcrypt_contado
):
    assert (await register_user(client, email="repetido@staffya.com")).status_code == 201
    sesiones = await _contar(session_factory, RefreshSessionModel)
    otro = new_client()
    async with otro:
        repetida = await register_user(otro, email="repetido@staffya.com")
    assert repetida.status_code == 409
    assert "set-cookie" not in repetida.headers
    assert await _contar(session_factory, RefreshSessionModel) == sesiones
    # El email repetido se contesta sin calcular un segundo hash.
    assert len(bcrypt_contado.hashes) == 1


async def test_el_alta_manda_el_mail_de_verificacion_y_no_falla_si_el_envio_falla(
    client: AsyncClient, correo: FakeEmailSender
):
    alta = await register_user(client, email="con-mail@staffya.com")
    assert alta.status_code == 201
    assert [mail.to for mail in correo.sent] == ["con-mail@staffya.com"]

    class _Caido(FakeEmailSender):
        async def send(self, *args, **kwargs):
            raise RuntimeError("Resend caído")

    app.dependency_overrides[get_email_sender] = lambda: _Caido()
    otra = await register_user(client, email="sin-mail@staffya.com")
    assert otra.status_code == 201
    assert otra.json()["user"]["email"] == "sin-mail@staffya.com"


# --- El 503 por falta de lugar no le cuesta nada a quien reintenta ----------


@pytest.fixture
def tope_de_un_lugar(monkeypatch) -> HashGate:
    gate = HashGate(
        concurrency=1, queue=0, max_wait_seconds=5.0, login_reserve=0, retry_after_seconds=5
    )
    monkeypatch.setattr(gate_module, "password_gate", gate)
    return gate


@pytest.fixture
def con_turnstile(monkeypatch):
    """El doble de Cloudflare de `test_edge_turnstile.py`: cada token le
    sirve una sola vez."""
    monkeypatch.setattr(settings, "turnstile_secret_key", "clave-turnstile")
    turnstile.reset()
    usados: set[str] = set()

    async def falso_siteverify(token: str, ip: str) -> bool:
        if token == "token-bueno" and token not in usados:
            usados.add(token)
            return True
        return False

    monkeypatch.setattr(turnstile, "_siteverify", falso_siteverify)
    yield {"X-Turnstile-Token": "token-bueno"}
    turnstile.reset()


@pytest.fixture
def con_limite_por_ip(monkeypatch):
    monkeypatch.setattr(settings, "rate_limit_enabled", True)
    reset_all_rate_limiters()
    yield
    reset_all_rate_limiters()


async def test_los_503_por_falta_de_lugar_no_gastan_el_limite_por_ip(
    client: AsyncClient, tope_de_un_lugar: HashGate, con_limite_por_ip
):
    """`Retry-After: 5` invita a reintentar. Quien lo hace no puede terminar
    en «demasiados intentos» por haberle hecho caso al servidor."""
    ocupado = tope_de_un_lugar.turn(HashWork.LOGIN)
    for _ in range(8):
        assert (await register_user(client, email="paciente@staffya.com")).status_code == 503
        response = await client.post(
            f"{API}/auth/login",
            json={"email": "paciente@staffya.com", "password": DEFAULT_PASSWORD},
        )
        assert response.status_code == 503
    ocupado.close()
    assert (await register_user(client, email="paciente@staffya.com")).status_code == 201


async def test_el_ingreso_sin_lugar_tampoco_gasta_el_limite_por_ip(
    client: AsyncClient, tope_de_un_lugar: HashGate, con_limite_por_ip
):
    """El ingreso admite 10 intentos por minuto por IP: quince rechazos por
    falta de lugar no pueden dejar a la persona en «demasiados intentos»."""
    ocupado = tope_de_un_lugar.turn(HashWork.OTHER)
    credenciales = {"email": "espera@staffya.com", "password": DEFAULT_PASSWORD}
    for _ in range(15):
        assert (await client.post(f"{API}/auth/login", json=credenciales)).status_code == 503
    ocupado.close()
    # No existe la cuenta: contesta «credenciales inválidas», no 429.
    assert (await client.post(f"{API}/auth/login", json=credenciales)).status_code == 401


async def test_el_limite_por_red_del_alta_es_de_treinta_cada_diez_minutos(
    client: AsyncClient, con_limite_por_ip
):
    # Antes 5 por minuto: la sexta persona de un mismo wifi esperaba casi un
    # minuto (revisión previa a la beta, 2026-12-16).
    estados = [
        (await register_user(client, email=f"limite-{n}@staffya.com")).status_code
        for n in range(31)
    ]
    assert estados == [201] * 30 + [429]


async def test_el_alta_con_google_desde_una_misma_red_no_se_traba_a_la_sexta(
    client: AsyncClient, con_limite_por_ip, con_google
):
    """Cada alta con Google son dos pedidos (el primero pregunta el rol). Con
    10 pedidos por minuto, desde un mismo wifi entraban 5 cuentas nuevas por
    minuto y la sexta veía «Demasiados intentos» (un local que anota a su
    equipo, una charla): lo mismo que ya se había corregido en el alta con
    mail. Ahora son 100 pedidos cada 10 minutos, el mismo total sin el corte
    por minuto."""

    def pedir(**extra):
        return client.post(f"{API}/auth/google", json={"id_token": "tok", **extra})

    estados = []
    for n in range(12):
        con_google(f"equipo-{n}@gmail.com")
        estados.append((await pedir()).status_code)  # pregunta el rol
        estados.append(
            (
                await pedir(role="worker", accepted_terms=True, birth_date="1995-05-20")
            ).status_code
        )
    assert estados == [200] * 24

    # El tope sigue ahí para el abuso sostenido.
    con_google("uno-mas@gmail.com")
    for _ in range(76):
        assert (await pedir()).status_code == 200
    assert (await pedir()).status_code == 429


async def test_los_503_por_falta_de_lugar_no_gastan_la_comprobacion_anti_robots(
    client: AsyncClient, tope_de_un_lugar: HashGate, con_turnstile
):
    """Y la app anterior, que manda el mismo token en el alta y en el
    ingreso siguiente, sigue entrando después de un 503."""
    ocupado = tope_de_un_lugar.turn(HashWork.LOGIN)
    for _ in range(2):
        rechazada = await client.post(
            f"{API}/auth/register",
            json={
                "email": "robot-no@staffya.com",
                "password": DEFAULT_PASSWORD,
                "full_name": "No Robot",
                "role": "worker",
                "accepted_terms": True,
                "birth_date": "1995-05-20",
            },
            headers=con_turnstile,
        )
        assert rechazada.status_code == 503
    ocupado.close()
    alta = await client.post(
        f"{API}/auth/register",
        json={
            "email": "robot-no@staffya.com",
            "password": DEFAULT_PASSWORD,
            "full_name": "No Robot",
            "role": "worker",
            "accepted_terms": True,
            "birth_date": "1995-05-20",
        },
        headers=con_turnstile,
    )
    assert alta.status_code == 201, alta.text
    ingreso = await client.post(
        f"{API}/auth/login",
        json={"email": "robot-no@staffya.com", "password": DEFAULT_PASSWORD},
        headers=con_turnstile,
    )
    assert ingreso.status_code == 200, ingreso.text


async def test_los_pedidos_de_contrasena_nueva_no_dejan_sin_lugar_al_ingreso(
    client: AsyncClient, monkeypatch
):
    """Con los valores por defecto y la base lenta, una tanda de pedidos de
    contraseña nueva con enlaces que no existen ocupa sólo los lugares que
    no son del ingreso: quien tiene cuenta sigue entrando."""
    await register_user(client, email="legitima@staffya.com")
    gate = gate_from_settings()
    monkeypatch.setattr(gate_module, "password_gate", gate)
    base_lenta = asyncio.Event()
    leer = SqlAlchemyPasswordResetTokenRepository.get_by_token_hash

    async def lenta(self, token_hash):
        await base_lenta.wait()
        return await leer(self, token_hash)

    monkeypatch.setattr(SqlAlchemyPasswordResetTokenRepository, "get_by_token_hash", lenta)

    async def sin_enlace(n: int):
        async with new_client() as otro:
            return await otro.post(
                f"{API}/auth/reset-password",
                json={"token": f"no-existe-{n}", "new_password": CLAVE_NUEVA},
            )

    pedidos = [asyncio.create_task(sin_enlace(n)) for n in range(8)]
    for _ in range(300):
        if sum(p.done() for p in pedidos) == 2 and gate.snapshot()["admitted"] == 6:
            break
        await asyncio.sleep(0.01)
    foto = gate.snapshot()
    try:
        ingreso = await client.post(
            f"{API}/auth/login",
            json={"email": "legitima@staffya.com", "password": DEFAULT_PASSWORD},
        )
    finally:
        base_lenta.set()
        respuestas = await asyncio.gather(*pedidos)
    assert foto == {"admitted": 6, "admitted_unreserved": 6, "running": 0, "waiting": 0}
    assert ingreso.status_code == 200, ingreso.text
    assert sorted(r.status_code for r in respuestas) == [400] * 6 + [503] * 2
    assert gate.snapshot() == {
        "admitted": 0, "admitted_unreserved": 0, "running": 0, "waiting": 0
    }


# --- El ingreso cierra la sesión que reemplaza ------------------------------


async def _sesiones_vivas(session_factory: Fabrica, email: str) -> int:
    usuario = await _usuario(session_factory, email)
    return await _contar(
        session_factory,
        RefreshSessionModel,
        RefreshSessionModel.user_id == usuario.id,
        RefreshSessionModel.revoked_at.is_(None),
    )


async def test_la_app_anterior_no_deja_una_sesion_sin_dueno(
    client: AsyncClient, session_factory: Fabrica
):
    """Alta y enseguida ingreso desde el mismo navegador: el ingreso pisa la
    cookie de la sesión que abrió el alta, así que la cierra. Si quedara
    viva, la cuenta figuraría con sesión abierta después de cerrar sesión."""
    alta = await register_user(client, email="una-sola@staffya.com")
    refresh_del_alta = client.cookies.get("staffya_refresh")
    ingreso = await client.post(
        f"{API}/auth/login",
        json={"email": "una-sola@staffya.com", "password": DEFAULT_PASSWORD},
    )
    assert (alta.status_code, ingreso.status_code) == (201, 200)
    assert await _sesiones_vivas(session_factory, "una-sola@staffya.com") == 1
    # La que queda viva es la del ingreso, y sirve. La del alta se cerró como
    # una rotación (ADR-0041): qué pasa si vuelve está en
    # `test_generacion_de_sesiones.py`.
    assert client.cookies.get("staffya_refresh") != refresh_del_alta
    assert (await client.get(f"{API}/auth/me", headers=APP_MARK)).status_code == 200
    assert (await client.post(f"{API}/auth/logout", headers=APP_MARK)).status_code == 204
    assert await _sesiones_vivas(session_factory, "una-sola@staffya.com") == 0


async def test_ingresar_desde_otro_dispositivo_no_cierra_las_demas_sesiones(
    client: AsyncClient, session_factory: Fabrica
):
    await register_user(client, email="dos-equipos@staffya.com")
    otro = new_client()
    async with otro:
        ingreso = await otro.post(
            f"{API}/auth/login",
            json={"email": "dos-equipos@staffya.com", "password": DEFAULT_PASSWORD},
        )
        assert ingreso.status_code == 200
    assert await _sesiones_vivas(session_factory, "dos-equipos@staffya.com") == 2
    assert (await client.get(f"{API}/auth/me", headers=APP_MARK)).status_code == 200


async def test_si_no_se_puede_cerrar_la_sesion_anterior_el_ingreso_igual_entra(
    client: AsyncClient, session_factory: Fabrica, monkeypatch, caplog
):
    """La contraseña era la correcta y la sesión nueva ya existe: que falle
    la limpieza de la anterior no le puede costar el ingreso a la persona."""
    await register_user(client, email="limpieza@staffya.com")

    async def falla(self, jti: str, now, successor_jti: str) -> None:
        raise ConnectionError("la base se cortó justo en la limpieza")

    monkeypatch.setattr(
        identity_repositories.SqlAlchemyRefreshSessionRepository, "supersede", falla
    )
    response = await client.post(
        f"{API}/auth/login",
        json={"email": "limpieza@staffya.com", "password": DEFAULT_PASSWORD},
    )
    assert response.status_code == 200
    assert response.json()["user"]["email"] == "limpieza@staffya.com"
    # Y la falla queda en el registro: no se pierde en silencio.
    assert any("No se pudo cerrar la sesión" in r.getMessage() for r in caplog.records)


async def test_el_cierre_de_la_sesion_anterior_no_se_traga_la_cancelacion():
    """Si el navegador corta mientras se cierra la sesión anterior, el pedido
    se cancela como cualquier otro: lo tolerado son las fallas, no eso."""
    adentro = asyncio.Event()

    async def cuelga(jti: str, now, successor_jti: str) -> None:
        adentro.set()
        await asyncio.sleep(30)

    servicio = SimpleNamespace(
        _decode_refresh=lambda token: {"sub": "cuenta", "jti": token},
        _sessions=SimpleNamespace(supersede=cuelga),
    )
    tokens = SimpleNamespace(refresh_token="nueva", user=SimpleNamespace(id="cuenta"))
    tarea = asyncio.create_task(
        IdentityService.close_replaced_session(servicio, "anterior", tokens)
    )
    await asyncio.wait_for(adentro.wait(), 5)
    tarea.cancel()
    with pytest.raises(asyncio.CancelledError):
        await tarea


@pytest.mark.parametrize("caso", ["otra-cuenta", "cookie-rota", "clave-mal"])
async def test_el_ingreso_solo_cierra_la_sesion_propia_que_reemplaza(
    client: AsyncClient, session_factory: Fabrica, caso: str
):
    await register_user(client, email="ajena@staffya.com")
    refresh_ajeno = client.cookies.get("staffya_refresh")
    client.cookies.clear()
    await register_user(client, email="propia@staffya.com")
    client.cookies.clear()
    assert await _sesiones_vivas(session_factory, "propia@staffya.com") == 1

    cookie = {"otra-cuenta": refresh_ajeno, "cookie-rota": "no-es-un-token", "clave-mal": None}[caso]
    if cookie is None:
        # Con la contraseña mal no se cierra nada, traiga la cookie que traiga.
        intruso = new_client(cookies={"staffya_refresh": refresh_ajeno})
        async with intruso:
            r = await intruso.post(
                f"{API}/auth/login", json={"email": "ajena@staffya.com", "password": CLAVE_EQUIVOCADA}
            )
        assert r.status_code == 401
    else:
        con_cookie = new_client(cookies={"staffya_refresh": cookie})
        async with con_cookie:
            r = await con_cookie.post(
                f"{API}/auth/login",
                json={"email": "propia@staffya.com", "password": DEFAULT_PASSWORD},
            )
        assert r.status_code == 200
        assert await _sesiones_vivas(session_factory, "propia@staffya.com") == 2
    assert await _sesiones_vivas(session_factory, "ajena@staffya.com") == 1


# --- B. Ningún hash con una conexión tomada -------------------------------


@pytest.fixture
def sesiones_de_base(client: AsyncClient, session_factory: Fabrica) -> list[AsyncSession]:
    """Las sesiones de la base que abre cada pedido, para mirarlas en el
    momento exacto en que corre bcrypt. Va después de `client`, que es quien
    instala el reemplazo de `get_session`."""
    abiertas: list[AsyncSession] = []

    async def con_registro() -> AsyncGenerator[AsyncSession, None]:
        async with session_factory() as session:
            abiertas.append(session)
            yield session

    app.dependency_overrides[get_session] = con_registro
    return abiertas


def _anotar_transacciones(bcrypt_contado: _Bcrypt, sesiones: list[AsyncSession]) -> list[bool]:
    vistas: list[bool] = []
    bcrypt_contado.al_calcular.append(lambda: vistas.append(sesiones[-1].in_transaction()))
    return vistas


async def test_el_alta_calcula_su_hash_sin_conexion_de_la_base(
    client: AsyncClient, sesiones_de_base, bcrypt_contado
):
    vistas = _anotar_transacciones(bcrypt_contado, sesiones_de_base)
    assert (await register_user(client, email="sin-conexion@staffya.com")).status_code == 201
    assert vistas == [False]


async def test_el_ingreso_calcula_su_hash_sin_conexion_de_la_base(
    client: AsyncClient, sesiones_de_base, bcrypt_contado
):
    await register_user(client, email="ingresa@staffya.com")
    vistas = _anotar_transacciones(bcrypt_contado, sesiones_de_base)
    for email, password, esperado in (
        ("ingresa@staffya.com", DEFAULT_PASSWORD, 200),
        ("ingresa@staffya.com", "equivocada-999", 401),
        ("no-existe@staffya.com", DEFAULT_PASSWORD, 401),
    ):
        response = await client.post(
            f"{API}/auth/login", json={"email": email, "password": password}
        )
        assert response.status_code == esperado
    assert vistas == [False, False, False]


async def test_la_contrasena_nueva_calcula_su_hash_sin_conexion_de_la_base(
    client: AsyncClient, sesiones_de_base, bcrypt_contado, correo: FakeEmailSender
):
    await register_user(client, email="olvido@staffya.com")
    token = await _pedir_token_de_reset(client, correo, "olvido@staffya.com")
    vistas = _anotar_transacciones(bcrypt_contado, sesiones_de_base)
    response = await client.post(
        f"{API}/auth/reset-password", json={"token": token, "new_password": CLAVE_NUEVA}
    )
    assert response.status_code == 204, response.text
    assert vistas == [False]


async def test_soltar_la_conexion_no_confirma_cambios_a_medio_hacer(
    session_factory: Fabrica,
):
    async with session_factory() as session:
        # Sin transacción abierta no hay nada que soltar.
        await release_connection(session)
        assert not session.in_transaction()

        await session.execute(select(func.count()).select_from(UserModel))
        assert session.in_transaction()
        await release_connection(session)
        assert not session.in_transaction()

        session.add(
            UserModel(
                email="a-medias@staffya.com",
                hashed_password=NO_PASSWORD_HASH,
                full_name="A Medias",
            )
        )
        with pytest.raises(RuntimeError):
            await release_connection(session)
        await session.rollback()
    assert await _contar(session_factory, UserModel) == 0


# --- D. Dos altas a la vez con el mismo email -----------------------------


async def test_dos_altas_a_la_vez_con_el_mismo_email_una_entra_y_la_otra_recibe_409(
    client: AsyncClient, session_factory: Fabrica, monkeypatch
):
    """Las dos pasan el chequeo previo (acá, forzado: «no existe») y la
    segunda choca contra el índice único. Antes eso era un 500."""
    normal = await register_user(client, email="otra@staffya.com")
    assert normal.status_code == 201
    repetida_normal = await register_user(client, email="otra@staffya.com")

    async def nadie_existe(self, email: str) -> bool:
        return False

    monkeypatch.setattr(SqlAlchemyUserRepository, "exists_by_email", nadie_existe)
    primera = await register_user(client, email="carrera@staffya.com")
    otro = new_client()
    async with otro:
        segunda = await register_user(otro, email="carrera@staffya.com")

    assert primera.status_code == 201
    assert segunda.status_code == 409, segunda.text
    # La misma respuesta que el email repetido de siempre.
    assert segunda.json() == repetida_normal.json()
    assert "set-cookie" not in segunda.headers
    donde = (UserModel.email == "carrera@staffya.com",)
    assert await _contar(session_factory, UserModel, *donde) == 1
    usuario = await _usuario(session_factory, "carrera@staffya.com")
    assert (
        await _contar(
            session_factory, TermsAcceptanceModel, TermsAcceptanceModel.user_id == usuario.id
        )
        == 1
    )
    # La sesión de la primera sigue sirviendo y la contraseña es la suya.
    yo = await client.get(f"{API}/auth/me", headers=APP_MARK)
    assert yo.json()["email"] == "carrera@staffya.com"


async def test_la_base_queda_usable_despues_del_choque(
    client: AsyncClient, monkeypatch
):
    async def nadie_existe(self, email: str) -> bool:
        return False

    monkeypatch.setattr(SqlAlchemyUserRepository, "exists_by_email", nadie_existe)
    assert (await register_user(client, email="choque@staffya.com")).status_code == 201
    assert (await register_user(client, email="choque@staffya.com")).status_code == 409
    assert (await register_user(client, email="despues@staffya.com")).status_code == 201


async def test_solo_el_choque_por_email_se_traduce_a_409():
    def error(detalle: str) -> IntegrityError:
        return IntegrityError("INSERT …", {}, Exception(detalle))

    assert _is_email_taken(error("UNIQUE constraint failed: users.email"))
    assert _is_email_taken(
        error('duplicate key value violates unique constraint "ix_users_email"')
    )
    assert not _is_email_taken(error("NOT NULL constraint failed: users.full_name"))
    assert not _is_email_taken(
        error('duplicate key value violates unique constraint "users_pkey"')
    )


# --- Cuentas que no entran con contraseña ---------------------------------


async def test_el_alta_con_google_no_calcula_ningun_hash(
    client: AsyncClient, session_factory: Fabrica, bcrypt_contado, con_google
):
    con_google("con-google@gmail.com")
    alta = await client.post(
        f"{API}/auth/google",
        json={
            "id_token": "tok",
            "role": "worker",
            "accepted_terms": True,
            "birth_date": "1995-05-20",
        },
    )
    assert alta.status_code == 200, alta.text
    assert bcrypt_contado.pasadas == 0
    usuario = await _usuario(session_factory, "con-google@gmail.com")
    assert usuario.hashed_password == NO_PASSWORD_HASH

    # Y volver a entrar con Google tampoco.
    otra_vez = await client.post(f"{API}/auth/google", json={"id_token": "tok"})
    assert otra_vez.status_code == 200
    assert bcrypt_contado.pasadas == 0


async def test_la_cuenta_invitada_no_calcula_ningun_hash(
    client: AsyncClient, session_factory: Fabrica, bcrypt_contado
):
    invitada = await client.post(
        f"{API}/auth/guest", json={"pin": TEST_GUEST_PIN, "role": "worker"}
    )
    assert invitada.status_code == 200, invitada.text
    assert bcrypt_contado.pasadas == 0
    async with session_factory() as session:
        hashes = (await session.execute(select(UserModel.hashed_password))).scalars().all()
    assert hashes == [NO_PASSWORD_HASH]


async def test_ingresar_con_contrasena_a_una_cuenta_sin_contrasena_cuesta_lo_mismo_y_no_entra(
    client: AsyncClient, bcrypt_contado, con_google
):
    """La marca nunca llega a bcrypt: se compara contra el hash de relleno,
    igual que con un email que no existe. Así la respuesta no delata qué
    cuentas entran sólo con Google."""
    con_google("solo-google@gmail.com")
    await client.post(
        f"{API}/auth/google",
        json={
            "id_token": "tok",
            "role": "worker",
            "accepted_terms": True,
            "birth_date": "1995-05-20",
        },
    )
    respuestas = []
    for email in ("solo-google@gmail.com", "no-existe@gmail.com"):
        for password in (DEFAULT_PASSWORD, NO_PASSWORD_HASH, ""):
            respuestas.append(
                await client.post(
                    f"{API}/auth/login", json={"email": email, "password": password}
                )
            )
    con_clave = [r for r in respuestas if r.status_code != 422]
    assert con_clave and all(r.status_code == 401 for r in con_clave)
    assert len({r.content for r in con_clave}) == 1
    assert len(bcrypt_contado.verificaciones) == len(con_clave)
    assert all(hashed != NO_PASSWORD_HASH for _, hashed in bcrypt_contado.verificaciones)
    assert all(hashed.startswith("$2b$10$") for _, hashed in bcrypt_contado.verificaciones)


async def test_la_marca_no_es_un_hash_de_bcrypt_ni_una_contrasena_valida():
    assert not NO_PASSWORD_HASH.startswith("$2")
    # Si por error llegara a bcrypt, no valida nada (y no rompe).
    assert security.verify_password(NO_PASSWORD_HASH, NO_PASSWORD_HASH) is False
    assert security.verify_password("", NO_PASSWORD_HASH) is False


async def test_una_cuenta_sin_contrasena_puede_ponerse_una_con_el_mail_de_recuperacion(
    client: AsyncClient, session_factory: Fabrica, correo: FakeEmailSender, con_google
):
    con_google("pone-clave@gmail.com")
    await client.post(
        f"{API}/auth/google",
        json={
            "id_token": "tok",
            "role": "worker",
            "accepted_terms": True,
            "birth_date": "1995-05-20",
        },
    )
    token = await _pedir_token_de_reset(client, correo, "pone-clave@gmail.com")
    response = await client.post(
        f"{API}/auth/reset-password", json={"token": token, "new_password": CLAVE_NUEVA}
    )
    assert response.status_code == 204
    usuario = await _usuario(session_factory, "pone-clave@gmail.com")
    assert usuario.hashed_password.startswith("$2b$10$")
    ingreso = await client.post(
        f"{API}/auth/login",
        json={"email": "pone-clave@gmail.com", "password": CLAVE_NUEVA},
    )
    assert ingreso.status_code == 200


async def test_una_cuenta_de_google_anterior_conserva_el_hash_que_tenia(
    client: AsyncClient, session_factory: Fabrica, con_google
):
    """Las cuentas creadas con Google antes de este cambio tienen un hash de
    bcrypt de una contraseña al azar: no se migran ni se tocan."""
    con_google("de-antes@gmail.com")
    await client.post(
        f"{API}/auth/google",
        json={
            "id_token": "tok",
            "role": "worker",
            "accepted_terms": True,
            "birth_date": "1995-05-20",
        },
    )
    hash_de_antes = security.hash_password("una-clave-al-azar-de-antes")
    async with session_factory() as session:
        usuario = (await session.execute(select(UserModel))).scalar_one()
        usuario.hashed_password = hash_de_antes
        await session.commit()

    otra_vez = await client.post(f"{API}/auth/google", json={"id_token": "tok"})
    assert otra_vez.status_code == 200
    assert (await _usuario(session_factory, "de-antes@gmail.com")).hashed_password == (
        hash_de_antes
    )


# --- Reclamo de una cuenta sin confirmar ----------------------------------


async def test_el_reclamo_deja_la_cuenta_sin_contrasena_verificada_y_sin_sesiones(
    client: AsyncClient, session_factory: Fabrica, bcrypt_contado, con_google
):
    await register_user(client, email="victima@gmail.com", password=CLAVE_DEL_OTRO)
    refresh_del_otro = client.cookies.get("staffya_refresh")
    usuario = await _usuario(session_factory, "victima@gmail.com")
    assert usuario.hashed_password.startswith("$2b$10$")
    pasadas = bcrypt_contado.pasadas

    con_google("victima@gmail.com")
    duena = new_client()
    async with duena:
        reclamo = await duena.post(f"{API}/auth/google", json={"id_token": "tok"})
    assert reclamo.status_code == 200, reclamo.text
    # El reclamo no calcula ningún hash.
    assert bcrypt_contado.pasadas == pasadas

    usuario = await _usuario(session_factory, "victima@gmail.com")
    assert usuario.hashed_password == NO_PASSWORD_HASH
    assert usuario.is_verified is True
    # La única sesión viva es la de la dueña.
    vivas = await _contar(
        session_factory,
        RefreshSessionModel,
        RefreshSessionModel.user_id == usuario.id,
        RefreshSessionModel.revoked_at.is_(None),
    )
    assert vivas == 1
    # La sesión que abrió el otro con su alta no se renueva más...
    client.cookies.set("staffya_refresh", refresh_del_otro)
    assert (await client.post(f"{API}/auth/refresh", headers=APP_MARK)).status_code == 401
    # ...y su contraseña no entra.
    ingreso = await client.post(
        f"{API}/auth/login",
        json={"email": "victima@gmail.com", "password": CLAVE_DEL_OTRO},
    )
    assert ingreso.status_code == 401


async def test_si_el_reclamo_falla_a_mitad_de_camino_no_cambia_nada(
    client: AsyncClient, session_factory: Fabrica, monkeypatch, con_google
):
    """Contraseña, verificación y cierre de sesiones se confirman juntos: no
    puede quedar la cuenta verificada con las sesiones del otro abiertas, ni
    sin contraseña pero sin verificar."""
    await register_user(client, email="a-medias@gmail.com", password=CLAVE_DEL_OTRO)
    antes = await _usuario(session_factory, "a-medias@gmail.com")

    def falla(*args, **kwargs):
        raise RuntimeError("se cayó la base a mitad del reclamo")

    monkeypatch.setattr(identity_repositories, "_revoke_all_statements", falla)
    con_google("a-medias@gmail.com")
    duena = new_client()
    async with duena:
        with pytest.raises(RuntimeError):
            await duena.post(f"{API}/auth/google", json={"id_token": "tok"})
    monkeypatch.undo()

    despues = await _usuario(session_factory, "a-medias@gmail.com")
    assert despues.hashed_password == antes.hashed_password
    assert despues.is_verified is False
    vivas = await _contar(
        session_factory,
        RefreshSessionModel,
        RefreshSessionModel.user_id == antes.id,
        RefreshSessionModel.revoked_at.is_(None),
    )
    assert vivas == 1


# --- Contraseña nueva: token, contraseña y sesiones, todo o nada -----------


async def _repositorio_y_usuario(session: AsyncSession, email: str):
    repositorio = SqlAlchemyUserRepository(session)
    usuario = await repositorio.get_by_email(email)
    assert usuario is not None
    return repositorio, usuario


async def _token_de(session_factory: Fabrica) -> PasswordResetTokenModel:
    async with session_factory() as session:
        return (await session.execute(select(PasswordResetTokenModel))).scalar_one()


async def test_un_token_de_recuperacion_cambia_la_contrasena_una_sola_vez(
    client: AsyncClient, session_factory: Fabrica, correo: FakeEmailSender
):
    """Dos pedidos con el mismo token que ya lo leyeron como válido: el
    primero en escribir gana y el segundo no cambia nada."""
    await register_user(client, email="dos-veces@staffya.com")
    await _pedir_token_de_reset(client, correo, "dos-veces@staffya.com")
    token = await _token_de(session_factory)
    ahora = datetime.now(timezone.utc)

    async with session_factory() as una, session_factory() as otra:
        repo_1, usuario_1 = await _repositorio_y_usuario(una, "dos-veces@staffya.com")
        repo_2, usuario_2 = await _repositorio_y_usuario(otra, "dos-veces@staffya.com")
        await release_connection(una)
        await release_connection(otra)
        usuario_1.hashed_password = "hash-del-primero"
        usuario_2.hashed_password = "hash-del-segundo"
        assert await repo_1.change_credentials(
            usuario_1, now=ahora, consuming_reset_token=token.id
        )
        assert not await repo_2.change_credentials(
            usuario_2, now=ahora, consuming_reset_token=token.id
        )

    usuario = await _usuario(session_factory, "dos-veces@staffya.com")
    assert usuario.hashed_password == "hash-del-primero"


async def test_un_token_que_vence_mientras_se_calcula_el_hash_ya_no_sirve(
    client: AsyncClient, session_factory: Fabrica, correo: FakeEmailSender
):
    await register_user(client, email="vence@staffya.com")
    await _pedir_token_de_reset(client, correo, "vence@staffya.com")
    token = await _token_de(session_factory)
    hash_anterior = (await _usuario(session_factory, "vence@staffya.com")).hashed_password

    async with session_factory() as session:
        repositorio, usuario = await _repositorio_y_usuario(session, "vence@staffya.com")
        usuario.hashed_password = "hash-que-no-tiene-que-quedar"
        despues_de_vencer = token.expires_at.replace(tzinfo=timezone.utc) + timedelta(seconds=1)
        assert not await repositorio.change_credentials(
            usuario, now=despues_de_vencer, consuming_reset_token=token.id
        )

    assert (await _usuario(session_factory, "vence@staffya.com")).hashed_password == (
        hash_anterior
    )
    assert (await _token_de(session_factory)).used_at is None


async def test_un_token_de_otra_cuenta_no_cambia_la_contrasena(
    client: AsyncClient, session_factory: Fabrica, correo: FakeEmailSender
):
    await register_user(client, email="duena-del-token@staffya.com")
    await register_user(client, email="otra-cuenta@staffya.com")
    await _pedir_token_de_reset(client, correo, "duena-del-token@staffya.com")
    token = await _token_de(session_factory)

    async with session_factory() as session:
        repositorio, usuario = await _repositorio_y_usuario(session, "otra-cuenta@staffya.com")
        usuario.hashed_password = "hash-que-no-tiene-que-quedar"
        assert not await repositorio.change_credentials(
            usuario, now=datetime.now(timezone.utc), consuming_reset_token=token.id
        )
    assert (await _token_de(session_factory)).used_at is None
    assert (
        await _usuario(session_factory, "otra-cuenta@staffya.com")
    ).hashed_password.startswith("$2b$10$")


async def test_si_la_contrasena_nueva_falla_a_mitad_de_camino_no_cambia_nada(
    client: AsyncClient, session_factory: Fabrica, correo: FakeEmailSender, monkeypatch
):
    """Si falla el cierre de sesiones, el token no queda gastado y la
    contraseña sigue siendo la anterior: se puede volver a intentar."""
    await register_user(client, email="reintenta@staffya.com")
    token = await _pedir_token_de_reset(client, correo, "reintenta@staffya.com")

    def falla(*args, **kwargs):
        raise RuntimeError("se cayó la base a mitad del cambio")

    monkeypatch.setattr(identity_repositories, "_revoke_all_statements", falla)
    with pytest.raises(RuntimeError):
        await client.post(
            f"{API}/auth/reset-password",
            json={"token": token, "new_password": CLAVE_NUEVA},
        )
    monkeypatch.undo()

    assert (await _token_de(session_factory)).used_at is None
    con_la_anterior = await client.post(
        f"{API}/auth/login",
        json={"email": "reintenta@staffya.com", "password": DEFAULT_PASSWORD},
    )
    assert con_la_anterior.status_code == 200
    # El mismo token sirve en el reintento.
    reintento = await client.post(
        f"{API}/auth/reset-password", json={"token": token, "new_password": CLAVE_NUEVA}
    )
    assert reintento.status_code == 204
    con_la_nueva = await client.post(
        f"{API}/auth/login",
        json={"email": "reintenta@staffya.com", "password": CLAVE_NUEVA},
    )
    assert con_la_nueva.status_code == 200


async def test_quien_pierde_la_carrera_por_el_token_recibe_el_enlace_invalido(
    client: AsyncClient, session_factory: Fabrica, correo: FakeEmailSender, monkeypatch
):
    """Si otro pedido gastó el token mientras éste calculaba su hash, la
    respuesta es la del enlace inválido, no un «listo» sin contraseña nueva."""
    await register_user(client, email="pierde@staffya.com")
    token = await _pedir_token_de_reset(client, correo, "pierde@staffya.com")
    escribir = SqlAlchemyUserRepository.change_credentials

    async def otro_llego_antes(self, user, *, now, consuming_reset_token=None):
        # El otro pedido gasta el token justo antes de que éste escriba.
        async with session_factory() as session:
            fila = (await session.execute(select(PasswordResetTokenModel))).scalar_one()
            fila.used_at = now
            await session.commit()
        return await escribir(self, user, now=now, consuming_reset_token=consuming_reset_token)

    monkeypatch.setattr(SqlAlchemyUserRepository, "change_credentials", otro_llego_antes)
    response = await client.post(
        f"{API}/auth/reset-password", json={"token": token, "new_password": CLAVE_NUEVA}
    )
    assert response.status_code == 400, response.text
    con_la_anterior = await client.post(
        f"{API}/auth/login",
        json={"email": "pierde@staffya.com", "password": DEFAULT_PASSWORD},
    )
    assert con_la_anterior.status_code == 200


async def test_la_contrasena_nueva_cierra_las_sesiones_y_gasta_los_otros_tokens(
    client: AsyncClient, session_factory: Fabrica, correo: FakeEmailSender
):
    await register_user(client, email="cierra-todo@staffya.com")
    refresh_anterior = client.cookies.get("staffya_refresh")
    token = await _pedir_token_de_reset(client, correo, "cierra-todo@staffya.com")
    # Un segundo token sin usar de la misma cuenta, más viejo.
    async with session_factory() as session:
        primero = (await session.execute(select(PasswordResetTokenModel))).scalar_one()
        session.add(
            PasswordResetTokenModel(
                user_id=primero.user_id,
                token_hash="otro-token-sin-usar",
                expires_at=primero.expires_at,
            )
        )
        await session.commit()

    response = await client.post(
        f"{API}/auth/reset-password", json={"token": token, "new_password": CLAVE_NUEVA}
    )
    assert response.status_code == 204
    assert (
        await _contar(
            session_factory, PasswordResetTokenModel, PasswordResetTokenModel.used_at.is_(None)
        )
        == 0
    )
    client.cookies.set("staffya_refresh", refresh_anterior)
    assert (await client.post(f"{API}/auth/refresh", headers=APP_MARK)).status_code == 401
    con_la_anterior = await client.post(
        f"{API}/auth/login",
        json={"email": "cierra-todo@staffya.com", "password": DEFAULT_PASSWORD},
    )
    assert con_la_anterior.status_code == 401


# --- E. /health/db ---------------------------------------------------------


@pytest.fixture
def salud_de_la_base(monkeypatch, session_factory: Fabrica):
    """`/health/db` contra la base de la prueba, sin resultado guardado y sin
    el reloj interno (acá no corre; otra prueba del mismo proceso pudo prenderlo)."""
    monkeypatch.setattr(main_module, "_health_db_last", None)
    monkeypatch.setattr(scheduler_signal, "_latido_vale_hasta", None)
    monkeypatch.setattr(main_module.database, "engine", session_factory.kw["bind"])


async def test_health_db_dice_ok_cuando_la_base_contesta(
    client: AsyncClient, session_factory: Fabrica, salud_de_la_base
):
    with count_queries(session_factory) as consultas:
        response = await client.get("/health/db")
    assert response.status_code == 200
    assert response.json() == {"status": "ok", "database": "ok"}
    assert consultas["n"] == 1
    assert (await client.head("/health/db")).status_code == 200


async def test_health_db_dice_503_cuando_la_base_no_contesta(
    client: AsyncClient, salud_de_la_base, monkeypatch
):
    class _Caida:
        def connect(self):
            raise ConnectionRefusedError("la base no está")

    monkeypatch.setattr(main_module.database, "engine", _Caida())
    response = await client.get("/health/db")
    assert response.status_code == 503
    assert response.json() == {"status": "unavailable", "database": "unavailable"}
    # No cuenta nada de la base ni del error.
    assert "refused" not in response.text.lower()


async def test_health_db_no_espera_a_la_base_mas_que_el_tope(
    client: AsyncClient, salud_de_la_base, monkeypatch
):
    class _Colgada:
        async def __aenter__(self):
            await asyncio.sleep(30)

        async def __aexit__(self, *args):
            return False

    class _Lenta:
        def connect(self):
            return _Colgada()

    monkeypatch.setattr(main_module.database, "engine", _Lenta())
    monkeypatch.setattr(main_module.settings, "health_db_timeout_seconds", 0.05)
    response = await asyncio.wait_for(client.get("/health/db"), timeout=5)
    assert response.status_code == 503


async def test_health_db_reusa_el_resultado_y_no_consulta_en_cada_pedido(
    client: AsyncClient, session_factory: Fabrica, salud_de_la_base, monkeypatch
):
    """Es pública: una tanda de pedidos hace una sola consulta a la base."""
    with count_queries(session_factory) as consultas:
        for _ in range(5):
            assert (await client.get("/health/db")).status_code == 200
    assert consultas["n"] == 1

    # Pasado el plazo, vuelve a consultar.
    momento, resultado = main_module._health_db_last
    monkeypatch.setattr(
        main_module,
        "_health_db_last",
        (momento - main_module.HEALTH_DB_REUSE_SECONDS - 1, resultado),
    )
    with count_queries(session_factory) as consultas:
        assert (await client.get("/health/db")).status_code == 200
    assert consultas["n"] == 1


async def test_health_sigue_sin_tocar_la_base(
    client: AsyncClient, session_factory: Fabrica, salud_de_la_base, monkeypatch
):
    class _Caida:
        def connect(self):
            raise AssertionError("/health no tiene que tocar la base")

    monkeypatch.setattr(main_module.database, "engine", _Caida())
    with count_queries(session_factory) as consultas:
        response = await client.get("/health")
    assert response.status_code == 200
    assert response.json()["status"] == "ok"
    assert consultas["n"] == 0
