"""El email sin confirmar frena publicar y postularse, sin trabar a nadie por
un problema nuestro (decisión de producto, 2026-12-19).

- Sin confirmar se entra, se completa el perfil y se mira; no se publica (ni
  un turno ni un evento) ni se postula: 403 `email_not_confirmed`.
- A quien el mail de confirmación nunca le pudo salir (cupo agotado, envío
  fallido, cuenta anterior a la marca) no se la frena, y la pasada diaria se
  lo manda.
- Recordatorios a los 3 y a los 7 días, uno de cada uno, con la prioridad más
  baja del tope de mails.
- Nada borra ni desactiva cuentas. Las de Google ya nacen confirmadas.
"""

import re
from datetime import datetime, timedelta

import httpx
import pytest
from httpx import AsyncClient
from sqlalchemy import func, select, update

from app.core.config import settings
from app.core.tz import now_art
from app.main import app
from app.modules.identity.api.dependencies import (
    EMAIL_NOT_CONFIRMED_CODE,
    get_google_verifier,
)
from app.modules.identity.domain.google_verifier import GoogleIdentity
from app.modules.identity.infrastructure import confirmation_followup_job as job
from app.modules.identity.infrastructure.models import UserModel
from app.modules.notification.api.dependencies import get_email_sender
from app.modules.notification.domain.email_sender import EmailPriority, SendOutcome
from app.modules.notification.infrastructure.fake_email_sender import FakeEmailSender
from app.modules.notification.infrastructure.models import EmailDailyUsageModel
from tests.conftest import access_token_of, auth_headers
from tests.test_google_auth import _FakeGoogleVerifier
from tests.test_tope_diario_de_mails import _mandar, _sender, resend  # noqa: F401

pytestmark = pytest.mark.asyncio

_TOKEN_RE = re.compile(r"token=([A-Za-z0-9_\-]+)")
CONFIRMACION = "Confirmá tu email en Oído"
RECORDATORIO_1 = "Te falta confirmar tu email en Oído"
RECORDATORIO_2 = "Último recordatorio: confirmá tu email en Oído"


@pytest.fixture
def mails():
    """El proveedor de mails de mentira: lo que «sale» queda en `sent`."""
    fake = FakeEmailSender()
    app.dependency_overrides[get_email_sender] = lambda: fake
    job.reset_done_day()
    yield fake
    app.dependency_overrides.pop(get_email_sender, None)
    job.reset_done_day()


def _fin_del_dia(dias: int = 0) -> datetime:
    """El último minuto del día de Argentina, `dias` después de hoy: ya pasó
    la hora de la pasada diaria y, para una cuenta creada hoy, ya se
    cumplieron `dias` días enteros."""
    return now_art().replace(hour=23, minute=59, second=59, microsecond=0) + timedelta(days=dias)


async def _pasada(session_factory, sender: FakeEmailSender, dias: int = 0) -> None:
    await job.run_confirmation_follow_ups(
        email_sender=sender, sessions=session_factory, now=_fin_del_dia(dias)
    )


async def _comercio(client: AsyncClient, email: str) -> dict:
    headers = await auth_headers(client, "employer", email)
    perfil = await client.post(
        "/api/v1/companies/me/profile",
        headers=headers,
        json={"name": "Bar Palermo", "city": "Palermo"},
    )
    # Completar el perfil no pide el email confirmado.
    assert perfil.status_code == 201, perfil.text
    return headers


async def _persona(client: AsyncClient, email: str) -> dict:
    headers = await auth_headers(client, "worker", email)
    perfil = await client.post(
        "/api/v1/workers/me/profile", headers=headers, json={"skills": ["mozo"]}
    )
    assert perfil.status_code == 201, perfil.text
    return headers


def _turno() -> dict:
    return {
        "position": "mozo",
        "quantity": 1,
        "start_at": "2026-06-28T20:00:00",
        "end_at": "2026-06-29T03:00:00",
        "pay_amount": "70000.00",
        "city": "Palermo",
    }


