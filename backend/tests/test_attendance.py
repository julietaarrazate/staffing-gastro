"""Tests del flujo de asistencia geolocalizada (en_camino → ... → pagado)."""

from datetime import datetime, timedelta, timezone

import pytest
from httpx import AsyncClient

from tests._turno_empezado import correr_reloj_del_turno, elegida_antes_de_empezar
from tests.conftest import auth_headers

pytestmark = pytest.mark.asyncio


async def _employer_with_company(client: AsyncClient, email: str) -> dict:
    headers = await auth_headers(client, "employer", email)
    await client.post(
        "/api/v1/companies/me/profile",
        headers=headers,
        json={"name": "Bar Palermo", "city": "Palermo"},
    )
    return headers


async def _worker_with_profile(
    client: AsyncClient, email: str, full_name: str = "Test User"
) -> tuple[dict, str]:
    headers = await auth_headers(client, "worker", email, full_name)
    profile = await client.post(
        "/api/v1/workers/me/profile",
        headers=headers,
        json={"skills": ["mozo"]},
    )
    return headers, profile.json()["id"]


def _shift_payload(**overrides) -> dict:
    payload = {
        "position": "mozo",
        "quantity": 1,
        "start_at": "2026-06-28T20:00:00",
        "end_at": "2026-06-29T03:00:00",
        "pay_amount": "70000.00",
        "tips": True,
        "city": "Palermo",
    }
    payload.update(overrides)
    return payload


def _en_curso() -> dict:
    """Empezó hace una hora y le faltan cuatro: la salida todavía pide la
    ubicación. Desde que termina, ya no (ADR-0053, `test_salida_sin_marcar.py`)."""
    now = datetime.now(timezone.utc)
    return {
        "start_at": (now - timedelta(hours=1)).isoformat(),
        "end_at": (now + timedelta(hours=4)).isoformat(),
    }


async def _confirmed_shift(
    client: AsyncClient,
    emp_email: str,
    worker_email: str,
    worker_name: str = "Test User",
    **shift_overrides,
):
    employer_headers = await _employer_with_company(client, emp_email)
    created = await client.post(
        "/api/v1/shifts", headers=employer_headers, json=_shift_payload(**shift_overrides)
    )
    shift_id = created.json()["id"]
    await client.post(f"/api/v1/shifts/{shift_id}/publish", headers=employer_headers)

    worker_headers, worker_profile_id = await _worker_with_profile(
        client, worker_email, worker_name
    )
    await client.post(
        f"/api/v1/shifts/{shift_id}/assign",
        headers=employer_headers,
        json={"worker_profile_id": worker_profile_id},
    )
    await client.post(f"/api/v1/shifts/{shift_id}/confirm", headers=worker_headers)
    # Si la prueba pidió un inicio ya pasado, la eligieron antes de que empezara.
    await elegida_antes_de_empezar(shift_id)
    return shift_id, employer_headers, worker_headers


async def test_full_attendance_flow(client: AsyncClient):
    shift_id, employer_headers, worker_headers = await _confirmed_shift(
        client, "att_emp1@staffya.com", "att_w1@staffya.com", **_en_curso()
    )

    departed = await client.post(f"/api/v1/shifts/{shift_id}/depart", headers=worker_headers)
    assert departed.status_code == 200
    assert departed.json()["status"] == "en_camino"

    checked_in = await client.post(
        f"/api/v1/shifts/{shift_id}/check-in",
        headers=worker_headers,
        json={"latitude": -34.58, "longitude": -58.43},
    )
    assert checked_in.status_code == 200
    body = checked_in.json()
    assert body["status"] == "check_in"
    assert body["check_in_latitude"] == -34.58
    assert body["check_in_longitude"] == -58.43
    assert body["check_in_at"] is not None

    started = await client.post(
        f"/api/v1/shifts/{shift_id}/start-working", headers=worker_headers
    )
    assert started.status_code == 200
    assert started.json()["status"] == "trabajando"

    checked_out = await client.post(
        f"/api/v1/shifts/{shift_id}/check-out",
        headers=worker_headers,
        json={"latitude": -34.59, "longitude": -58.44},
    )
    assert checked_out.status_code == 200
    body = checked_out.json()
    assert body["status"] == "check_out"
    assert body["check_out_latitude"] == -34.59
    assert body["check_out_at"] is not None

    # El comercio recibe una notificación cuando el trabajador termina.
    notifications = await client.get("/api/v1/notifications", headers=employer_headers)
    assert any(n["type"] == "shift_checked_out" for n in notifications.json())

    finished = await client.post(f"/api/v1/shifts/{shift_id}/finish", headers=employer_headers)
    assert finished.status_code == 200
    assert finished.json()["status"] == "finalizado"

    paid = await client.post(f"/api/v1/shifts/{shift_id}/mark-paid", headers=employer_headers)
    assert paid.status_code == 200
    assert paid.json()["status"] == "pagado"
    assert paid.json()["paid_at"] is not None

    # El trabajador recibe una notificación cuando se le paga.
    worker_notifications = await client.get("/api/v1/notifications", headers=worker_headers)
    assert any(n["type"] == "shift_paid" for n in worker_notifications.json())


