"""Uso del plan al completar (ADR-0048, pedido de Julieta 2026-12-20).

Un turno cuenta como uso del plan cuando se asignó y se completó (se cerró con
alguien que lo trabajó), una sola vez, en la ventana de uso vigente cuando se
cerró. Publicar no cuenta (`tests/test_publicar_no_gasta_el_plan.py`). Con el
tope exigido, publicar choca cuando ya se completaron tantos turnos como el
tope: la misma cuenta. Hoy no se cobra; queda registrado igual.
"""

from datetime import datetime, timedelta, timezone
from uuid import UUID

import pytest
from httpx import AsyncClient
from sqlalchemy import select

from app.core.config import settings
from app.modules.shift.infrastructure.models import ShiftModel
from app.modules.shift.infrastructure.repositories import SqlAlchemyShiftRepository
from app.modules.subscription.infrastructure.models import SubscriptionModel
from tests._turno_completado import (
    comercio,
    completar,
    llevar_a_salida,
    payload,
    publicar,
    trabajador,
)

pytestmark = pytest.mark.asyncio


async def _usados(client: AsyncClient, employer: dict) -> int:
    response = await client.get("/api/v1/subscription", headers=employer)
    assert response.status_code == 200
    return response.json()["turnos_usados_mes"]


async def test_completar_un_turno_suma_uno_y_publicar_no(client: AsyncClient, session_factory):
    employer = await comercio(client, "upc_emp1@staffya.com")
    _, profile_id = await trabajador(client, "upc_w1@staffya.com")

    shift_id = await publicar(client, employer)
    assert await _usados(client, employer) == 0

    await llevar_a_salida(session_factory, shift_id, profile_id)
    assert await _usados(client, employer) == 0  # trabajado, sin cerrar: todavía no

    finished = await client.post(f"/api/v1/shifts/{shift_id}/finish", headers=employer)
    assert finished.status_code == 200
    assert await _usados(client, employer) == 1

    async with session_factory() as session:
        model = await session.get(ShiftModel, UUID(shift_id))
        assert model.plan_usage_counted_at is not None


async def test_se_cuenta_una_sola_vez(client: AsyncClient, session_factory):
    employer = await comercio(client, "upc_emp2@staffya.com")
    _, profile_id = await trabajador(client, "upc_w2@staffya.com")
    shift_id = await completar(client, session_factory, employer, profile_id)

    again = await client.post(f"/api/v1/shifts/{shift_id}/finish", headers=employer)
    assert again.status_code == 400
    # La marca ya está: un segundo intento de contarlo (cierre repetido, dos a
    # la vez) no la toma.
    async with session_factory() as session:
        repo = SqlAlchemyShiftRepository(session)
        assert await repo.mark_plan_usage_counted(UUID(shift_id), datetime.now(timezone.utc)) is False
    assert await _usados(client, employer) == 1


async def test_un_turno_cancelado_no_cuenta(client: AsyncClient):
    employer = await comercio(client, "upc_emp3@staffya.com")
    shift_id = await publicar(client, employer)
    cancelled = await client.post(f"/api/v1/shifts/{shift_id}/cancel", headers=employer)
    assert cancelled.status_code == 200
    assert await _usados(client, employer) == 0


async def test_cuenta_en_la_ventana_vigente_al_cerrar(client: AsyncClient, session_factory):
    """La ventana de uso es la del plan (30 días). Un turno que se cierra con
    la ventana vencida abre una nueva y cuenta ahí, aunque se haya trabajado
    antes: vale el momento en que se completó."""
    employer = await comercio(client, "upc_emp4@staffya.com")
    _, profile_id = await trabajador(client, "upc_w4@staffya.com")
    await completar(client, session_factory, employer, profile_id)
    assert await _usados(client, employer) == 1

    viejo = datetime.now(timezone.utc) - timedelta(days=40)
    async with session_factory() as session:
        sub = (await session.execute(select(SubscriptionModel))).scalar_one()
        sub.period_start = viejo
        sub.period_end = viejo + timedelta(days=30)
        await session.commit()

    await completar(client, session_factory, employer, profile_id)
    assert await _usados(client, employer) == 1
    async with session_factory() as session:
        sub = (await session.execute(select(SubscriptionModel))).scalar_one()
        inicio = sub.period_start.replace(tzinfo=None)
        assert inicio > datetime.now(timezone.utc).replace(tzinfo=None) - timedelta(minutes=5)


async def test_con_el_tope_exigido_publicar_mira_los_completados(
    client: AsyncClient, session_factory, monkeypatch: pytest.MonkeyPatch
):
    monkeypatch.setattr(settings, "subscriptions_enforced", True)
    employer = await comercio(client, "upc_emp5@staffya.com")
    _, profile_id = await trabajador(client, "upc_w5@staffya.com")

    for _ in range(5):
        await completar(client, session_factory, employer, profile_id)
    assert await _usados(client, employer) == 5

    sexto = await client.post("/api/v1/shifts", headers=employer, json=payload())
    blocked = await client.post(f"/api/v1/shifts/{sexto.json()['id']}/publish", headers=employer)
    assert blocked.status_code == 402
    assert await _usados(client, employer) == 5

