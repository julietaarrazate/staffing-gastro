"""Tests de "no cubierto" (ADR-0015): qué pasa cuando el tiempo se agota
sin que el turno haya llegado a CONFIRMADO.

Julieta, probando la app real (2026-09-16): "veo que quedan puestos abiertos
cuando ya pasó la fecha, debería pasar algo con eso". El hallazgo real fue más
preciso que el síntoma: un turno ASIGNADO cuyo trabajador nunca confirma ni
rechaza queda invisible para los DOS chequeos que ya existían (asistencia sólo
mira CONFIRMADO/EN_CAMINO; escalada sólo mira PUBLICADO/BUSCANDO_PERSONAL).

Tres decisiones de Julieta, tomadas antes de escribir una línea de código:
1. Sin impacto de reputación — nunca confirmó, no es lo mismo que faltar a
   algo que sí aceptó.
2. Estado nuevo "no_cubierto" (su propia sugerencia, mejor que "vencido": se
   conecta con la misión del producto — "cubrir una posición eventual").
3. La ventana de gracia depende de si el turno era urgente — la señal que el
   sistema ya tiene para decir "esto es inmediato" vs. "tiene margen".

Mismo patrón que test_scheduler.py: usa `AsyncSessionLocal` directo
(monkeypatcheado a la sesión en memoria del test), no la inyección de FastAPI.
"""

from datetime import datetime, timedelta, timezone
from uuid import UUID

import pytest
from httpx import AsyncClient

from app.modules.shift.application import scheduler
from app.modules.shift.application.services import (
    NOT_COVERED_GRACE_NORMAL,
    NOT_COVERED_GRACE_URGENT,
)
from app.modules.shift.domain.entities import REOFFER_MIN_REMAINING
from app.modules.shift.infrastructure.models import ShiftModel
from tests._turno_empezado import elegida_antes_de_empezar
from tests.conftest import auth_headers
from tests.test_attendance import _shift_payload

pytestmark = pytest.mark.asyncio


async def _published_shift_starting_ago(
    client: AsyncClient,
    emp_email: str,
    *,
    ago: timedelta,
    urgent: bool = False,
) -> tuple[str, dict]:
    """Turno PUBLICADO (nunca asignado) cuyo `start_at` ya pasó hace `ago`."""
    start_at = datetime.now(timezone.utc).replace(tzinfo=None) - ago
    end_at = start_at + timedelta(hours=5)

    employer_headers = await auth_headers(client, "employer", emp_email)
    await client.post(
        "/api/v1/companies/me/profile",
        headers=employer_headers,
        json={"name": "Bar Palermo", "city": "Palermo"},
    )
    created = await client.post(
        "/api/v1/shifts",
        headers=employer_headers,
        json=_shift_payload(
            start_at=start_at.isoformat(), end_at=end_at.isoformat(), urgent=urgent
        ),
    )
    shift_id = created.json()["id"]
    await client.post(f"/api/v1/shifts/{shift_id}/publish", headers=employer_headers)
    return shift_id, employer_headers


async def _asignado_shift_starting_ago(
    client: AsyncClient,
    emp_email: str,
    worker_email: str,
    *,
    ago: timedelta,
    urgent: bool = False,
) -> tuple[str, dict, dict, str]:
    """Turno ASIGNADO cuyo trabajador nunca confirma ni rechaza, con
    `start_at` ya pasado hace `ago` — el caso exacto de la captura de
    Julieta."""
    shift_id, employer_headers = await _published_shift_starting_ago(
        client, emp_email, ago=ago, urgent=urgent
    )
    worker_headers = await auth_headers(client, "worker", worker_email)
    profile = await client.post(
        "/api/v1/workers/me/profile", headers=worker_headers, json={"skills": ["mozo"]}
    )
    worker_profile_id = profile.json()["id"]
    await client.post(
        f"/api/v1/shifts/{shift_id}/assign",
        headers=employer_headers,
        json={"worker_profile_id": worker_profile_id},
    )
    # A propósito: NUNCA se llama a /confirm ni a /reject. Es el punto ciego.
    return shift_id, employer_headers, worker_headers, worker_profile_id


