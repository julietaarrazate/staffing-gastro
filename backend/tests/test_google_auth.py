"""Tests de integración de Google Sign-In (`POST /auth/google`).

No llaman a Google real: se sobreescribe la dependencia `get_google_verifier`
con un `_FakeGoogleVerifier` (mismo patrón que `NullEmailSender` para tests
de notificación), así los tests son deterministas y no dependen de red.
"""

import pytest
from httpx import AsyncClient

from app.main import app
from app.modules.identity.api.dependencies import get_google_verifier
from app.modules.identity.domain.exceptions import (
    GoogleAuthNotConfiguredError,
    GoogleTokenInvalidError,
)
from app.modules.identity.domain.google_verifier import GoogleIdentity, GoogleTokenVerifier
from app.modules.notification.api.dependencies import get_email_sender
from app.modules.notification.infrastructure.fake_email_sender import FakeEmailSender
from tests.conftest import access_token_of, APP_MARK, register_user

pytestmark = pytest.mark.asyncio


class _FakeGoogleVerifier(GoogleTokenVerifier):
    def __init__(
        self, identity: GoogleIdentity | None = None, error: Exception | None = None
    ) -> None:
        self._identity = identity
        self._error = error

    async def verify(self, id_token: str) -> GoogleIdentity:
        if self._error is not None:
            raise self._error
        assert self._identity is not None
        return self._identity


def _override_verifier(verifier: GoogleTokenVerifier) -> None:
    app.dependency_overrides[get_google_verifier] = lambda: verifier


@pytest.fixture(autouse=True)
def _clear_google_override():
    yield
    app.dependency_overrides.pop(get_google_verifier, None)


async def test_google_login_new_user_requires_role(client: AsyncClient):
    """Email nuevo, sin rol elegido todavía: pide rol, no crea la cuenta."""
    _override_verifier(
        _FakeGoogleVerifier(
            GoogleIdentity(email="nuevo@gmail.com", email_verified=True, full_name="Nuevo Usuario")
        )
    )
    response = await client.post("/api/v1/auth/google", json={"id_token": "tok"})
    assert response.status_code == 200
    body = response.json()
    assert body["requires_role"] is True
    assert body["email"] == "nuevo@gmail.com"
    assert body["full_name"] == "Nuevo Usuario"

    # No se creó cuenta: un intento de registro normal con ese email debe
    # poder hacerse sin chocar con un 409.
    register_response = await register_user(
        client, email="nuevo@gmail.com", full_name="Nuevo Usuario"
    )
    assert register_response.status_code == 201


async def test_google_login_new_user_with_role_creates_account(client: AsyncClient):
    """Email nuevo + rol elegido: da de alta la cuenta y devuelve tokens."""
    _override_verifier(
        _FakeGoogleVerifier(
            GoogleIdentity(email="nuevo2@gmail.com", email_verified=True, full_name="Nuevo Dos")
        )
    )
    response = await client.post(
        "/api/v1/auth/google", json={"id_token": "tok", "role": "worker", "accepted_terms": True, "birth_date": "1995-05-20"}
    )
    assert response.status_code == 200
    tokens = response.json()
    # El token va sólo en la cookie (ADR-0035), el cuerpo no lo trae.
    assert "access_token" not in tokens and "refresh_token" not in tokens
    assert access_token_of(response)
    assert response.cookies.get("staffya_refresh")

    me = await client.get(
        "/api/v1/auth/me", headers={"Authorization": f"Bearer {access_token_of(response)}"}
    )
    assert me.status_code == 200
    body = me.json()
    assert body["email"] == "nuevo2@gmail.com"
    assert body["full_name"] == "Nuevo Dos"
    assert body["role"] == "worker"
    # Google ya verificó el email: la cuenta nace verificada.
    assert body["is_verified"] is True


async def test_google_login_existing_user_logs_in(client: AsyncClient):
    """Email con cuenta previa (registrada por contraseña): sesión normal,
    sin duplicar la cuenta ni requerir rol."""
    await register_user(client, email="mozo@staffya.com", full_name="Juan Mozo", role="worker")

    _override_verifier(
        _FakeGoogleVerifier(
            GoogleIdentity(email="mozo@staffya.com", email_verified=True, full_name="Juan Mozo")
        )
    )
    # Se manda `role` para probar que se ignora cuando el email ya existe.
    response = await client.post(
        "/api/v1/auth/google", json={"id_token": "tok", "role": "employer", "accepted_terms": True, "birth_date": "1995-05-20"}
    )
    assert response.status_code == 200
    tokens = response.json()
    assert "access_token" not in tokens
    assert access_token_of(response)

    me = await client.get(
        "/api/v1/auth/me", headers={"Authorization": f"Bearer {access_token_of(response)}"}
    )
    assert me.status_code == 200
    body = me.json()
    assert body["email"] == "mozo@staffya.com"
    # El rol sigue siendo el del registro original: /auth/google nunca lo cambia.
    assert body["role"] == "worker"


