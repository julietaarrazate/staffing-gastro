"""Plazo de revisión de identidad: 48 horas hábiles (decisión de producto,
2026-12-19).

- El cálculo: horas de lunes a viernes, hora de Argentina; sábado y domingo
  no cuentan (los feriados sí: simplificación conocida).
- La API le dice a la pantalla cuántas horas son (`review_business_hours`).
- La cola de la admin marca la que pasó el plazo, el resumen dice cuántas son
  y el aviso diario también.
"""

from datetime import UTC, datetime, timedelta

import pytest
from sqlalchemy import update

from app.core.config import settings
from app.core.tz import ARG_TZ, now_art
from app.modules.identity.infrastructure.models import UserModel
from app.modules.notification.infrastructure.fake_email_sender import FakeEmailSender
from app.modules.verification.domain.review_deadline import (
    REVIEW_BUSINESS_HOURS,
    is_review_overdue,
    review_due_at,
    review_overdue_cutoff,
)
from app.modules.verification.infrastructure import queue_digest
from app.modules.verification.infrastructure.models import IdentityClaimModel
from tests.conftest import make_admin
from tests.test_cola_de_identidad import PENDING, _comercio_pendiente, _persona_pendiente


def _art(dia: int, hora: int, minuto: int = 0) -> datetime:
    """Diciembre de 2026: el 14 es lunes, el 18 viernes, el 19 sábado."""
    return datetime(2026, 12, dia, hora, minuto, tzinfo=ARG_TZ)


# --- El cálculo ------------------------------------------------------------------


def test_el_plazo_son_48_horas():
    assert REVIEW_BUSINESS_HOURS == 48


@pytest.mark.parametrize(
    ("enviado", "vence"),
    [
        (_art(14, 10), _art(16, 10)),  # lunes 10 → miércoles 10
        (_art(18, 15), _art(22, 15)),  # viernes a la tarde → martes a la tarde
        (_art(17, 9, 30), _art(21, 9, 30)),  # jueves → lunes
        (_art(19, 12), _art(23, 0)),  # sábado: cuenta desde el lunes a las 0
        (_art(20, 23), _art(23, 0)),  # domingo: igual
        (_art(18, 0), _art(22, 0)),  # viernes a las 0: viernes y lunes enteros
    ],
)
def test_cuando_vence(enviado: datetime, vence: datetime):
    assert review_due_at(enviado) == vence


def test_un_envio_guardado_en_utc_se_cuenta_en_hora_argentina():
    # Viernes 23:30 de Argentina es sábado 02:30 UTC: sigue siendo viernes.
    enviado = datetime(2026, 12, 19, 2, 30, tzinfo=UTC)
    assert review_due_at(enviado) == _art(22, 23, 30)
    # Sin zona se toma como UTC, que es como lo devuelve la base.
    assert review_due_at(enviado.replace(tzinfo=None)) == _art(22, 23, 30)


def test_vencida_recien_cuando_se_cumple_el_plazo():
    enviado = _art(18, 15)  # viernes 15:00
    assert not is_review_overdue(enviado, _art(20, 15))  # 48 horas corridas: no
    assert not is_review_overdue(enviado, _art(22, 14, 59))
    assert is_review_overdue(enviado, _art(22, 15))
    assert not is_review_overdue(None, _art(22, 15))


def test_el_corte_es_la_inversa_del_vencimiento():
    """La base cuenta las vencidas con «enviada hasta el corte»: tiene que dar
    lo mismo que mirar el vencimiento de cada una."""
    inicio = _art(11, 0)
    momentos = [inicio + timedelta(hours=7 * i, minutes=13 * i) for i in range(48)]
    for enviado in momentos:
        for ahora in momentos:
            por_vencimiento = ahora >= review_due_at(enviado)
            por_corte = enviado <= review_overdue_cutoff(ahora)
            assert por_vencimiento == por_corte, (enviado, ahora)


# --- La API ----------------------------------------------------------------------


async def _envejecer(session_factory, email: str, enviado: datetime) -> None:
    async with session_factory() as session:
        user_id = (
            await session.execute(
                UserModel.__table__.select().where(UserModel.email == email)
            )
        ).first().id
        await session.execute(
            update(IdentityClaimModel)
            .where(IdentityClaimModel.user_id == user_id)
            .values(submitted_at=enviado.astimezone(UTC))
        )
        await session.commit()


@pytest.mark.asyncio
async def test_el_estado_de_identidad_dice_el_plazo(client):
    persona = await _persona_pendiente(client, "plazo_estado@test.com")
    estado = await client.get("/api/v1/identity/me", headers=persona)
    assert estado.status_code == 200
    assert estado.json()["review_business_hours"] == 48


@pytest.mark.asyncio
async def test_a_la_persona_se_le_avisa_cuando_su_revision_paso_el_plazo(
    client, session_factory
):
    """2026-12-29: la pantalla repetía «hasta 48 horas hábiles» aunque ya
    hubieran pasado diez días. Ahora el estado dice que el plazo venció."""
    vieja = await _persona_pendiente(client, "plazo_aviso_vieja@test.com")
    nueva = await _persona_pendiente(client, "plazo_aviso_nueva@test.com")
    bar = await _comercio_pendiente(client, "plazo_aviso_bar@test.com")
    hace_mucho = now_art() - timedelta(days=10)
    await _envejecer(session_factory, "plazo_aviso_vieja@test.com", hace_mucho)
    await _envejecer(session_factory, "plazo_aviso_bar@test.com", hace_mucho)

    async def vencidas(headers: dict) -> list[bool]:
        estado = await client.get("/api/v1/identity/me", headers=headers)
        assert estado.status_code == 200
        return [c["review_overdue"] for c in estado.json()["claims"]]

    assert await vencidas(vieja) == [True]
    assert await vencidas(bar) == [True]
    assert await vencidas(nueva) == [False]