async def _confirmed_shift_starting_ago(
    client: AsyncClient, emp_email: str, worker_email: str, *, ago: timedelta
) -> tuple[str, dict, dict]:
    shift_id, employer_headers, worker_headers, _ = await _asignado_shift_starting_ago(
        client, emp_email, worker_email, ago=ago
    )
    await client.post(f"/api/v1/shifts/{shift_id}/confirm", headers=worker_headers)
    await elegida_antes_de_empezar(shift_id)
    return shift_id, employer_headers, worker_headers


# --- El caso de la captura: ASIGNADO sin confirmar -------------------------
#
# Desde el 2026-12-23 (ADR-0053) quien fue elegido tiene un plazo para
# confirmar, y al cumplirse el turno vuelve a buscar personal: eso se prueba en
# `test_plazo_para_confirmar.py`. La cobertura sigue siendo la que cierra los
# turnos asignados antes de que hubiera plazo, y la que espera si todavía corre.


async def _sin_plazo_para_confirmar(session_factory, shift_id: str) -> None:
    """Como quedaron en la base los turnos asignados antes de ADR-0053."""
    async with session_factory() as session:
        model = await session.get(ShiftModel, UUID(shift_id))
        assert model is not None
        model.assigned_at = None
        model.confirm_by = None
        await session.commit()


async def test_unconfirmed_assignment_expires_without_penalty(client, session_factory, monkeypatch):
    monkeypatch.setattr(scheduler, "AsyncSessionLocal", session_factory)
    shift_id, employer_headers, worker_headers, worker_profile_id = (
        await _asignado_shift_starting_ago(
            client,
            "nc_emp1@staffya.com",
            "nc_w1@staffya.com",
            ago=NOT_COVERED_GRACE_NORMAL + timedelta(minutes=1),
        )
    )
    await _sin_plazo_para_confirmar(session_factory, shift_id)

    await scheduler.run_coverage_check()

    shift = await client.get(f"/api/v1/shifts/{shift_id}", headers=employer_headers)
    body = shift.json()
    assert body["status"] == "no_cubierto"
    assert body["worker_profile_id"] is None
    # Conserva quién estaba asignado, mismo campo que usa no_show() — pero
    # SIN que cuente en contra de nadie (ver abajo).
    assert body["last_no_show_worker_profile_id"] == worker_profile_id

    # (1) Julieta: sin impacto de reputación.
    profile = await client.get("/api/v1/workers/me/profile", headers=worker_headers)
    assert profile.json()["no_shows"] == 0
    assert profile.json()["cancellations"] == 0

    # Sólo el comercio se entera — el trabajador no tiene nada que hacer con
    # esa noticia, el momento ya pasó.
    worker_notifications = await client.get("/api/v1/notifications", headers=worker_headers)
    assert not any(n["type"] == "shift_not_covered" for n in worker_notifications.json())
    company_notifications = await client.get("/api/v1/notifications", headers=employer_headers)
    assert any(n["type"] == "shift_not_covered" for n in company_notifications.json())


async def test_urgent_unconfirmed_assignment_expires_faster(client, session_factory, monkeypatch):
    """(3) Julieta: un turno urgente no debe seguir "activo" tanto tiempo
    después de su hora como uno con más margen. Se prueba pasando MÁS que la
    ventana urgente pero MENOS que la normal — sólo se resuelve si el sistema
    realmente usó la ventana corta."""
    monkeypatch.setattr(scheduler, "AsyncSessionLocal", session_factory)
    assert NOT_COVERED_GRACE_URGENT < NOT_COVERED_GRACE_NORMAL  # la premisa del test
    shift_id, employer_headers, _worker_headers, _wpid = await _asignado_shift_starting_ago(
        client,
        "nc_emp2@staffya.com",
        "nc_w2@staffya.com",
        ago=NOT_COVERED_GRACE_URGENT + timedelta(minutes=1),
        urgent=True,
    )
    await _sin_plazo_para_confirmar(session_factory, shift_id)

    await scheduler.run_coverage_check()

    shift = await client.get(f"/api/v1/shifts/{shift_id}", headers=employer_headers)
    assert shift.json()["status"] == "no_cubierto"


