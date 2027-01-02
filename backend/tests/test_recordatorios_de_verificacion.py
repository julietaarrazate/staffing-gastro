"""Recordatorios de verificación (ADR-0065): al comercio sin constancia, dos
automáticos dentro de la pasada diaria de mails; a quien trabaja sin identidad
verificada, el botón «Recordarle» de su ficha.
"""

from datetime import UTC, datetime, timedelta
from uuid import UUID, uuid4

import pytest
from httpx import AsyncClient
from sqlalchemy import select, update

from app.core.config import Settings, settings
from app.core.tz import ARG_TZ
from app.main import app
from app.modules.admin.infrastructure.models import AdminActionModel
from app.modules.company.infrastructure.models import CompanyProfileModel
from app.modules.identity.application.services import SHARED_ACCOUNT_EMAILS
from app.modules.identity.infrastructure import confirmation_followup_job as followup_job
from app.modules.identity.infrastructure.models import UserModel
from app.modules.notification.api.dependencies import get_email_sender
from app.modules.notification.domain.email_sender import EmailPriority
from app.modules.notification.infrastructure.fake_email_sender import FakeEmailSender
from app.modules.notification.infrastructure.models import (
    EmailDailyUsageModel,
    NotificationModel,
)
from app.modules.verification.infrastructure.business_reminder_job import (
    run_daily_follow_ups,
)
from app.modules.verification.infrastructure.models import IdentityClaimModel
from tests.conftest import auth_headers, confirm_email, make_admin, verificar_comercio
from tests.test_tope_diario_de_mails import _sender, resend  # noqa: F401

pytestmark = pytest.mark.asyncio

API = "/api/v1"
ASUNTO = "Subí tu constancia para verificar tu negocio"
# Hoy a las 10 de Argentina: la pasada ya puede correr.
HOY = datetime.now(ARG_TZ).replace(hour=10, minute=0, second=0, microsecond=0)


@pytest.fixture(autouse=True)
def _mails_prendidos(monkeypatch):
    """Casi todo se prueba con los mails prendidos; nacen apagados (ver abajo)."""
    monkeypatch.setattr(settings, "verification_reminder_emails_enabled", True, raising=False)


@pytest.fixture
def mails():
    fake = FakeEmailSender()
    app.dependency_overrides[get_email_sender] = lambda: fake
    yield fake
    app.dependency_overrides.pop(get_email_sender, None)


@pytest.fixture(autouse=True)
def _sin_pasada_hecha():
    followup_job.reset_done_day()
    yield
    followup_job.reset_done_day()


async def _cambiar(session_factory, de: str, /, **valores) -> None:
    async with session_factory() as session:
        await session.execute(update(UserModel).where(UserModel.email == de).values(**valores))
        await session.commit()


async def _usuario(session_factory, email: str) -> UserModel:
    async with session_factory() as session:
        return (
            await session.execute(select(UserModel).where(UserModel.email == email))
        ).scalar_one()


async def _avisos(session_factory, email: str) -> list[NotificationModel]:
    user = await _usuario(session_factory, email)
    async with session_factory() as session:
        result = await session.execute(
            select(NotificationModel).where(
                NotificationModel.user_id == user.id,
                NotificationModel.type == "verification_reminder",
            )
        )
        return list(result.scalars().all())


async def _comercio(
    client: AsyncClient,
    session_factory,
    email: str,
    *,
    hace_dias: int = 3,
    confirmado: bool = True,
    perfil: bool = True,
) -> dict:
    headers = await auth_headers(client, "employer", email)
    if perfil:
        resp = await client.post(
            f"{API}/companies/me/profile", headers=headers, json={"name": "Bar"}
        )
        assert resp.status_code == 201, resp.text
        async with session_factory() as session:
            await session.execute(
                update(CompanyProfileModel)
                .where(CompanyProfileModel.id == UUID(resp.json()["id"]))
                .values(created_at=HOY.astimezone(UTC) - timedelta(days=hace_dias))
            )
            await session.commit()
    if confirmado:
        await confirm_email(session_factory, email)
    return headers


async def _pasada(session_factory, sender, dias: int = 0) -> None:
    followup_job.reset_done_day()
    await run_daily_follow_ups(
        email_sender=sender, sessions=session_factory, now=HOY + timedelta(days=dias)
    )


