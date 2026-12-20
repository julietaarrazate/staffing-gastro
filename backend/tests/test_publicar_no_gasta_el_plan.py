"""Publicar no gasta el plan (ADR-0048, reemplaza la parte del ADR-0005).

Desde el 2026-12-20 (pedido de Julieta) un turno cuenta como uso del plan
cuando se completa: se cerró con alguien que lo trabajó
(`tests/test_uso_del_plan_al_completar.py`). Publicar, volver a publicar,
perder la carrera, reintentar con la misma clave o publicar un evento no suman
nada. Estos tests son los de antes («el uso cuenta publicaciones que
ocurrieron, no intentos») con la cuenta nueva: siempre cero."""

import uuid
from datetime import timedelta

import pytest
from httpx import AsyncClient

from app.core.config import settings
from app.core.tz import now_art
from app.modules.shift.domain.exceptions import ShiftConcurrentModificationError
from app.modules.shift.infrastructure.repositories import SqlAlchemyShiftRepository
from tests.test_subscription import _employer_with_company, _shift_payload

pytestmark = pytest.mark.asyncio


async def _draft(client: AsyncClient, headers: dict) -> str:
    created = await client.post("/api/v1/shifts", headers=headers, json=_shift_payload())
    assert created.status_code == 201
    return created.json()["id"]


async def _publish(client: AsyncClient, headers: dict, shift_id: str):
    return await client.post(f"/api/v1/shifts/{shift_id}/publish", headers=headers)


async def _turnos_usados(client: AsyncClient, headers: dict) -> int:
    subscription = await client.get("/api/v1/subscription", headers=headers)
    assert subscription.status_code == 200
    return subscription.json()["turnos_usados_mes"]


async def test_publicar_no_suma_al_uso_del_plan(client: AsyncClient):
    headers = await _employer_with_company(client, "uso_ok@staffya.com")
    assert await _turnos_usados(client, headers) == 0

    published = await _publish(client, headers, await _draft(client, headers))

    assert published.status_code == 200
    assert published.json()["status"] == "publicado"
    assert await _turnos_usados(client, headers) == 0


async def test_volver_a_publicar_un_turno_ya_publicado_no_suma(client: AsyncClient):
    headers = await _employer_with_company(client, "uso_repetido@staffya.com")
    shift_id = await _draft(client, headers)
    assert (await _publish(client, headers, shift_id)).status_code == 200

    # El mismo pedido otra vez (otra pestaña, un segundo toque): el turno ya
    # no está en borrador, así que no hay nada que publicar.
    for _ in range(2):
        again = await _publish(client, headers, shift_id)
        assert again.status_code == 400

    assert await _turnos_usados(client, headers) == 0


async def test_publicar_un_turno_cancelado_no_suma(client: AsyncClient):
    headers = await _employer_with_company(client, "uso_cancelado@staffya.com")
    shift_id = await _draft(client, headers)
    cancelled = await client.post(f"/api/v1/shifts/{shift_id}/cancel", headers=headers)
    assert cancelled.status_code == 200

    response = await _publish(client, headers, shift_id)

    assert response.status_code == 400
    assert await _turnos_usados(client, headers) == 0


async def test_perder_la_carrera_al_publicar_no_suma(
    client: AsyncClient, monkeypatch: pytest.MonkeyPatch
):
    """Dos pedidos a la vez sobre el mismo borrador: uno publica y el otro
    recibe «El turno cambió mientras tanto» (ADR-0016). El que perdió no
    publicó nada, así que no cuenta."""
    headers = await _employer_with_company(client, "uso_carrera@staffya.com")
    shift_id = await _draft(client, headers)

    async def lose_the_race(self, shift):
        raise ShiftConcurrentModificationError(str(shift.id))

    with monkeypatch.context() as patched:
        patched.setattr(SqlAlchemyShiftRepository, "update", lose_the_race)
        lost = await _publish(client, headers, shift_id)
    assert lost.status_code == 409
    assert await _turnos_usados(client, headers) == 0

    # El turno sigue en borrador y se puede publicar: tampoco cuenta.
    assert (await _publish(client, headers, shift_id)).status_code == 200
    assert await _turnos_usados(client, headers) == 0


async def test_repetir_con_la_misma_clave_de_idempotencia_no_suma(
    client: AsyncClient,
):
    employer = await _employer_with_company(client, "uso_idem@staffya.com")
    shift_id = await _draft(client, employer)
    headers = {**employer, "Idempotency-Key": str(uuid.uuid4())}

    first = await _publish(client, headers, shift_id)
    retry = await _publish(client, headers, shift_id)

    assert first.status_code == 200
    assert retry.status_code == 200
    assert retry.json() == first.json()
    assert await _turnos_usados(client, employer) == 0