async def test_la_cobertura_espera_la_hora_que_se_le_prometio_a_la_persona(
    client, session_factory, monkeypatch
):
    """A quien eligieron con el turno ya empezado se le dijo «tenés hasta las
    15:30»: cerrarle el turno antes sería faltar a eso (ADR-0053)."""
    monkeypatch.setattr(scheduler, "AsyncSessionLocal", session_factory)
    shift_id, employer_headers, _worker_headers, _wpid = await _asignado_shift_starting_ago(
        client,
        "nc_emp10@staffya.com",
        "nc_w10@staffya.com",
        ago=NOT_COVERED_GRACE_NORMAL + timedelta(minutes=1),
    )

    proxima = await scheduler.run_coverage_check()

    shift = (await client.get(f"/api/v1/shifts/{shift_id}", headers=employer_headers)).json()
    assert shift["status"] == "asignado"
    confirm_by = datetime.fromisoformat(shift["confirm_by"]).replace(tzinfo=None)
    assert proxima == confirm_by


async def test_urgent_shift_not_touched_before_its_grace_period(client, session_factory, monkeypatch):
    monkeypatch.setattr(scheduler, "AsyncSessionLocal", session_factory)
    shift_id, employer_headers, _worker_headers, _wpid = await _asignado_shift_starting_ago(
        client,
        "nc_emp3@staffya.com",
        "nc_w3@staffya.com",
        ago=timedelta(minutes=5),
        urgent=True,
    )

    next_deadline = await scheduler.run_coverage_check()

    shift = await client.get(f"/api/v1/shifts/{shift_id}", headers=employer_headers)
    assert shift.json()["status"] == "asignado"
    assert next_deadline is not None


# --- Turno nunca asignado (el otro hueco que reportó Julieta) --------------


async def test_published_never_assigned_expires_to_not_covered(client, session_factory, monkeypatch):
    monkeypatch.setattr(scheduler, "AsyncSessionLocal", session_factory)
    shift_id, employer_headers = await _published_shift_starting_ago(
        client, "nc_emp4@staffya.com", ago=NOT_COVERED_GRACE_NORMAL + timedelta(minutes=1)
    )

    await scheduler.run_coverage_check()

    shift = await client.get(f"/api/v1/shifts/{shift_id}", headers=employer_headers)
    assert shift.json()["status"] == "no_cubierto"

    notifications = await client.get("/api/v1/notifications", headers=employer_headers)
    assert any(n["type"] == "shift_not_covered" for n in notifications.json())


# --- Tras una ausencia: el turno se reofrece (U082, U080) -------------------
#
# Hasta U080 un turno reabierto por una ausencia quedaba fuera del feed (ya
# había empezado) y la pasada de cobertura lo cerraba enseguida. Ahora se
# reofrece como urgente mientras le queden 2 horas de horario, y recién ahí
# pasa a «no cubierto», con un texto que cuenta lo que pasó.

TEXTO_REOFRECIDO_SIN_REEMPLAZO = (
    "quedó sin cubrir: lo reofrecimos como urgente y no se consiguió reemplazo "
    "a tiempo. Podés publicarlo de nuevo."
)


def _aviso_no_cubierto(notifications) -> dict:
    avisos = [n for n in notifications.json() if n["type"] == "shift_not_covered"]
    assert len(avisos) == 1
    assert avisos[0]["title"] == "Un turno quedó sin cubrir"
    return avisos[0]


async def _quedan_menos_de_dos_horas(session_factory, shift_id: str) -> None:
    """Hace de cuenta que al turno le quedan 1 h 59 de horario: menos de lo
    que hace falta para seguir ofreciéndolo (`REOFFER_MIN_REMAINING`)."""
    async with session_factory() as session:
        model = await session.get(ShiftModel, UUID(shift_id))
        assert model is not None
        duracion = model.end_at - model.start_at
        model.end_at = (
            datetime.now(timezone.utc) + REOFFER_MIN_REMAINING - timedelta(minutes=1)
        )
        model.start_at = model.end_at - duracion
        await session.commit()


