"""Puntualidad sin llegada marcada (ADR-0047, pedido de Julieta 2026-12-20).

1. Un turno cerrado sin llegada marcada no cuenta para la puntualidad, ni a
   favor ni en contra (antes contaba como tarde y dejaba un 0 % injusto).
   Hoy el flujo no deja cerrar sin llegada: esos casos son datos viejos, y se
   arman en la base (`completar(..., llegada=None)`).
2. El comercio responde «¿Llegó a horario?» con la reseña cuando no hubo
   llegada marcada o cuando la persona la marcó tarde; su respuesta reemplaza
   al dato de la llegada, una sola vez y sin duplicar la muestra. Esto se
   prueba también punta a punta por la API (`ciclo_real`).
3. El perfil dice cuántos turnos cuentan (`punctuality_samples`): con menos de
   tres, las pantallas dicen «sin datos todavía».
4. La migración 0078 recalcula desde los turnos reales, y es idempotente.
"""

import importlib.util
from datetime import timedelta
from pathlib import Path
from uuid import UUID

import pytest
from httpx import AsyncClient
from sqlalchemy import text

from app.modules.matching.domain.scoring import puntualidad_para_ordenar
from app.modules.shift.domain.punctuality import minutes_late, punctuality_of
from app.modules.shift.infrastructure.models import ShiftModel
from app.modules.worker.infrastructure.models import WorkerProfileModel
from app.modules.worker.infrastructure.repositories import SqlAlchemyWorkerProfileRepository
from tests._turno_completado import (
    ahora,
    ciclo_real,
    comercio,
    comercio_en_palermo,
    completar,
    trabajador,
    trabajador_en_palermo,
)

pytestmark = pytest.mark.asyncio


async def _perfil(client: AsyncClient, worker: dict) -> dict:
    response = await client.get("/api/v1/workers/me/profile", headers=worker)
    assert response.status_code == 200
    return response.json()


def test_sin_llegada_marcada_no_cuenta_salvo_la_respuesta_del_comercio():
    inicio = ahora()
    assert punctuality_of(None, inicio, False) is None
    assert punctuality_of(None, inicio, False, None, True) is True
    assert punctuality_of(None, inicio, False, None, False) is False
    # La respuesta del comercio al calificar manda sobre la llegada marcada.
    assert punctuality_of(inicio, inicio, False, None, False) is False
    assert punctuality_of(inicio + timedelta(minutes=20), inicio, False, None, True) is True
    assert punctuality_of(inicio, inicio, False, False, True) is True
    assert minutes_late(inicio + timedelta(minutes=20), inicio) == 20
    assert minutes_late(inicio + timedelta(minutes=4), inicio) is None
    # Al reemplazo de un turno ya empezado no se lo mide nunca.
    assert punctuality_of(None, inicio, True, None, True) is None


async def test_cerrar_sin_llegada_no_mueve_la_puntualidad(client: AsyncClient, session_factory):
    employer = await comercio(client, "psl_emp1@staffya.com")
    worker, profile_id = await trabajador(client, "psl_w1@staffya.com")

    await completar(client, session_factory, employer, profile_id, llegada=timedelta(minutes=-5))
    await completar(client, session_factory, employer, profile_id, llegada=None)

    body = await _perfil(client, worker)
    assert body["events_completed"] == 2
    assert body["punctuality_samples"] == 1
    assert body["punctuality_rate"] == pytest.approx(1.0)


async def test_solo_turnos_sin_llegada_no_dejan_cero(client: AsyncClient, session_factory):
    employer = await comercio(client, "psl_emp2@staffya.com")
    worker, profile_id = await trabajador(client, "psl_w2@staffya.com")

    await completar(client, session_factory, employer, profile_id, llegada=None)

    body = await _perfil(client, worker)
    assert body["events_completed"] == 1
    assert body["punctuality_samples"] == 0
    # Sin turnos que cuenten no hay %: las pantallas dicen «sin datos
    # todavía» y para ordenar vale como neutro, no como 0.
    assert puntualidad_para_ordenar(body["punctuality_rate"], body["punctuality_samples"]) == 1.0