async def test_check_in_directly_from_confirmado(client: AsyncClient):
    """ADR-0008: el flujo de asistencia bajó de 4 pasos a 2 — se puede
    marcar llegada directo desde CONFIRMADO, sin pasar por `depart()`
    (EN_CAMINO) primero."""
    shift_id, _employer_headers, worker_headers = await _confirmed_shift(
        client, "att_emp2@staffya.com", "att_w2@staffya.com"
    )
    response = await client.post(
        f"/api/v1/shifts/{shift_id}/check-in",
        headers=worker_headers,
        json={"latitude": -34.58, "longitude": -58.43},
    )
    assert response.status_code == 200
    assert response.json()["status"] == "check_in"


async def test_check_in_still_works_after_legacy_depart(client: AsyncClient):
    """`depart()` (EN_CAMINO) queda como paso opcional/legacy — el check-in
    lo sigue aceptando como estado previo, para no romper turnos que ya
    estaban a mitad de camino cuando se desplegó ADR-0008."""
    shift_id, _employer_headers, worker_headers = await _confirmed_shift(
        client, "att_emp2b@staffya.com", "att_w2b@staffya.com"
    )
    departed = await client.post(f"/api/v1/shifts/{shift_id}/depart", headers=worker_headers)
    assert departed.status_code == 200
    response = await client.post(
        f"/api/v1/shifts/{shift_id}/check-in",
        headers=worker_headers,
        json={"latitude": -34.58, "longitude": -58.43},
    )
    assert response.status_code == 200


async def test_check_in_blocked_days_before_the_shift(client: AsyncClient):
    """Julieta, probando como comercio invitado: se podía marcar "llegué"
    (y de ahí, "me fui"/pagado) en un turno con `start_at` a días de
    distancia — nada comparaba contra la fecha real pactada."""
    future_start = (datetime.now(timezone.utc) + timedelta(days=3)).replace(tzinfo=None)
    shift_id, _employer_headers, worker_headers = await _confirmed_shift(
        client,
        "att_emp_future@staffya.com",
        "att_w_future@staffya.com",
        start_at=future_start.isoformat(),
        end_at=(future_start + timedelta(hours=6)).isoformat(),
    )
    response = await client.post(
        f"/api/v1/shifts/{shift_id}/check-in",
        headers=worker_headers,
        json={"latitude": -34.58, "longitude": -58.43},
    )
    assert response.status_code == 400
    assert "todavía" in response.json()["detail"].lower()


async def test_check_in_allowed_shortly_before_the_shift(client: AsyncClient):
    """La ventana de 30 minutos antes del horario pactado sigue permitiendo
    la llegada anticipada real (no sólo exacta al segundo)."""
    near_start = (datetime.now(timezone.utc) + timedelta(minutes=10)).replace(tzinfo=None)
    shift_id, _employer_headers, worker_headers = await _confirmed_shift(
        client,
        "att_emp_soon@staffya.com",
        "att_w_soon@staffya.com",
        start_at=near_start.isoformat(),
        end_at=(near_start + timedelta(hours=6)).isoformat(),
    )
    response = await client.post(
        f"/api/v1/shifts/{shift_id}/check-in",
        headers=worker_headers,
        json={"latitude": -34.58, "longitude": -58.43},
    )
    assert response.status_code == 200
    assert response.json()["status"] == "check_in"


async def test_check_out_directly_from_check_in(client: AsyncClient):
    """Mismo criterio que el check-in: `check_out()` va directo desde
    CHECK_IN, sin exigir `start_working()` (TRABAJANDO) primero."""
    shift_id, _employer_headers, worker_headers = await _confirmed_shift(
        client, "att_emp2c@staffya.com", "att_w2c@staffya.com"
    )
    await client.post(
        f"/api/v1/shifts/{shift_id}/check-in",
        headers=worker_headers,
        json={"latitude": -34.58, "longitude": -58.43},
    )
    response = await client.post(
        f"/api/v1/shifts/{shift_id}/check-out",
        headers=worker_headers,
        json={"latitude": -34.59, "longitude": -58.44},
    )
    assert response.status_code == 200
    assert response.json()["status"] == "check_out"


async def test_other_worker_cannot_depart_someone_elses_shift(client: AsyncClient):
    shift_id, _employer_headers, _worker_headers = await _confirmed_shift(
        client, "att_emp3@staffya.com", "att_w3@staffya.com"
    )
    other_headers, _ = await _worker_with_profile(client, "att_w_other@staffya.com")
    response = await client.post(f"/api/v1/shifts/{shift_id}/depart", headers=other_headers)
    assert response.status_code == 404


async def test_employer_cannot_finish_before_check_out(client: AsyncClient):
    shift_id, employer_headers, worker_headers = await _confirmed_shift(
        client, "att_emp4@staffya.com", "att_w4@staffya.com"
    )
    await client.post(f"/api/v1/shifts/{shift_id}/depart", headers=worker_headers)
    response = await client.post(f"/api/v1/shifts/{shift_id}/finish", headers=employer_headers)
    assert response.status_code == 400


async def _run_full_flow_to_finish(
    client: AsyncClient, shift_id: str, employer_headers: dict, worker_headers: dict
) -> None:
    """Corre depart → check-in → start-working → check-out → finish."""
    await client.post(f"/api/v1/shifts/{shift_id}/depart", headers=worker_headers)
    await client.post(
        f"/api/v1/shifts/{shift_id}/check-in",
        headers=worker_headers,
        json={"latitude": -34.58, "longitude": -58.43},
    )
    await client.post(f"/api/v1/shifts/{shift_id}/start-working", headers=worker_headers)
    await client.post(
        f"/api/v1/shifts/{shift_id}/check-out",
        headers=worker_headers,
        json={"latitude": -34.59, "longitude": -58.44},
    )
    finished = await client.post(f"/api/v1/shifts/{shift_id}/finish", headers=employer_headers)
    assert finished.status_code == 200


