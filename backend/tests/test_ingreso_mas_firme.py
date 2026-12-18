"""Ingreso y recuperación más firmes (revisión previa a la beta, 2026-12-16).

- El tope de intentos por cuenta frena también la contraseña correcta, y
  «Olvidé mi contraseña» destraba al dueño.
- Los mails de recuperar y de reenviar la verificación salen después de
  responder: el tiempo de respuesta no dice si la cuenta existe.
- El dominio de las cuentas compartidas (`oido.beta`) no se registra.
- Dos altas a la vez con Google o dos primeras entradas de invitado no dan
  un error interno.
- Los códigos errados al gestionar los dos pasos tienen tope por cuenta.
- El token de Google se valida acá, con las claves públicas de Google.
"""

import asyncio
import time

import jwt
import pytest
from cryptography.hazmat.primitives.asymmetric import rsa
from httpx import AsyncClient
from jwt.exceptions import PyJWKClientConnectionError
from sqlalchemy import func, select

from app.core.config import settings
from app.core.rate_limit import reset_all_rate_limiters
from app.main import app
from app.modules.identity.api import routes as identity_routes
from app.modules.identity.api.dependencies import get_google_verifier
from app.modules.identity.application import services as identity_services
from app.modules.identity.domain.exceptions import GoogleTokenInvalidError
from app.modules.identity.domain.google_verifier import GoogleIdentity, GoogleTokenVerifier
from app.modules.identity.infrastructure.google_token_verifier import GoogleLocalVerifier
from app.modules.identity.infrastructure.models import UserModel
from app.modules.notification.api.dependencies import get_email_sender
from app.modules.notification.domain.email_sender import EmailPriority, EmailSender
from app.modules.notification.infrastructure.fake_email_sender import FakeEmailSender
from app.modules.notification.infrastructure.push_tasks import drain_pending_pushes
from tests.conftest import (
    DEFAULT_PASSWORD,
    access_token_of,
    current_totp,
    enroll_admin,
    register_user,
)
from tests.test_capacidad_del_alta import _extract_token

API = "/api/v1"
pytestmark = pytest.mark.asyncio


@pytest.fixture
def con_limites(monkeypatch):
    """Prende los limitadores (apagados en el resto de la suite) y deja el de
    IP holgado, para ejercitar sólo el tope por cuenta."""
    for limiter in (
        identity_routes._login_rate_limit,
        identity_routes._two_factor_manage_rate_limit,
        identity_routes._forgot_password_rate_limit,
    ):
        monkeypatch.setattr(limiter, "max_attempts", 10_000)
    settings.rate_limit_enabled = True
    reset_all_rate_limiters()
    yield
    settings.rate_limit_enabled = False
    reset_all_rate_limiters()


@pytest.fixture
def correo():
    fake = FakeEmailSender()
    app.dependency_overrides[get_email_sender] = lambda: fake
    yield fake
    app.dependency_overrides.pop(get_email_sender, None)


# --- El tope por cuenta y su salida ------------------------------------------


async def test_olvide_mi_contrasena_destraba_la_cuenta(client: AsyncClient, con_limites, correo):
    await register_user(client, email="trabada@test.com")
    wrong = {"email": "trabada@test.com", "password": "incorrecta"}
    for _ in range(20):
        assert (await client.post(f"{API}/auth/login", json=wrong)).status_code == 401
    right = {"email": "trabada@test.com", "password": DEFAULT_PASSWORD}
    assert (await client.post(f"{API}/auth/login", json=right)).status_code == 429

    pedido = await client.post(f"{API}/auth/forgot-password", json={"email": "trabada@test.com"})
    assert pedido.status_code == 202
    await drain_pending_pushes(timeout=5)
    token = _extract_token(correo.sent[-1].html)
    nueva = "OtraClave-2026"
    hecho = await client.post(
        f"{API}/auth/reset-password", json={"token": token, "new_password": nueva}
    )
    assert hecho.status_code == 204

    entra = await client.post(
        f"{API}/auth/login", json={"email": "trabada@test.com", "password": nueva}
    )
    assert entra.status_code == 200
    assert access_token_of(entra)


async def test_el_tope_es_por_cuenta_y_no_distingue_mayusculas(client: AsyncClient, con_limites):
    await register_user(client, email="caso@test.com")
    await register_user(client, email="otra@test.com")
    for i in range(20):
        email = "caso@test.com" if i % 2 else "CASO@Test.com"
        await client.post(f"{API}/auth/login", json={"email": email, "password": "mal"})
    trabada = await client.post(
        f"{API}/auth/login", json={"email": "caso@test.com", "password": DEFAULT_PASSWORD}
    )
    assert trabada.status_code == 429
    # La otra cuenta no se entera.
    libre = await client.post(
        f"{API}/auth/login", json={"email": "otra@test.com", "password": DEFAULT_PASSWORD}
    )
    assert libre.status_code == 200