async def test_la_respuesta_del_comercio_cuenta_una_sola_vez(
    client: AsyncClient, session_factory
):
    employer = await comercio(client, "psl_emp3@staffya.com")
    worker, profile_id = await trabajador(client, "psl_w3@staffya.com")
    a_horario = await completar(client, session_factory, employer, profile_id, llegada=None)
    tarde = await completar(client, session_factory, employer, profile_id, llegada=None)

    detalle = await client.get(f"/api/v1/shifts/{a_horario}", headers=employer)
    assert detalle.json()["asks_arrival_at_close"] is True

    respuesta = await client.post(
        f"/api/v1/shifts/{a_horario}/arrival-at-close", headers=employer, json={"on_time": True}
    )
    assert respuesta.status_code == 200
    assert respuesta.json()["arrival_on_time_at_close"] is True
    assert respuesta.json()["asks_arrival_at_close"] is False
    respuesta = await client.post(
        f"/api/v1/shifts/{tarde}/arrival-at-close", headers=employer, json={"on_time": False}
    )
    assert respuesta.status_code == 200

    # Una segunda respuesta no se acepta ni suma de nuevo.
    otra = await client.post(
        f"/api/v1/shifts/{a_horario}/arrival-at-close", headers=employer, json={"on_time": False}
    )
    assert otra.status_code == 400

    body = await _perfil(client, worker)
    assert body["events_completed"] == 2
    assert body["punctuality_samples"] == 2
    assert body["punctuality_rate"] == pytest.approx(0.5)


async def test_no_se_pregunta_si_hubo_llegada_marcada(client: AsyncClient, session_factory):
    employer = await comercio(client, "psl_emp4@staffya.com")
    _, profile_id = await trabajador(client, "psl_w4@staffya.com")
    shift_id = await completar(client, session_factory, employer, profile_id)

    detalle = await client.get(f"/api/v1/shifts/{shift_id}", headers=employer)
    assert detalle.json()["asks_arrival_at_close"] is False
    respuesta = await client.post(
        f"/api/v1/shifts/{shift_id}/arrival-at-close", headers=employer, json={"on_time": True}
    )
    assert respuesta.status_code == 400


async def test_un_turno_ajeno_da_404(client: AsyncClient, session_factory):
    employer = await comercio(client, "psl_emp5@staffya.com")
    otro = await comercio(client, "psl_emp5b@staffya.com")
    _, profile_id = await trabajador(client, "psl_w5@staffya.com")
    shift_id = await completar(client, session_factory, employer, profile_id, llegada=None)

    respuesta = await client.post(
        f"/api/v1/shifts/{shift_id}/arrival-at-close", headers=otro, json={"on_time": True}
    )
    assert respuesta.status_code == 404


async def test_las_muestras_llegan_a_postulantes(client: AsyncClient, session_factory):
    """El porcentaje se muestra con 3 o más turnos que cuentan: el comercio
    que mira postulantes recibe cuántos son."""
    employer = await comercio(client, "psl_emp6@staffya.com")
    worker, profile_id = await trabajador(client, "psl_w6@staffya.com")
    for llegada in (timedelta(minutes=-5), timedelta(minutes=30), None):
        await completar(client, session_factory, employer, profile_id, llegada=llegada)

    body = await _perfil(client, worker)
    assert body["punctuality_samples"] == 2
    assert body["punctuality_rate"] == pytest.approx(0.5)


# --- Punta a punta por la API, sin tocar la base ---------------------------


async def test_llegada_tarde_el_comercio_dice_si_y_corrige_la_muestra(client: AsyncClient):
    employer = await comercio_en_palermo(client, "psl_emp8@staffya.com")
    worker, profile_id = await trabajador_en_palermo(client, "psl_w8@staffya.com")
    shift_id = await ciclo_real(
        client, employer, worker, profile_id, empezo_hace=timedelta(minutes=20)
    )

    detalle = (await client.get(f"/api/v1/shifts/{shift_id}", headers=employer)).json()
    assert detalle["status"] == "finalizado"
    assert detalle["asks_arrival_at_close"] is True
    assert detalle["arrival_late_minutes"] in (19, 20)
    body = await _perfil(client, worker)
    assert (body["punctuality_samples"], body["punctuality_rate"]) == (1, pytest.approx(0.0))

    respuesta = await client.post(
        f"/api/v1/shifts/{shift_id}/arrival-at-close", headers=employer, json={"on_time": True}
    )
    assert respuesta.status_code == 200, respuesta.text
    assert respuesta.json()["asks_arrival_at_close"] is False
    body = await _perfil(client, worker)
    # Corrige la misma muestra: sigue siendo un turno que cuenta, ahora a horario.
    assert body["punctuality_samples"] == 1
    assert body["punctuality_rate"] == pytest.approx(1.0)

    otra = await client.post(
        f"/api/v1/shifts/{shift_id}/arrival-at-close", headers=employer, json={"on_time": False}
    )
    assert otra.status_code == 400


