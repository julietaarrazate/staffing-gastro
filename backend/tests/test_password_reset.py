"""Tests de integración de la recuperación de contraseña (forgot/reset)."""

import re
from datetime import datetime, timedelta, timezone

import pytest
from httpx import AsyncClient
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession, async_sessionmaker

from app.core import turnstile
from app.core.config import settings
from app.main import app
from app.modules.identity.application import services as identity_services
from app.modules.identity.infrastructure.models import PasswordResetTokenModel
from app.modules.notification.api.dependencies import get_email_sender
from app.modules.notification.infrastructure.fake_email_sender import FakeEmailSender
from tests.conftest import APP_MARK, login, register_user

pytestmark = pytest.mark.asyncio

_TOKEN_RE = re.compile(r"token=([A-Za-z0-9_\-]+)")


def _extract_token(html: str) -> str:
    match = _TOKEN_RE.search(html)
    assert match is not None, f"no se encontró el token en el email: {html!r}"
    return match.group(1)


@pytest.fixture
def fake_email_sender():
    """Reemplaza el EmailSender real por un doble que captura los envíos,
    igual que `FakeBillingGateway` en tests/test_subscription.py."""
    fake = FakeEmailSender()
    app.dependency_overrides[get_email_sender] = lambda: fake
    yield fake
    app.dependency_overrides.pop(get_email_sender, None)


async def _set_token_field(
    session_factory: async_sessionmaker[AsyncSession], **values
) -> None:
    """Pisa un campo del (único) token de reset presente en la DB de test,
    para simular vencimiento/antigüedad sin esperar tiempo real."""
    async with session_factory() as session:
        result = await session.execute(select(PasswordResetTokenModel))
        model = result.scalars().first()
        assert model is not None
        for key, value in values.items():
            setattr(model, key, value)
        await session.commit()


async def test_forgot_password_nonexistent_email_returns_202_and_sends_nothing(
    client: AsyncClient, fake_email_sender: FakeEmailSender
):
    """Anti-enumeración: un email que no existe responde igual (202) y no
    dispara ningún envío real."""
    response = await client.post(
        "/api/v1/auth/forgot-password", json={"email": "no-existe@staffya.com"}
    )
    assert response.status_code == 202
    assert fake_email_sender.sent == []


async def test_forgot_password_existing_email_sends_link_and_reset_flow_works(
    client: AsyncClient, fake_email_sender: FakeEmailSender
):
    await register_user(client, email="recupera@staffya.com", password="viejaClave123")

    response = await client.post(
        "/api/v1/auth/forgot-password", json={"email": "recupera@staffya.com"}
    )
    assert response.status_code == 202
    # Mismo body genérico que el caso de email inexistente (no-disclosure).
    assert response.json()["message"]

    # 2 envíos: el email de verificación del registro (best-effort, ver
    # IdentityService.register) + el de recuperación de contraseña.
    assert len(fake_email_sender.sent) == 2
    sent = fake_email_sender.sent[-1]
    assert sent.to == "recupera@staffya.com"
    token = _extract_token(sent.html)

    reset_response = await client.post(
        "/api/v1/auth/reset-password",
        json={"token": token, "new_password": "nuevaClave456"},
    )
    assert reset_response.status_code == 204

    # La contraseña vieja ya no sirve...
    old_login = await client.post(
        "/api/v1/auth/login",
        json={"email": "recupera@staffya.com", "password": "viejaClave123"},
    )
    assert old_login.status_code == 401

    # ...y la nueva sí.
    new_tokens = await login(client, "recupera@staffya.com", "nuevaClave456")
    assert new_tokens["access_token"]


async def test_reset_password_expired_token_returns_400(
    client: AsyncClient,
    fake_email_sender: FakeEmailSender,
    session_factory: async_sessionmaker[AsyncSession],
):
    await register_user(client, email="vencido@staffya.com")
    await client.post(
        "/api/v1/auth/forgot-password", json={"email": "vencido@staffya.com"}
    )
    # [-1]: el token de recuperación es el último enviado (antes va el de
    # verificación de email del registro).
    token = _extract_token(fake_email_sender.sent[-1].html)

    await _set_token_field(
        session_factory, expires_at=datetime.now(timezone.utc) - timedelta(minutes=1)
    )

    response = await client.post(
        "/api/v1/auth/reset-password",
        json={"token": token, "new_password": "otraClave789"},
    )
    assert response.status_code == 400
    assert response.json()["detail"] == "Enlace inválido o vencido"


async def test_reset_password_used_token_cannot_be_reused(
    client: AsyncClient, fake_email_sender: FakeEmailSender
):
    await register_user(client, email="usado@staffya.com")
    await client.post("/api/v1/auth/forgot-password", json={"email": "usado@staffya.com"})
    token = _extract_token(fake_email_sender.sent[-1].html)

    first = await client.post(
        "/api/v1/auth/reset-password",
        json={"token": token, "new_password": "primeraClave1"},
    )
    assert first.status_code == 204

    second = await client.post(
        "/api/v1/auth/reset-password",
        json={"token": token, "new_password": "segundaClave2"},
    )
    assert second.status_code == 400