async def test_finish_with_punctual_checkin_updates_worker_metrics(client: AsyncClient):
    """R2.4: check-in puntual (hasta 15 min después del horario pactado)
    suma un evento completado y deja punctuality_rate en 1.0 (primer evento)."""
    now = datetime.now(timezone.utc).replace(tzinfo=None)
    shift_id, employer_headers, worker_headers = await _confirmed_shift(
        client,
        "att_emp5@staffya.com",
        "att_w5@staffya.com",
        start_at=now.isoformat(),
        end_at=(now + timedelta(hours=5)).isoformat(),
    )

    await _run_full_flow_to_finish(client, shift_id, employer_headers, worker_headers)

    profile = await client.get("/api/v1/workers/me/profile", headers=worker_headers)
    assert profile.status_code == 200
    body = profile.json()
    assert body["events_completed"] == 1
    assert body["punctuality_rate"] == pytest.approx(1.0)


async def test_finish_with_early_checkin_counts_as_punctual(client: AsyncClient):
    """U019: llegar ~24 min antes (dentro de EARLY_CHECKIN_WINDOW) es puntual."""
    now = datetime.now(timezone.utc).replace(tzinfo=None)
    start = now + timedelta(minutes=24)
    shift_id, employer_headers, worker_headers = await _confirmed_shift(
        client,
        "att_emp5b@staffya.com",
        "att_w5b@staffya.com",
        start_at=start.isoformat(),
        end_at=(start + timedelta(hours=5)).isoformat(),
    )

    await client.post(f"/api/v1/shifts/{shift_id}/depart", headers=worker_headers)
    checked_in = await client.post(
        f"/api/v1/shifts/{shift_id}/check-in",
        headers=worker_headers,
        json={"latitude": -34.58, "longitude": -58.43},
    )
    assert checked_in.status_code == 200

    # La salida sólo se marca con el turno empezado: pasan 25 minutos. La
    # llegada sigue quedando 24 minutos antes del inicio.
    await correr_reloj_del_turno(shift_id, 25)

    await client.post(f"/api/v1/shifts/{shift_id}/start-working", headers=worker_headers)
    checked_out = await client.post(
        f"/api/v1/shifts/{shift_id}/check-out",
        headers=worker_headers,
        json={"latitude": -34.59, "longitude": -58.44},
    )
    assert checked_out.status_code == 200
    finished = await client.post(f"/api/v1/shifts/{shift_id}/finish", headers=employer_headers)
    assert finished.status_code == 200

    profile = await client.get("/api/v1/workers/me/profile", headers=worker_headers)
    body = profile.json()
    assert body["events_completed"] == 1
    assert body["punctuality_rate"] == pytest.approx(1.0)


async def test_publish_increments_company_events_published(client: AsyncClient):
    """Reputación del comercio (docs/reference/REPUTATION.md): antes `events_published`
    quedaba en 0 para siempre, sin cálculo automático."""
    employer_headers = await _employer_with_company(client, "att_emp7@staffya.com")
    for _ in range(2):
        created = await client.post(
            "/api/v1/shifts", headers=employer_headers, json=_shift_payload()
        )
        await client.post(
            f"/api/v1/shifts/{created.json()['id']}/publish", headers=employer_headers
        )

    profile = await client.get("/api/v1/companies/me/profile", headers=employer_headers)
    assert profile.status_code == 200
    assert profile.json()["events_published"] == 2


async def test_mark_paid_on_time_and_late_updates_company_rate(client: AsyncClient):
    """Reputación del comercio: `on_time_payment_rate` es un promedio móvil
    sobre si `mark_paid` ocurrió dentro de `PAYMENT_TOLERANCE` (48hs) desde
    `end_at`. Antes quedaba en 0 para siempre, sin cálculo automático."""
    now = datetime.now(timezone.utc).replace(tzinfo=None)

    # Turno 1: se paga "ahora", su fin fue hace 2hs → a tiempo.
    on_time_shift, employer_headers, worker_headers_1 = await _confirmed_shift(
        client,
        "att_emp8@staffya.com",
        "att_w8@staffya.com",
        start_at=(now - timedelta(hours=7)).isoformat(),
        end_at=(now - timedelta(hours=2)).isoformat(),
    )
    await _run_full_flow_to_finish(client, on_time_shift, employer_headers, worker_headers_1)
    paid_on_time = await client.post(
        f"/api/v1/shifts/{on_time_shift}/mark-paid", headers=employer_headers
    )
    assert paid_on_time.status_code == 200

    profile = await client.get("/api/v1/companies/me/profile", headers=employer_headers)
    assert profile.json()["on_time_payment_rate"] == pytest.approx(1.0)
    # La API expone cuántos pagos hay detrás de la tasa: el front oculta «Pago
    # a tiempo» con 0 (sin pagos, 0.0 no significa «paga tarde»).
    assert profile.json()["payments_recorded"] == 1
    public = await client.get(
        f"/api/v1/companies/{profile.json()['id']}", headers=employer_headers
    )
    assert public.status_code == 200
    assert public.json()["payments_recorded"] == 1

    # Turno 2 (mismo comercio): se paga "ahora", su fin fue hace 50hs (fuera
    # de la tolerancia de 48hs) → tarde. Promedio: (1.0 + 0.0) / 2 = 0.5.
    late_shift, _, worker_headers_2 = await _confirmed_shift(
        client,
        "att_emp8@staffya.com",
        "att_w9@staffya.com",
        start_at=(now - timedelta(hours=55)).isoformat(),
        end_at=(now - timedelta(hours=50)).isoformat(),
    )
    await _run_full_flow_to_finish(client, late_shift, employer_headers, worker_headers_2)
    paid_late = await client.post(
        f"/api/v1/shifts/{late_shift}/mark-paid", headers=employer_headers
    )
    assert paid_late.status_code == 200

    profile = await client.get("/api/v1/companies/me/profile", headers=employer_headers)
    assert profile.json()["on_time_payment_rate"] == pytest.approx(0.5)
    assert profile.json()["payments_recorded"] == 2