async def test_google_takes_over_an_account_nobody_verified(client: AsyncClient):
    """Alguien se registra con un email ajeno (sin confirmarlo) antes que la
    dueña. Cuando ella entra con Google —que sí prueba que el email es suyo—
    la cuenta queda de ella: verificada, la contraseña del otro deja de
    servir y sus sesiones se cierran."""
    await register_user(client, email="victima@gmail.com", password="clave-del-otro-123")
    attacker = await client.post(
        "/api/v1/auth/login", json={"email": "victima@gmail.com", "password": "clave-del-otro-123"}
    )
    assert attacker.status_code == 200
    attacker_refresh = client.cookies.get("staffya_refresh")

    _override_verifier(
        _FakeGoogleVerifier(
            GoogleIdentity(email="victima@gmail.com", email_verified=True, full_name="Dueña")
        )
    )
    owner = await client.post("/api/v1/auth/google", json={"id_token": "tok"})
    assert owner.status_code == 200
    me = await client.get(
        "/api/v1/auth/me", headers={"Authorization": f"Bearer {access_token_of(owner)}"}
    )
    assert me.json()["is_verified"] is True

    # La contraseña que puso el otro ya no entra...
    again = await client.post(
        "/api/v1/auth/login", json={"email": "victima@gmail.com", "password": "clave-del-otro-123"}
    )
    assert again.status_code == 401
    # ...y su sesión abierta tampoco se puede renovar.
    client.cookies.set("staffya_refresh", attacker_refresh)
    refreshed = await client.post("/api/v1/auth/refresh", headers=APP_MARK)
    assert refreshed.status_code == 401


async def test_google_on_a_verified_account_keeps_its_password(client: AsyncClient, session_factory):
    """Una cuenta que ya confirmó su email no pierde la contraseña por entrar
    también con Google."""
    from sqlalchemy import update

    from app.modules.identity.infrastructure.models import UserModel

    await register_user(client, email="confirmada@gmail.com", password="mi-clave-123")
    async with session_factory() as session:
        await session.execute(
            update(UserModel).where(UserModel.email == "confirmada@gmail.com").values(is_verified=True)
        )
        await session.commit()

    _override_verifier(
        _FakeGoogleVerifier(
            GoogleIdentity(email="confirmada@gmail.com", email_verified=True, full_name="Ella")
        )
    )
    assert (await client.post("/api/v1/auth/google", json={"id_token": "tok"})).status_code == 200
    login = await client.post(
        "/api/v1/auth/login", json={"email": "confirmada@gmail.com", "password": "mi-clave-123"}
    )
    assert login.status_code == 200


async def test_google_login_invalid_token(client: AsyncClient):
    _override_verifier(_FakeGoogleVerifier(error=GoogleTokenInvalidError()))
    response = await client.post("/api/v1/auth/google", json={"id_token": "invalido"})
    assert response.status_code == 401


async def test_google_login_email_not_verified(client: AsyncClient):
    _override_verifier(
        _FakeGoogleVerifier(
            GoogleIdentity(email="sinverificar@gmail.com", email_verified=False, full_name="X")
        )
    )
    response = await client.post("/api/v1/auth/google", json={"id_token": "tok"})
    assert response.status_code == 401


async def test_google_login_not_configured(client: AsyncClient):
    """Sin GOOGLE_CLIENT_ID configurado (flag por ausencia): 503, no 500."""
    _override_verifier(_FakeGoogleVerifier(error=GoogleAuthNotConfiguredError()))
    response = await client.post("/api/v1/auth/google", json={"id_token": "tok"})
    assert response.status_code == 503


async def test_google_account_has_no_usable_local_password(client: AsyncClient):
    """La cuenta creada vía Google no tiene contraseña local utilizable:
    intentar entrar por `/auth/login` para ese email falla con 401 limpio,
    nunca con un error de servidor (ver `_google_local_password`)."""
    _override_verifier(
        _FakeGoogleVerifier(
            GoogleIdentity(
                email="sologoogle@gmail.com", email_verified=True, full_name="Solo Google"
            )
        )
    )
    created = await client.post(
        "/api/v1/auth/google", json={"id_token": "tok", "role": "worker", "accepted_terms": True, "birth_date": "1995-05-20"}
    )
    assert created.status_code == 200

    login_response = await client.post(
        "/api/v1/auth/login",
        json={"email": "sologoogle@gmail.com", "password": "cualquier-cosa-123"},
    )
    assert login_response.status_code == 401