async def test_automatic_no_show_reoffers_and_closes_with_less_than_two_hours_left(
    client, session_factory, monkeypatch
):
    monkeypatch.setattr(scheduler, "AsyncSessionLocal", session_factory)
    shift_id, employer_headers, worker_headers = await _confirmed_shift_starting_ago(
        client, "nc_emp7@staffya.com", "nc_w7@staffya.com",
        ago=NOT_COVERED_GRACE_NORMAL + timedelta(minutes=1),
    )

    await scheduler.run_attendance_check()  # ausencia automática: reabre el turno
    await scheduler.run_coverage_check()  # le quedan casi 3 horas: no lo cierra

    shift = (await client.get(f"/api/v1/shifts/{shift_id}", headers=employer_headers)).json()
    assert shift["status"] == "buscando_personal"
    assert shift["reoffered_at"] is not None
    assert shift["urgent"] is True
    avisos = (await client.get("/api/v1/notifications", headers=employer_headers)).json()
    assert not any(n["type"] == "shift_not_covered" for n in avisos)
    [reabierto] = [n for n in avisos if n["type"] == "shift_reopened"]
    assert reabierto["title"] == "No registramos la llegada a tu turno"
    assert "lo reofrecimos como urgente hasta las" in reabierto["message"]
    assert "se paga lo que reste desde que llegue el reemplazo" in reabierto["message"]

    await _quedan_menos_de_dos_horas(session_factory, shift_id)
    await scheduler.run_coverage_check()

    shift = await client.get(f"/api/v1/shifts/{shift_id}", headers=employer_headers)
    assert shift.json()["status"] == "no_cubierto"
    aviso = _aviso_no_cubierto(await client.get("/api/v1/notifications", headers=employer_headers))
    assert aviso["message"].endswith(TEXTO_REOFRECIDO_SIN_REEMPLAZO)
    assert "nadie confirmara" not in aviso["message"]
    # El trabajador sólo tiene su aviso de ausencia, nada de «no cubierto».
    worker_notifs = await client.get("/api/v1/notifications", headers=worker_headers)
    assert not any(n["type"] == "shift_not_covered" for n in worker_notifs.json())


async def test_manual_no_show_reoffers_and_closes_with_less_than_two_hours_left(
    client, session_factory, monkeypatch
):
    monkeypatch.setattr(scheduler, "AsyncSessionLocal", session_factory)
    shift_id, employer_headers, worker_headers = await _confirmed_shift_starting_ago(
        client, "nc_emp8@staffya.com", "nc_w8@staffya.com",
        ago=NOT_COVERED_GRACE_NORMAL + timedelta(minutes=1),
    )
    marked = await client.post(f"/api/v1/shifts/{shift_id}/no-show", headers=employer_headers)
    assert marked.status_code == 200
    assert marked.json()["status"] == "buscando_personal"
    assert marked.json()["reoffered_at"] is not None

    await scheduler.run_coverage_check()
    avisos = (await client.get("/api/v1/notifications", headers=employer_headers)).json()
    assert not any(n["type"] == "shift_not_covered" for n in avisos)
    [reabierto] = [n for n in avisos if n["type"] == "shift_reopened"]
    assert reabierto["message"].startswith("Marcaste que ")

    await _quedan_menos_de_dos_horas(session_factory, shift_id)
    await scheduler.run_coverage_check()

    aviso = _aviso_no_cubierto(await client.get("/api/v1/notifications", headers=employer_headers))
    assert aviso["message"].endswith(TEXTO_REOFRECIDO_SIN_REEMPLAZO)
    worker_notifs = await client.get("/api/v1/notifications", headers=worker_headers)
    assert not any(n["type"] == "shift_not_covered" for n in worker_notifs.json())