async def test_con_el_tope_exigido_publicar_mas_que_el_tope_no_choca(
    client: AsyncClient, monkeypatch: pytest.MonkeyPatch
):
    """Con el tope exigido (plan inicial: 5 turnos completados), publicar seis
    no choca: el tope mira turnos completados, y no hay ninguno."""
    monkeypatch.setattr(settings, "subscriptions_enforced", True)
    headers = await _employer_with_company(client, "uso_tope@staffya.com")
    for _ in range(6):
        response = await _publish(client, headers, await _draft(client, headers))
        assert response.status_code == 200
    assert await _turnos_usados(client, headers) == 0


async def test_publicar_un_evento_no_suma(client: AsyncClient):
    headers = await _employer_with_company(client, "uso_evento@staffya.com")

    event = await client.post(
        "/api/v1/shifts/events",
        headers=headers,
        json={
            "name": "Casamiento",
            "start_at": "2026-06-28T20:00:00",
            "end_at": "2026-06-29T03:00:00",
            # Un evento se publica con zona: ciudad y punto en el mapa.
            "city": "Palermo",
            "latitude": -34.5889,
            "longitude": -58.4306,
            "roles": [
                {"position": "mozo", "count": 2, "pay_amount": "70000.00"},
                {"position": "bartender", "count": 1, "pay_amount": "80000.00"},
            ],
        },
    )

    assert event.status_code == 201, event.text
    assert len(event.json()["shifts"]) == 3
    assert await _turnos_usados(client, headers) == 0


# --- El reintento del asistente de publicar -------------------------------
# El asistente (`frontend/app/shifts/new/page.tsx`) crea un solo borrador por
# intento: si publicar falla, el reintento edita ese borrador (si la persona
# cambió algo) y vuelve a pedir que se publique. Estos tests recorren esos
# mismos pedidos contra la API real.


def _payload_del_asistente(**overrides) -> dict:
    # Siempre a futuro (relativo al reloj), no una fecha fija que se vence.
    dia = (now_art() + timedelta(days=90)).strftime("%Y-%m-%d")
    payload = {
        "position": "mozo",
        "quantity": 1,
        "start_at": f"{dia}T20:00:00-03:00",
        "end_at": f"{dia}T23:00:00-03:00",
        "pay_amount": "15000",
        "currency": "ARS",
        "tips": True,
        "meal": False,
        "urgent": False,
        "dress_code": None,
        "city": "Palermo",
        "latitude": -34.5889,
        "longitude": -58.4306,
    }
    payload.update(overrides)
    return payload


async def _turnos_del_comercio(client: AsyncClient, headers: dict) -> list[dict]:
    mine = await client.get("/api/v1/shifts/me", headers=headers)
    assert mine.status_code == 200
    return mine.json()


async def test_el_reintento_edita_el_borrador_y_publica_un_solo_turno(client: AsyncClient):
    employer = await _employer_with_company(client, "uso_reintento@staffya.com")
    created = await client.post(
        "/api/v1/shifts",
        headers={**employer, "Idempotency-Key": str(uuid.uuid4())},
        json=_payload_del_asistente(),
    )
    assert created.status_code == 201
    shift_id = created.json()["id"]

    # El primer publicar no llegó. La persona sube el pago y reintenta.
    edited = await client.put(
        f"/api/v1/shifts/{shift_id}",
        headers=employer,
        json=_payload_del_asistente(pay_amount="18000"),
    )
    assert edited.status_code == 200
    published = await client.post(
        f"/api/v1/shifts/{shift_id}/publish",
        headers={**employer, "Idempotency-Key": str(uuid.uuid4())},
    )
    assert published.status_code == 200

    shifts = await _turnos_del_comercio(client, employer)
    assert [(s["id"], s["status"]) for s in shifts] == [(shift_id, "publicado")]
    assert float(shifts[0]["pay_amount"]) == 18000
    assert await _turnos_usados(client, employer) == 0


async def test_editar_tras_un_publicar_que_si_llego_no_publica_de_nuevo(
    client: AsyncClient,
):
    """Mala señal: el publicar llegó y la respuesta se perdió. El reintento
    (con un cambio en el formulario) edita el turno ya publicado y repite el
    publicar con la misma clave: sigue habiendo un turno y un uso."""
    employer = await _employer_with_company(client, "uso_reintento2@staffya.com")
    created = await client.post(
        "/api/v1/shifts", headers=employer, json=_payload_del_asistente()
    )
    shift_id = created.json()["id"]
    publish_headers = {**employer, "Idempotency-Key": str(uuid.uuid4())}
    assert (await _publish(client, publish_headers, shift_id)).status_code == 200

    edited = await client.put(
        f"/api/v1/shifts/{shift_id}",
        headers=employer,
        json=_payload_del_asistente(pay_amount="18000"),
    )
    assert edited.status_code == 200
    assert (await _publish(client, publish_headers, shift_id)).status_code == 200

    shifts = await _turnos_del_comercio(client, employer)
    assert [(s["id"], s["status"]) for s in shifts] == [(shift_id, "publicado")]
    assert float(shifts[0]["pay_amount"]) == 18000
    assert await _turnos_usados(client, employer) == 0