async def test_company_without_payments_reports_zero_payments_recorded(client: AsyncClient):
    employer_headers = await _employer_with_company(client, "att_emp_nopay@staffya.com")
    profile = await client.get("/api/v1/companies/me/profile", headers=employer_headers)
    assert profile.status_code == 200
    assert profile.json()["payments_recorded"] == 0
    assert profile.json()["on_time_payment_rate"] == 0.0


async def test_badges_and_level_recompute_after_finish_and_worker_cancel(
    client: AsyncClient,
):
    """ADR-0004: `badges`/`level` se recalculan en los mismos puntos donde ya
    se actualizan `events_completed`/`punctuality_rate` (al finalizar un
    turno, R2.4) y también al registrar una cancelación del trabajador."""
    employer_headers = await _employer_with_company(client, "att_badges_emp@staffya.com")
    worker_headers, worker_profile_id = await _worker_with_profile(
        client, "att_badges_w@staffya.com"
    )
    # Este test publica 4 turnos para el mismo comercio, por encima del tope
    # de un plan con límite; se sube a `pro` (ilimitado)
    # para no acoplar este test de reputación al gating de capacidad.
    await client.post(
        "/api/v1/subscription/subscribe",
        headers=employer_headers,
        json={"plan_code": "pro"},
    )

    async def _create_confirmed_shift(city: str) -> str:
        created = await client.post(
            "/api/v1/shifts", headers=employer_headers, json=_shift_payload(city=city)
        )
        shift_id = created.json()["id"]
        await client.post(f"/api/v1/shifts/{shift_id}/publish", headers=employer_headers)
        await client.post(
            f"/api/v1/shifts/{shift_id}/assign",
            headers=employer_headers,
            json={"worker_profile_id": worker_profile_id},
        )
        await client.post(f"/api/v1/shifts/{shift_id}/confirm", headers=worker_headers)
        return shift_id

    # Tres turnos finalizados sin cancelaciones alcanzan `nunca_falto`
    # (0 cancelaciones, >= 3 eventos completados).
    for i in range(3):
        shift_id = await _create_confirmed_shift(f"BadgesCity{i}")
        await _run_full_flow_to_finish(client, shift_id, employer_headers, worker_headers)

    profile = await client.get("/api/v1/workers/me/profile", headers=worker_headers)
    body = profile.json()
    assert body["events_completed"] == 3
    assert "nunca_falto" in body["badges"]

    # Un cuarto turno confirmado que el trabajador cancela suma una
    # cancelación y le hace perder `nunca_falto` (recalculado desde cero,
    # sin histéresis).
    shift_id = await _create_confirmed_shift("BadgesCity3")
    cancelled = await client.post(
        f"/api/v1/shifts/{shift_id}/worker-cancel", headers=worker_headers
    )
    assert cancelled.status_code == 200

    profile = await client.get("/api/v1/workers/me/profile", headers=worker_headers)
    body = profile.json()
    assert body["cancellations"] == 1
    assert "nunca_falto" not in body["badges"]


async def test_finish_with_late_checkin_does_not_count_as_punctual(client: AsyncClient):
    """R2.4: check-in muy posterior al horario pactado (fuera de tolerancia)
    suma el evento completado pero no cuenta como puntual (rate en 0.0)."""
    late_start = datetime.now(timezone.utc).replace(tzinfo=None) - timedelta(hours=2)
    shift_id, employer_headers, worker_headers = await _confirmed_shift(
        client,
        "att_emp6@staffya.com",
        "att_w6@staffya.com",
        start_at=late_start.isoformat(),
        end_at=(late_start + timedelta(hours=5)).isoformat(),
    )

    await _run_full_flow_to_finish(client, shift_id, employer_headers, worker_headers)

    profile = await client.get("/api/v1/workers/me/profile", headers=worker_headers)
    assert profile.status_code == 200
    body = profile.json()
    assert body["events_completed"] == 1
    assert body["punctuality_rate"] == pytest.approx(0.0)


# --- "Va en camino": el trabajador comparte dónde está mientras viaja ---
#
# Los tests de la ventana y de la limpieza no son de conveniencia: la ubicación
# de una persona es dato personal (Ley 25.326) y lo que la hace aceptable acá es
# que sólo exista mientras responde "¿va a llegar?". Esa promesa es una regla de
# dominio, y sin estos tests nada la sostiene.