# --- Los mails salen después de responder --------------------------------------


class _Lento(EmailSender):
    """Un proveedor que tarda: si la ruta lo esperara, la respuesta tardaría."""

    def __init__(self) -> None:
        self.sent: list[str] = []

    async def send(self, to, subject, html, *, priority=EmailPriority.RESTO) -> None:
        await asyncio.sleep(1.5)
        self.sent.append(to)


@pytest.mark.parametrize("ruta", ["forgot-password", "resend-verification"])
async def test_la_respuesta_no_espera_al_mail(client: AsyncClient, ruta: str, monkeypatch):
    from datetime import timedelta

    await register_user(client, email="existe@test.com")
    # El alta acaba de mandar la verificación: sin esto, el reenvío se calla
    # por su ventana de 5 minutos y no habría mail que esperar.
    monkeypatch.setattr(identity_services, "EMAIL_VERIFICATION_RESEND_WINDOW", timedelta(0))
    lento = _Lento()
    app.dependency_overrides[get_email_sender] = lambda: lento
    try:
        inicio = time.perf_counter()
        existe = await client.post(f"{API}/auth/{ruta}", json={"email": "existe@test.com"})
        con_cuenta = time.perf_counter() - inicio
        inicio = time.perf_counter()
        no_existe = await client.post(f"{API}/auth/{ruta}", json={"email": "nadie@test.com"})
        sin_cuenta = time.perf_counter() - inicio
        assert existe.status_code == no_existe.status_code == 202
        assert existe.json() == no_existe.json()
        # Con la cuenta existente no se esperan los 0,6 s del envío.
        assert con_cuenta < 1.0, (con_cuenta, sin_cuenta)
        assert lento.sent == []
        await drain_pending_pushes(timeout=5)
        # …pero el mail sale igual.
        assert lento.sent == ["existe@test.com"]
    finally:
        app.dependency_overrides.pop(get_email_sender, None)


# --- El dominio de las cuentas compartidas ------------------------------------


class _Google(GoogleTokenVerifier):
    def __init__(self, email: str) -> None:
        self._identity = GoogleIdentity(email=email, email_verified=True, full_name="Alguien")

    async def verify(self, id_token: str) -> GoogleIdentity:
        return self._identity


@pytest.fixture
def con_google():
    def _usar(email: str) -> None:
        app.dependency_overrides[get_google_verifier] = lambda: _Google(email)

    yield _usar
    app.dependency_overrides.pop(get_google_verifier, None)


def _alta_google(role: str = "worker") -> dict:
    return {
        "id_token": "x",
        "role": role,
        "accepted_terms": True,
        "birth_date": "1995-05-05",
    }


@pytest.mark.parametrize(
    "email", ["prueba.comercio@oido.beta", "Invitado.Trabajador@OIDO.BETA", "cualquiera@oido.beta"]
)
async def test_el_dominio_reservado_no_se_registra_con_email(
    client: AsyncClient, session_factory, email: str
):
    response = await client.post(
        f"{API}/auth/register",
        json={
            "email": email,
            "password": DEFAULT_PASSWORD,
            "full_name": "Viva La Pepa",
            "role": "employer",
            "accepted_terms": True,
            "birth_date": "1990-01-01",
        },
    )
    assert response.status_code in (409, 422), response.text
    async with session_factory() as session:
        assert await session.scalar(select(func.count()).select_from(UserModel)) == 0


async def test_el_dominio_reservado_no_se_registra_con_google(
    client: AsyncClient, session_factory, con_google
):
    con_google("prueba.comercio@oido.beta")
    response = await client.post(f"{API}/auth/google", json=_alta_google("employer"))
    assert response.status_code == 401
    async with session_factory() as session:
        assert await session.scalar(select(func.count()).select_from(UserModel)) == 0


def test_que_es_un_email_reservado():
    assert identity_services.is_reserved_email(" Prueba.Comercio@Oido.Beta ")
    assert not identity_services.is_reserved_email("ana@oido.beta.com")
    assert not identity_services.is_reserved_email("oido.beta@gmail.com")
    for email in identity_services.SHARED_ACCOUNT_EMAILS:
        assert identity_services.is_reserved_email(email)


# --- Dos altas a la vez --------------------------------------------------------