def _constancias(sender: FakeEmailSender) -> list[str]:
    return [mail.to for mail in sender.sent if mail.subject == ASUNTO]


# --- El comercio ---


async def test_a_los_3_dias_sale_el_aviso_y_el_mail_y_no_antes(
    client, session_factory, mails
):
    await _comercio(client, session_factory, "nuevo@cons.example.org", hace_dias=2)
    await _pasada(session_factory, mails)
    assert _constancias(mails) == []
    assert await _avisos(session_factory, "nuevo@cons.example.org") == []

    await _pasada(session_factory, mails, 1)
    assert _constancias(mails) == ["nuevo@cons.example.org"]
    [aviso] = await _avisos(session_factory, "nuevo@cons.example.org")
    assert aviso.link == "/profile#verificacion"
    assert "constancia" in aviso.title.lower()
    assert (await _usuario(session_factory, "nuevo@cons.example.org")).verification_reminders == 1


async def test_el_segundo_a_los_7_con_4_de_separacion_y_nunca_un_tercero(
    client, session_factory, mails
):
    email = "dos@cons.example.org"
    await _comercio(client, session_factory, email, hace_dias=3)
    await _pasada(session_factory, mails)  # primero, el día 3
    await _pasada(session_factory, mails, 3)  # día 6: todavía no
    assert len(_constancias(mails)) == 1
    await _pasada(session_factory, mails, 4)  # día 7
    assert len(_constancias(mails)) == 2
    for dias in (8, 15, 60):
        await _pasada(session_factory, mails, dias)
    assert len(_constancias(mails)) == 2
    assert len(await _avisos(session_factory, email)) == 2


async def test_una_cuenta_vieja_recibe_el_primero_y_el_segundo_no_antes_de_4_dias(
    client, session_factory, mails
):
    await _comercio(client, session_factory, "vieja@cons.example.org", hace_dias=90)
    await _pasada(session_factory, mails)
    await _pasada(session_factory, mails, 3)
    assert len(_constancias(mails)) == 1
    await _pasada(session_factory, mails, 4)
    assert len(_constancias(mails)) == 2


async def test_a_quien_no_le_toca(client, session_factory, mails):
    await _comercio(client, session_factory, "verificado@cons.example.org", hace_dias=10)
    await verificar_comercio(session_factory, "verificado@cons.example.org")
    en_revision = await _comercio(
        client, session_factory, "revision@cons.example.org", hace_dias=10
    )
    resp = await client.post(
        f"{API}/identity/me/business",
        headers=en_revision,
        json={"constancia": {"public_id": uuid4().hex, "format": "pdf"}},
    )
    assert resp.status_code == 200, resp.text
    await _comercio(client, session_factory, "suspendido@cons.example.org", hace_dias=10)
    await _cambiar(session_factory, "suspendido@cons.example.org", status="suspended")
    await _comercio(client, session_factory, "sin_perfil@cons.example.org", perfil=False)
    await auth_headers(client, "worker", "persona@cons.example.org")

    await _pasada(session_factory, mails, 10)
    assert _constancias(mails) == []
    async with session_factory() as session:
        result = await session.execute(
            select(NotificationModel).where(NotificationModel.type == "verification_reminder")
        )
        assert result.scalars().all() == []


async def test_sin_el_mail_confirmado_sale_solo_el_aviso(client, session_factory, mails):
    email = "sinconfirmar@cons.example.org"
    await _comercio(client, session_factory, email, confirmado=False)
    await _pasada(session_factory, mails)
    assert _constancias(mails) == []
    assert len(await _avisos(session_factory, email)) == 1


async def test_sin_proveedor_de_mails_queda_el_aviso_igual(
    client, session_factory, mails, monkeypatch
):
    email = "sinproveedor@cons.example.org"
    await _comercio(client, session_factory, email)
    monkeypatch.setattr(settings, "resend_api_key", None)
    await run_daily_follow_ups(sessions=session_factory, now=HOY)
    assert len(await _avisos(session_factory, email)) == 1