async def test_llegada_tarde_en_un_turno_pagado_tambien_se_pregunta(client: AsyncClient):
    employer = await comercio_en_palermo(client, "psl_emp9@staffya.com")
    worker, profile_id = await trabajador_en_palermo(client, "psl_w9@staffya.com")
    shift_id = await ciclo_real(
        client, employer, worker, profile_id, empezo_hace=timedelta(minutes=20), pagar=True
    )
    detalle = (await client.get(f"/api/v1/shifts/{shift_id}", headers=employer)).json()
    assert detalle["status"] == "pagado"
    assert detalle["asks_arrival_at_close"] is True

    respuesta = await client.post(
        f"/api/v1/shifts/{shift_id}/arrival-at-close", headers=employer, json={"on_time": False}
    )
    assert respuesta.status_code == 200, respuesta.text
    body = await _perfil(client, worker)
    # «No» confirma la tarde: la muestra no se duplica.
    assert (body["punctuality_samples"], body["punctuality_rate"]) == (1, pytest.approx(0.0))


async def test_llegada_a_horario_no_se_pregunta(client: AsyncClient):
    employer = await comercio_en_palermo(client, "psl_emp10@staffya.com")
    worker, profile_id = await trabajador_en_palermo(client, "psl_w10@staffya.com")
    shift_id = await ciclo_real(client, employer, worker, profile_id)
    detalle = (await client.get(f"/api/v1/shifts/{shift_id}", headers=employer)).json()
    assert detalle["asks_arrival_at_close"] is False
    assert detalle["arrival_late_minutes"] is None
    respuesta = await client.post(
        f"/api/v1/shifts/{shift_id}/arrival-at-close", headers=employer, json={"on_time": True}
    )
    assert respuesta.status_code == 400


async def test_los_contadores_suman_en_la_base_sin_pisarse(
    client: AsyncClient, session_factory
):
    """Dos registros a la vez de la misma persona (dos sesiones; la primera ya
    había leído el perfil) suman los dos: la suma va en la base."""
    _, profile_id = await trabajador(client, "psl_w11@staffya.com")
    pid = UUID(profile_id)
    async with session_factory() as a, session_factory() as b:
        await a.get(WorkerProfileModel, pid)  # lectura vieja
        await SqlAlchemyWorkerProfileRepository(b).record_completed_shift(pid, punctual=True)
        await SqlAlchemyWorkerProfileRepository(a).record_completed_shift(pid, punctual=False)
    async with session_factory() as session:
        perfil = await session.get(WorkerProfileModel, pid)
        assert perfil.events_completed == 2
        assert (perfil.punctuality_samples, perfil.punctuality_on_time) == (2, 1)
        assert perfil.punctuality_rate == pytest.approx(0.5)


# --- Recálculo de la migración 0078 ------------------------------------------

MIGRACION = (
    Path(__file__).resolve().parents[1]
    / "alembic"
    / "versions"
    / "0078_puntualidad_y_uso_del_plan.py"
)


def _recalcular():
    spec = importlib.util.spec_from_file_location("migracion_0078", MIGRACION)
    module = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(module)
    return module.recalcular


async def test_el_recalculo_saca_el_cero_injusto_y_es_idempotente(
    client: AsyncClient, session_factory
):
    employer = await comercio(client, "psl_emp7@staffya.com")
    _, profile_id = await trabajador(client, "psl_w7@staffya.com")
    ids = [
        await completar(client, session_factory, employer, profile_id, llegada=llegada)
        for llegada in (None, None, timedelta(minutes=-10), timedelta(minutes=20))
    ]
    # Como quedaba con la regla vieja: promedio móvil con los dos turnos sin
    # llegada contados como tarde, y sin muestras.
    async with session_factory() as session:
        perfil = await session.get(WorkerProfileModel, UUID(profile_id))
        perfil.punctuality_rate = 0.25
        perfil.punctuality_samples = 0
        perfil.punctuality_on_time = 0
        await session.commit()
        # El comercio respondió «llegó a horario» en uno de los sin llegada.
        turno = await session.get(ShiftModel, UUID(ids[0]))
        turno.arrival_on_time_at_close = True
        # Pagado también es completado.
        pagado = await session.get(ShiftModel, UUID(ids[3]))
        pagado.status = "pagado"
        await session.commit()

    recalcular = _recalcular()
    for _ in range(2):
        async with session_factory() as session:
            await session.run_sync(lambda s: recalcular(s.connection()))
            await session.commit()
        async with session_factory() as session:
            perfil = await session.get(WorkerProfileModel, UUID(profile_id))
            assert perfil.punctuality_samples == 3
            assert perfil.punctuality_on_time == 2
            assert perfil.punctuality_rate == pytest.approx(2 / 3)
            usados = (
                await session.execute(text("SELECT turnos_usados_mes FROM subscriptions"))
            ).scalar_one()
            # Los cuatro turnos se cerraron dentro de la ventana vigente.
            assert usados == 4