def _evento() -> dict:
    return {
        "name": "Boda Martínez",
        "start_at": "2026-06-28T20:00:00",
        "end_at": "2026-06-29T02:00:00",
        "city": "Palermo",
        "latitude": -34.5875,
        "longitude": -58.43,
        "roles": [{"position": "mozo", "count": 2, "pay_amount": "50000.00"}],
    }


async def _turno_publicado(client: AsyncClient, comercio: dict) -> str:
    creado = await client.post("/api/v1/shifts", headers=comercio, json=_turno())
    assert creado.status_code == 201, creado.text
    publicado = await client.post(
        f"/api/v1/shifts/{creado.json()['id']}/publish", headers=comercio
    )
    assert publicado.status_code == 200, publicado.text
    return creado.json()["id"]


def _es_el_freno(response) -> bool:
    return (
        response.status_code == 403
        and response.json()["detail"]["code"] == EMAIL_NOT_CONFIRMED_CODE
        and "Confirmá tu email" in response.json()["detail"]["message"]
    )


async def _me(client: AsyncClient, headers: dict) -> dict:
    return (await client.get("/api/v1/auth/me", headers=headers)).json()


async def _usuario(session_factory, email: str) -> UserModel:
    async with session_factory() as session:
        return (
            await session.execute(select(UserModel).where(UserModel.email == email))
        ).scalar_one()


async def _confirmar(client: AsyncClient, mails: FakeEmailSender, email: str) -> None:
    mail = next(m for m in reversed(mails.sent) if m.to == email)
    token = _TOKEN_RE.search(mail.html).group(1)
    confirmado = await client.post("/api/v1/auth/verify-email", json={"token": token})
    assert confirmado.status_code == 204


# --- El freno ----------------------------------------------------------------


async def test_sin_confirmar_no_se_publica_un_turno_ni_un_evento(
    client: AsyncClient, mails: FakeEmailSender, session_factory
):
    comercio = await _comercio(client, "bar@freno.example.org")
    yo = await _me(client, comercio)
    assert yo["is_verified"] is False
    assert yo["email_confirmation_required"] is True
    assert (await _usuario(session_factory, "bar@freno.example.org")).confirmation_sent_at is not None

    assert _es_el_freno(await client.post("/api/v1/shifts", headers=comercio, json=_turno()))
    assert _es_el_freno(
        await client.post("/api/v1/shifts/events", headers=comercio, json=_evento())
    )
    # Mirar sigue andando.
    assert (await client.get("/api/v1/shifts/me", headers=comercio)).status_code == 200

    await _confirmar(client, mails, "bar@freno.example.org")
    assert (await _me(client, comercio))["email_confirmation_required"] is False
    await _turno_publicado(client, comercio)
    evento = await client.post("/api/v1/shifts/events", headers=comercio, json=_evento())
    assert evento.status_code == 201, evento.text


async def test_un_borrador_de_antes_tampoco_se_publica_sin_confirmar(
    client: AsyncClient, session_factory
):
    """La cuenta armó el borrador cuando todavía no se la frenaba (el mail no
    le había salido); cuando le sale, publicar ese borrador pide confirmar."""
    comercio = await _comercio(client, "bar@borrador.example.org")
    borrador = await client.post("/api/v1/shifts", headers=comercio, json=_turno())
    assert borrador.status_code == 201
    async with session_factory() as session:
        await session.execute(
            update(UserModel)
            .where(UserModel.email == "bar@borrador.example.org")
            .values(confirmation_sent_at=func.now())
        )
        await session.commit()

    publicar = await client.post(
        f"/api/v1/shifts/{borrador.json()['id']}/publish", headers=comercio
    )
    assert _es_el_freno(publicar)