async def test_sin_cupo_sale_solo_el_aviso_y_no_se_pasa_del_tope(
    client, session_factory, resend  # noqa: F811
):
    emails = [f"cupo{i}@cons.example.org" for i in range(3)]
    for email in emails:
        await _comercio(client, session_factory, email, hace_dias=5)
    sender = _sender(session_factory, email_daily_limit_recordatorio=1)
    async with session_factory() as session:
        await session.execute(EmailDailyUsageModel.__table__.delete())
        await session.commit()
    resend.recibidos.clear()

    await _pasada(session_factory, sender)
    assert len(resend.a_personas()) == 1
    for email in emails:
        assert len(await _avisos(session_factory, email)) == 1
        # Cuenta como hecho: no se reintenta.
        assert (await _usuario(session_factory, email)).verification_reminders == 1
    await _pasada(session_factory, sender, 1)
    assert len(resend.a_personas()) == 1


async def test_comparte_el_maximo_de_la_pasada_con_las_confirmaciones(
    client, session_factory, mails, monkeypatch
):
    monkeypatch.setattr(settings, "email_confirmation_followups_per_run", 2)
    for i in range(3):
        await _comercio(client, session_factory, f"max{i}@cons.example.org", hace_dias=5 - i)
    await _pasada(session_factory, mails)
    # Los dos perfiles más viejos; el tercero va mañana.
    assert _constancias(mails) == ["max0@cons.example.org", "max1@cons.example.org"]
    assert await _avisos(session_factory, "max2@cons.example.org") == []
    await _pasada(session_factory, mails, 1)
    assert _constancias(mails)[-1] == "max2@cons.example.org"

    # Una confirmación que nunca salió va antes y le resta lugar.
    monkeypatch.setattr(settings, "email_confirmation_followups_per_run", 1)
    await _comercio(client, session_factory, "ultimo@cons.example.org", hace_dias=5)
    await auth_headers(client, "worker", "pendiente@cons.example.org")
    await _cambiar(
        session_factory,
        "pendiente@cons.example.org",
        confirmation_sent_at=None,
        is_verified=False,
    )
    await _pasada(session_factory, mails, 2)
    assert "ultimo@cons.example.org" not in _constancias(mails)
    assert await _avisos(session_factory, "ultimo@cons.example.org") == []


# --- La persona: el botón de la ficha ---


async def _persona(client, session_factory, email: str, *, confirmado: bool = True):
    headers = await auth_headers(client, "worker", email)
    if confirmado:
        await confirm_email(session_factory, email)
    return headers, str((await _usuario(session_factory, email)).id)


def _url(user_id: str) -> str:
    return f"{API}/identity/claims/document/{user_id}/remind"


async def test_recordarle_manda_aviso_y_mail_y_no_antes_de_3_dias(
    client, session_factory, mails
):
    _, user_id = await _persona(client, session_factory, "dni@rec.example.org")
    admin = await make_admin(client, session_factory, "admin@rec.example.org")

    resp = await client.post(_url(user_id), headers=admin)
    assert resp.status_code == 202, resp.text
    assert (resp.json()["sent"], resp.json()["email"]) == (True, "enviado")
    assert mails.sent[-1].to == "dni@rec.example.org"
    assert len(await _avisos(session_factory, "dni@rec.example.org")) == 1

    ficha = (await client.get(f"{API}/admin/users/{user_id}", headers=admin)).json()
    enviado = datetime.fromisoformat(ficha["identity_reminded_at"])
    proximo = datetime.fromisoformat(ficha["identity_remind_after"])
    assert proximo - enviado == timedelta(days=3)

    antes = len(mails.sent)
    otra_vez = await client.post(_url(user_id), headers=admin)
    assert otra_vez.status_code == 409, otra_vez.text
    detalle = otra_vez.json()["detail"]
    assert detalle["code"] == "recordatorio_reciente"
    assert detalle["message"].startswith("Le recordaste el ")
    assert detalle["last_sent_at"]
    assert len(mails.sent) == antes
    assert len(await _avisos(session_factory, "dni@rec.example.org")) == 1

    await _cambiar(
        session_factory,
        "dni@rec.example.org",
        verification_reminded_at=datetime.now(UTC) - timedelta(days=3, minutes=1),
    )
    assert (await client.post(_url(user_id), headers=admin)).status_code == 202