async def test_worker_shares_location_on_the_way(client: AsyncClient):
    """El caso feliz: turno confirmado y cerca de empezar, el trabajador
    comparte su posición y el comercio la ve en el turno."""
    near_start = (datetime.now(timezone.utc) + timedelta(minutes=40)).replace(tzinfo=None)
    shift_id, employer_headers, worker_headers = await _confirmed_shift(
        client,
        "enroute_emp1@staffya.com",
        "enroute_w1@staffya.com",
        start_at=near_start.isoformat(),
        end_at=(near_start + timedelta(hours=6)).isoformat(),
    )
    response = await client.post(
        f"/api/v1/shifts/{shift_id}/en-route",
        headers=worker_headers,
        json={"latitude": -34.60, "longitude": -58.40},
    )
    assert response.status_code == 200
    body = response.json()
    assert body["en_route_latitude"] == -34.60
    assert body["en_route_longitude"] == -58.40
    assert body["en_route_at"] is not None
    # El comercio, que es para quien existe la función, la ve en su turno.
    seen = await client.get(f"/api/v1/shifts/{shift_id}", headers=employer_headers)
    assert seen.json()["en_route_latitude"] == -34.60


async def test_location_report_overwrites_instead_of_accumulating(client: AsyncClient):
    """No hay historial de recorrido: cada reporte pisa al anterior. Es la
    decisión que hace que no haya un rastro que custodiar."""
    near_start = (datetime.now(timezone.utc) + timedelta(minutes=40)).replace(tzinfo=None)
    shift_id, _employer_headers, worker_headers = await _confirmed_shift(
        client,
        "enroute_emp2@staffya.com",
        "enroute_w2@staffya.com",
        start_at=near_start.isoformat(),
        end_at=(near_start + timedelta(hours=6)).isoformat(),
    )
    for lat in (-34.60, -34.59, -34.58):
        await client.post(
            f"/api/v1/shifts/{shift_id}/en-route",
            headers=worker_headers,
            json={"latitude": lat, "longitude": -58.40},
        )
    current = await client.get(f"/api/v1/shifts/{shift_id}", headers=worker_headers)
    assert current.json()["en_route_latitude"] == -34.58


async def test_location_rejected_long_before_the_shift(client: AsyncClient):
    """Fuera de la ventana no se acepta: compartir ubicación tres días antes
    no responde ninguna pregunta útil, así que no se guarda."""
    future_start = (datetime.now(timezone.utc) + timedelta(days=3)).replace(tzinfo=None)
    shift_id, _employer_headers, worker_headers = await _confirmed_shift(
        client,
        "enroute_emp3@staffya.com",
        "enroute_w3@staffya.com",
        start_at=future_start.isoformat(),
        end_at=(future_start + timedelta(hours=6)).isoformat(),
    )
    response = await client.post(
        f"/api/v1/shifts/{shift_id}/en-route",
        headers=worker_headers,
        json={"latitude": -34.60, "longitude": -58.40},
    )
    assert response.status_code == 400
    assert "falta" in response.json()["detail"].lower()


async def test_location_is_erased_on_arrival(client: AsyncClient):
    """Al llegar, el dato deja de existir. Seguir guardando dónde está una
    persona que ya está trabajando es otra cosa que la que se pidió."""
    near_start = (datetime.now(timezone.utc) + timedelta(minutes=10)).replace(tzinfo=None)
    shift_id, _employer_headers, worker_headers = await _confirmed_shift(
        client,
        "enroute_emp4@staffya.com",
        "enroute_w4@staffya.com",
        start_at=near_start.isoformat(),
        end_at=(near_start + timedelta(hours=6)).isoformat(),
    )
    await client.post(
        f"/api/v1/shifts/{shift_id}/en-route",
        headers=worker_headers,
        json={"latitude": -34.60, "longitude": -58.40},
    )
    arrived = await client.post(
        f"/api/v1/shifts/{shift_id}/check-in",
        headers=worker_headers,
        json={"latitude": -34.58, "longitude": -58.43},
    )
    assert arrived.status_code == 200
    assert arrived.json()["en_route_latitude"] is None
    assert arrived.json()["en_route_at"] is None


async def test_location_rejected_after_arrival(client: AsyncClient):
    """Y una vez que llegó, ya no se acepta un reporte nuevo: la ventana se
    cierra al hacer check-in, no queda abierta durante el turno."""
    near_start = (datetime.now(timezone.utc) + timedelta(minutes=10)).replace(tzinfo=None)
    shift_id, _employer_headers, worker_headers = await _confirmed_shift(
        client,
        "enroute_emp5@staffya.com",
        "enroute_w5@staffya.com",
        start_at=near_start.isoformat(),
        end_at=(near_start + timedelta(hours=6)).isoformat(),
    )
    await client.post(
        f"/api/v1/shifts/{shift_id}/check-in",
        headers=worker_headers,
        json={"latitude": -34.58, "longitude": -58.43},
    )
    response = await client.post(
        f"/api/v1/shifts/{shift_id}/en-route",
        headers=worker_headers,
        json={"latitude": -34.60, "longitude": -58.40},
    )
    assert response.status_code == 400


async def test_another_worker_cannot_report_location(client: AsyncClient):
    """Sólo el trabajador asignado. Un tercero recibe 404, no 403
    (no-disclosure: ni siquiera confirma que el turno exista)."""
    near_start = (datetime.now(timezone.utc) + timedelta(minutes=40)).replace(tzinfo=None)
    shift_id, _employer_headers, _worker_headers = await _confirmed_shift(
        client,
        "enroute_emp6@staffya.com",
        "enroute_w6@staffya.com",
        start_at=near_start.isoformat(),
        end_at=(near_start + timedelta(hours=6)).isoformat(),
    )
    intruder_headers, _ = await _worker_with_profile(client, "enroute_intruder@staffya.com")
    response = await client.post(
        f"/api/v1/shifts/{shift_id}/en-route",
        headers=intruder_headers,
        json={"latitude": -34.60, "longitude": -58.40},
    )
    assert response.status_code == 404