async def test_sin_confirmar_no_se_postula_y_al_confirmar_si(
    client: AsyncClient, mails: FakeEmailSender
):
    comercio = await _comercio(client, "bar@postular.example.org")
    await _confirmar(client, mails, "bar@postular.example.org")
    turno = await _turno_publicado(client, comercio)

    persona = await _persona(client, "ana@postular.example.org")
    assert (await _me(client, persona))["email_confirmation_required"] is True
    # Mirar el turno, sí.
    assert (await client.get(f"/api/v1/shifts/{turno}", headers=persona)).status_code == 200
    assert _es_el_freno(
        await client.post(f"/api/v1/applications/shifts/{turno}", headers=persona)
    )

    await _confirmar(client, mails, "ana@postular.example.org")
    postulada = await client.post(f"/api/v1/applications/shifts/{turno}", headers=persona)
    assert postulada.status_code == 201, postulada.text


# --- Nadie queda trabado por un problema nuestro --------------------------------


async def test_si_el_mail_no_salio_por_cupo_la_cuenta_opera_igual(
    client: AsyncClient, mails: FakeEmailSender, session_factory
):
    mails.blocked = {EmailPriority.IMPORTANTE}  # sin lugar para la confirmación
    comercio = await _comercio(client, "bar@cupo.example.org")
    persona = await _persona(client, "ana@cupo.example.org")
    assert mails.sent == []
    for email in ("bar@cupo.example.org", "ana@cupo.example.org"):
        assert (await _usuario(session_factory, email)).confirmation_sent_at is None

    yo = await _me(client, comercio)
    assert yo["is_verified"] is False and yo["email_confirmation_required"] is False
    turno = await _turno_publicado(client, comercio)
    postulada = await client.post(f"/api/v1/applications/shifts/{turno}", headers=persona)
    assert postulada.status_code == 201, postulada.text


async def test_si_el_envio_fallo_la_cuenta_opera_igual(
    client: AsyncClient, mails: FakeEmailSender, session_factory
):
    mails.raise_on_send = True  # el proveedor se cayó
    comercio = await _comercio(client, "bar@caido.example.org")
    assert (await _usuario(session_factory, "bar@caido.example.org")).confirmation_sent_at is None
    await _turno_publicado(client, comercio)


async def test_cuentas_de_antes_sin_marca_no_quedan_frenadas_y_reciben_la_confirmacion(
    client: AsyncClient, session_factory
):
    """Las cuentas que ya existían quedan con la marca nula («no sabemos si
    el mail les salió»): siguen operando. La pasada diaria les manda la
    confirmación y recién desde ahí se les pide confirmar."""
    # Sin proveedor (como en esta prueba hasta acá), el alta no deja marca:
    # es el estado en el que la migración deja a las cuentas existentes.
    comercio = await _comercio(client, "bar@vieja.example.org")
    assert (await _usuario(session_factory, "bar@vieja.example.org")).confirmation_sent_at is None
    await _turno_publicado(client, comercio)

    job.reset_done_day()
    sender = FakeEmailSender()
    await _pasada(session_factory, sender)
    job.reset_done_day()
    assert [(m.to, m.subject, m.priority) for m in sender.sent] == [
        ("bar@vieja.example.org", CONFIRMACION, EmailPriority.IMPORTANTE)
    ]
    assert (await _usuario(session_factory, "bar@vieja.example.org")).confirmation_sent_at is not None
    assert _es_el_freno(await client.post("/api/v1/shifts", headers=comercio, json=_turno()))


async def test_una_cuenta_de_google_ya_nace_confirmada(
    client: AsyncClient, mails: FakeEmailSender
):
    comercio = await _comercio(client, "bar@google.example.org")
    await _confirmar(client, mails, "bar@google.example.org")
    turno = await _turno_publicado(client, comercio)

    app.dependency_overrides[get_google_verifier] = lambda: _FakeGoogleVerifier(
        GoogleIdentity(email="ana@gmail.com", email_verified=True, full_name="Ana")
    )
    try:
        alta = await client.post(
            "/api/v1/auth/google",
            json={
                "id_token": "tok",
                "role": "worker",
                "accepted_terms": True,
                "birth_date": "1995-05-20",
            },
        )
    finally:
        app.dependency_overrides.pop(get_google_verifier, None)
    assert alta.status_code == 200, alta.text
    persona = {"Authorization": f"Bearer {access_token_of(alta)}"}
    yo = await _me(client, persona)
    assert yo["is_verified"] is True and yo["email_confirmation_required"] is False
    # No se le mandó ningún mail de confirmación.
    assert not [m for m in mails.sent if m.to == "ana@gmail.com" and m.subject == CONFIRMACION]

    await client.post("/api/v1/workers/me/profile", headers=persona, json={"skills": ["mozo"]})
    postulada = await client.post(f"/api/v1/applications/shifts/{turno}", headers=persona)
    assert postulada.status_code == 201, postulada.text