async def test_recordarle_sin_mail_confirmado_deja_solo_el_aviso(
    client, session_factory, mails
):
    _, user_id = await _persona(
        client, session_factory, "sinmail@rec.example.org", confirmado=False
    )
    admin = await make_admin(client, session_factory, "admin2@rec.example.org")
    antes = len(mails.sent)
    resp = await client.post(_url(user_id), headers=admin)
    assert (resp.json()["sent"], resp.json()["email"]) == (False, "sin_confirmar")
    assert len(mails.sent) == antes
    assert len(await _avisos(session_factory, "sinmail@rec.example.org")) == 1


async def test_recordarle_sin_cupo_deja_solo_el_aviso(
    client, session_factory, resend  # noqa: F811
):
    _, user_id = await _persona(client, session_factory, "sincupo@rec.example.org")
    admin = await make_admin(client, session_factory, "admin3@rec.example.org")
    sender = _sender(session_factory, email_daily_limit_recordatorio=1)
    await sender.send(
        "otro@x.example.org", "R", "<p>r</p>", priority=EmailPriority.RECORDATORIO
    )
    resend.recibidos.clear()
    app.dependency_overrides[get_email_sender] = lambda: sender
    try:
        resp = await client.post(_url(user_id), headers=admin)
    finally:
        app.dependency_overrides.pop(get_email_sender, None)
    assert (resp.json()["sent"], resp.json()["email"]) == (False, "sin_cupo")
    assert resend.a_personas() == []
    assert len(await _avisos(session_factory, "sincupo@rec.example.org")) == 1


async def test_recordarle_a_quien_no_corresponde(client, session_factory, mails):
    admin = await make_admin(client, session_factory, "admin4@rec.example.org")
    headers, en_revision = await _persona(client, session_factory, "revisando@rec.example.org")
    frente, selfie = ({"public_id": uuid4().hex, "format": "jpg"} for _ in range(2))
    resp = await client.post(
        f"{API}/identity/me/document",
        headers=headers,
        json={"dni_frente": frente, "selfie": selfie},
    )
    assert resp.status_code == 200, resp.text
    assert (await client.post(_url(en_revision), headers=admin)).status_code == 409

    _, suspendida = await _persona(client, session_factory, "susp@rec.example.org")
    await _cambiar(session_factory, "susp@rec.example.org", status="suspended")
    assert (await client.post(_url(suspendida), headers=admin)).status_code == 409

    _, baja = await _persona(client, session_factory, "baja@rec.example.org")
    await _cambiar(session_factory, "baja@rec.example.org", status="deleted")
    assert (await client.post(_url(baja), headers=admin)).status_code == 404
    assert (await client.post(_url(str(uuid4())), headers=admin)).status_code == 404
    assert await _avisos(session_factory, "revisando@rec.example.org") == []


async def test_la_ficha_de_un_comercio_no_trae_recordatorio(client, session_factory, mails):
    await _comercio(client, session_factory, "ficha@cons.example.org")
    await _pasada(session_factory, mails)
    admin = await make_admin(client, session_factory, "admin5@rec.example.org")
    user = await _usuario(session_factory, "ficha@cons.example.org")
    ficha = (await client.get(f"{API}/admin/users/{user.id}", headers=admin)).json()
    assert ficha["identity_reminded_at"] is None
    assert ficha["identity_remind_after"] is None


# --- Cuentas compartidas (invitado.* y prueba.*): no son de nadie ---


@pytest.mark.parametrize("email", sorted(SHARED_ACCOUNT_EMAILS))
async def test_a_una_cuenta_compartida_no_se_le_recuerda(client, session_factory, mails, email):
    rol = "worker" if "trabajador" in email else "employer"
    admin = await make_admin(client, session_factory, "admin6@rec.example.org")
    if rol == "employer":
        await _comercio(client, session_factory, "molde@cons.example.org", hace_dias=10)
    else:
        await _persona(client, session_factory, "molde@cons.example.org")
    # Nacen con el mail «confirmado», a un dominio que no existe.
    await _cambiar(session_factory, "molde@cons.example.org", email=email)
    user_id = str((await _usuario(session_factory, email)).id)
    antes = len(mails.sent)

    await _pasada(session_factory, mails, 10)
    if rol == "worker":
        resp = await client.post(_url(user_id), headers=admin)
        assert resp.status_code == 409, resp.text
    assert len(mails.sent) == antes
    assert await _avisos(session_factory, email) == []
    ficha = (await client.get(f"{API}/admin/users/{user_id}", headers=admin)).json()
    assert ficha["shared_account"] is True


