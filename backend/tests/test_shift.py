"""Tests de integración del módulo shift (publicación y ciclo de vida del turno)."""

from datetime import datetime, timedelta, timezone
from uuid import UUID, uuid4

import pytest
from httpx import AsyncClient
from sqlalchemy.ext.asyncio import async_sessionmaker

from app.core.config import settings
from app.core.tz import to_art
from app.main import app
from app.modules.notification.api.dependencies import get_email_sender
from app.modules.notification.infrastructure.fake_email_sender import FakeEmailSender
from app.modules.shift.application import scheduler
from app.modules.shift.application.services import NOT_COVERED_GRACE_NORMAL, ShiftService
from app.modules.verification.domain.entities import Claim
from app.modules.verification.domain.value_objects import ClaimStatus, ClaimType
from app.modules.verification.infrastructure.repositories import SqlAlchemyClaimRepository
from tests.conftest import auth_headers, confirm_email, login, register_user
from tests.conftest import count_queries as _count_queries

pytestmark = pytest.mark.asyncio


@pytest.fixture
def fake_email_sender():
    """Reemplaza el EmailSender real por un doble que captura los envíos
    (mismo patrón que `FakeBillingGateway` en tests/test_subscription.py)."""
    fake = FakeEmailSender()
    app.dependency_overrides[get_email_sender] = lambda: fake
    yield fake
    app.dependency_overrides.pop(get_email_sender, None)


async def _employer_with_company(client: AsyncClient, email: str) -> dict:
    """Empleador con perfil de comercio listo para publicar turnos."""
    headers = await auth_headers(client, "employer", email)
    await client.post(
        "/api/v1/companies/me/profile",
        headers=headers,
        json={"name": "Bar Palermo", "city": "Palermo"},
    )
    return headers


def _shift_payload(**overrides) -> dict:
    # Relativo a "ahora", no una fecha fija — mismo motivo y mismo hallazgo
    # que en tests/test_no_show_and_late_cancellation.py (2026-09-16): un
    # turno de este archivo se usa para probar `/feed`, que desde ADR-0015
    # excluye lo que ya pasó (`list_open`); una fecha fija deja de servir en
    # cuanto el reloj real la alcanza.
        # 15 min, no más: varios tests de este archivo confirman y hacen
    # check-in casi en el mismo instante, y `Shift.check_in()` rechaza
    # un check-in más de `EARLY_CHECKIN_WINDOW` (30 min) ANTES de
    # `start_at`. Con una fecha lejana (se probó con +30 días) esos tests
    # rompían con "todavía no se puede marcar llegada" — 15 min deja el
    # turno cómodamente dentro de esa ventana y sigue siendo "futuro"
    # para el filtro de `list_open` (ADR-0015).
    start = datetime.now(timezone.utc) + timedelta(minutes=15)
    end = start + timedelta(hours=7)
    payload = {
        "position": "mozo",
        "quantity": 1,
        "start_at": start.replace(tzinfo=None).isoformat(),
        "end_at": end.replace(tzinfo=None).isoformat(),
        "pay_amount": "70000.00",
        "tips": True,
        "dress_code": "Camisa negra",
        "urgent": True,
        "city": "Palermo",
    }
    payload.update(overrides)
    return payload


async def test_employer_creates_shift_as_draft(client: AsyncClient):
    headers = await _employer_with_company(client, "emp1@staffya.com")
    response = await client.post(
        "/api/v1/shifts", headers=headers, json=_shift_payload()
    )
    assert response.status_code == 201
    body = response.json()
    assert body["position"] == "mozo"
    assert body["quantity"] == 1
    assert float(body["pay_amount"]) == 70000.0
    assert body["status"] == "borrador"
    assert body["urgent"] is True


async def test_shift_meal_flag_round_trips(client: AsyncClient):
    """El beneficio "comida/perso" (como `tips`) viaja del alta a la respuesta
    y por defecto es False si no se manda."""
    headers = await _employer_with_company(client, "emp_meal@staffya.com")

    with_meal = await client.post(
        "/api/v1/shifts", headers=headers, json=_shift_payload(meal=True)
    )
    assert with_meal.status_code == 201
    assert with_meal.json()["meal"] is True

    without_meal = await client.post(
        "/api/v1/shifts", headers=headers, json=_shift_payload()
    )
    assert without_meal.status_code == 201
    assert without_meal.json()["meal"] is False


async def test_employer_without_company_cannot_publish(client: AsyncClient):
    headers = await auth_headers(client, "employer", "emp_nc@staffya.com")
    response = await client.post(
        "/api/v1/shifts", headers=headers, json=_shift_payload()
    )
    assert response.status_code == 400


async def test_worker_cannot_create_shift(client: AsyncClient):
    headers = await auth_headers(client, "worker", "mozo_s@staffya.com")
    response = await client.post(
        "/api/v1/shifts", headers=headers, json=_shift_payload()
    )
    assert response.status_code == 403


async def test_quantity_greater_than_one_rejected(client: AsyncClient):
    """R1.4: un turno = una persona hasta implementar multi-asignación."""
    headers = await _employer_with_company(client, "emp_qty@staffya.com")
    response = await client.post(
        "/api/v1/shifts", headers=headers, json=_shift_payload(quantity=2)
    )
    assert response.status_code == 422


async def test_invalid_schedule_rejected(client: AsyncClient):
    headers = await _employer_with_company(client, "emp2@staffya.com")
    response = await client.post(
        "/api/v1/shifts",
        headers=headers,
        json=_shift_payload(
            start_at="2026-06-28T20:00:00", end_at="2026-06-28T19:00:00"
        ),
    )
    assert response.status_code == 400


async def test_publish_flow_and_feed(client: AsyncClient):
    headers = await _employer_with_company(client, "emp3@staffya.com")
    created = await client.post(
        "/api/v1/shifts", headers=headers, json=_shift_payload()
    )
    shift_id = created.json()["id"]

    # En borrador todavía no aparece en el feed.
    feed_before = await client.get("/api/v1/shifts/feed", headers=headers)
    assert all(s["id"] != shift_id for s in feed_before.json())

    published = await client.post(
        f"/api/v1/shifts/{shift_id}/publish", headers=headers
    )
    assert published.status_code == 200
    assert published.json()["status"] == "publicado"

    # Ahora sí aparece en el feed.
    feed_after = await client.get("/api/v1/shifts/feed", headers=headers)
    assert any(s["id"] == shift_id for s in feed_after.json())


async def test_cannot_publish_twice(client: AsyncClient):
    headers = await _employer_with_company(client, "emp4@staffya.com")
    created = await client.post(
        "/api/v1/shifts", headers=headers, json=_shift_payload()
    )
    shift_id = created.json()["id"]
    await client.post(f"/api/v1/shifts/{shift_id}/publish", headers=headers)
    second = await client.post(f"/api/v1/shifts/{shift_id}/publish", headers=headers)
    assert second.status_code == 400


async def test_cancel_shift(client: AsyncClient):
    headers = await _employer_with_company(client, "emp5@staffya.com")
    created = await client.post(
        "/api/v1/shifts", headers=headers, json=_shift_payload()
    )
    shift_id = created.json()["id"]
    cancelled = await client.post(f"/api/v1/shifts/{shift_id}/cancel", headers=headers)
    assert cancelled.status_code == 200
    assert cancelled.json()["status"] == "cancelado"