async def test_employer_panel_names_the_worker_on_the_way(client: AsyncClient):
    """El comercio ve QUIÉN viene, no un "va en camino" anónimo: con un solo
    turno da igual, pero con tres confirmados la misma tarjeta genérica
    repetida no dice nada. El nombre llega por `/shifts/me`, que es la lista
    que arma el panel."""
    near_start = (datetime.now(timezone.utc) + timedelta(minutes=40)).replace(tzinfo=None)
    shift_id, employer_headers, worker_headers = await _confirmed_shift(
        client,
        "enroute_emp7@staffya.com",
        "enroute_w7@staffya.com",
        worker_name="Juana Pérez",
        start_at=near_start.isoformat(),
        end_at=(near_start + timedelta(hours=6)).isoformat(),
    )
    await client.post(
        f"/api/v1/shifts/{shift_id}/en-route",
        headers=worker_headers,
        json={"latitude": -34.60, "longitude": -58.40},
    )

    mine = await client.get("/api/v1/shifts/me", headers=employer_headers)
    assert mine.status_code == 200
    shift = next(s for s in mine.json() if s["id"] == shift_id)
    assert shift["worker_name"] == "Juana Pérez"


async def test_worker_name_is_not_exposed_to_other_workers(client: AsyncClient):
    """La otra mitad, y la que importa: el nombre es un dato de una persona.
    Sale SÓLO en la lista del comercio dueño del turno — el feed y
    `/shifts/mine` los lee cualquier trabajador, y quién tomó cada turno no
    es asunto suyo."""
    near_start = (datetime.now(timezone.utc) + timedelta(minutes=40)).replace(tzinfo=None)
    shift_id, _employer_headers, worker_headers = await _confirmed_shift(
        client,
        "enroute_emp8@staffya.com",
        "enroute_w8@staffya.com",
        worker_name="Secreta Apellido",
        start_at=near_start.isoformat(),
        end_at=(near_start + timedelta(hours=6)).isoformat(),
    )

    # Ni siquiera al propio trabajador en su lista de turnos asignados.
    mine = await client.get("/api/v1/shifts/mine", headers=worker_headers)
    assert mine.status_code == 200
    assigned = next(s for s in mine.json() if s["id"] == shift_id)
    assert assigned["worker_name"] is None

    # Ni en el detalle del turno, que también leen trabajadores.
    detail = await client.get(f"/api/v1/shifts/{shift_id}", headers=worker_headers)
    assert detail.status_code == 200
    assert detail.json()["worker_name"] is None

    # Y el feed no filtra nombres de nadie.
    feed = await client.get("/api/v1/shifts/feed", headers=worker_headers)
    assert feed.status_code == 200
    assert all(s["worker_name"] is None for s in feed.json())


async def test_first_location_report_notifies_employer_once(client: AsyncClient):
    """El comercio se entera de que el trabajador salió sin tener que estar
    mirando el panel — pero una sola vez: los reportes siguientes son
    periódicos y un push por cada uno sería inusable."""
    near_start = (datetime.now(timezone.utc) + timedelta(minutes=40)).replace(tzinfo=None)
    shift_id, employer_headers, worker_headers = await _confirmed_shift(
        client,
        "enroute_emp_notif@staffya.com",
        "enroute_w_notif@staffya.com",
        worker_name="Juana Pérez",
        start_at=near_start.isoformat(),
        end_at=(near_start + timedelta(hours=6)).isoformat(),
    )
    for lat in (-34.60, -34.59, -34.58):
        await client.post(
            f"/api/v1/shifts/{shift_id}/en-route",
            headers=worker_headers,
            json={"latitude": lat, "longitude": -58.40},
        )
    notifications = await client.get("/api/v1/notifications", headers=employer_headers)
    en_route = [n for n in notifications.json() if n["type"] == "worker_en_route"]
    assert len(en_route) == 1
    assert en_route[0]["title"] == "Juana Pérez salió para tu local"
    # El aviso es para el comercio: al trabajador no le llega nada.
    mine = await client.get("/api/v1/notifications", headers=worker_headers)
    assert not any(n["type"] == "worker_en_route" for n in mine.json())


# --- Geocerca de llegada/salida: 300 m alrededor del local ---

# Un turno EN el local lleva su dirección escrita: es lo que dice que el punto es
# exacto (sin ella es el centro de un barrio, ver más abajo).
LOCAL = {"latitude": -34.58, "longitude": -58.43, "address": "Honduras 5200, Palermo"}
# 1° de latitud ≈ 111,19 km: 0,00045° ≈ 50 m, 0,0025° ≈ 278 m, 0,0029° ≈ 322 m, 0,009° ≈ 1 km.


async def _check(client, shift_id, headers, action, dlat):
    return await client.post(
        f"/api/v1/shifts/{shift_id}/{action}",
        headers=headers,
        json={"latitude": LOCAL["latitude"] + dlat, "longitude": LOCAL["longitude"]},
    )


async def test_check_in_inside_radius_is_accepted(client: AsyncClient):
    shift_id, _e, worker = await _confirmed_shift(
        client, "geo_e1@staffya.com", "geo_w1@staffya.com", **LOCAL
    )
    res = await _check(client, shift_id, worker, "check-in", 0.00045)
    assert res.status_code == 200
    assert res.json()["status"] == "check_in"