# --- La pasada diaria ------------------------------------------------------------


async def test_un_recordatorio_rechazado_no_les_corta_el_recordatorio_a_los_demas(
    client: AsyncClient, mails: FakeEmailSender, session_factory
):
    """Una dirección que el proveedor rechaza no puede quedar primera en la
    fila cortando la pasada todos los días: se anota como hecha y se sigue."""
    for nombre in ("ana", "bea", "caro"):
        await _persona(client, f"{nombre}@rechazo.example.org")
    mails.sent.clear()
    mails.rejected = {"ana@rechazo.example.org", "bea@rechazo.example.org"}

    await _pasada(session_factory, mails, 3)
    assert [m.to for m in mails.sent] == ["caro@rechazo.example.org"]
    assert sorted(mails.rejected_attempts) == [
        "ana@rechazo.example.org",
        "bea@rechazo.example.org",
    ]

    # Los días que siguen no se reintenta el mismo recordatorio.
    job.reset_done_day()
    for dia in (4, 5, 6):
        await _pasada(session_factory, mails, dia)
    assert len(mails.rejected_attempts) == 2 and len(mails.sent) == 1


async def test_muchos_rechazos_y_ningun_envio_dejan_un_error_en_el_registro(
    client: AsyncClient, mails: FakeEmailSender, session_factory, caplog
):
    correos = [f"p{i}@sospecha.example.org" for i in range(3)]
    for correo in correos:
        await _persona(client, correo)
    mails.sent.clear()
    mails.rejected = set(correos)

    with caplog.at_level("ERROR"):
        await _pasada(session_factory, mails, 3)
    assert any("ningún envío" in r.getMessage() for r in caplog.records)


async def test_recordatorio_a_los_3_y_a_los_7_dias_uno_solo_de_cada_uno(
    client: AsyncClient, mails: FakeEmailSender, session_factory
):
    await _persona(client, "ana@recordar.example.org")
    await _comercio(client, "bar@recordar.example.org")
    await _confirmar(client, mails, "bar@recordar.example.org")  # el que confirmó no recibe nada
    mails.sent.clear()

    def recordatorios() -> list[tuple[str, str]]:
        return [(m.to, m.subject) for m in mails.sent]

    for dia in (0, 1, 2):
        await _pasada(session_factory, mails, dia)
    assert recordatorios() == []

    await _pasada(session_factory, mails, 3)
    assert recordatorios() == [("ana@recordar.example.org", RECORDATORIO_1)]
    assert mails.sent[0].priority == EmailPriority.RECORDATORIO
    assert "postularte a turnos" in mails.sent[0].html
    assert _TOKEN_RE.search(mails.sent[0].html)  # trae un enlace nuevo

    # La misma mañana, tras un reinicio, y los días que siguen: no se repite.
    job.reset_done_day()
    for dia in (3, 4, 5, 6):
        await _pasada(session_factory, mails, dia)
    assert len(mails.sent) == 1

    await _pasada(session_factory, mails, 7)
    assert recordatorios()[1:] == [("ana@recordar.example.org", RECORDATORIO_2)]
    assert mails.sent[1].priority == EmailPriority.RECORDATORIO

    for dia in (8, 15, 40):
        await _pasada(session_factory, mails, dia)
    assert len(mails.sent) == 2

    # Sin baja automática: la cuenta sigue ahí, activa y sin confirmar.
    ana = await _usuario(session_factory, "ana@recordar.example.org")
    assert ana.status == "active" or ana.status == "activo"
    assert ana.is_verified is False and ana.confirmation_reminders == 2