async def test_cannot_edit_after_cancel(client: AsyncClient):
    headers = await _employer_with_company(client, "emp6@staffya.com")
    created = await client.post(
        "/api/v1/shifts", headers=headers, json=_shift_payload()
    )
    shift_id = created.json()["id"]
    await client.post(f"/api/v1/shifts/{shift_id}/cancel", headers=headers)
    update = await client.put(
        f"/api/v1/shifts/{shift_id}",
        headers=headers,
        json=_shift_payload(dress_code="Traje formal"),
    )
    assert update.status_code == 400


async def test_other_company_cannot_see_or_touch_shift(client: AsyncClient):
    headers_a = await _employer_with_company(client, "empA@staffya.com")
    created = await client.post(
        "/api/v1/shifts", headers=headers_a, json=_shift_payload()
    )
    shift_id = created.json()["id"]

    headers_b = await _employer_with_company(client, "empB@staffya.com")
    # No aparece en "mis turnos" del otro comercio.
    mine_b = await client.get("/api/v1/shifts/me", headers=headers_b)
    assert all(s["id"] != shift_id for s in mine_b.json())
    # Y no puede cancelarlo.
    cancel_b = await client.post(
        f"/api/v1/shifts/{shift_id}/cancel", headers=headers_b
    )
    assert cancel_b.status_code == 404


async def test_feed_filters_by_position(client: AsyncClient):
    headers = await _employer_with_company(client, "emp7@staffya.com")
    for position in ("mozo", "bartender"):
        created = await client.post(
            "/api/v1/shifts", headers=headers, json=_shift_payload(position=position)
        )
        await client.post(
            f"/api/v1/shifts/{created.json()['id']}/publish", headers=headers
        )

    feed = await client.get(
        "/api/v1/shifts/feed", headers=headers, params={"position": "bartender"}
    )
    assert feed.status_code == 200
    positions = {s["position"] for s in feed.json()}
    assert positions == {"bartender"}


async def test_feed_filters_by_multiple_positions(client: AsyncClient):
    """`positions` (repetido) filtra por varios puestos a la vez — usado por
    el asistente de IA del trabajador ("turno de mozo, barista o cajero"),
    a diferencia de `position` (uno solo)."""
    headers = await _employer_with_company(client, "emp_multipos@staffya.com")
    for position in ("mozo", "barista", "cajero", "bartender"):
        created = await client.post(
            "/api/v1/shifts",
            headers=headers,
            json=_shift_payload(position=position, city="MultiposCity"),
        )
        await client.post(
            f"/api/v1/shifts/{created.json()['id']}/publish", headers=headers
        )

    feed = await client.get(
        "/api/v1/shifts/feed",
        headers=headers,
        params={"city": "MultiposCity", "positions": ["mozo", "barista", "cajero"]},
    )
    assert feed.status_code == 200
    assert {s["position"] for s in feed.json()} == {"mozo", "barista", "cajero"}


async def test_feed_filters_by_worker_skills(client: AsyncClient):
    """El feed sólo muestra los rubros que el trabajador eligió en su perfil
    (Julieta, 2026-07-30): antes le llegaba de cualquier rubro, aunque no le
    sirviera (a un mozo le aparecía una oferta de cocinero)."""
    employer_headers = await _employer_with_company(client, "emp_skills@staffya.com")
    for position in ("mozo", "cocinero"):
        created = await client.post(
            "/api/v1/shifts",
            headers=employer_headers,
            json=_shift_payload(position=position, city="SkillsCity"),
        )
        await client.post(
            f"/api/v1/shifts/{created.json()['id']}/publish", headers=employer_headers
        )

    # `_worker_with_profile` (abajo) crea el perfil con skills=["mozo"].
    worker_headers, _ = await _worker_with_profile(client, "w_skills@staffya.com")
    feed = await client.get(
        "/api/v1/shifts/feed", headers=worker_headers, params={"city": "SkillsCity"}
    )
    assert feed.status_code == 200
    assert {s["position"] for s in feed.json()} == {"mozo"}

    # Un filtro explícito de `position` sigue funcionando como override manual,
    # aunque no matchee los rubros del perfil.
    override = await client.get(
        "/api/v1/shifts/feed",
        headers=worker_headers,
        params={"city": "SkillsCity", "position": "cocinero"},
    )
    assert override.status_code == 200
    assert {s["position"] for s in override.json()} == {"cocinero"}

    # Un comercio (no es un trabajador con perfil) sigue viendo todo, sin filtrar.
    employer_feed = await client.get(
        "/api/v1/shifts/feed", headers=employer_headers, params={"city": "SkillsCity"}
    )
    assert {s["position"] for s in employer_feed.json()} == {"mozo", "cocinero"}


async def _worker_with_profile(client: AsyncClient, email: str) -> tuple[dict, str]:
    headers = await auth_headers(client, "worker", email)
    profile = await client.post(
        "/api/v1/workers/me/profile",
        headers=headers,
        json={"skills": ["mozo"]},
    )
    return headers, profile.json()["id"]


async def test_assign_confirm_flow(client: AsyncClient):
    employer_headers = await _employer_with_company(client, "emp8@staffya.com")
    created = await client.post(
        "/api/v1/shifts", headers=employer_headers, json=_shift_payload()
    )
    shift_id = created.json()["id"]
    await client.post(f"/api/v1/shifts/{shift_id}/publish", headers=employer_headers)

    worker_headers, worker_profile_id = await _worker_with_profile(
        client, "w_assign@staffya.com"
    )
    assigned = await client.post(
        f"/api/v1/shifts/{shift_id}/assign",
        headers=employer_headers,
        json={"worker_profile_id": worker_profile_id},
    )
    assert assigned.status_code == 200
    assert assigned.json()["status"] == "asignado"
    assert assigned.json()["worker_profile_id"] == worker_profile_id

    confirmed = await client.post(
        f"/api/v1/shifts/{shift_id}/confirm", headers=worker_headers
    )
    assert confirmed.status_code == 200
    assert confirmed.json()["status"] == "confirmado"


async def test_reject_assignment_reopens_search(client: AsyncClient):
    employer_headers = await _employer_with_company(client, "emp9@staffya.com")
    created = await client.post(
        "/api/v1/shifts", headers=employer_headers, json=_shift_payload()
    )
    shift_id = created.json()["id"]
    await client.post(f"/api/v1/shifts/{shift_id}/publish", headers=employer_headers)

    worker_headers, worker_profile_id = await _worker_with_profile(
        client, "w_reject@staffya.com"
    )
    await client.post(
        f"/api/v1/shifts/{shift_id}/assign",
        headers=employer_headers,
        json={"worker_profile_id": worker_profile_id},
    )

    rejected = await client.post(
        f"/api/v1/shifts/{shift_id}/reject", headers=worker_headers
    )
    assert rejected.status_code == 200
    assert rejected.json()["status"] == "buscando_personal"
    assert rejected.json()["worker_profile_id"] is None