async def test_dos_altas_con_google_a_la_vez_entran_las_dos(
    client: AsyncClient, session_factory, con_google, monkeypatch
):
    """La segunda pasa el «¿existe?» antes de que la primera guarde y choca
    al insertar. Se simula haciendo que la primera lectura no vea la cuenta."""
    con_google("doble@test.com")
    primera = await client.post(f"{API}/auth/google", json=_alta_google())
    assert primera.status_code == 200, primera.text

    from app.modules.identity.infrastructure.repositories import SqlAlchemyUserRepository

    real = SqlAlchemyUserRepository.get_by_email
    llamadas = {"n": 0}

    async def ciega_la_primera_vez(self, email):
        llamadas["n"] += 1
        return None if llamadas["n"] == 1 else await real(self, email)

    monkeypatch.setattr(SqlAlchemyUserRepository, "get_by_email", ciega_la_primera_vez)
    segunda = await client.post(f"{API}/auth/google", json=_alta_google())
    assert segunda.status_code == 200, segunda.text
    assert access_token_of(segunda)
    async with session_factory() as session:
        total = await session.scalar(
            select(func.count()).select_from(UserModel).where(UserModel.email == "doble@test.com")
        )
    assert total == 1


async def test_google_que_choca_con_un_alta_por_email_sin_confirmar_la_reclama(
    client: AsyncClient, con_google, monkeypatch
):
    """Si quien ganó la carrera fue un alta con contraseña y email sin
    confirmar, Google no entra a una cuenta que otra persona controla: la
    reclama, y esa contraseña deja de servir."""
    await register_user(client, email="disputada@test.com")
    con_google("disputada@test.com")

    from app.modules.identity.infrastructure.repositories import SqlAlchemyUserRepository

    real = SqlAlchemyUserRepository.get_by_email
    llamadas = {"n": 0}

    async def ciega_la_primera_vez(self, email):
        llamadas["n"] += 1
        return None if llamadas["n"] == 1 else await real(self, email)

    monkeypatch.setattr(SqlAlchemyUserRepository, "get_by_email", ciega_la_primera_vez)
    con_google_resp = await client.post(f"{API}/auth/google", json=_alta_google())
    assert con_google_resp.status_code == 200, con_google_resp.text
    monkeypatch.setattr(SqlAlchemyUserRepository, "get_by_email", real)

    vieja = await client.post(
        f"{API}/auth/login", json={"email": "disputada@test.com", "password": DEFAULT_PASSWORD}
    )
    assert vieja.status_code == 401, vieja.text


async def test_dos_primeras_entradas_de_invitado_a_la_vez(
    client: AsyncClient, session_factory, monkeypatch
):
    monkeypatch.setattr(settings, "guest_access_pin", "246810")
    cuerpo = {"pin": "246810", "role": "worker"}
    primera = await client.post(f"{API}/auth/guest", json=cuerpo)
    if primera.status_code == 404:
        pytest.skip("el acceso de invitados está apagado en esta configuración")
    assert primera.status_code == 200, primera.text

    from app.modules.identity.infrastructure.repositories import SqlAlchemyUserRepository

    real = SqlAlchemyUserRepository.get_by_email
    llamadas = {"n": 0}

    async def ciega_la_primera_vez(self, email):
        llamadas["n"] += 1
        return None if llamadas["n"] == 1 else await real(self, email)

    monkeypatch.setattr(SqlAlchemyUserRepository, "get_by_email", ciega_la_primera_vez)
    segunda = await client.post(f"{API}/auth/guest", json=cuerpo)
    assert segunda.status_code == 200, segunda.text


# --- Dos pasos: tope de códigos errados por cuenta ------------------------------


async def test_los_codigos_errados_al_regenerar_tienen_tope_por_cuenta(
    client: AsyncClient, session_factory, con_limites
):
    admin = await enroll_admin(client, session_factory, "tope2fa@oido.com.ar")
    headers = admin["headers"]
    url = f"{API}/auth/2fa/recovery-codes"
    for _ in range(10):
        assert (await client.post(url, json={"code": "000000"}, headers=headers)).status_code == 400
    # Con el tope pasado, ni el código bueno: quien robó la sesión no sigue probando.
    bueno = await client.post(
        url, json={"code": current_totp(admin["secret"], 1)}, headers=headers
    )
    assert bueno.status_code == 429
    cambio = await client.post(
        f"{API}/auth/2fa/setup", json={"code": current_totp(admin["secret"], 1)}, headers=headers
    )
    assert cambio.status_code == 429


async def test_el_tope_de_dos_pasos_no_cuenta_los_aciertos(
    client: AsyncClient, session_factory, con_limites
):
    admin = await enroll_admin(client, session_factory, "aciertos2fa@oido.com.ar")
    url = f"{API}/auth/2fa/recovery-codes"
    ok = await client.post(
        url, json={"code": current_totp(admin["secret"], 1)}, headers=admin["headers"]
    )
    assert ok.status_code == 200
    assert not identity_routes._two_factor_manage_per_account._hits