async def _ausencia_y_reemplazo(client, session_factory, monkeypatch, n: int):
    """A confirma y falta (ausencia automática); el comercio asigna a B."""
    monkeypatch.setattr(scheduler, "AsyncSessionLocal", session_factory)
    shift_id, employer_headers, _a = await _confirmed_shift_starting_ago(
        client, f"nc_emp1{n}@staffya.com", f"nc_wa{n}@staffya.com",
        ago=NOT_COVERED_GRACE_NORMAL + timedelta(minutes=1),
    )
    await scheduler.run_attendance_check()
    b_headers = await auth_headers(client, "worker", f"nc_wb{n}@staffya.com")
    b = await client.post(
        "/api/v1/workers/me/profile", headers=b_headers, json={"skills": ["mozo"]}
    )
    assigned = await client.post(
        f"/api/v1/shifts/{shift_id}/assign",
        headers=employer_headers,
        json={"worker_profile_id": b.json()["id"]},
    )
    assert assigned.status_code == 200
    return shift_id, employer_headers, b_headers


async def test_not_covered_after_no_show_and_replacement_who_cancelled(
    client, session_factory, monkeypatch
):
    shift_id, employer_headers, b_headers = await _ausencia_y_reemplazo(
        client, session_factory, monkeypatch, 1
    )
    assert (await client.post(f"/api/v1/shifts/{shift_id}/confirm", headers=b_headers)).status_code == 200
    cancelled = await client.post(f"/api/v1/shifts/{shift_id}/worker-cancel", headers=b_headers)
    assert cancelled.status_code == 200
    # Se reofrece otra vez (ciclo nuevo): le sigue quedando horario.
    assert cancelled.json()["status"] == "buscando_personal"

    await scheduler.run_coverage_check()
    shift = await client.get(f"/api/v1/shifts/{shift_id}", headers=employer_headers)
    assert shift.json()["status"] == "buscando_personal"

    await _quedan_menos_de_dos_horas(session_factory, shift_id)
    await scheduler.run_coverage_check()

    shift = await client.get(f"/api/v1/shifts/{shift_id}", headers=employer_headers)
    assert shift.json()["status"] == "no_cubierto"
    aviso = _aviso_no_cubierto(await client.get("/api/v1/notifications", headers=employer_headers))
    assert aviso["message"].endswith(TEXTO_REOFRECIDO_SIN_REEMPLAZO)


async def test_not_covered_after_no_show_and_replacement_never_confirmed(
    client, session_factory, monkeypatch
):
    shift_id, employer_headers, _b = await _ausencia_y_reemplazo(
        client, session_factory, monkeypatch, 2
    )

    # Asignado sin confirmar, reofrecido: se espera hasta el final del horario.
    await scheduler.run_coverage_check()
    shift = await client.get(f"/api/v1/shifts/{shift_id}", headers=employer_headers)
    assert shift.json()["status"] == "asignado"

    # Se le cumple el plazo (ADR-0053): vuelve a ofrecerse, sin cerrarse.
    async with session_factory() as session:
        model = await session.get(ShiftModel, UUID(shift_id))
        assert model is not None
        model.confirm_by = datetime.now(timezone.utc) - timedelta(minutes=1)
        await session.commit()
    await scheduler.run_confirmation_check()
    shift = await client.get(f"/api/v1/shifts/{shift_id}", headers=employer_headers)
    assert shift.json()["status"] == "buscando_personal"

    await _quedan_menos_de_dos_horas(session_factory, shift_id)
    await scheduler.run_coverage_check()

    shift = await client.get(f"/api/v1/shifts/{shift_id}", headers=employer_headers)
    assert shift.json()["status"] == "no_cubierto"
    aviso = _aviso_no_cubierto(await client.get("/api/v1/notifications", headers=employer_headers))
    assert aviso["message"].endswith(TEXTO_REOFRECIDO_SIN_REEMPLAZO)