async def test_reset_password_invalid_token_returns_400(client: AsyncClient):
    response = await client.post(
        "/api/v1/auth/reset-password",
        json={"token": "un-token-inventado-que-no-existe", "new_password": "algoValido1"},
    )
    assert response.status_code == 400
    assert response.json()["detail"] == "Enlace inválido o vencido"


async def test_forgot_password_resend_is_silently_rate_limited(
    client: AsyncClient, fake_email_sender: FakeEmailSender
):
    """Un segundo pedido dentro de la ventana de 5 minutos no genera ni manda
    otro email (silencioso: sigue respondiendo 202 igual)."""
    await register_user(client, email="reenvio@staffya.com")

    first = await client.post(
        "/api/v1/auth/forgot-password", json={"email": "reenvio@staffya.com"}
    )
    assert first.status_code == 202
    second = await client.post(
        "/api/v1/auth/forgot-password", json={"email": "reenvio@staffya.com"}
    )
    assert second.status_code == 202

    # 1 del registro (verificación de email) + 1 del primer forgot-password;
    # el segundo pedido, dentro de la ventana, no suma ninguno.
    assert len(fake_email_sender.sent) == 2


async def test_reset_password_invalidates_previous_unused_token(
    client: AsyncClient,
    fake_email_sender: FakeEmailSender,
    session_factory: async_sessionmaker[AsyncSession],
):
    """Al completar un reset, un link anterior sin usar deja de servir."""
    await register_user(client, email="doslinks@staffya.com")

    await client.post(
        "/api/v1/auth/forgot-password", json={"email": "doslinks@staffya.com"}
    )
    old_token = _extract_token(fake_email_sender.sent[-1].html)

    # Simula que pasaron >5 min para poder pedir un segundo link (si no, el
    # rate-limit de reenvío ni siquiera generaría uno nuevo).
    await _set_token_field(
        session_factory, created_at=datetime.now(timezone.utc) - timedelta(minutes=10)
    )

    await client.post(
        "/api/v1/auth/forgot-password", json={"email": "doslinks@staffya.com"}
    )
    # 1 verificación (registro) + 2 de recuperación (viejo + nuevo).
    assert len(fake_email_sender.sent) == 3
    new_token = _extract_token(fake_email_sender.sent[-1].html)

    reset_with_new = await client.post(
        "/api/v1/auth/reset-password",
        json={"token": new_token, "new_password": "claveFinal123"},
    )
    assert reset_with_new.status_code == 204

    # El link viejo (nunca usado) ya no sirve: quedó invalidado por el reset.
    reset_with_old = await client.post(
        "/api/v1/auth/reset-password",
        json={"token": old_token, "new_password": "otraClave000"},
    )
    assert reset_with_old.status_code == 400


async def test_reset_password_revokes_active_refresh_sessions(
    client: AsyncClient, fake_email_sender: FakeEmailSender
):
    """Al restablecer la contraseña se revocan las sesiones activas (OWASP):
    un refresh token emitido antes del reset deja de servir."""
    await register_user(client, email="revoca@staffya.com")
    await login(client, "revoca@staffya.com")

    await client.post(
        "/api/v1/auth/forgot-password", json={"email": "revoca@staffya.com"}
    )
    token = _extract_token(fake_email_sender.sent[-1].html)

    reset = await client.post(
        "/api/v1/auth/reset-password",
        json={"token": token, "new_password": "claveNueva123"},
    )
    assert reset.status_code == 204

    # La sesión previa al reset quedó revocada: el refresh viejo no renueva
    # (la cookie del cliente sigue siendo la de antes del reset — ese
    # endpoint no la toca).
    refreshed = await client.post("/api/v1/auth/refresh", headers=APP_MARK)
    assert refreshed.status_code == 401


async def test_reset_rechaza_clave_de_un_solo_caracter_repetido(client: AsyncClient):
    response = await client.post(
        "/api/v1/auth/reset-password",
        json={"token": "token-de-prueba", "new_password": "aaaaaaaa"},
    )
    assert response.status_code == 422
    assert "un solo carácter repetido" in response.text


# --- Que nadie agote el cupo de mails (auditoría antes de la beta) ----------


async def _envejecer_tokens(
    session_factory: async_sessionmaker[AsyncSession], cuanto: timedelta
) -> None:
    """Corre para atrás la fecha de todos los pedidos de recuperación."""
    async with session_factory() as session:
        for model in (await session.execute(select(PasswordResetTokenModel))).scalars():
            model.created_at = model.created_at - cuanto
        await session.commit()