# --- Google: el token se valida acá ---------------------------------------------

CLIENT_ID = "app-de-oido.apps.googleusercontent.com"


class _Claves:
    """Hace de las claves públicas de Google."""

    def __init__(self, private_key, *, caido: bool = False) -> None:
        self._public = private_key.public_key()
        self._caido = caido
        self.pedidos = 0

    def get_signing_key_from_jwt(self, token: str):
        self.pedidos += 1
        if self._caido:
            raise PyJWKClientConnectionError("sin red")
        jwt.get_unverified_header(token)  # malformado -> DecodeError, como el real

        class _Key:
            key = self._public

        return _Key()


class _Respaldo(GoogleTokenVerifier):
    def __init__(self) -> None:
        self.llamadas = 0

    async def verify(self, id_token: str) -> GoogleIdentity:
        self.llamadas += 1
        return GoogleIdentity(email="respaldo@test.com", email_verified=True, full_name="R")


@pytest.fixture(scope="module")
def clave_de_google():
    return rsa.generate_private_key(public_exponent=65537, key_size=2048)


@pytest.fixture
def google_configurado(monkeypatch):
    monkeypatch.setattr(settings, "google_client_id", CLIENT_ID)


def _token(clave, **cambios) -> str:
    ahora = int(time.time())
    claims = {
        "iss": "https://accounts.google.com",
        "aud": CLIENT_ID,
        "sub": "1234567890",
        "email": "Ana@Gmail.com",
        "email_verified": True,
        "name": "Ana Paz",
        "iat": ahora,
        "exp": ahora + 3600,
    }
    claims.update(cambios)
    return jwt.encode(
        {k: v for k, v in claims.items() if v is not None},
        clave,
        algorithm="RS256",
        headers={"kid": "k1"},
    )


async def test_google_un_token_bueno_pasa_sin_llamar_a_tokeninfo(
    clave_de_google, google_configurado
):
    respaldo = _Respaldo()
    verifier = GoogleLocalVerifier(
        settings, jwks=_Claves(clave_de_google), fallback=respaldo
    )
    identidad = await verifier.verify(_token(clave_de_google))
    assert identidad == GoogleIdentity(
        email="ana@gmail.com", email_verified=True, full_name="Ana Paz"
    )
    assert respaldo.llamadas == 0


@pytest.mark.parametrize(
    "cambios",
    [
        {"aud": "otra-app.apps.googleusercontent.com"},
        {"iss": "https://accounts.evil.com"},
        {"exp": int(time.time()) - 3600},
        {"email": None},
        {"exp": None},
    ],
    ids=["otra_app", "otro_emisor", "vencido", "sin_email", "sin_vencimiento"],
)
async def test_google_rechaza_tokens_que_no_son_para_esta_app(
    clave_de_google, google_configurado, cambios
):
    verifier = GoogleLocalVerifier(
        settings, jwks=_Claves(clave_de_google), fallback=_Respaldo()
    )
    with pytest.raises(GoogleTokenInvalidError):
        await verifier.verify(_token(clave_de_google, **cambios))


async def test_google_rechaza_una_firma_ajena_y_un_token_sin_firma(
    clave_de_google, google_configurado
):
    respaldo = _Respaldo()
    verifier = GoogleLocalVerifier(
        settings, jwks=_Claves(clave_de_google), fallback=respaldo
    )
    ajena = rsa.generate_private_key(public_exponent=65537, key_size=2048)
    with pytest.raises(GoogleTokenInvalidError):
        await verifier.verify(_token(ajena))
    sin_firma = jwt.encode(
        {"iss": "https://accounts.google.com", "aud": CLIENT_ID, "email": "a@b.com"},
        key="",
        algorithm="none",
    )
    with pytest.raises(GoogleTokenInvalidError):
        await verifier.verify(sin_firma)
    # Y algo que ni siquiera es un token.
    with pytest.raises(GoogleTokenInvalidError):
        await verifier.verify("no.es.un-token")
    assert respaldo.llamadas == 0


async def test_google_email_sin_verificar_se_informa(clave_de_google, google_configurado):
    verifier = GoogleLocalVerifier(
        settings, jwks=_Claves(clave_de_google), fallback=_Respaldo()
    )
    identidad = await verifier.verify(_token(clave_de_google, email_verified=False))
    assert identidad.email_verified is False


async def test_google_sin_las_claves_usa_el_respaldo(clave_de_google, google_configurado):
    respaldo = _Respaldo()
    verifier = GoogleLocalVerifier(
        settings, jwks=_Claves(clave_de_google, caido=True), fallback=respaldo
    )
    identidad = await verifier.verify(_token(clave_de_google))
    assert identidad.email == "respaldo@test.com"
    assert respaldo.llamadas == 1