async def test_el_enlace_del_recordatorio_confirma_la_cuenta(
    client: AsyncClient, mails: FakeEmailSender, session_factory
):
    persona = await _persona(client, "ana@enlace.example.org")
    await _pasada(session_factory, mails, 3)
    assert mails.sent[-1].subject == RECORDATORIO_1
    await _confirmar(client, mails, "ana@enlace.example.org")
    assert (await _me(client, persona))["is_verified"] is True
    # Confirmada, el de los 7 días ya no sale.
    antes = len([m for m in mails.sent if m.priority == EmailPriority.RECORDATORIO])
    await _pasada(session_factory, mails, 7)
    assert len([m for m in mails.sent if m.priority == EmailPriority.RECORDATORIO]) == antes


async def test_el_recordatorio_cede_ante_el_tope_y_sale_cuando_hay_lugar(
    client: AsyncClient, mails: FakeEmailSender, session_factory
):
    await _persona(client, "ana@cede.example.org")
    mails.sent.clear()
    mails.blocked = {EmailPriority.RECORDATORIO}  # el cupo del día está justo
    await _pasada(session_factory, mails, 3)
    assert mails.sent == []
    assert (await _usuario(session_factory, "ana@cede.example.org")).confirmation_reminders == 0

    mails.blocked = set()
    await _pasada(session_factory, mails, 4)
    assert [m.subject for m in mails.sent] == [RECORDATORIO_1]


async def test_si_se_paso_el_de_los_3_dias_a_los_7_sale_uno_solo(
    client: AsyncClient, mails: FakeEmailSender, session_factory
):
    await _persona(client, "ana@tarde.example.org")
    mails.sent.clear()
    mails.blocked = {EmailPriority.RECORDATORIO}
    for dia in (3, 4, 5, 6):
        await _pasada(session_factory, mails, dia)
    mails.blocked = set()
    for dia in (7, 8, 9):
        await _pasada(session_factory, mails, dia)
    assert [m.subject for m in mails.sent] == [RECORDATORIO_2]


async def test_la_pasada_reintenta_la_confirmacion_que_no_salio_por_cupo(
    client: AsyncClient, mails: FakeEmailSender, session_factory
):
    mails.blocked = {EmailPriority.IMPORTANTE}
    comercio = await _comercio(client, "bar@reintento.example.org")
    # El mismo día sigue sin lugar: no sale, no queda marca, sigue operando.
    await _pasada(session_factory, mails, 0)
    assert mails.sent == []
    await _turno_publicado(client, comercio)

    mails.blocked = set()  # al día siguiente hay cupo
    await _pasada(session_factory, mails, 1)
    assert [(m.to, m.subject, m.priority) for m in mails.sent] == [
        ("bar@reintento.example.org", CONFIRMACION, EmailPriority.IMPORTANTE)
    ]
    # Una vez que salió no se vuelve a mandar la confirmación...
    await _pasada(session_factory, mails, 2)
    assert len(mails.sent) == 1
    # ...y desde ahí publicar pide confirmar.
    assert _es_el_freno(await client.post("/api/v1/shifts", headers=comercio, json=_turno()))
    await _confirmar(client, mails, "bar@reintento.example.org")
    await _turno_publicado(client, comercio)


async def test_la_pasada_tiene_un_maximo_por_corrida(
    client: AsyncClient, mails: FakeEmailSender, session_factory, monkeypatch
):
    monkeypatch.setattr(settings, "email_confirmation_followups_per_run", 4)
    mails.blocked = {EmailPriority.IMPORTANTE}
    for i in range(6):
        await auth_headers(client, "worker", f"sin{i}@maximo.example.org")
    mails.blocked = set()

    await _pasada(session_factory, mails, 0)
    # Tres cuartos del máximo para las confirmaciones pendientes.
    assert len(mails.sent) == 3
    await _pasada(session_factory, mails, 1)
    assert len(mails.sent) == 6
    assert {m.to for m in mails.sent} == {f"sin{i}@maximo.example.org" for i in range(6)}