async def test_la_cuenta_nueva_con_google_recibe_la_bienvenida(client: AsyncClient):
    """La bienvenida salía sólo al confirmar el email. Las cuentas de Google
    nacen confirmadas, así que no la recibían nunca."""
    fake = FakeEmailSender()
    app.dependency_overrides[get_email_sender] = lambda: fake
    try:
        _override_verifier(
            _FakeGoogleVerifier(
                GoogleIdentity(email="bienve@gmail.com", email_verified=True, full_name="Bien Venida")
            )
        )
        await client.post("/api/v1/auth/google", json={"id_token": "tok", "role": "worker", "accepted_terms": True, "birth_date": "1995-05-20"})
        assert [e.to for e in fake.sent] == ["bienve@gmail.com"]
        assert fake.sent[0].subject == "Ya estás en Oído: 3 cosas para que te lleguen turnos"

        # Volver a entrar no la repite.
        await client.post("/api/v1/auth/google", json={"id_token": "tok"})
        assert len(fake.sent) == 1
    finally:
        app.dependency_overrides.pop(get_email_sender, None)


async def _registrar_sin_confirmar(client: AsyncClient, email: str) -> None:
    await register_user(client, email=email, password="clave-del-otro-123")


async def test_reclamar_una_cuenta_sin_confirmar_avisa_por_mail(client: AsyncClient):
    """U039: Google reclama la cuenta sin confirmar y se le avisa, una vez, al
    mail de la cuenta."""
    await _registrar_sin_confirmar(client, "reclamada@gmail.com")
    fake = FakeEmailSender()
    app.dependency_overrides[get_email_sender] = lambda: fake
    try:
        _override_verifier(
            _FakeGoogleVerifier(
                GoogleIdentity(email="reclamada@gmail.com", email_verified=True, full_name="Dueña")
            )
        )
        response = await client.post("/api/v1/auth/google", json={"id_token": "tok"})
        assert response.status_code == 200
        assert [e.to for e in fake.sent] == ["reclamada@gmail.com"]
        assert fake.sent[0].subject == "Se entró a tu cuenta de Oído con Google"
        assert "/recuperar" in fake.sent[0].html
        assert "hola@oido.com.ar" in fake.sent[0].html

        # Ya verificada: entrar de nuevo con Google no repite el aviso.
        await client.post("/api/v1/auth/google", json={"id_token": "tok"})
        assert len(fake.sent) == 1
    finally:
        app.dependency_overrides.pop(get_email_sender, None)


async def test_si_falla_el_aviso_de_reclamo_el_ingreso_sigue(client: AsyncClient):
    await _registrar_sin_confirmar(client, "falla@gmail.com")
    fake = FakeEmailSender(raise_on_send=True)
    app.dependency_overrides[get_email_sender] = lambda: fake
    try:
        _override_verifier(
            _FakeGoogleVerifier(
                GoogleIdentity(email="falla@gmail.com", email_verified=True, full_name="Dueña")
            )
        )
        response = await client.post("/api/v1/auth/google", json={"id_token": "tok"})
        assert response.status_code == 200
        assert access_token_of(response)
    finally:
        app.dependency_overrides.pop(get_email_sender, None)


async def test_google_en_una_cuenta_ya_verificada_no_manda_el_aviso(
    client: AsyncClient, session_factory
):
    from sqlalchemy import update

    from app.modules.identity.infrastructure.models import UserModel

    await _registrar_sin_confirmar(client, "yaverif@gmail.com")
    async with session_factory() as session:
        await session.execute(
            update(UserModel).where(UserModel.email == "yaverif@gmail.com").values(is_verified=True)
        )
        await session.commit()
    fake = FakeEmailSender()
    app.dependency_overrides[get_email_sender] = lambda: fake
    try:
        _override_verifier(
            _FakeGoogleVerifier(
                GoogleIdentity(email="yaverif@gmail.com", email_verified=True, full_name="Ella")
            )
        )
        assert (await client.post("/api/v1/auth/google", json={"id_token": "tok"})).status_code == 200
        assert fake.sent == []
    finally:
        app.dependency_overrides.pop(get_email_sender, None)