async def test_publish_and_assign_set_coverage_timestamps(client: AsyncClient):
    """Métrica de la promesa central (PRODUCT.md, "<10 min"): `publish()`
    marca `published_at` y `assign()` marca `first_assigned_at` la PRIMERA
    vez."""
    employer_headers = await _employer_with_company(client, "emp_coverage@staffya.com")
    created = await client.post(
        "/api/v1/shifts", headers=employer_headers, json=_shift_payload()
    )
    shift_id = created.json()["id"]
    assert created.json()["published_at"] is None
    assert created.json()["first_assigned_at"] is None

    published = await client.post(
        f"/api/v1/shifts/{shift_id}/publish", headers=employer_headers
    )
    assert published.json()["published_at"] is not None
    assert published.json()["first_assigned_at"] is None

    worker_headers, worker_profile_id = await _worker_with_profile(
        client, "w_coverage1@staffya.com"
    )
    assigned = await client.post(
        f"/api/v1/shifts/{shift_id}/assign",
        headers=employer_headers,
        json={"worker_profile_id": worker_profile_id},
    )
    first_assigned_at = assigned.json()["first_assigned_at"]
    assert first_assigned_at is not None

    # Rechaza y se reasigna a otro trabajador: `first_assigned_at` NO se
    # pisa — mide cuánto tardó en encontrar UN candidato, no cuántos
    # reintentos hicieron falta.
    await client.post(f"/api/v1/shifts/{shift_id}/reject", headers=worker_headers)
    other_headers, other_profile_id = await _worker_with_profile(
        client, "w_coverage2@staffya.com"
    )
    reassigned = await client.post(
        f"/api/v1/shifts/{shift_id}/assign",
        headers=employer_headers,
        json={"worker_profile_id": other_profile_id},
    )
    assert reassigned.json()["first_assigned_at"] == first_assigned_at


async def test_worker_cancel_confirmed_shift_reopens_search(client: AsyncClient):
    """ADR-0004: el trabajador puede cancelar su asignación sólo desde
    CONFIRMADO; el turno vuelve a buscar personal, pierde el trabajador
    asignado, reaparece en el feed, incrementa `cancellations` del
    trabajador y notifica al comercio."""
    employer_headers = await _employer_with_company(client, "emp_wcancel@staffya.com")
    created = await client.post(
        "/api/v1/shifts",
        headers=employer_headers,
        json=_shift_payload(city="WorkerCancelCity"),
    )
    shift_id = created.json()["id"]
    await client.post(f"/api/v1/shifts/{shift_id}/publish", headers=employer_headers)

    worker_headers, worker_profile_id = await _worker_with_profile(
        client, "w_cancel@staffya.com"
    )
    await client.post(
        f"/api/v1/shifts/{shift_id}/assign",
        headers=employer_headers,
        json={"worker_profile_id": worker_profile_id},
    )
    await client.post(f"/api/v1/shifts/{shift_id}/confirm", headers=worker_headers)

    cancelled = await client.post(
        f"/api/v1/shifts/{shift_id}/worker-cancel", headers=worker_headers
    )
    assert cancelled.status_code == 200
    body = cancelled.json()
    assert body["status"] == "buscando_personal"
    assert body["worker_profile_id"] is None

    # Vuelve a aparecer en el feed.
    feed = await client.get(
        "/api/v1/shifts/feed",
        headers=employer_headers,
        params={"city": "WorkerCancelCity"},
    )
    assert any(s["id"] == shift_id for s in feed.json())

    # Se registra la cancelación en el perfil del trabajador.
    profile = await client.get("/api/v1/workers/me/profile", headers=worker_headers)
    assert profile.json()["cancellations"] == 1

    # El comercio recibe una notificación de que el turno se reabrió.
    notifications = await client.get("/api/v1/notifications", headers=employer_headers)
    assert any(n["type"] == "shift_reopened" for n in notifications.json())


async def test_worker_cannot_cancel_before_confirming(client: AsyncClient):
    """Sólo desde CONFIRMADO: en ASIGNADO todavía no puede "cancelar" (eso
    es `reject`)."""
    employer_headers = await _employer_with_company(client, "emp_wcancel2@staffya.com")
    created = await client.post(
        "/api/v1/shifts", headers=employer_headers, json=_shift_payload()
    )
    shift_id = created.json()["id"]
    await client.post(f"/api/v1/shifts/{shift_id}/publish", headers=employer_headers)

    worker_headers, worker_profile_id = await _worker_with_profile(
        client, "w_cancel2@staffya.com"
    )
    await client.post(
        f"/api/v1/shifts/{shift_id}/assign",
        headers=employer_headers,
        json={"worker_profile_id": worker_profile_id},
    )

    response = await client.post(
        f"/api/v1/shifts/{shift_id}/worker-cancel", headers=worker_headers
    )
    assert response.status_code == 400


async def test_other_worker_cannot_cancel_someone_elses_confirmed_shift(
    client: AsyncClient,
):
    employer_headers = await _employer_with_company(client, "emp_wcancel3@staffya.com")
    created = await client.post(
        "/api/v1/shifts", headers=employer_headers, json=_shift_payload()
    )
    shift_id = created.json()["id"]
    await client.post(f"/api/v1/shifts/{shift_id}/publish", headers=employer_headers)

    worker_headers, worker_profile_id = await _worker_with_profile(
        client, "w_cancel3@staffya.com"
    )
    await client.post(
        f"/api/v1/shifts/{shift_id}/assign",
        headers=employer_headers,
        json={"worker_profile_id": worker_profile_id},
    )
    await client.post(f"/api/v1/shifts/{shift_id}/confirm", headers=worker_headers)

    other_headers, _ = await _worker_with_profile(client, "w_cancel_other@staffya.com")
    response = await client.post(
        f"/api/v1/shifts/{shift_id}/worker-cancel", headers=other_headers
    )
    assert response.status_code == 404


async def test_worker_sees_assigned_shifts_in_mine(client: AsyncClient):
    employer_headers = await _employer_with_company(client, "emp11@staffya.com")
    created = await client.post(
        "/api/v1/shifts", headers=employer_headers, json=_shift_payload()
    )
    shift_id = created.json()["id"]
    await client.post(f"/api/v1/shifts/{shift_id}/publish", headers=employer_headers)

    worker_headers, worker_profile_id = await _worker_with_profile(
        client, "w_mine@staffya.com"
    )

    mine_before = await client.get("/api/v1/shifts/mine", headers=worker_headers)
    assert mine_before.json() == []

    await client.post(
        f"/api/v1/shifts/{shift_id}/assign",
        headers=employer_headers,
        json={"worker_profile_id": worker_profile_id},
    )

    mine_after = await client.get("/api/v1/shifts/mine", headers=worker_headers)
    assert any(s["id"] == shift_id for s in mine_after.json())


async def test_other_worker_cannot_confirm_someone_elses_assignment(
    client: AsyncClient,
):
    employer_headers = await _employer_with_company(client, "emp10@staffya.com")
    created = await client.post(
        "/api/v1/shifts", headers=employer_headers, json=_shift_payload()
    )
    shift_id = created.json()["id"]
    await client.post(f"/api/v1/shifts/{shift_id}/publish", headers=employer_headers)

    _assigned_headers, worker_profile_id = await _worker_with_profile(
        client, "w_owner@staffya.com"
    )
    await client.post(
        f"/api/v1/shifts/{shift_id}/assign",
        headers=employer_headers,
        json={"worker_profile_id": worker_profile_id},
    )

    other_headers, _ = await _worker_with_profile(client, "w_other@staffya.com")
    response = await client.post(
        f"/api/v1/shifts/{shift_id}/confirm", headers=other_headers
    )
    assert response.status_code == 404