async def test_quince_direcciones_que_fallan_no_le_sacan_el_lugar_a_la_siguiente(
    client: AsyncClient, mails: FakeEmailSender, session_factory
):
    # Máximo por pasada 20: 15 lugares para confirmaciones pendientes.
    malas = [f"mala{i}@atasco.example.org" for i in range(15)]
    mails.rejected = set(malas)
    for email in malas:
        await auth_headers(client, "worker", email)
    mails.blocked = {EmailPriority.IMPORTANTE}  # a la 16 no le salió por cupo
    await auth_headers(client, "worker", "buena@atasco.example.org")
    mails.blocked = set()
    # Las 15 que fallan son las cuentas más viejas: van primero en la fila.
    async with session_factory() as session:
        await session.execute(
            update(UserModel)
            .where(UserModel.email.in_(malas))
            .values(created_at=datetime(2026, 1, 1))
        )
        await session.commit()
    mails.rejected_attempts.clear()

    await _pasada(session_factory, mails, 0)
    assert sorted(mails.rejected_attempts) == sorted(malas)
    assert mails.sent == []
    # Al día siguiente la que nunca se intentó va antes que las que fallaron.
    await _pasada(session_factory, mails, 1)
    assert [m.to for m in mails.sent] == ["buena@atasco.example.org"]


async def test_tras_tres_fallos_no_se_reintenta_y_la_cuenta_sigue_operando(
    client: AsyncClient, mails: FakeEmailSender, session_factory
):
    mails.rejected = {"bar@rebota.example.org"}
    comercio = await _comercio(client, "bar@rebota.example.org")
    mails.rejected_attempts.clear()
    for dia in range(6):
        await _pasada(session_factory, mails, dia)
    assert len(mails.rejected_attempts) == 3
    usuario = await _usuario(session_factory, "bar@rebota.example.org")
    assert usuario.confirmation_failed_attempts == 3
    assert usuario.confirmation_last_attempt_at is not None
    assert usuario.confirmation_sent_at is None
    # Nunca le salió: no queda frenada.
    await _turno_publicado(client, comercio)


async def test_un_dia_sin_cupo_no_cuenta_como_fallo(
    client: AsyncClient, mails: FakeEmailSender, session_factory
):
    mails.blocked = {EmailPriority.IMPORTANTE}
    await auth_headers(client, "worker", "ana@sincupo.example.org")
    for dia in range(5):
        await _pasada(session_factory, mails, dia)
    usuario = await _usuario(session_factory, "ana@sincupo.example.org")
    assert usuario.confirmation_failed_attempts == 0
    assert usuario.confirmation_last_attempt_at is None
    mails.blocked = set()
    await _pasada(session_factory, mails, 5)
    assert [m.to for m in mails.sent if m.subject == CONFIRMACION] == [
        "ana@sincupo.example.org"
    ]


async def test_los_intentos_rechazados_descuentan_lugar_de_los_recordatorios(
    client: AsyncClient, mails: FakeEmailSender, session_factory, monkeypatch
):
    """`limit` es el tope de intentos por pasada: confirmaciones (salgan o no)
    más recordatorios."""
    monkeypatch.setattr(settings, "email_confirmation_followups_per_run", 4)
    for i in range(3):
        await auth_headers(client, "worker", f"espera{i}@lugar.example.org")
    assert len(mails.sent) == 3  # su confirmación salió en el alta
    malas = {f"mala{i}@lugar.example.org" for i in range(3)}
    mails.rejected = malas
    for email in malas:
        await auth_headers(client, "worker", email)
    mails.sent.clear()
    mails.rejected_attempts.clear()

    await _pasada(session_factory, mails, 3)
    # Tres intentos rechazados gastaron tres de los cuatro lugares.
    assert len(mails.rejected_attempts) == 3
    assert [m.subject for m in mails.sent] == [RECORDATORIO_1]
    assert len(mails.rejected_attempts) + len(mails.sent) <= 4