async def test_check_in_far_from_venue_is_rejected_and_not_stored(client: AsyncClient):
    shift_id, _e, worker = await _confirmed_shift(
        client, "geo_e2@staffya.com", "geo_w2@staffya.com", **LOCAL
    )
    res = await _check(client, shift_id, worker, "check-in", 0.009)
    assert res.status_code == 400
    detail = res.json()["detail"]
    assert "Tenés que estar en el local para marcar la llegada" in detail
    assert "(estás a 1,0 km)" in detail  # ~1000 m
    # No quedó registrada ninguna llegada: el trabajador sigue confirmado.
    shift = await client.get(f"/api/v1/shifts/{shift_id}", headers=worker)
    assert shift.json()["status"] == "confirmado"
    assert shift.json()["check_in_latitude"] is None


async def test_check_in_radius_edges(client: AsyncClient):
    shift_id, _e, worker = await _confirmed_shift(
        client, "geo_e3@staffya.com", "geo_w3@staffya.com", **LOCAL
    )
    outside = await _check(client, shift_id, worker, "check-in", 0.0029)  # ~322 m
    assert outside.status_code == 400
    inside = await _check(client, shift_id, worker, "check-in", 0.0025)  # ~278 m
    assert inside.status_code == 200


async def test_check_in_exactly_at_the_venue(client: AsyncClient):
    shift_id, _e, worker = await _confirmed_shift(
        client, "geo_e4@staffya.com", "geo_w4@staffya.com", **LOCAL
    )
    assert (await _check(client, shift_id, worker, "check-in", 0)).status_code == 200


async def test_check_out_far_from_venue_is_rejected(client: AsyncClient):
    shift_id, _e, worker = await _confirmed_shift(
        client, "geo_e5@staffya.com", "geo_w5@staffya.com", **LOCAL, **_en_curso()
    )
    assert (await _check(client, shift_id, worker, "check-in", 0.00045)).status_code == 200
    far = await _check(client, shift_id, worker, "check-out", 0.009)
    assert far.status_code == 400
    assert "marcar la salida" in far.json()["detail"]
    shift = await client.get(f"/api/v1/shifts/{shift_id}", headers=worker)
    assert shift.json()["status"] == "check_in"
    near = await _check(client, shift_id, worker, "check-out", -0.00045)
    assert near.status_code == 200
    assert near.json()["status"] == "check_out"


# --- El margen de error del teléfono se suma al radio (C32, 2026-12-28) ---
#
# Adentro de un local el teléfono se ubica con 50 a 200 metros de error: quien
# está en la puerta puede figurar a 350 m y la llegada se le rechazaba «por
# estar lejos». Ahora la app manda ese error (`accuracy`, en metros) y se suma
# al radio de 300 m, hasta 300 m más.


async def _check_con_error(client, shift_id, headers, action, dlat, accuracy):
    return await client.post(
        f"/api/v1/shifts/{shift_id}/{action}",
        headers=headers,
        json={
            "latitude": LOCAL["latitude"] + dlat,
            "longitude": LOCAL["longitude"],
            "accuracy": accuracy,
        },
    )


async def test_el_error_del_telefono_se_suma_al_radio_de_la_llegada(client: AsyncClient):
    shift_id, _e, worker = await _confirmed_shift(
        client, "margen_e1@staffya.com", "margen_w1@staffya.com", **LOCAL
    )
    # A ~400 m con un error de 50 m: sigue afuera (300 + 50).
    afuera = await _check_con_error(client, shift_id, worker, "check-in", 0.0036, 50)
    assert afuera.status_code == 400
    assert "estás a 400 metros" in afuera.json()["detail"]
    # El mismo punto con un error de 150 m: entra (300 + 150). Antes, 400.
    adentro = await _check_con_error(client, shift_id, worker, "check-in", 0.0036, 150)
    assert adentro.status_code == 200
    assert adentro.json()["status"] == "check_in"


async def test_el_margen_tiene_tope_un_error_enorme_no_abre_la_puerta(client: AsyncClient):
    shift_id, _e, worker = await _confirmed_shift(
        client, "margen_e2@staffya.com", "margen_w2@staffya.com", **LOCAL
    )
    # A ~1 km diciendo «5 km de error»: el margen llega a 300 m y no más.
    lejos = await _check_con_error(client, shift_id, worker, "check-in", 0.009, 5000)
    assert lejos.status_code == 400
    # A ~645 m tampoco: el tope es 600 (300 + 300).
    casi = await _check_con_error(client, shift_id, worker, "check-in", 0.0058, 5000)
    assert casi.status_code == 400
    # A ~590 m, con el margen entero, sí.
    justo = await _check_con_error(client, shift_id, worker, "check-in", 0.0053, 5000)
    assert justo.status_code == 200


async def test_sin_el_error_del_telefono_el_radio_es_el_de_siempre(client: AsyncClient):
    """Una app vieja no manda `accuracy`: nada cambia para ella."""
    shift_id, _e, worker = await _confirmed_shift(
        client, "margen_e3@staffya.com", "margen_w3@staffya.com", **LOCAL
    )
    assert (await _check(client, shift_id, worker, "check-in", 0.0029)).status_code == 400
    sin_dato = await _check_con_error(client, shift_id, worker, "check-in", 0.0029, None)
    assert sin_dato.status_code == 400
    # Un error negativo no existe: se rechaza el pedido, no se resta del radio.
    negativo = await _check_con_error(client, shift_id, worker, "check-in", 0.0029, -500)
    assert negativo.status_code == 422