async def _assigned_shift(
    client: AsyncClient, employer_headers: dict, worker_profile_id: str, **overrides
) -> str:
    """Crea, publica y asigna un turno al trabajador dado; devuelve su id."""
    created = await client.post(
        "/api/v1/shifts", headers=employer_headers, json=_shift_payload(**overrides)
    )
    shift_id = created.json()["id"]
    await client.post(f"/api/v1/shifts/{shift_id}/publish", headers=employer_headers)
    await client.post(
        f"/api/v1/shifts/{shift_id}/assign",
        headers=employer_headers,
        json={"worker_profile_id": worker_profile_id},
    )
    return shift_id


async def test_confirm_refused_when_overlaps_with_confirmed_shift(client: AsyncClient):
    """Regla de doble turno: no se puede confirmar un turno que se superpone
    en horario con otro turno propio ya CONFIRMADO."""
    employer_headers = await _employer_with_company(client, "emp_overlap1@staffya.com")
    worker_headers, worker_profile_id = await _worker_with_profile(
        client, "w_overlap1@staffya.com"
    )

    shift_a = await _assigned_shift(
        client,
        employer_headers,
        worker_profile_id,
        start_at="2026-07-01T20:00:00",
        end_at="2026-07-02T02:00:00",
    )
    shift_b = await _assigned_shift(
        client,
        employer_headers,
        worker_profile_id,
        start_at="2026-07-01T22:00:00",  # se solapa con shift_a
        end_at="2026-07-02T04:00:00",
    )

    confirmed_a = await client.post(
        f"/api/v1/shifts/{shift_a}/confirm", headers=worker_headers
    )
    assert confirmed_a.status_code == 200
    assert confirmed_a.json()["status"] == "confirmado"

    refused = await client.post(
        f"/api/v1/shifts/{shift_b}/confirm", headers=worker_headers
    )
    assert refused.status_code == 400
    assert "superpone" in refused.json()["detail"]

    # shift_b sigue asignado (no confirmado): la refusión no lo tocó.
    still_assigned = await client.get(f"/api/v1/shifts/{shift_b}", headers=employer_headers)
    assert still_assigned.json()["status"] == "asignado"


async def test_confirm_succeeds_and_withdraws_overlapping_pending_applications(
    client: AsyncClient,
):
    """Al confirmar sin conflicto, las postulaciones PENDIENTE propias que se
    solapan en horario se retiran solas (RETIRADA); las que no se solapan
    quedan intactas (PENDIENTE)."""
    employer_headers = await _employer_with_company(client, "emp_overlap2@staffya.com")
    worker_headers, worker_profile_id = await _worker_with_profile(
        client, "w_overlap2@staffya.com"
    )

    shift_a = await _assigned_shift(
        client,
        employer_headers,
        worker_profile_id,
        start_at="2026-07-01T20:00:00",
        end_at="2026-07-02T02:00:00",
        city="OverlapA",
    )

    # Turno C: se solapa con A, sólo postulación (PENDIENTE, sin asignar).
    created_c = await client.post(
        "/api/v1/shifts",
        headers=employer_headers,
        json=_shift_payload(
            start_at="2026-07-01T23:00:00",
            end_at="2026-07-02T03:00:00",
            city="OverlapC",
        ),
    )
    shift_c = created_c.json()["id"]
    await client.post(f"/api/v1/shifts/{shift_c}/publish", headers=employer_headers)
    applied_c = await client.post(
        f"/api/v1/applications/shifts/{shift_c}", headers=worker_headers
    )
    application_c_id = applied_c.json()["id"]

    # Turno D: no se solapa con A, sólo postulación (PENDIENTE).
    created_d = await client.post(
        "/api/v1/shifts",
        headers=employer_headers,
        json=_shift_payload(
            start_at="2026-07-03T10:00:00",
            end_at="2026-07-03T14:00:00",
            city="OverlapD",
        ),
    )
    shift_d = created_d.json()["id"]
    await client.post(f"/api/v1/shifts/{shift_d}/publish", headers=employer_headers)
    applied_d = await client.post(
        f"/api/v1/applications/shifts/{shift_d}", headers=worker_headers
    )
    application_d_id = applied_d.json()["id"]

    confirmed_a = await client.post(
        f"/api/v1/shifts/{shift_a}/confirm", headers=worker_headers
    )
    assert confirmed_a.status_code == 200

    mine = await client.get("/api/v1/applications/mine", headers=worker_headers)
    by_id = {a["id"]: a["status"] for a in mine.json()}
    assert by_id[application_c_id] == "retirada"
    assert by_id[application_d_id] == "pendiente"


async def test_confirm_two_non_overlapping_shifts_both_succeed(client: AsyncClient):
    """Dos turnos propios sin solapamiento de horario: ambos se pueden
    confirmar sin problema (no es "un solo turno confirmado a la vez", es
    "sin superposición de horario")."""
    employer_headers = await _employer_with_company(client, "emp_overlap3@staffya.com")
    worker_headers, worker_profile_id = await _worker_with_profile(
        client, "w_overlap3@staffya.com"
    )

    shift_e = await _assigned_shift(
        client,
        employer_headers,
        worker_profile_id,
        start_at="2026-07-05T10:00:00",
        end_at="2026-07-05T14:00:00",
    )
    shift_f = await _assigned_shift(
        client,
        employer_headers,
        worker_profile_id,
        start_at="2026-07-05T16:00:00",
        end_at="2026-07-05T20:00:00",
    )

    confirmed_e = await client.post(
        f"/api/v1/shifts/{shift_e}/confirm", headers=worker_headers
    )
    assert confirmed_e.status_code == 200
    assert confirmed_e.json()["status"] == "confirmado"

    confirmed_f = await client.post(
        f"/api/v1/shifts/{shift_f}/confirm", headers=worker_headers
    )
    assert confirmed_f.status_code == 200
    assert confirmed_f.json()["status"] == "confirmado"


async def test_feed_pagination(client: AsyncClient):
    """R2.1: `/shifts/feed` pagina con `limit`/`offset` sin cambiar el shape
    de la respuesta (sigue siendo una lista simple)."""
    headers = await _employer_with_company(client, "emp_pag@staffya.com")
    # 5 turnos = el tope del plan inicial (5/mes, ADR-0020): se
    # sube a `pro` (ilimitado) para no acoplar este test de paginación al
    # gating de capacidad, que se cubre en tests/test_subscription.py.
    await client.post(
        "/api/v1/subscription/subscribe", headers=headers, json={"plan_code": "pro"}
    )
    created_ids = []
    for i in range(5):
        created = await client.post(
            "/api/v1/shifts",
            headers=headers,
            json=_shift_payload(city=f"PagCity{i}"),
        )
        shift_id = created.json()["id"]
        await client.post(f"/api/v1/shifts/{shift_id}/publish", headers=headers)
        created_ids.append(shift_id)

    def _ours(payload: list[dict]) -> list[str]:
        return [s["id"] for s in payload if s["id"] in created_ids]

    first_page = await client.get(
        "/api/v1/shifts/feed", headers=headers, params={"limit": 2, "offset": 0}
    )
    assert first_page.status_code == 200
    first_ids = _ours(first_page.json())
    assert len(first_ids) == 2

    second_page = await client.get(
        "/api/v1/shifts/feed", headers=headers, params={"limit": 3, "offset": 2}
    )
    assert second_page.status_code == 200
    second_ids = _ours(second_page.json())

    # Sin solapamiento entre páginas y unión = todo lo creado (paginación
    # real en SQL, no slicing en memoria de una lista ya completa).
    assert set(first_ids).isdisjoint(second_ids)
    assert set(first_ids) | set(second_ids) == set(created_ids)

    # `limit` fuera de rango (tope 100) es rechazado por la ruta.
    invalid = await client.get(
        "/api/v1/shifts/feed", headers=headers, params={"limit": 101}
    )
    assert invalid.status_code == 422