async def test_forgot_password_tiene_un_tope_por_dia_por_cuenta(
    client: AsyncClient,
    fake_email_sender: FakeEmailSender,
    session_factory: async_sessionmaker[AsyncSession],
):
    """Sin tope salía un mail urgente cada 5 minutos por cuenta, todo el día:
    unas pocas cuentas alcanzaban para gastar el cupo diario y dejar a todo
    el mundo sin mails. Ahora son 5 por cuenta cada 24 horas."""
    await register_user(client, email="tope@staffya.com")
    pedir = lambda: client.post(  # noqa: E731
        "/api/v1/auth/forgot-password", json={"email": "tope@staffya.com"}
    )
    for _ in range(identity_services.PASSWORD_RESET_MAX_PER_DAY):
        assert (await pedir()).status_code == 202
        # Fuera de la ventana de reenvío de 5 minutos, dentro del mismo día.
        await _envejecer_tokens(session_factory, timedelta(minutes=10))
    enviados = len(fake_email_sender.sent)
    assert enviados == 1 + identity_services.PASSWORD_RESET_MAX_PER_DAY

    # El siguiente responde igual (no revela nada) y no manda nada.
    assert (await pedir()).status_code == 202
    assert len(fake_email_sender.sent) == enviados

    # Al otro día vuelve a poder.
    await _envejecer_tokens(session_factory, timedelta(hours=24))
    assert (await pedir()).status_code == 202
    assert len(fake_email_sender.sent) == enviados + 1


async def test_forgot_password_no_le_manda_mail_a_una_cuenta_de_la_casa(
    client: AsyncClient,
    fake_email_sender: FakeEmailSender,
    session_factory: async_sessionmaker[AsyncSession],
    monkeypatch,
):
    """Las cuentas invitadas y de prueba (`@oido.beta`) no son de nadie y su
    dirección no existe: cada pedido gastaba un mail del cupo en un rebote."""
    with monkeypatch.context() as m:
        m.setattr(identity_services, "is_reserved_email", lambda email: False)
        await register_user(client, email="prueba.comercio@oido.beta")
    enviados = len(fake_email_sender.sent)

    response = await client.post(
        "/api/v1/auth/forgot-password", json={"email": "Prueba.Comercio@OIDO.beta"}
    )

    assert response.status_code == 202
    assert len(fake_email_sender.sent) == enviados
    async with session_factory() as session:
        assert (await session.execute(select(PasswordResetTokenModel))).scalars().first() is None


async def test_forgot_password_pide_el_control_de_robot(
    client: AsyncClient, fake_email_sender: FakeEmailSender, monkeypatch
):
    """Ingreso y registro ya lo pedían; recuperar la contraseña, que también
    manda un mail, no."""
    await register_user(client, email="robot@staffya.com")
    enviados = len(fake_email_sender.sent)
    monkeypatch.setattr(settings, "turnstile_secret_key", "clave-turnstile")
    turnstile.reset()

    async def falso_siteverify(token: str, ip: str) -> bool:
        return token == "token-bueno"

    monkeypatch.setattr(turnstile, "_siteverify", falso_siteverify)
    try:
        sin_token = await client.post(
            "/api/v1/auth/forgot-password", json={"email": "robot@staffya.com"}
        )
        assert sin_token.status_code == 400
        assert "robot" in sin_token.json()["detail"]
        assert len(fake_email_sender.sent) == enviados

        con_token = await client.post(
            "/api/v1/auth/forgot-password",
            json={"email": "robot@staffya.com"},
            headers={"X-Turnstile-Token": "token-bueno"},
        )
        assert con_token.status_code == 202
        assert len(fake_email_sender.sent) == enviados + 1
    finally:
        turnstile.reset()


async def test_reset_password_deja_el_mail_confirmado_y_da_la_bienvenida_una_vez(
    client: AsyncClient, fake_email_sender: FakeEmailSender
):
    """Quien restablece la contraseña usó un enlace que llegó a su casilla: el
    mail es suyo. Antes seguía figurando sin confirmar."""
    await register_user(client, email="confirma@staffya.com", password="viejaClave123")
    antes = await login(client, "confirma@staffya.com", "viejaClave123")
    assert antes["user"]["is_verified"] is False

    async def restablecer(nueva: str) -> None:
        await client.post(
            "/api/v1/auth/forgot-password", json={"email": "confirma@staffya.com"}
        )
        token = _extract_token(fake_email_sender.sent[-1].html)
        resp = await client.post(
            "/api/v1/auth/reset-password", json={"token": token, "new_password": nueva}
        )
        assert resp.status_code == 204, resp.text

    await restablecer("nuevaClave456")

    despues = await login(client, "confirma@staffya.com", "nuevaClave456")
    assert despues["user"]["is_verified"] is True
    # La bienvenida de quien trabaja (la cuenta de `register_user`).
    es_bienvenida = lambda m: m.subject.startswith("Ya estás en Oído")  # noqa: E731
    assert len([m for m in fake_email_sender.sent if es_bienvenida(m)]) == 1

    # Una segunda vez no repite la bienvenida.
    await restablecer("otraClave789")
    assert len([m for m in fake_email_sender.sent if es_bienvenida(m)]) == 1