async def test_tres_dias_de_proveedor_caido_no_dan_de_baja_a_nadie(
    client: AsyncClient, mails: FakeEmailSender, session_factory
):
    for i in range(3):
        await auth_headers(client, "worker", f"ana{i}@caido.example.org")
    # El alta no salió (proveedor caído).
    async with session_factory() as session:
        await session.execute(update(UserModel).values(confirmation_sent_at=None))
        await session.commit()
    mails.sent.clear()
    mails.provider_down = True
    for dia in range(3):
        await _pasada(session_factory, mails, dia)
    # Un solo intento por día: la pasada corta, no espera 3 veces.
    assert len(mails.down_attempts) == 3
    for i in range(3):
        usuario = await _usuario(session_factory, f"ana{i}@caido.example.org")
        assert usuario.confirmation_failed_attempts == 0
        assert usuario.confirmation_last_attempt_at is None
    # Vuelve el proveedor: las tres reciben la confirmación.
    mails.provider_down = False
    await _pasada(session_factory, mails, 3)
    assert len([m for m in mails.sent if m.subject == CONFIRMACION]) == 3


async def test_una_excepcion_del_proveedor_tampoco_cuenta_como_fallo(
    client: AsyncClient, mails: FakeEmailSender, session_factory
):
    await auth_headers(client, "worker", "ana@excepcion.example.org")
    async with session_factory() as session:
        await session.execute(update(UserModel).values(confirmation_sent_at=None))
        await session.commit()
    mails.raise_on_send = True
    for dia in range(4):
        await _pasada(session_factory, mails, dia)
    usuario = await _usuario(session_factory, "ana@excepcion.example.org")
    assert usuario.confirmation_failed_attempts == 0


async def test_antes_de_las_9_la_pasada_no_manda_nada(
    client: AsyncClient, mails: FakeEmailSender, session_factory
):
    mails.blocked = {EmailPriority.IMPORTANTE}
    await auth_headers(client, "worker", "ana@temprano.example.org")
    mails.blocked = set()
    temprano = now_art().replace(hour=8, minute=0, second=0, microsecond=0)
    proxima = await job.run_confirmation_follow_ups(
        email_sender=mails, sessions=session_factory, now=temprano
    )
    assert mails.sent == []
    assert proxima is not None


async def test_las_cuentas_suspendidas_y_las_admin_no_reciben_seguimiento(
    client: AsyncClient, mails: FakeEmailSender, session_factory
):
    mails.blocked = {EmailPriority.IMPORTANTE}
    await auth_headers(client, "worker", "suspendida@seguimiento.example.org")
    await auth_headers(client, "worker", "admin@seguimiento.example.org")
    mails.blocked = set()
    async with session_factory() as session:
        await session.execute(
            update(UserModel)
            .where(UserModel.email == "suspendida@seguimiento.example.org")
            .values(status="suspended")
        )
        await session.execute(
            update(UserModel)
            .where(UserModel.email == "admin@seguimiento.example.org")
            .values(role="admin")
        )
        await session.commit()
    await _pasada(session_factory, mails, 0)
    assert mails.sent == []


# --- El tope real: el recordatorio es lo último de la fila -----------------------