async def test_feed_resolves_company_info_in_constant_queries(
    client: AsyncClient, session_factory: async_sessionmaker
):
    """P3 (docs/audits/PERFORMANCE_REPORT.md): `_with_company_info` batchea la
    resolución de nombre/logo de comercio con `list_by_ids` (1 query),
    en vez de 1 `get_by_id` por comercio DISTINTO en la página. Con 6
    comercios distintos publicando 1 turno cada uno, el número de queries
    que dispara `GET /shifts/feed` no debe crecer con la cantidad de
    comercios: antes de este fix eran 6 queries de comercio (una por
    empresa distinta) + el resto; ahora es 1 sola, sin importar cuántas
    empresas distintas aparezcan en el feed."""
    worker_headers, _ = await _worker_with_profile(client, "w_feed_batch@staffya.com")

    n_companies = 6
    for i in range(n_companies):
        employer_headers = await _employer_with_company(
            client, f"emp_feed_batch{i}@staffya.com"
        )
        created = await client.post(
            "/api/v1/shifts",
            headers=employer_headers,
            json=_shift_payload(city=f"BatchCity{i}"),
        )
        shift_id = created.json()["id"]
        await client.post(f"/api/v1/shifts/{shift_id}/publish", headers=employer_headers)

    with _count_queries(session_factory) as counter:
        feed = await client.get(
            "/api/v1/shifts/feed",
            headers=worker_headers,
            params={"limit": 100},
        )
    assert feed.status_code == 200
    assert len([s for s in feed.json() if s["city"] and s["city"].startswith("BatchCity")]) == (
        n_companies
    )

    # Antes del fix: >= n_companies queries de `company_profiles` (una por
    # comercio distinto) además de la del propio feed y la de auth. Ahora:
    # 1 query de auth (`/auth/me` vía token) + 1 de feed + 1 de
    # `list_by_ids` + 1 de `verified_business_user_ids` (ADR-0011, batcheada
    # igual que `list_by_ids` — no una por comercio) + 1 de
    # `hourly_pay_samples` (ADR-0012, el pago de referencia: también
    # batcheada, UNA para todas las combinaciones de puesto/ciudad de la
    # página) = 5, constante sin importar cuántos comercios distintos haya.
    # Se deja margen (<=6) para no acoplar el test a un detalle interno de la
    # dependencia de auth.
    #
    # Lo que este test protege NO es el número sino que sea CONSTANTE: acá
    # hay 6 comercios en 6 ciudades distintas, así que cualquier resolución
    # "una por comercio" o "una por combinación" daría >=11 y rompería.
    assert counter["n"] <= 6, (
        f"se esperaban <=6 queries (constante, no una por comercio distinto), "
        f"se hicieron {counter['n']}"
    )


async def test_feed_shows_company_verified_for_business_claim(
    client: AsyncClient, session_factory: async_sessionmaker
):
    """ADR-0011: el feed marca `company_verified` cuando el dueño del
    comercio tiene un claim `negocio_verificado` aprobado — no cuando no lo
    tiene. Sin flujo de envío/admin-UI todavía, el claim se inserta directo
    con el repositorio (simula el resultado de una futura revisión, no un
    endpoint que ya exista)."""
    await register_user(client, email="emp_verified@staffya.com", role="employer")
    tokens_a = await login(client, "emp_verified@staffya.com")
    headers_a = {"Authorization": f"Bearer {tokens_a['access_token']}"}
    user_id_a = tokens_a["user"]["id"]
    await client.post(
        "/api/v1/companies/me/profile",
        headers=headers_a,
        json={"name": "Bar Verificado", "city": "Palermo"},
    )
    created_a = await client.post(
        "/api/v1/shifts", headers=headers_a, json=_shift_payload(city="VerifCity")
    )
    await client.post(f"/api/v1/shifts/{created_a.json()['id']}/publish", headers=headers_a)

    headers_b = await _employer_with_company(client, "emp_unverified@staffya.com")
    created_b = await client.post(
        "/api/v1/shifts", headers=headers_b, json=_shift_payload(city="UnverifCity")
    )
    await client.post(f"/api/v1/shifts/{created_b.json()['id']}/publish", headers=headers_b)

    async with session_factory() as session:
        repo = SqlAlchemyClaimRepository(session)
        await repo.add(
            Claim(
                user_id=UUID(user_id_a),
                claim_type=ClaimType.NEGOCIO_VERIFICADO,
                status=ClaimStatus.VERIFICADA,
                decided_at=datetime.now(timezone.utc),
            )
        )

    worker_headers, _ = await _worker_with_profile(client, "w_trust_feed@staffya.com")
    feed = await client.get(
        "/api/v1/shifts/feed", headers=worker_headers, params={"limit": 100}
    )
    by_city = {s["city"]: s["company_verified"] for s in feed.json()}
    assert by_city["VerifCity"] is True
    assert by_city["UnverifCity"] is False


# --- Vista pública del turno (sin autenticación, para compartir) ----------


async def test_public_shift_published_returns_only_safe_fields(client: AsyncClient):
    headers = await _employer_with_company(client, "emp_pub1@staffya.com")
    created = await client.post(
        "/api/v1/shifts",
        headers=headers,
        json=_shift_payload(
            city="Palermo",
            address="Av. Publica 1234",
            dress_code="Camisa negra",
            description="Instrucciones internas para el candidato",
        ),
    )
    shift_id = created.json()["id"]
    await client.post(f"/api/v1/shifts/{shift_id}/publish", headers=headers)

    # Sin ningún header de auth: la vista pública no requiere sesión.
    response = await client.get(f"/api/v1/shifts/{shift_id}/public")
    assert response.status_code == 200
    body = response.json()

    # Campos seguros presentes.
    assert body["id"] == shift_id
    assert body["position"] == "mozo"
    assert body["city"] == "Palermo"
    # La dirección escrita de un turno en el local es pública (Julieta,
    # 2026-11-27); las coordenadas exactas, no.
    assert body["address"] == "Av. Publica 1234"
    assert float(body["pay_amount"]) == 70000.0
    assert body["currency"] == "ARS"
    assert body["company_name"] == "Bar Palermo"
    assert "start_at" in body
    assert "end_at" in body
    # Las condiciones del turno sí van (Julieta, 2026-09-22): es con lo que
    # alguien que llega por WhatsApp decide si registrarse.
    assert body["dress_code"] == "Camisa negra"
    assert body["tips"] is True
    assert body["meal"] is False
    assert body["urgent"] is True

    # Campos sensibles/internos explícitamente ausentes. La descripción libre
    # sigue afuera: la escribe el comercio y puede traer un teléfono.
    sensitive_fields = {
        "company_id",
        "worker_profile_id",
        "latitude",
        "longitude",
        "description",
        "title",
        "quantity",
        "check_in_latitude",
        "check_in_longitude",
        "check_in_at",
        "check_out_latitude",
        "check_out_longitude",
        "check_out_at",
        "paid_at",
        "status",
        "company_logo_url",
        "created_at",
    }
    assert sensitive_fields.isdisjoint(body.keys())