async def test_not_covered_without_prior_no_show_keeps_the_usual_text(
    client, session_factory, monkeypatch
):
    monkeypatch.setattr(scheduler, "AsyncSessionLocal", session_factory)
    shift_id, employer_headers, _w, _p = await _asignado_shift_starting_ago(
        client, "nc_emp9@staffya.com", "nc_w9@staffya.com",
        ago=NOT_COVERED_GRACE_NORMAL + timedelta(minutes=1),
    )
    await _sin_plazo_para_confirmar(session_factory, shift_id)

    await scheduler.run_coverage_check()

    aviso = _aviso_no_cubierto(await client.get("/api/v1/notifications", headers=employer_headers))
    assert aviso["message"].startswith("Se agotó el tiempo para cubrir ")
    assert aviso["message"].endswith("sin que nadie confirmara. Podés publicarlo de nuevo.")


# --- El scheduler nunca toca lo que ya está comprometido -------------------


async def test_confirmed_shift_is_never_touched_by_coverage_check(client, session_factory, monkeypatch):
    """Una vez CONFIRMADO, lo que puede fallar es un no-show
    (`Shift.no_show()`, chequeo de asistencia) — no una falta de cobertura.
    El chequeo de cobertura ni siquiera debe considerarlo."""
    monkeypatch.setattr(scheduler, "AsyncSessionLocal", session_factory)
    shift_id, employer_headers, _worker_headers = await _confirmed_shift_starting_ago(
        client,
        "nc_emp5@staffya.com",
        "nc_w5@staffya.com",
        # Mucho más que cualquiera de las dos ventanas de gracia: si el
        # chequeo de cobertura lo tocara por error, esto lo va a exponer.
        ago=NOT_COVERED_GRACE_NORMAL * 10,
    )

    await scheduler.run_coverage_check()

    shift = await client.get(f"/api/v1/shifts/{shift_id}", headers=employer_headers)
    assert shift.json()["status"] == "confirmado"


# --- El feed no ofrece algo cuyo horario ya pasó ----------------------------


async def test_feed_excludes_shift_within_grace_period_whose_start_at_passed(
    client, session_factory, monkeypatch
):
    """Independiente de que el scheduler ya haya corrido o no: un turno cuyo
    `start_at` pasó no tiene sentido ofrecerlo para postularse, ni siquiera
    mientras está todavía en su período de gracia."""
    monkeypatch.setattr(scheduler, "AsyncSessionLocal", session_factory)
    await _published_shift_starting_ago(
        client, "nc_emp6@staffya.com", ago=timedelta(minutes=5), urgent=False
    )
    worker_headers = await auth_headers(client, "worker", "nc_w6@staffya.com")

    feed = await client.get(
        "/api/v1/shifts/feed", headers=worker_headers, params={"city": "Palermo"}
    )
    assert feed.json() == []


async def test_feed_still_shows_a_shift_whose_time_has_not_come_yet(client):
    """Control: el filtro nuevo no esconde turnos futuros normales — sólo
    los que ya pasaron.

    Fecha explícita, relativa a "ahora": el default de `_shift_payload`
    (`tests/test_attendance.py`) todavía tiene la fecha fija que documenta
    `docs/TECH_DEBT.md` (T-DATE) — quedaría en el pasado y este control
    fallaría por el motivo equivocado."""
    start_at = datetime.now(timezone.utc).replace(tzinfo=None) + timedelta(days=30)
    end_at = start_at + timedelta(hours=5)
    employer_headers = await auth_headers(client, "employer", "nc_emp7@staffya.com")
    await client.post(
        "/api/v1/companies/me/profile",
        headers=employer_headers,
        json={"name": "Bar Palermo", "city": "Palermo"},
    )
    created = await client.post(
        "/api/v1/shifts",
        headers=employer_headers,
        json=_shift_payload(
            city="Palermo", start_at=start_at.isoformat(), end_at=end_at.isoformat()
        ),
    )
    shift_id = created.json()["id"]
    await client.post(f"/api/v1/shifts/{shift_id}/publish", headers=employer_headers)

    worker_headers = await auth_headers(client, "worker", "nc_w7@staffya.com")
    feed = await client.get(
        "/api/v1/shifts/feed", headers=worker_headers, params={"city": "Palermo"}
    )
    assert any(s["id"] == shift_id for s in feed.json())