async def test_en_el_tope_real_el_recordatorio_se_corta_antes_que_todo(
    session_factory, resend  # noqa: F811
):
    sender = _sender(
        session_factory,
        email_daily_limit_urgente=6,
        email_daily_limit_importante=4,
        email_daily_limit_resto=3,
        email_daily_limit_recordatorio=1,
    )
    # El primero del día sale y `send` lo dice; el segundo ya no tiene lugar.
    assert await sender.send("a@x.example.org", "R", "<p>r</p>", priority=EmailPriority.RECORDATORIO)
    assert not await sender.send("b@x.example.org", "R", "<p>r</p>", priority=EmailPriority.RECORDATORIO)
    # Lo demás sigue saliendo: el recordatorio no le sacó el lugar a nadie.
    assert await sender.send("c@x.example.org", "C", "<p>c</p>", priority=EmailPriority.IMPORTANTE)
    assert await sender.send("d@x.example.org", "P", "<p>p</p>", priority=EmailPriority.URGENTE)
    assert resend.a_personas() == ["a@x.example.org", "c@x.example.org", "d@x.example.org"]
    async with session_factory() as session:
        assert (await session.execute(select(EmailDailyUsageModel.sent))).scalar_one() == 3


async def test_el_recordatorio_nunca_pasa_por_encima_del_resto(session_factory, resend):  # noqa: F811
    sender = _sender(
        session_factory, email_daily_limit_resto=2, email_daily_limit_recordatorio=50
    )
    await _mandar(sender, 4, EmailPriority.RECORDATORIO)
    assert len(resend.a_personas()) == 2


async def test_el_tope_real_dice_si_queda_lugar_sin_gastarlo(session_factory, resend):  # noqa: F811
    """Con eso la pasada distingue «no había cupo» de «el proveedor no lo
    aceptó»: sólo lo segundo le cuenta un fallo a la dirección."""
    sender = _sender(session_factory)  # importante: 4 por día
    assert await sender.has_room(EmailPriority.IMPORTANTE)
    assert len(resend.recibidos) == 0  # mirar no manda ni reserva
    await _mandar(sender, 3, EmailPriority.IMPORTANTE)
    assert await sender.has_room(EmailPriority.IMPORTANTE)
    await _mandar(sender, 1, EmailPriority.IMPORTANTE)
    assert not await sender.has_room(EmailPriority.IMPORTANTE)
    assert await sender.has_room(EmailPriority.URGENTE)


# --- Qué cuenta como «el proveedor rechazó esta dirección» --------------------

@pytest.mark.parametrize(
    ("respuesta", "esperado"),
    [
        (lambda: httpx.Response(200, json={"id": "x"}), SendOutcome.SENT),
        (lambda: httpx.Response(422, json={"name": "validation_error"}), SendOutcome.REJECTED),
        (lambda: httpx.Response(400, json={"name": "invalid_to_address"}), SendOutcome.REJECTED),
        (lambda: httpx.Response(500, json={}), SendOutcome.UNAVAILABLE),
        (lambda: httpx.Response(503, json={}), SendOutcome.UNAVAILABLE),
        (lambda: httpx.Response(429, json={"name": "rate_limit_exceeded"}), SendOutcome.UNAVAILABLE),
        (lambda: httpx.Response(429, json={"name": "daily_quota_exceeded"}), SendOutcome.UNAVAILABLE),
        (lambda: httpx.Response(401, json={"name": "restricted_api_key"}), SendOutcome.UNAVAILABLE),
    ],
)
async def test_el_adaptador_real_distingue_rechazo_de_direccion_y_proveedor_caido(
    session_factory, resend, respuesta, esperado  # noqa: F811
):
    sender = _sender(session_factory)
    resend.respuesta = respuesta()
    outcome = await sender.send_with_outcome(
        "a@x.example.org", "C", "<p>c</p>", priority=EmailPriority.IMPORTANTE
    )
    assert outcome is esperado


async def test_el_adaptador_real_trata_red_y_timeout_como_proveedor_caido(
    session_factory, resend  # noqa: F811
):
    sender = _sender(session_factory)
    for error in (httpx.ConnectError("sin red"), httpx.ReadTimeout("timeout")):
        resend.error = error
        outcome = await sender.send_with_outcome(
            "a@x.example.org", "C", "<p>c</p>", priority=EmailPriority.IMPORTANTE
        )
        assert outcome is SendOutcome.UNAVAILABLE
        assert not await sender.send("a@x.example.org", "C", "<p>c</p>")