async def test_public_shift_in_draft_returns_404(client: AsyncClient):
    headers = await _employer_with_company(client, "emp_pub2@staffya.com")
    created = await client.post(
        "/api/v1/shifts", headers=headers, json=_shift_payload()
    )
    shift_id = created.json()["id"]

    response = await client.get(f"/api/v1/shifts/{shift_id}/public")
    assert response.status_code == 404


async def test_public_shift_cancelled_draft_returns_404(client: AsyncClient):
    """Un borrador que se canceló sin publicarse nunca estuvo a la vista: sigue
    siendo 404, igual que un id que no existe."""
    headers = await _employer_with_company(client, "emp_pub2b@staffya.com")
    created = await client.post(
        "/api/v1/shifts", headers=headers, json=_shift_payload()
    )
    shift_id = created.json()["id"]
    cancelled = await client.post(f"/api/v1/shifts/{shift_id}/cancel", headers=headers)
    assert cancelled.json()["status"] == "cancelado"

    response = await client.get(f"/api/v1/shifts/{shift_id}/public")
    assert response.status_code == 404


async def test_public_shift_nonexistent_id_returns_404(client: AsyncClient):
    response = await client.get(f"/api/v1/shifts/{uuid4()}/public")
    assert response.status_code == 404


def _assert_no_longer_available(response) -> None:
    """«Ya no disponible»: 410 y nada más que el mensaje. Ni un dato del
    turno, del comercio o de quien lo tomó; y sin caché, porque un turno
    asignado puede volver a abrirse."""
    assert response.status_code == 410
    assert response.json() == {"detail": "Este turno ya no está disponible"}
    assert response.headers["cache-control"] == "no-cache"


async def test_public_shift_reopened_is_visible(client: AsyncClient):
    """Un turno reabierto (la persona asignada lo rechazó) vuelve a buscar
    gente: el Inicio lo ofrece, así que su página pública tiene que abrirse.
    Antes sólo respondía en PUBLICADO y el turno reabierto daba 404."""
    employer_headers = await _employer_with_company(client, "emp_pub4@staffya.com")
    worker_headers, worker_profile_id = await _worker_with_profile(
        client, "w_pub4@staffya.com"
    )
    shift_id = await _assigned_shift(client, employer_headers, worker_profile_id)
    rejected = await client.post(
        f"/api/v1/shifts/{shift_id}/reject", headers=worker_headers
    )
    assert rejected.json()["status"] == "buscando_personal"

    response = await client.get(f"/api/v1/shifts/{shift_id}/public")
    assert response.status_code == 200
    body = response.json()
    assert body["id"] == shift_id
    assert body["company_name"] == "Bar Palermo"
    # La vista pública sigue sin decir nada de quién lo había tomado.
    assert "worker_profile_id" not in body
    assert "status" not in body

    # Y es el mismo turno que ofrece el Inicio.
    other_headers, _ = await _worker_with_profile(client, "w_pub4b@staffya.com")
    feed = await client.get("/api/v1/shifts/feed", headers=other_headers)
    assert shift_id in [s["id"] for s in feed.json()]


async def test_public_shift_assigned_is_no_longer_available(client: AsyncClient):
    employer_headers = await _employer_with_company(client, "emp_pub5@staffya.com")
    worker_headers, worker_profile_id = await _worker_with_profile(
        client, "w_pub5@staffya.com"
    )
    shift_id = await _assigned_shift(client, employer_headers, worker_profile_id)

    _assert_no_longer_available(await client.get(f"/api/v1/shifts/{shift_id}/public"))

    # Confirmado (ya tomado del todo) responde lo mismo.
    confirmed = await client.post(
        f"/api/v1/shifts/{shift_id}/confirm", headers=worker_headers
    )
    assert confirmed.json()["status"] == "confirmado"
    _assert_no_longer_available(await client.get(f"/api/v1/shifts/{shift_id}/public"))


async def test_public_shift_cancelled_is_no_longer_available(client: AsyncClient):
    headers = await _employer_with_company(client, "emp_pub3@staffya.com")
    created = await client.post(
        "/api/v1/shifts", headers=headers, json=_shift_payload()
    )
    shift_id = created.json()["id"]
    await client.post(f"/api/v1/shifts/{shift_id}/publish", headers=headers)
    await client.post(f"/api/v1/shifts/{shift_id}/cancel", headers=headers)

    _assert_no_longer_available(await client.get(f"/api/v1/shifts/{shift_id}/public"))


async def test_public_shift_past_start_is_no_longer_available(client: AsyncClient):
    """Publicado y con la hora ya pasada: el Inicio dejó de ofrecerlo
    (`list_open`), así que la página pública tampoco lo muestra como abierto,
    aunque el scheduler todavía no lo haya pasado a «no cubierto»."""
    headers = await _employer_with_company(client, "emp_pub6@staffya.com")
    start = datetime.now(timezone.utc).replace(tzinfo=None) - timedelta(minutes=5)
    end = start + timedelta(hours=6)
    created = await client.post(
        "/api/v1/shifts",
        headers=headers,
        json=_shift_payload(start_at=start.isoformat(), end_at=end.isoformat()),
    )
    shift_id = created.json()["id"]
    published = await client.post(f"/api/v1/shifts/{shift_id}/publish", headers=headers)
    assert published.json()["status"] == "publicado"

    _assert_no_longer_available(await client.get(f"/api/v1/shifts/{shift_id}/public"))


async def test_public_shift_not_covered_is_no_longer_available(
    client: AsyncClient, session_factory, monkeypatch
):
    """Pasada la gracia, el scheduler lo resuelve como «no cubierto» (ADR-0015):
    fue público y ya no está abierto."""
    monkeypatch.setattr(scheduler, "AsyncSessionLocal", session_factory)
    headers = await _employer_with_company(client, "emp_pub7@staffya.com")
    start = (
        datetime.now(timezone.utc).replace(tzinfo=None)
        - NOT_COVERED_GRACE_NORMAL
        - timedelta(minutes=1)
    )
    created = await client.post(
        "/api/v1/shifts",
        headers=headers,
        json=_shift_payload(
            start_at=start.isoformat(),
            end_at=(start + timedelta(hours=6)).isoformat(),
            urgent=False,
        ),
    )
    shift_id = created.json()["id"]
    await client.post(f"/api/v1/shifts/{shift_id}/publish", headers=headers)
    await scheduler.run_coverage_check()
    resolved = await client.get(f"/api/v1/shifts/{shift_id}", headers=headers)
    assert resolved.json()["status"] == "no_cubierto"

    _assert_no_longer_available(await client.get(f"/api/v1/shifts/{shift_id}/public"))


