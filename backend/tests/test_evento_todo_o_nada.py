"""Un evento se publica entero o no se publica nada (auditoría antes de la
beta, fase 2).

Antes cada puesto se creaba y se publicaba por separado: si algo fallaba a
mitad quedaban los primeros, y al reintentar se repetían en otro evento (de 5
puestos quedaban 8, en dos eventos). Y entraban hasta 1.000 puestos en un
solo pedido.
"""

from datetime import datetime, timedelta, timezone

import pytest
from httpx import AsyncClient

from app.modules.shift.api.schemas import MAX_PUESTOS_POR_EVENTO
from app.modules.shift.domain.entities import Shift
from tests.conftest import auth_headers

pytestmark = pytest.mark.asyncio

API = "/api/v1"


async def _comercio(client: AsyncClient, email: str) -> dict:
    headers = await auth_headers(client, "employer", email)
    await client.post(
        f"{API}/companies/me/profile", headers=headers, json={"name": "Salón", "city": "Palermo"}
    )
    return headers


def _evento(roles: list[dict]) -> dict:
    inicio = datetime.now(timezone.utc).replace(tzinfo=None, microsecond=0) + timedelta(days=3)
    return {
        "name": "Casamiento",
        "start_at": inicio.isoformat(),
        "end_at": (inicio + timedelta(hours=6)).isoformat(),
        "city": "Palermo",
        "latitude": -34.5875,
        "longitude": -58.43,
        "roles": roles,
    }


async def _mis_turnos(client: AsyncClient, headers: dict) -> list[dict]:
    resp = await client.get(f"{API}/shifts/me", headers=headers, params={"limit": 100})
    assert resp.status_code == 200, resp.text
    return resp.json()


async def test_si_falla_a_mitad_no_queda_nada_y_reintentar_no_repite(
    client: AsyncClient, monkeypatch
):
    comercio = await _comercio(client, "evento_mitad@staffya.com")
    payload = _evento([{"position": "mozo", "count": 5, "pay_amount": "50000.00"}])
    publicar = Shift.publish
    llamadas = {"n": 0}

    def falla_en_el_cuarto(self):
        llamadas["n"] += 1
        if llamadas["n"] == 4:
            raise RuntimeError("se cayó a mitad del evento")
        return publicar(self)

    with monkeypatch.context() as m:
        m.setattr(Shift, "publish", falla_en_el_cuarto)
        with pytest.raises(RuntimeError):
            await client.post(f"{API}/shifts/events", headers=comercio, json=payload)

    assert await _mis_turnos(client, comercio) == []

    reintento = await client.post(f"{API}/shifts/events", headers=comercio, json=payload)

    assert reintento.status_code == 201, reintento.text
    turnos = await _mis_turnos(client, comercio)
    assert len(turnos) == 5
    assert {t["event_id"] for t in turnos} == {reintento.json()["event_id"]}
    assert all(t["status"] == "publicado" for t in turnos)


async def test_un_evento_tiene_un_tope_de_puestos_en_total(client: AsyncClient):
    comercio = await _comercio(client, "evento_tope@staffya.com")
    de_mas = _evento(
        [
            {"position": "mozo", "count": MAX_PUESTOS_POR_EVENTO - 10, "pay_amount": "50000.00"},
            {"position": "bartender", "count": 10, "pay_amount": "60000.00"},
            {"position": "cocinero", "count": 1, "pay_amount": "70000.00"},
        ]
    )

    resp = await client.post(f"{API}/shifts/events", headers=comercio, json=de_mas)

    assert resp.status_code == 422, resp.text
    [error] = resp.json()["detail"]
    assert error["type"] == "evento_demasiado_grande"
    assert str(MAX_PUESTOS_POR_EVENTO) in error["msg"]
    # La misma palabra que usa la pantalla: «personas», no «puestos».
    assert "personas en total" in error["msg"]
    assert await _mis_turnos(client, comercio) == []


async def test_un_evento_con_el_tope_justo_entra_entero(client: AsyncClient):
    comercio = await _comercio(client, "evento_justo@staffya.com")
    justo = _evento(
        [
            {"position": "mozo", "count": MAX_PUESTOS_POR_EVENTO - 10, "pay_amount": "50000.00"},
            {"position": "bartender", "count": 10, "pay_amount": "60000.00"},
        ]
    )

    resp = await client.post(f"{API}/shifts/events", headers=comercio, json=justo)

    assert resp.status_code == 201, resp.text
    body = resp.json()
    assert body["requested"] == MAX_PUESTOS_POR_EVENTO
    assert len(body["shifts"]) == MAX_PUESTOS_POR_EVENTO
    assert {s["status"] for s in body["shifts"]} == {"publicado"}
    perfil = (await client.get(f"{API}/companies/me/profile", headers=comercio)).json()
    assert perfil["events_published"] == MAX_PUESTOS_POR_EVENTO


async def test_los_puestos_de_un_evento_salen_en_un_orden_fijo(client: AsyncClient):
    """Al guardarse todos juntos compartían la hora de alta, y los listados
    (que ordenan por esa hora) los devolvían en el orden que quisiera la base.
    Cada puesto lleva la suya, un instante después del anterior, como cuando
    se guardaban de a uno: el último cargado sale primero."""
    comercio = await _comercio(client, "evento_orden@staffya.com")
    payload = _evento(
        [
            {"position": "mozo", "count": 2, "pay_amount": "50000.00"},
            {"position": "bartender", "count": 1, "pay_amount": "60000.00"},
            {"position": "cocinero", "count": 2, "pay_amount": "70000.00"},
        ]
    )

    resp = await client.post(f"{API}/shifts/events", headers=comercio, json=payload)
    assert resp.status_code == 201, resp.text
    cargados = [s["id"] for s in resp.json()["shifts"]]

    persona = await auth_headers(client, "worker", "evento_orden_w@staffya.com")
    feed = await client.get(f"{API}/shifts/feed", headers=persona, params={"limit": 50})
    assert feed.status_code == 200, feed.text
    assert [t["id"] for t in feed.json() if t["id"] in cargados] == cargados[::-1]
