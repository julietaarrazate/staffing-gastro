"""Un pedido a la IA no retiene su conexión a la base mientras espera
(auditoría antes de la beta, fase 2).

Google puede tardar 20 segundos por intento, con reintentos. Cada pedido
tenía tomada una de las 11 conexiones todo ese tiempo: once pedidos juntos de
una sola cuenta dejaban a todos los demás esperando la base. Además hay un
tope de pedidos a la IA en curso a la vez.
"""

import asyncio

import pytest
import pytest_asyncio
from httpx import AsyncClient

from app.core import gemini as gemini_mod
from app.core.config import settings
from app.core.database import get_session
from app.core.gemini import GeminiUnavailableError
from app.main import app
from tests.conftest import auth_headers, make_admin

pytestmark = pytest.mark.asyncio

API = "/api/v1"


@pytest_asyncio.fixture
async def ia(client: AsyncClient, session_factory, monkeypatch):
    """La IA falsa anota si, mientras «espera a Google», la sesión del pedido
    sigue con una transacción abierta (o sea, con una conexión tomada)."""
    sesiones = []
    con_conexion_tomada: list[bool] = []

    async def sesion_del_pedido():
        async with session_factory() as session:
            sesiones.append(session)
            yield session

    async def google_lento(payload: dict, *, budget: str) -> dict:
        con_conexion_tomada.append(sesiones[-1].in_transaction())
        raise GeminiUnavailableError("prueba")

    app.dependency_overrides[get_session] = sesion_del_pedido
    monkeypatch.setattr(settings, "gemini_api_key", "clave-de-prueba")
    monkeypatch.setattr(gemini_mod, "_call_gemini", google_lento)
    return con_conexion_tomada


async def test_interpretar_un_turno_suelta_la_conexion(client: AsyncClient, ia):
    comercio = await auth_headers(client, "employer", "ia_parse@staffya.com")

    resp = await client.post(
        f"{API}/shifts/parse-text", headers=comercio, json={"text": "un mozo para mañana a las 20"}
    )

    assert resp.status_code == 503, resp.text
    assert ia == [False]


async def test_el_asistente_del_comercio_suelta_la_conexion(client: AsyncClient, ia):
    comercio = await auth_headers(client, "employer", "ia_asistente@staffya.com")
    await client.post(
        f"{API}/companies/me/profile", headers=comercio, json={"name": "Bar", "city": "Palermo"}
    )

    resp = await client.post(
        f"{API}/assistant/query", headers=comercio, json={"text": "quiénes se postularon hoy"}
    )

    assert resp.status_code == 503, resp.text
    assert ia == [False]


async def test_el_asistente_de_quien_trabaja_suelta_la_conexion(client: AsyncClient, ia):
    persona = await auth_headers(client, "worker", "ia_worker@staffya.com")

    resp = await client.post(
        f"{API}/assistant/worker-query", headers=persona, json={"text": "turnos de mozo en Palermo"}
    )

    assert resp.status_code == 503, resp.text
    assert ia == [False]


async def test_la_sugerencia_de_soporte_suelta_la_conexion(
    client: AsyncClient, session_factory, ia
):
    persona = await auth_headers(client, "worker", "ia_soporte@staffya.com")
    ticket = await client.post(
        f"{API}/support/tickets",
        headers=persona,
        json={"category": "otro", "subject": "No me llega el aviso", "body": "Hola, no me llega."},
    )
    assert ticket.status_code == 201, ticket.text
    admin = await make_admin(client, session_factory, "ia_admin@staffya.com")

    resp = await client.post(
        f"{API}/support/tickets/{ticket.json()['id']}/ai-suggestion", headers=admin
    )

    assert resp.status_code in (502, 503), resp.text
    assert ia == [False]


async def test_hay_un_tope_de_pedidos_a_la_ia_a_la_vez(monkeypatch):
    monkeypatch.setattr(gemini_mod, "_MAX_CONCURRENT_CALLS", 2)
    monkeypatch.setattr(gemini_mod, "_WAIT_FOR_TURN_SECONDS", 0.3)
    monkeypatch.setattr(gemini_mod, "_WAIT_STEP_SECONDS", 0.05)
    soltar = asyncio.Event()
    descontados: list[str] = []

    async def google_lento(payload: dict, *, budget: str) -> dict:
        descontados.append(budget)
        await soltar.wait()
        return {"ok": True}

    monkeypatch.setattr(gemini_mod, "_call_provider", google_lento)

    en_curso = [
        asyncio.create_task(gemini_mod._call_gemini({}, budget="parse_shift_text"))
        for _ in range(2)
    ]
    await asyncio.sleep(0.05)

    # El tercero espera un rato corto y recibe «probá de nuevo», sin gastar
    # del presupuesto del día.
    with pytest.raises(GeminiUnavailableError):
        await gemini_mod._call_gemini({}, budget="parse_shift_text")
    assert len(descontados) == 2

    soltar.set()
    assert await asyncio.gather(*en_curso) == [{"ok": True}, {"ok": True}]
    # Con lugar libre, el siguiente pasa.
    assert await gemini_mod._call_gemini({}, budget="parse_shift_text") == {"ok": True}
    assert gemini_mod._calls_in_flight == 0