async def test_un_error_enorme_no_rechaza_el_pedido(client: AsyncClient):
    """Una compu ubicada por la red informa cientos de km de error (lo encontró
    el revisor): el pedido vale, y el margen sigue siendo de 300 m."""
    shift_id, _e, worker = await _confirmed_shift(
        client, "margen_e5@staffya.com", "margen_w5@staffya.com", **LOCAL
    )
    lejos = await _check_con_error(client, shift_id, worker, "check-in", 0.009, 150_000)
    assert lejos.status_code == 400  # a 1 km sigue afuera, pero no es un 422
    en_el_local = await _check_con_error(client, shift_id, worker, "check-in", 0.00045, 150_000)
    assert en_el_local.status_code == 200


async def test_el_margen_vale_tambien_para_la_salida_anticipada(client: AsyncClient):
    shift_id, _e, worker = await _confirmed_shift(
        client, "margen_e4@staffya.com", "margen_w4@staffya.com", **LOCAL, **_en_curso()
    )
    assert (await _check(client, shift_id, worker, "check-in", 0.00045)).status_code == 200
    afuera = await _check_con_error(client, shift_id, worker, "check-out", 0.0036, 20)
    assert afuera.status_code == 400
    adentro = await _check_con_error(client, shift_id, worker, "check-out", 0.0036, 150)
    assert adentro.status_code == 200
    assert adentro.json()["status"] == "check_out"


# --- Sólo el barrio: no hay punto exacto contra el que medir (J10, 2026-12-27) ---
#
# Un turno o un evento «en otra zona» guarda el CENTRO del barrio como punto. La
# prueba de Julieta: con Palermo elegido, en Plaza Serrano la llegada contestaba
# «Tenés que estar en el local (estás a 1301 metros)», y a las 2 horas la
# persona figuraba ausente. Sin dirección escrita no se rechaza por distancia.

SOLO_EL_BARRIO = {"city": "Palermo, CABA", "latitude": LOCAL["latitude"], "longitude": LOCAL["longitude"]}


async def test_con_solo_el_barrio_la_llegada_no_se_rechaza_por_distancia(client: AsyncClient):
    shift_id, _e, worker = await _confirmed_shift(
        client, "barrio_e1@staffya.com", "barrio_w1@staffya.com", **SOLO_EL_BARRIO
    )
    res = await _check(client, shift_id, worker, "check-in", 0.0117)  # ~1300 m
    assert res.status_code == 200, res.text
    assert res.json()["status"] == "check_in"


async def test_con_solo_el_barrio_la_salida_antes_de_hora_tampoco(client: AsyncClient):
    shift_id, _e, worker = await _confirmed_shift(
        client, "barrio_e2@staffya.com", "barrio_w2@staffya.com", **SOLO_EL_BARRIO, **_en_curso()
    )
    assert (await _check(client, shift_id, worker, "check-in", 0.0117)).status_code == 200
    res = await _check(client, shift_id, worker, "check-out", 0.0117)
    assert res.status_code == 200, res.text
    assert res.json()["status"] == "check_out"


async def test_una_direccion_en_blanco_no_cuenta_como_direccion(client: AsyncClient):
    shift_id, _e, worker = await _confirmed_shift(
        client, "barrio_e3@staffya.com", "barrio_w3@staffya.com", **SOLO_EL_BARRIO, address="   "
    )
    assert (await _check(client, shift_id, worker, "check-in", 0.0117)).status_code == 200


async def test_un_evento_en_el_local_pide_estar_ahi_y_uno_en_otra_zona_no(client: AsyncClient):
    """El evento lleva la dirección cuando es en el local (J11a): ahí sí se mide."""
    employer = await _employer_with_company(client, "barrio_e4@staffya.com")
    now = datetime.now(timezone.utc)
    base = {
        "start_at": (now + timedelta(minutes=10)).isoformat(),
        "end_at": (now + timedelta(hours=5)).isoformat(),
        "roles": [{"position": "mozo", "count": 1, "pay_amount": "50000"}],
        **SOLO_EL_BARRIO,
    }

    async def llega_de_lejos(nombre: str, mail: str, **lugar):
        worker, worker_profile_id = await _worker_with_profile(client, mail, nombre)
        creado = await client.post(
            "/api/v1/shifts/events", headers=employer, json={"name": nombre, **base, **lugar}
        )
        assert creado.status_code == 201, creado.text
        shift_id = creado.json()["shifts"][0]["id"]
        elegida = await client.post(
            f"/api/v1/shifts/{shift_id}/assign",
            headers=employer,
            json={"worker_profile_id": worker_profile_id},
        )
        assert elegida.status_code == 200, elegida.text
        confirmo = await client.post(f"/api/v1/shifts/{shift_id}/confirm", headers=worker)
        assert confirmo.status_code == 200, confirmo.text
        return await _check(client, shift_id, worker, "check-in", 0.0117)  # ~1300 m

    en_el_local = await llega_de_lejos("En el local", "barrio_w4@staffya.com", address=LOCAL["address"])
    assert en_el_local.status_code == 400
    assert "Tenés que estar en el local" in en_el_local.json()["detail"]

    en_otra_zona = await llega_de_lejos("En otra zona", "barrio_w5@staffya.com")
    assert en_otra_zona.status_code == 200, en_otra_zona.text


async def test_check_in_without_shift_coordinates_is_accepted(client: AsyncClient):
    """Turno sin coordenadas: no hay contra qué comparar, se acepta (como antes)."""
    shift_id, _e, worker = await _confirmed_shift(
        client, "geo_e6@staffya.com", "geo_w6@staffya.com"
    )
    res = await _check(client, shift_id, worker, "check-in", 0.5)
    assert res.status_code == 200
