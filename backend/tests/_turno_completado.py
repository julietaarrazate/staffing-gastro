"""Un turno publicado que termina completado (cerrado con alguien que lo
trabajó), para los tests de puntualidad (ADR-0047) y de uso del plan
(ADR-0048).

Se publica por la API; la asignación, la llegada y la salida se ponen en la
base (marcarlas de verdad exige estar en el lugar y a la hora) y el cierre va
por la API, que es lo que se prueba.
"""

from datetime import datetime, timedelta, timezone
from uuid import UUID

from httpx import AsyncClient

from app.modules.shift.domain.value_objects import ShiftStatus
from app.modules.shift.infrastructure.models import ShiftModel
from tests._turno_empezado import elegida_antes_de_empezar
from tests.conftest import auth_headers


def ahora() -> datetime:
    return datetime.now(timezone.utc).replace(tzinfo=None)


def payload(**overrides) -> dict:
    inicio = ahora() + timedelta(days=1)
    datos = {
        "position": "mozo",
        "quantity": 1,
        "start_at": inicio.isoformat(),
        "end_at": (inicio + timedelta(hours=5)).isoformat(),
        "pay_amount": "70000.00",
        "city": "Palermo",
    }
    datos.update(overrides)
    return datos


async def comercio(client: AsyncClient, email: str) -> dict:
    headers = await auth_headers(client, "employer", email)
    await client.post(
        "/api/v1/companies/me/profile",
        headers=headers,
        json={"name": "Bar Palermo", "city": "Palermo"},
    )
    return headers


async def trabajador(client: AsyncClient, email: str) -> tuple[dict, str]:
    headers = await auth_headers(client, "worker", email)
    profile = await client.post(
        "/api/v1/workers/me/profile", headers=headers, json={"skills": ["mozo"]}
    )
    assert profile.status_code in (200, 201), profile.text
    return headers, profile.json()["id"]


async def publicar(client: AsyncClient, employer: dict, **overrides) -> str:
    created = await client.post("/api/v1/shifts", headers=employer, json=payload(**overrides))
    assert created.status_code == 201, created.text
    shift_id = created.json()["id"]
    published = await client.post(f"/api/v1/shifts/{shift_id}/publish", headers=employer)
    assert published.status_code == 200, published.text
    return shift_id


async def llevar_a_salida(
    session_factory,
    shift_id: str,
    worker_profile_id: str,
    *,
    llegada: timedelta | None = timedelta(minutes=-5),
) -> None:
    """Deja el turno con la salida marcada (CHECK_OUT), asignado a
    `worker_profile_id`. `llegada`: cuánto después del inicio marcó la
    llegada (negativo = antes); `None` = sin llegada marcada."""
    fin = ahora() - timedelta(hours=1)
    inicio = fin - timedelta(hours=5)
    async with session_factory() as session:
        model = await session.get(ShiftModel, UUID(shift_id))
        model.worker_profile_id = UUID(worker_profile_id)
        model.start_at = inicio
        model.end_at = fin
        model.status = ShiftStatus.CHECK_OUT.value
        model.confirmed_at = inicio - timedelta(hours=3)
        model.check_in_at = None if llegada is None else inicio + llegada
        model.check_out_at = fin
        await session.commit()


async def completar(
    client: AsyncClient,
    session_factory,
    employer: dict,
    worker_profile_id: str,
    *,
    llegada: timedelta | None = timedelta(minutes=-5),
    **overrides,
) -> str:
    """Publica, lleva a la salida y cierra con «Cerrar turno». Devuelve el id."""
    shift_id = await publicar(client, employer, **overrides)
    await llevar_a_salida(session_factory, shift_id, worker_profile_id, llegada=llegada)
    finished = await client.post(f"/api/v1/shifts/{shift_id}/finish", headers=employer)
    assert finished.status_code == 200, finished.text
    return shift_id


PALERMO = {"latitude": -34.58, "longitude": -58.43}


async def ciclo_real(
    client: AsyncClient,
    employer: dict,
    worker: dict,
    worker_profile_id: str,
    *,
    empezo_hace: timedelta = timedelta(0),
    pagar: bool = False,
    elegida_tarde: bool = False,
) -> str:
    """Un turno de punta a punta por la API: publicar, postular, asignar,
    confirmar, salir, marcar la llegada (ahora, así que queda `empezo_hace`
    tarde respecto del inicio), empezar, marcar la salida, cerrar y, si
    `pagar`, marcar el pago. El comercio tiene que estar en Palermo
    (`PALERMO`) para que la llegada se pueda marcar.

    Lo único que se toca en la base: queda anotado que a la persona la
    eligieron antes del inicio. Elegida con el turno ya empezado se la espera
    desde que confirmó y el turno no le mueve la puntualidad, que no es lo
    que estas pruebas miden; la que sí quiere ese caso pasa `elegida_tarde`
    y entonces no se toca nada (`test_turno_empezado.py`)."""
    inicio = ahora() - empezo_hace
    created = await client.post(
        "/api/v1/shifts",
        headers=employer,
        json=payload(
            start_at=inicio.isoformat(),
            end_at=(inicio + timedelta(hours=5)).isoformat(),
            **PALERMO,
        ),
    )
    assert created.status_code == 201, created.text
    shift_id = created.json()["id"]
    pasos = [
        (employer, f"/api/v1/shifts/{shift_id}/publish", None),
        (worker, f"/api/v1/applications/shifts/{shift_id}", None),
        (employer, f"/api/v1/shifts/{shift_id}/assign", {"worker_profile_id": worker_profile_id}),
        (worker, f"/api/v1/shifts/{shift_id}/confirm", None),
        (worker, f"/api/v1/shifts/{shift_id}/depart", None),
        (worker, f"/api/v1/shifts/{shift_id}/check-in", PALERMO),
        (worker, f"/api/v1/shifts/{shift_id}/start-working", None),
        (worker, f"/api/v1/shifts/{shift_id}/check-out", PALERMO),
        (employer, f"/api/v1/shifts/{shift_id}/finish", None),
    ]
    if pagar:
        pasos.append((employer, f"/api/v1/shifts/{shift_id}/mark-paid", None))
    for headers, url, body in pasos:
        kwargs = {"json": body} if body is not None else {}
        response = await client.post(url, headers=headers, **kwargs)
        assert response.status_code in (200, 201), f"{url}: {response.text}"
        if url.endswith("/confirm") and not elegida_tarde:
            await elegida_antes_de_empezar(shift_id)
    return shift_id


async def comercio_en_palermo(client: AsyncClient, email: str) -> dict:
    headers = await auth_headers(client, "employer", email)
    await client.post(
        "/api/v1/companies/me/profile",
        headers=headers,
        json={"name": "Bar Palermo", "city": "Palermo", **PALERMO},
    )
    return headers


async def trabajador_en_palermo(client: AsyncClient, email: str) -> tuple[dict, str]:
    headers = await auth_headers(client, "worker", email)
    profile = await client.post(
        "/api/v1/workers/me/profile",
        headers=headers,
        json={"skills": ["mozo"], "is_available": True, **PALERMO},
    )
    assert profile.status_code in (200, 201), profile.text
    return headers, profile.json()["id"]