async def test_assign_worker_sends_acceptance_email(
    client: AsyncClient, fake_email_sender: FakeEmailSender, session_factory
):
    """Al aceptar (asignar) un trabajador, se le manda un email best-effort
    avisándole (además de la notificación in-app existente)."""
    employer_headers = await _employer_with_company(client, "emp_email@staffya.com")
    # El mail de confirmación le salió: para publicar tiene que confirmar.
    await confirm_email(session_factory, "emp_email@staffya.com")
    created = await client.post(
        "/api/v1/shifts", headers=employer_headers, json=_shift_payload()
    )
    shift_id = created.json()["id"]
    await client.post(f"/api/v1/shifts/{shift_id}/publish", headers=employer_headers)

    _worker_headers, worker_profile_id = await _worker_with_profile(
        client, "w_email@staffya.com"
    )
    assigned = await client.post(
        f"/api/v1/shifts/{shift_id}/assign",
        headers=employer_headers,
        json={"worker_profile_id": worker_profile_id},
    )
    assert assigned.status_code == 200

    # 2 verificaciones de email (registro del comercio + del trabajador) + 1
    # de aceptación.
    assert len(fake_email_sender.sent) == 3
    sent = fake_email_sender.sent[-1]
    assert sent.to == "w_email@staffya.com"
    # Un verbo por acto (voz de la app, 2026-11-28): el local elige.
    assert sent.subject == "Te eligieron: Mozo/a. Falta que confirmes"
    # El nombre del comercio es texto libre de quien se registra: va adentro
    # del mail, no en el asunto.
    assert "Bar Palermo" not in sent.subject
    # El puesto como lo lee una persona, no el identificador ("mozo").
    assert "Mozo/a" in sent.subject
    assert "Bar Palermo" in sent.html
    # La hora sale en hora argentina: la base guarda UTC y el mail decía la
    # hora UTC (un turno de las 20:00 llegaba como "23:00").
    shift = created.json()
    start_art = to_art(datetime.fromisoformat(shift["start_at"]))
    assert f"{start_art:%H:%M}" in sent.html
    # Con la marca de Oído, no un `<p>` suelto.
    assert sent.html.lstrip().startswith("<!doctype html>")


async def test_assign_worker_does_not_fail_if_email_sender_explodes(
    client: AsyncClient, fake_email_sender: FakeEmailSender
):
    """Best-effort real: si el proveedor de email explota, la asignación del
    turno igual se confirma (nunca debe romper el flujo de negocio)."""
    fake_email_sender.raise_on_send = True

    employer_headers = await _employer_with_company(client, "emp_explode@staffya.com")
    created = await client.post(
        "/api/v1/shifts", headers=employer_headers, json=_shift_payload()
    )
    shift_id = created.json()["id"]
    await client.post(f"/api/v1/shifts/{shift_id}/publish", headers=employer_headers)

    _worker_headers, worker_profile_id = await _worker_with_profile(
        client, "w_explode@staffya.com"
    )
    assigned = await client.post(
        f"/api/v1/shifts/{shift_id}/assign",
        headers=employer_headers,
        json={"worker_profile_id": worker_profile_id},
    )
    assert assigned.status_code == 200
    assert assigned.json()["status"] == "asignado"


async def test_publicar_avisa_a_los_trabajadores_cercanos(client: AsyncClient):
    """El aviso que cierra el circuito del marketplace.

    Antes, publicar un turno no le avisaba a NADIE: sólo se cubría si algún
    trabajador casualmente abría la app y scrolleaba el feed, con lo cual la
    misión del producto ("cubrir en menos de 10 minutos") dependía del azar.
    """
    # Un trabajador disponible del mismo oficio que el turno.
    worker_headers = await auth_headers(client, "worker", "cercano@staffya.com")
    await client.post(
        "/api/v1/workers/me/profile",
        headers=worker_headers,
        json={
            "city": "Palermo",
            "skills": ["mozo"],
            "years_experience": 3,
            "is_available": True,
        },
    )
    # Sin notificaciones antes de que se publique nada.
    antes = await client.get("/api/v1/notifications", headers=worker_headers)
    assert antes.json() == []

    employer_headers = await _employer_with_company(client, "avisa@staffya.com")
    created = await client.post(
        "/api/v1/shifts", headers=employer_headers, json=_shift_payload()
    )
    shift_id = created.json()["id"]

    published = await client.post(
        f"/api/v1/shifts/{shift_id}/publish", headers=employer_headers
    )
    assert published.status_code == 200

    # Al trabajador le llegó el aviso, y abre el turno (donde puede postularse):
    # con el Inicio abierto, un link a /feed no hacía nada al tocarlo.
    despues = await client.get("/api/v1/notifications", headers=worker_headers)
    avisos = [n for n in despues.json() if n["type"] == "urgent_shift_nearby"]
    assert len(avisos) == 1
    assert avisos[0]["link"] == f"/turno/{shift_id}"
    assert "Bar Palermo" in avisos[0]["message"]
    # El turno de `_shift_payload` es urgente: el aviso lo dice desde la
    # primera tanda.
    assert avisos[0]["title"].startswith("¡Urgente!")


async def test_publicar_turno_no_urgente_avisa_sin_decir_urgente(client: AsyncClient):
    """Contracara del anterior: un turno común, para dentro de unos días, no se
    anuncia como urgente (si todo dice "¡Urgente!", nada lo es)."""
    worker_headers = await auth_headers(client, "worker", "cercano2@staffya.com")
    await client.post(
        "/api/v1/workers/me/profile",
        headers=worker_headers,
        json={
            "city": "Palermo",
            "skills": ["mozo"],
            "years_experience": 3,
            "is_available": True,
        },
    )

    employer_headers = await _employer_with_company(client, "avisa3@staffya.com")
    created = await client.post(
        "/api/v1/shifts",
        headers=employer_headers,
        json=_shift_payload(
            urgent=False,
            start_at=(datetime.now(timezone.utc) + timedelta(days=2)).isoformat(),
            end_at=(datetime.now(timezone.utc) + timedelta(days=2, hours=7)).isoformat(),
        ),
    )
    await client.post(
        f"/api/v1/shifts/{created.json()['id']}/publish", headers=employer_headers
    )

    recibidas = await client.get("/api/v1/notifications", headers=worker_headers)
    avisos = [n for n in recibidas.json() if n["type"] == "new_shift_nearby"]
    assert len(avisos) == 1
    assert "Urgente" not in avisos[0]["title"]


async def test_publicar_no_avisa_a_trabajadores_de_otro_oficio(client: AsyncClient):
    """El aviso es señal, no ruido: a un cocinero no le llega un turno de mozo."""
    otro = await auth_headers(client, "worker", "cocinero@staffya.com")
    await client.post(
        "/api/v1/workers/me/profile",
        headers=otro,
        json={
            "city": "Palermo",
            "skills": ["cocinero"],
            "years_experience": 5,
            "is_available": True,
        },
    )

    employer_headers = await _employer_with_company(client, "avisa2@staffya.com")
    created = await client.post(
        "/api/v1/shifts", headers=employer_headers, json=_shift_payload()
    )
    await client.post(
        f"/api/v1/shifts/{created.json()['id']}/publish", headers=employer_headers
    )

    recibidas = await client.get("/api/v1/notifications", headers=otro)
    assert [n for n in recibidas.json() if n["type"] == "new_shift_nearby"] == []