# --- El interruptor de los mails (`VERIFICATION_REMINDER_EMAILS_ENABLED`) ---


async def test_los_mails_nacen_apagados():
    assert Settings.model_fields["verification_reminder_emails_enabled"].default is False


async def test_apagado_el_comercio_recibe_solo_el_aviso_y_cuenta_como_hecho(
    client, session_factory, mails, monkeypatch
):
    monkeypatch.setattr(settings, "verification_reminder_emails_enabled", False)
    email = "apagado@cons.example.org"
    await _comercio(client, session_factory, email)
    antes = len(mails.sent)
    await _pasada(session_factory, mails)
    assert len(mails.sent) == antes
    assert len(await _avisos(session_factory, email)) == 1
    assert (await _usuario(session_factory, email)).verification_reminders == 1


async def test_apagado_recordarle_deja_solo_el_aviso(
    client, session_factory, mails, monkeypatch
):
    monkeypatch.setattr(settings, "verification_reminder_emails_enabled", False)
    _, user_id = await _persona(client, session_factory, "apagado@rec.example.org")
    admin = await make_admin(client, session_factory, "admin7@rec.example.org")
    antes = len(mails.sent)
    resp = await client.post(_url(user_id), headers=admin)
    assert resp.status_code == 202, resp.text
    assert (resp.json()["sent"], resp.json()["email"]) == (False, "apagado")
    assert len(mails.sent) == antes
    assert len(await _avisos(session_factory, "apagado@rec.example.org")) == 1
    assert (await client.post(_url(user_id), headers=admin)).status_code == 409


# --- Después de un rechazo ---


async def test_tras_un_rechazo_de_la_constancia_hay_tres_dias_de_silencio(
    client, session_factory, mails
):
    email = "rechazado@cons.example.org"
    headers = await _comercio(client, session_factory, email, hace_dias=10)
    resp = await client.post(
        f"{API}/identity/me/business",
        headers=headers,
        json={"constancia": {"public_id": uuid4().hex, "format": "pdf"}},
    )
    assert resp.status_code == 200, resp.text
    user = await _usuario(session_factory, email)
    async with session_factory() as session:
        await session.execute(
            update(IdentityClaimModel)
            .where(IdentityClaimModel.user_id == user.id)
            .values(status="rechazada", decided_at=HOY.astimezone(UTC) - timedelta(hours=1))
        )
        await session.commit()

    for dias in (0, 1, 2):
        await _pasada(session_factory, mails, dias)
    assert await _avisos(session_factory, email) == []
    assert (await _usuario(session_factory, email)).verification_reminders == 0

    await _pasada(session_factory, mails, 3)
    assert len(await _avisos(session_factory, email)) == 1
    # Sigue sin haber más de dos.
    for dias in (7, 12, 30):
        await _pasada(session_factory, mails, dias)
    assert len(await _avisos(session_factory, email)) == 2


async def test_el_texto_no_promete_un_local_a_quien_no_tiene_ninguno(
    client, session_factory, mails
):
    email = "sinlocal@cons.example.org"
    await _comercio(client, session_factory, email)
    await _pasada(session_factory, mails)
    [aviso] = await _avisos(session_factory, email)
    html = [m.html for m in mails.sent if m.subject == ASUNTO][0]
    for texto in (aviso.message, html):
        assert "tus locales se pueden validar" in texto
        assert "tu local puede validarse" not in texto


# --- El registro de administración ---


async def test_recordarle_queda_en_el_registro_con_quien_y_a_quien(
    client, session_factory, mails
):
    _, user_id = await _persona(client, session_factory, "registro@rec.example.org")
    admin = await make_admin(client, session_factory, "admin8@rec.example.org")
    assert (await client.post(_url(user_id), headers=admin)).status_code == 202
    # El segundo toque no hace nada: tampoco se anota.
    assert (await client.post(_url(user_id), headers=admin)).status_code == 409

    async with session_factory() as session:
        [fila] = (await session.execute(select(AdminActionModel))).scalars().all()
    quien = await _usuario(session_factory, "admin8@rec.example.org")
    assert (fila.admin_user_id, fila.action) == (quien.id, "recordar_identidad")
    assert (fila.target_type, str(fila.target_id)) == ("usuario", user_id)
    assert fila.reason is None