async def test_el_perfil_tambien_dice_que_la_revision_esta_demorada(
    client, session_factory, monkeypatch
):
    """«Mis turnos» arma su aviso con el perfil, no con el estado de identidad:
    sin este dato seguía diciendo «hasta 48 horas hábiles» a quien esperaba
    hacía diez días."""
    monkeypatch.setattr(settings, "verificacion_obligatoria", True)
    persona = await _persona_pendiente(client, "plazo_perfil@test.com")
    creado = await client.post(
        "/api/v1/workers/me/profile", headers=persona, json={"city": "Palermo"}
    )
    assert creado.status_code == 201, creado.text
    assert creado.json()["verificacion_en_revision"] is True
    assert creado.json()["verificacion_demorada"] is False

    await _envejecer(session_factory, "plazo_perfil@test.com", now_art() - timedelta(days=10))

    mio = (await client.get("/api/v1/workers/me/profile", headers=persona)).json()
    assert mio["verificacion_en_revision"] is True
    assert mio["verificacion_demorada"] is True


async def test_una_revision_ya_decidida_no_figura_demorada(client, session_factory):
    """El aviso es sólo mientras sigue en revisión: aprobada o rechazada, no
    importa cuánto tardó."""
    admin = await make_admin(client, session_factory, "plazo_aviso_admin@test.com")
    persona = await _persona_pendiente(client, "plazo_aviso_decidida@test.com")
    await _envejecer(
        session_factory, "plazo_aviso_decidida@test.com", now_art() - timedelta(days=10)
    )
    cola = await client.get(PENDING, headers=admin)
    claim_id = cola.json()[0]["claim_id"]
    rechazada = await client.post(
        f"/api/v1/identity/claims/{claim_id}/reject",
        headers=admin,
        json={"reason": "La foto está movida"},
    )
    assert rechazada.status_code == 200, rechazada.text

    estado = await client.get("/api/v1/identity/me", headers=persona)

    assert [c["status"] for c in estado.json()["claims"]] == ["rechazada"]
    assert [c["review_overdue"] for c in estado.json()["claims"]] == [False]


async def test_la_cola_marca_la_vencida_y_el_resumen_las_cuenta(client, session_factory):
    admin = await make_admin(client, session_factory, "plazo_admin@test.com")
    await _persona_pendiente(client, "plazo_vieja@test.com")
    await _persona_pendiente(client, "plazo_nueva@test.com")
    await _comercio_pendiente(client, "plazo_bar@test.com")
    hace_mucho = now_art() - timedelta(days=10)
    await _envejecer(session_factory, "plazo_vieja@test.com", hace_mucho)
    await _envejecer(session_factory, "plazo_bar@test.com", hace_mucho)

    cola = await client.get(PENDING, headers=admin)
    assert cola.status_code == 200
    vencidas = [c["overdue"] for c in cola.json()]
    assert sorted(vencidas) == [False, True, True]
    for claim in cola.json():
        assert claim["review_due_at"] is not None
        vence = datetime.fromisoformat(claim["review_due_at"])
        assert (vence <= now_art()) == claim["overdue"]

    resumen = await client.get(f"{PENDING}/summary", headers=admin)
    assert resumen.json()["total"] == 3
    assert resumen.json()["overdue"] == 2
    personas = await client.get(
        f"{PENDING}/summary", headers=admin, params={"kind": "personas"}
    )
    assert personas.json()["overdue"] == 1


# --- El aviso diario -------------------------------------------------------------


@pytest.fixture
def aviso(monkeypatch):
    queue_digest.reset_done_day()
    monkeypatch.setattr(settings, "admin_emails", "admin-plazo@oido.test")
    yield
    queue_digest.reset_done_day()


@pytest.mark.asyncio
async def test_el_aviso_diario_dice_cuantas_estan_vencidas(client, session_factory, aviso):
    await _persona_pendiente(client, "plazo_aviso_1@test.com")
    await _persona_pendiente(client, "plazo_aviso_2@test.com")
    await _persona_pendiente(client, "plazo_aviso_3@test.com")
    # Martes 22 a las 9:30. Viernes 9:00 ya venció (martes 9:00); viernes
    # 15:00 todavía no (vence el martes a las 15); lunes, menos.
    await _envejecer(session_factory, "plazo_aviso_1@test.com", _art(18, 9))
    await _envejecer(session_factory, "plazo_aviso_2@test.com", _art(18, 15))
    await _envejecer(session_factory, "plazo_aviso_3@test.com", _art(21, 10))
    sender = FakeEmailSender()
    await queue_digest.run_identity_queue_digest(
        email_sender=sender, sessions=session_factory, now=_art(22, 9, 30)
    )
    assert len(sender.sent) == 1
    html = sender.sent[0].html
    assert "<strong>3</strong> identidades" in html
    assert "<strong>1</strong> ya pasó las 48 horas hábiles" in html


@pytest.mark.asyncio
async def test_sin_vencidas_el_aviso_no_habla_del_plazo(client, session_factory, aviso):
    await _persona_pendiente(client, "plazo_aviso_4@test.com")
    await _envejecer(session_factory, "plazo_aviso_4@test.com", _art(21, 10))
    sender = FakeEmailSender()
    await queue_digest.run_identity_queue_digest(
        email_sender=sender, sessions=session_factory, now=_art(22, 9, 30)
    )
    assert len(sender.sent) == 1
    assert "horas hábiles" not in sender.sent[0].html