async def test_create_event_publishes_all_roles_with_shared_event_id(client: AsyncClient):
    """Publicar para un evento: un formulario, varios roles, cada uno un
    turno individual (quantity=1, ADR-0003 intacto) pero agrupados por
    `event_id`."""
    headers = await _employer_with_company(client, "evento1@staffya.com")
    response = await client.post(
        "/api/v1/shifts/events",
        headers=headers,
        json={
            "name": "Boda Martínez",
            "start_at": "2026-09-10T20:00:00",
            "end_at": "2026-09-11T02:00:00",
            "city": "Palermo",
            "latitude": -34.5875,
            "longitude": -58.43,
            "roles": [
                {"position": "mozo", "count": 2, "pay_amount": "50000.00"},
                {"position": "bartender", "count": 1, "pay_amount": "60000.00"},
            ],
        },
    )
    assert response.status_code == 201
    body = response.json()
    assert body["requested"] == 3
    assert len(body["shifts"]) == 3

    positions = sorted(s["position"] for s in body["shifts"])
    assert positions == ["bartender", "mozo", "mozo"]
    for shift in body["shifts"]:
        assert shift["quantity"] == 1
        assert shift["status"] == "publicado"
        assert shift["event_id"] == body["event_id"]
        assert shift["event_name"] == "Boda Martínez"


def _event_payload(**overrides) -> dict:
    start = datetime.now(timezone.utc).replace(tzinfo=None) + timedelta(days=10)
    payload = {
        "name": "Boda Martínez",
        "start_at": start.isoformat(),
        "end_at": (start + timedelta(hours=6)).isoformat(),
        "roles": [{"position": "mozo", "count": 2, "pay_amount": "50000.00"}],
    }
    payload.update(overrides)
    return payload


async def test_create_event_sin_zona_se_rechaza_con_422(client: AsyncClient):
    """Un evento sin ciudad ni coordenadas no se publica: los turnos saldrían
    con «Ubicación a confirmar» y nadie cercano recibiría el aviso. Hacen falta
    ciudad (lo que se muestra) Y coordenadas (lo que mide la cercanía): con una
    sola el síntoma sigue. La regla vive en la API para no depender de que el
    formulario la respete."""
    headers = await _employer_with_company(client, "evento-sin-zona@staffya.com")
    for zona in (
        {},
        {"city": None, "latitude": None, "longitude": None},
        {"city": "   ", "latitude": -34.58, "longitude": -58.43},  # ciudad en blanco
        {"city": "Palermo"},  # sólo ciudad: el aviso a cercanos no tendría con qué medir
        {"latitude": -34.58, "longitude": -58.43},  # sólo coordenadas: «Ubicación a confirmar»
        {"city": "Palermo", "latitude": -34.58},  # coordenadas a medias
    ):
        response = await client.post(
            "/api/v1/shifts/events", headers=headers, json=_event_payload(**zona)
        )
        assert response.status_code == 422, zona
        mensaje = response.json()["detail"][0]["msg"]
        assert mensaje.startswith("Elegí la zona del evento")

    # No quedó ningún turno a medias.
    mine = await client.get("/api/v1/shifts/me", headers=headers)
    assert mine.json() == []


async def test_create_event_con_zona_los_turnos_la_llevan_y_avisa_al_cercano(
    client: AsyncClient, monkeypatch
):
    """Dos trabajadoras, tope de un aviso por turno: la cercana (Palermo) y una
    lejana (Ushuaia) con mejor perfil. Si el turno no llevara la zona, la
    cercanía quedaría neutra y el aviso iría a la de más experiencia."""
    monkeypatch.setattr(ShiftService, "NEARBY_NOTIFICATION_LIMIT", 1)

    async def trabajadora(email: str, city: str, lat: float, lng: float, years: int) -> dict:
        headers = await auth_headers(client, "worker", email)
        await client.post(
            "/api/v1/workers/me/profile",
            headers=headers,
            json={
                "city": city,
                "latitude": lat,
                "longitude": lng,
                "skills": ["mozo"],
                "years_experience": years,
                "is_available": True,
            },
        )
        return headers

    cercana = await trabajadora("cercana-evento@staffya.com", "Palermo", -34.5890, -58.4310, 1)
    lejana = await trabajadora("lejana-evento@staffya.com", "Ushuaia", -54.8019, -68.3030, 15)
    employer_headers = await _employer_with_company(client, "evento-zona@staffya.com")

    response = await client.post(
        "/api/v1/shifts/events",
        headers=employer_headers,
        json=_event_payload(city="Palermo", latitude=-34.5875, longitude=-58.4300),
    )
    assert response.status_code == 201
    shifts = response.json()["shifts"]
    assert len(shifts) == 2
    for shift in shifts:
        assert shift["city"] == "Palermo"
        assert shift["latitude"] == pytest.approx(-34.5875)
        assert shift["longitude"] == pytest.approx(-58.4300)

    async def avisos(headers: dict) -> list[dict]:
        recibidas = await client.get("/api/v1/notifications", headers=headers)
        return [n for n in recibidas.json() if n["type"] == "new_shift_nearby"]

    # Uno solo por evento (U086), que cuenta los dos puestos.
    cerca = await avisos(cercana)
    assert [a["title"] for a in cerca] == ["Evento Boda Martínez: 2 puestos cerca tuyo"]
    assert await avisos(lejana) == []


async def test_create_event_is_not_cut_by_the_plan_cap(client: AsyncClient):
    """Publicar no gasta el plan (ADR-0048): con el tope exigido, un evento
    de más puestos que el tope se publica entero mientras no haya turnos
    completados que lo alcancen."""
    previous = settings.subscriptions_enforced
    settings.subscriptions_enforced = True
    try:
        headers = await _employer_with_company(client, "evento2@staffya.com")
        # Plan inicial por defecto: tope de 5 turnos/mes.
        response = await client.post(
            "/api/v1/shifts/events",
            headers=headers,
            json={
                "name": "Evento grande",
                "start_at": "2026-09-10T20:00:00",
                "end_at": "2026-09-11T02:00:00",
                "city": "Palermo",
                "latitude": -34.5875,
                "longitude": -58.43,
                "roles": [{"position": "mozo", "count": 7, "pay_amount": "50000.00"}],
            },
        )
        assert response.status_code == 201
        body = response.json()
        assert body["requested"] == 7
        assert len(body["shifts"]) == 7
        assert all(s["status"] == "publicado" for s in body["shifts"])
    finally:
        settings.subscriptions_enforced = previous


async def test_assign_unknown_worker_profile_is_404(client: AsyncClient):
    employer_headers = await _employer_with_company(client, "emp_assign404@staffya.com")
    created = await client.post(
        "/api/v1/shifts", headers=employer_headers, json=_shift_payload()
    )
    shift_id = created.json()["id"]
    await client.post(f"/api/v1/shifts/{shift_id}/publish", headers=employer_headers)

    response = await client.post(
        f"/api/v1/shifts/{shift_id}/assign",
        headers=employer_headers,
        json={"worker_profile_id": str(uuid4())},
    )
    assert response.status_code == 404
    assert response.json()["detail"] == "Trabajador no encontrado"
