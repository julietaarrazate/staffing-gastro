"""Tests de "Disponible ahora" (ADR-0014): el trabajador prende su posición
real por una ventana corta, para que la distancia que ve el comercio (mapa y
matching) no dependa de dónde vive sino de dónde está buscando en este
momento.

Tres decisiones de Julieta, tomadas antes de escribir código:
1. Ventana corta (`AVAILABLE_NOW_TTL`) desde que se prende. Eran 4 horas;
   desde el ADR-0062 (Abril, 2026-12-28) son 2, y 15 minutos antes de
   apagarse se le pregunta a la persona si sigue.
2. El pin desplazado (S4, `fuzz_point`) también aplica al admin — mismo
   endpoint que el comercio, sin excepción.
3. Sólo corrige la distancia — nunca sube al trabajador en el ranking del
   matching (`scoring.py` no se toca).

Mismo patrón que test_scheduler.py/test_shift_not_covered.py: manipulación
directa de la fila en la base (vía `session_factory`) para simular el
vencimiento del TTL sin esperar las horas reales.
"""

from datetime import datetime, timedelta, timezone

import pytest
from httpx import AsyncClient
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession, async_sessionmaker

from app.modules.identity.infrastructure.repositories import SqlAlchemyUserRepository
from app.modules.notification.domain.value_objects import (
    NotificationType,
    deep_link_for,
)
from app.modules.shift.application import scheduler
from app.modules.shift.infrastructure.repositories import SqlAlchemyShiftRepository
from app.modules.worker.application.services import WorkerProfileService
from app.modules.worker.infrastructure.models import WorkerProfileModel
from app.modules.worker.infrastructure.repositories import SqlAlchemyWorkerProfileRepository
from tests.conftest import auth_headers

pytestmark = pytest.mark.asyncio

# Apagado o vencido: ni estado ni posición (la posición sólo viaja a su dueña
# mientras sigue vigente, ADR-0043).
APAGADO = {
    "active": False,
    "until": None,
    "ask_from": None,
    "latitude": None,
    "longitude": None,
}


async def _worker_with_profile(
    client: AsyncClient, email: str, *, latitude: float, longitude: float, **overrides
) -> dict:
    headers = await auth_headers(client, "worker", email)
    payload = {
        "skills": ["mozo"],
        "latitude": latitude,
        "longitude": longitude,
        "is_available": True,
    }
    payload.update(overrides)
    await client.post("/api/v1/workers/me/profile", headers=headers, json=payload)
    return headers


async def _expire_available_now(
    session_factory: async_sessionmaker[AsyncSession], email: str
) -> None:
    """Empuja `available_now_until` al pasado, directo en la base — mismo
    truco que usan los tests del scheduler para simular que ya venció un
    período de gracia, sin esperarlo de verdad."""
    async with session_factory() as session:
        users = SqlAlchemyUserRepository(session)
        user = await users.get_by_email(email)
        stmt = select(WorkerProfileModel).where(WorkerProfileModel.user_id == user.id)
        model = (await session.execute(stmt)).scalar_one()
        model.available_now_until = datetime.now(timezone.utc) - timedelta(minutes=1)
        await session.commit()


async def _vence_en(
    session_factory: async_sessionmaker[AsyncSession], email: str, falta: timedelta
) -> None:
    """Deja `available_now_until` a `falta` de ahora, directo en la base."""
    async with session_factory() as session:
        users = SqlAlchemyUserRepository(session)
        user = await users.get_by_email(email)
        stmt = select(WorkerProfileModel).where(WorkerProfileModel.user_id == user.id)
        model = (await session.execute(stmt)).scalar_one()
        model.available_now_until = datetime.now(timezone.utc) + falta
        await session.commit()


async def _preguntas(client: AsyncClient, headers: dict) -> list[dict]:
    """Los avisos «¿Seguís disponible?» que recibió la persona."""
    avisos = (await client.get("/api/v1/notifications", headers=headers)).json()
    return [a for a in avisos if a["type"] == "available_now_expiring"]


async def test_available_now_starts_off(client: AsyncClient):
    headers = await _worker_with_profile(
        client, "disp1@staffya.com", latitude=-34.58, longitude=-58.43
    )
    response = await client.get("/api/v1/workers/me/available-now", headers=headers)
    assert response.status_code == 200
    assert response.json() == APAGADO


async def test_worker_can_turn_available_now_on_and_off(client: AsyncClient):
    headers = await _worker_with_profile(
        client, "disp2@staffya.com", latitude=-34.58, longitude=-58.43
    )
    on = await client.post(
        "/api/v1/workers/me/available-now",
        headers=headers,
        json={"latitude": -34.6, "longitude": -58.45},
    )
    assert on.status_code == 200
    body = on.json()
    assert body["active"] is True
    assert body["until"] is not None
    # A su dueña le vuelve el punto que compartió: su Inicio mide desde ahí.
    assert (body["latitude"], body["longitude"]) == (-34.6, -58.45)

    off = await client.delete("/api/v1/workers/me/available-now", headers=headers)
    assert off.status_code == 204

    status_after = await client.get("/api/v1/workers/me/available-now", headers=headers)
    assert status_after.json() == APAGADO


async def test_available_now_requires_a_worker_profile(client: AsyncClient):
    headers = await auth_headers(client, "worker", "disp_sin_perfil@staffya.com")
    response = await client.post(
        "/api/v1/workers/me/available-now",
        headers=headers,
        json={"latitude": -34.6, "longitude": -58.45},
    )
    assert response.status_code == 404


async def test_search_map_uses_the_live_position_while_it_is_active(
    client: AsyncClient,
):
    """El caso central del ADR: un trabajador que vive lejos pero está
    buscando cerca AHORA tiene que aparecer cerca, no en su domicilio."""
    employer_headers = await auth_headers(client, "employer", "emp_disp1@staffya.com")
    await client.post(
        "/api/v1/companies/me/profile",
        headers=employer_headers,
        json={"name": "Bar Test", "city": "Palermo", "latitude": -34.6, "longitude": -58.45},
    )
    worker_headers = await _worker_with_profile(
        client, "disp3@staffya.com", latitude=-31.4, longitude=-64.2  # Córdoba: lejos.
    )
    await client.post(
        "/api/v1/workers/me/available-now",
        headers=worker_headers,
        json={"latitude": -34.6, "longitude": -58.45},  # Ahora en Palermo.
    )

    response = await client.get(
        "/api/v1/matching/search",
        headers=employer_headers,
        params={"latitude": -34.6, "longitude": -58.45},
    )
    assert response.status_code == 200
    worker = response.json()[0]
    assert worker["is_live"] is True
    assert worker["position_updated_at"] is not None
    # Cerca de Palermo, no de Córdoba (~650 km) — el pin sigue desplazado
    # (S4) pero la distancia real tiene que reflejar la posición vigente.
    assert worker["distance_km"] < 5


async def test_search_map_falls_back_to_profile_position_once_available_now_expires(
    client: AsyncClient, session_factory: async_sessionmaker[AsyncSession]
):
    employer_headers = await auth_headers(client, "employer", "emp_disp2@staffya.com")
    # Buscar personas pide el perfil del local (`test_buscar_personas_quien_puede`).
    await client.post(
        "/api/v1/companies/me/profile",
        headers=employer_headers,
        json={"name": "Bar Test", "city": "Palermo", "latitude": -34.6, "longitude": -58.45},
    )
    worker_headers = await _worker_with_profile(
        client, "disp4@staffya.com", latitude=-31.4, longitude=-64.2
    )
    await client.post(
        "/api/v1/workers/me/available-now",
        headers=worker_headers,
        json={"latitude": -34.6, "longitude": -58.45},
    )
    await _expire_available_now(session_factory, "disp4@staffya.com")

    response = await client.get(
        "/api/v1/matching/search",
        headers=employer_headers,
        params={"latitude": -34.6, "longitude": -58.45},
    )
    worker = response.json()[0]
    assert worker["is_live"] is False
    assert worker["position_updated_at"] is None
    # Es de la zona otra vez, y de la zona no se dicen los metros (ADR-0059).
    assert worker["distance_km"] is None
    # La zona vuelve a ser la del perfil (Córdoba): a 50 km de Palermo ya no sale.
    cerca = await client.get(
        "/api/v1/matching/search",
        headers=employer_headers,
        params={"latitude": -34.6, "longitude": -58.45, "radius_km": 50},
    )
    assert cerca.json() == []


async def test_top_candidates_use_the_live_position_too(client: AsyncClient):
    """ADR-0014 punto 1: "el matching Y la búsqueda" miden desde la posición
    vigente — no sólo el mapa. Sin esto, un trabajador que se movió sigue
    perdiendo turnos cercanos que podría cubrir."""
    employer_headers = await auth_headers(client, "employer", "emp_disp3@staffya.com")
    await client.post(
        "/api/v1/companies/me/profile",
        headers=employer_headers,
        json={"name": "Bar Test", "city": "Palermo", "latitude": -34.58, "longitude": -58.43},
    )
    worker_headers = await _worker_with_profile(
        client, "disp5@staffya.com", latitude=-31.4, longitude=-64.2
    )
    await client.post(
        "/api/v1/workers/me/available-now",
        headers=worker_headers,
        json={"latitude": -34.58, "longitude": -58.43},
    )
    shift = await employer_headers_publish_shift(client, employer_headers)

    response = await client.get(
        f"/api/v1/shifts/{shift}/candidates", headers=employer_headers
    )
    assert response.status_code == 200
    candidate = response.json()[0]
    assert candidate["distance_km"] < 5


async def employer_headers_publish_shift(client: AsyncClient, headers: dict) -> str:
    payload = {
        "position": "mozo",
        "quantity": 1,
        "start_at": "2026-06-28T20:00:00",
        "end_at": "2026-06-29T03:00:00",
        "pay_amount": "70000.00",
        "latitude": -34.58,
        "longitude": -58.43,
    }
    created = await client.post("/api/v1/shifts", headers=headers, json=payload)
    shift_id = created.json()["id"]
    await client.post(f"/api/v1/shifts/{shift_id}/publish", headers=headers)
    return shift_id


async def test_available_now_cleanup_expires_it_and_reports_next_deadline(
    client: AsyncClient, session_factory: async_sessionmaker[AsyncSession], monkeypatch
):
    monkeypatch.setattr(scheduler, "AsyncSessionLocal", session_factory)

    expired_headers = await _worker_with_profile(
        client, "disp6@staffya.com", latitude=-34.58, longitude=-58.43
    )
    await client.post(
        "/api/v1/workers/me/available-now",
        headers=expired_headers,
        json={"latitude": -34.58, "longitude": -58.43},
    )
    await _expire_available_now(session_factory, "disp6@staffya.com")

    still_active_headers = await _worker_with_profile(
        client, "disp7@staffya.com", latitude=-34.58, longitude=-58.43
    )
    await client.post(
        "/api/v1/workers/me/available-now",
        headers=still_active_headers,
        json={"latitude": -34.58, "longitude": -58.43},
    )

    next_deadline = await scheduler.run_available_now_cleanup()

    # El vencido se apagó solo.
    expired_status = await client.get(
        "/api/v1/workers/me/available-now", headers=expired_headers
    )
    assert expired_status.json() == APAGADO

    # El vigente no se tocó, y su vencimiento es la próxima deadline.
    still_active_status = await client.get(
        "/api/v1/workers/me/available-now", headers=still_active_headers
    )
    assert still_active_status.json()["active"] is True
    assert next_deadline is not None


# --- ADR-0062: dos horas, y pregunta antes de apagarse ---------------------


async def test_dura_dos_horas_y_dice_desde_cuando_pregunta(client: AsyncClient):
    headers = await _worker_with_profile(
        client, "disp20@staffya.com", latitude=-34.58, longitude=-58.43
    )
    antes = datetime.now(timezone.utc)
    on = await client.post(
        "/api/v1/workers/me/available-now",
        headers=headers,
        json={"latitude": -34.6, "longitude": -58.45},
    )
    body = on.json()
    hasta = datetime.fromisoformat(body["until"])
    if hasta.tzinfo is None:
        hasta = hasta.replace(tzinfo=timezone.utc)
    assert timedelta(hours=2) - timedelta(minutes=1) < hasta - antes
    assert hasta - antes < timedelta(hours=2) + timedelta(minutes=1)
    # La pantalla pregunta «¿Seguís disponible?» en los últimos 15 minutos.
    desde = datetime.fromisoformat(body["ask_from"])
    if desde.tzinfo is None:
        desde = desde.replace(tzinfo=timezone.utc)
    assert hasta - desde == timedelta(minutes=15)


async def test_recien_prendido_no_pregunta_y_el_reloj_se_despierta_para_preguntar(
    client: AsyncClient, session_factory: async_sessionmaker[AsyncSession], monkeypatch
):
    monkeypatch.setattr(scheduler, "AsyncSessionLocal", session_factory)
    headers = await _worker_with_profile(
        client, "disp21@staffya.com", latitude=-34.58, longitude=-58.43
    )
    on = await client.post(
        "/api/v1/workers/me/available-now",
        headers=headers,
        json={"latitude": -34.58, "longitude": -58.43},
    )
    hasta = datetime.fromisoformat(on.json()["until"]).replace(tzinfo=None)

    proxima = await scheduler.run_available_now_cleanup()

    assert await _preguntas(client, headers) == []
    # No espera al vencimiento: se despierta 15 minutos antes, para preguntar.
    assert proxima is not None
    assert abs(proxima - (hasta - timedelta(minutes=15))) < timedelta(seconds=2)


async def test_quince_minutos_antes_pregunta_si_sigue_una_sola_vez(
    client: AsyncClient, session_factory: async_sessionmaker[AsyncSession], monkeypatch
):
    monkeypatch.setattr(scheduler, "AsyncSessionLocal", session_factory)
    headers = await _worker_with_profile(
        client, "disp22@staffya.com", latitude=-34.58, longitude=-58.43
    )
    await client.post(
        "/api/v1/workers/me/available-now",
        headers=headers,
        json={"latitude": -34.58, "longitude": -58.43},
    )
    await _vence_en(session_factory, "disp22@staffya.com", timedelta(minutes=10))

    proxima = await scheduler.run_available_now_cleanup()
    await scheduler.run_available_now_cleanup()

    preguntas = await _preguntas(client, headers)
    assert len(preguntas) == 1
    assert preguntas[0]["title"] == "¿Seguís disponible?"
    assert "Tocá para seguir 2 horas más" in preguntas[0]["message"]
    # Tocar el aviso abre el Perfil, donde está la tarjeta que pregunta.
    assert deep_link_for(NotificationType.AVAILABLE_NOW_EXPIRING) == "/profile"
    # Sigue prendido: preguntar no lo apaga. Lo próximo es el vencimiento.
    estado = (await client.get("/api/v1/workers/me/available-now", headers=headers)).json()
    assert estado["active"] is True
    assert proxima is not None
    assert proxima > datetime.now(timezone.utc).replace(tzinfo=None)


async def test_seguir_toma_la_posicion_de_ese_momento_y_vuelve_a_preguntar(
    client: AsyncClient, session_factory: async_sessionmaker[AsyncSession], monkeypatch
):
    monkeypatch.setattr(scheduler, "AsyncSessionLocal", session_factory)
    headers = await _worker_with_profile(
        client, "disp23@staffya.com", latitude=-34.58, longitude=-58.43
    )
    await client.post(
        "/api/v1/workers/me/available-now",
        headers=headers,
        json={"latitude": -34.58, "longitude": -58.43},
    )
    await _vence_en(session_factory, "disp23@staffya.com", timedelta(minutes=10))
    await scheduler.run_available_now_cleanup()
    assert len(await _preguntas(client, headers)) == 1

    # «Sí, 2 horas más»: es volver a prenderlo, desde donde está ahora.
    antes = datetime.now(timezone.utc)
    sigue = await client.post(
        "/api/v1/workers/me/available-now",
        headers=headers,
        json={"latitude": -34.70, "longitude": -58.30},
    )
    body = sigue.json()
    assert (body["latitude"], body["longitude"]) == (-34.70, -58.30)
    hasta = datetime.fromisoformat(body["until"])
    if hasta.tzinfo is None:
        hasta = hasta.replace(tzinfo=timezone.utc)
    assert hasta - antes > timedelta(hours=1, minutes=59)

    # En la ventana nueva no se le pregunta hasta que falten 15 minutos…
    await scheduler.run_available_now_cleanup()
    assert len(await _preguntas(client, headers)) == 1
    # …y entonces sí, otra vez.
    await _vence_en(session_factory, "disp23@staffya.com", timedelta(minutes=10))
    await scheduler.run_available_now_cleanup()
    assert len(await _preguntas(client, headers)) == 2


async def test_no_pregunta_a_quien_lo_apago_o_lo_renovo_mientras_tanto(
    client: AsyncClient, session_factory: async_sessionmaker[AsyncSession]
):
    """El reloj lista a la persona y, antes de preguntarle, ella elige seguir:
    la copia que tiene el reloj quedó vieja y no tiene que preguntar ni pisar
    lo que ella acaba de guardar."""
    headers = await _worker_with_profile(
        client, "disp24@staffya.com", latitude=-34.58, longitude=-58.43
    )
    await client.post(
        "/api/v1/workers/me/available-now",
        headers=headers,
        json={"latitude": -34.58, "longitude": -58.43},
    )
    await _vence_en(session_factory, "disp24@staffya.com", timedelta(minutes=10))

    async with session_factory() as session:
        workers = SqlAlchemyWorkerProfileRepository(session)
        (vieja,) = await workers.list_with_available_now_set()

        renovado = await client.post(
            "/api/v1/workers/me/available-now",
            headers=headers,
            json={"latitude": -34.70, "longitude": -58.30},
        )
        await scheduler._preguntar_si_sigue_disponible(session, workers, vieja)

    assert await _preguntas(client, headers) == []
    estado = (await client.get("/api/v1/workers/me/available-now", headers=headers)).json()
    assert estado["until"] == renovado.json()["until"]
    assert (estado["latitude"], estado["longitude"]) == (-34.70, -58.30)


async def test_apagado_o_vencido_no_queda_anotada_la_pregunta(
    client: AsyncClient, session_factory: async_sessionmaker[AsyncSession], monkeypatch
):
    monkeypatch.setattr(scheduler, "AsyncSessionLocal", session_factory)
    headers = await _worker_with_profile(
        client, "disp25@staffya.com", latitude=-34.58, longitude=-58.43
    )
    await client.post(
        "/api/v1/workers/me/available-now",
        headers=headers,
        json={"latitude": -34.58, "longitude": -58.43},
    )
    await _vence_en(session_factory, "disp25@staffya.com", timedelta(minutes=10))
    await scheduler.run_available_now_cleanup()
    await _expire_available_now(session_factory, "disp25@staffya.com")
    await scheduler.run_available_now_cleanup()

    async with session_factory() as session:
        users = SqlAlchemyUserRepository(session)
        user = await users.get_by_email("disp25@staffya.com")
        stmt = select(WorkerProfileModel).where(WorkerProfileModel.user_id == user.id)
        model = (await session.execute(stmt)).scalar_one()
        assert model.available_now_until is None
        assert model.available_now_asked_at is None
    # Vencido no se pregunta de nuevo.
    assert len(await _preguntas(client, headers)) == 1


async def test_la_pasada_no_apaga_a_quien_siguio_mientras_tanto(
    client: AsyncClient, session_factory: async_sessionmaker[AsyncSession], monkeypatch
):
    """La pasada lista a la persona ya vencida y, antes de apagarla, ella toca
    «Sí, 2 horas más». Apagar con la copia vieja le borraba la ventana recién
    prendida mientras su pantalla decía «disponible hasta las X»."""
    monkeypatch.setattr(scheduler, "AsyncSessionLocal", session_factory)
    headers = await _worker_with_profile(
        client, "disp26@staffya.com", latitude=-34.58, longitude=-58.43
    )
    await client.post(
        "/api/v1/workers/me/available-now",
        headers=headers,
        json={"latitude": -34.58, "longitude": -58.43},
    )
    await _expire_available_now(session_factory, "disp26@staffya.com")

    renovado: dict = {}
    listar = SqlAlchemyWorkerProfileRepository.list_with_available_now_set

    async def listar_y_que_ella_siga(self):
        perfiles = await listar(self)
        if not renovado:
            respuesta = await client.post(
                "/api/v1/workers/me/available-now",
                headers=headers,
                json={"latitude": -34.70, "longitude": -58.30},
            )
            renovado.update(respuesta.json())
        return perfiles

    monkeypatch.setattr(
        SqlAlchemyWorkerProfileRepository,
        "list_with_available_now_set",
        listar_y_que_ella_siga,
    )
    await scheduler.run_available_now_cleanup()

    estado = (await client.get("/api/v1/workers/me/available-now", headers=headers)).json()
    assert estado["active"] is True
    assert estado["until"] == renovado["until"]
    assert (estado["latitude"], estado["longitude"]) == (-34.70, -58.30)

    # La pasada siguiente ya la ve con la ventana nueva: se despierta para preguntar.
    monkeypatch.setattr(
        SqlAlchemyWorkerProfileRepository, "list_with_available_now_set", listar
    )
    siguiente = await scheduler.run_available_now_cleanup()
    assert siguiente is not None


async def test_seguir_borra_la_pregunta_que_el_reloj_anoto_en_el_mismo_instante(
    client: AsyncClient, session_factory: async_sessionmaker[AsyncSession], monkeypatch
):
    """Ella toca «Sí, 2 horas más» y, entre que el servidor lee su perfil y lo
    guarda, el reloj le anota la pregunta. La ventana nueva no tiene que quedar
    como ya preguntada: si no, se apaga sin avisarle.

    Es un resguardo, no una falla que se haya visto: con el guardado de antes
    este orden también salía bien (releía la fila antes de escribir) y quedaba
    un hueco de milésimas entre esa lectura y la escritura, que desde afuera
    no se puede forzar. `save_available_now` escribe los cuatro datos en una
    sola instrucción, y el hueco deja de existir."""
    headers = await _worker_with_profile(
        client, "disp27@staffya.com", latitude=-34.58, longitude=-58.43
    )
    await client.post(
        "/api/v1/workers/me/available-now",
        headers=headers,
        json={"latitude": -34.58, "longitude": -58.43},
    )
    await _vence_en(session_factory, "disp27@staffya.com", timedelta(minutes=10))

    async with session_factory() as sesion_de_ella, session_factory() as sesion_del_reloj:
        del_reloj = SqlAlchemyWorkerProfileRepository(sesion_del_reloj)
        anotadas: list[bool] = []

        class ConElRelojEnElMedio(SqlAlchemyWorkerProfileRepository):
            """El servidor lee el perfil y, antes de que guarde, pasa el reloj."""

            async def get_by_user_id(self, user_id):
                perfil = await super().get_by_user_id(user_id)
                anotadas.append(
                    await del_reloj.claim_available_now_ask(
                        perfil.id, perfil.available_now_until, datetime.now(timezone.utc)
                    )
                )
                return perfil

        user = await SqlAlchemyUserRepository(sesion_de_ella).get_by_email("disp27@staffya.com")
        servicio = WorkerProfileService(
            ConElRelojEnElMedio(sesion_de_ella), SqlAlchemyShiftRepository(sesion_de_ella)
        )
        guardado = await servicio.go_available_now(user.id, -34.70, -58.30)

    assert anotadas == [True]
    assert guardado.available_now_asked_at is None
    estado = (await client.get("/api/v1/workers/me/available-now", headers=headers)).json()
    assert (estado["latitude"], estado["longitude"]) == (-34.70, -58.30)
    async with session_factory() as session:
        model = (
            await session.execute(
                select(WorkerProfileModel).where(WorkerProfileModel.user_id == user.id)
            )
        ).scalar_one()
        assert model.available_now_asked_at is None


async def test_guardar_el_perfil_no_devuelve_una_posicion_que_el_reloj_ya_borro(
    client: AsyncClient, session_factory: async_sessionmaker[AsyncSession]
):
    """Ella edita su perfil; el servidor lo lee con «Disponible ahora» prendido
    y, antes de guardar, el reloj lo apaga por vencido. Guardar el perfil no
    tiene que volver a escribir la posición que se acaba de borrar."""
    headers = await _worker_with_profile(
        client, "disp28@staffya.com", latitude=-34.58, longitude=-58.43
    )
    await client.post(
        "/api/v1/workers/me/available-now",
        headers=headers,
        json={"latitude": -34.61, "longitude": -58.40},
    )

    async with session_factory() as sesion_de_ella, session_factory() as sesion_del_reloj:
        de_ella = SqlAlchemyWorkerProfileRepository(sesion_de_ella)
        del_reloj = SqlAlchemyWorkerProfileRepository(sesion_del_reloj)
        user = await SqlAlchemyUserRepository(sesion_de_ella).get_by_email("disp28@staffya.com")
        perfil = await de_ella.get_by_user_id(user.id)
        assert perfil.available_now_until is not None

        assert await del_reloj.expire_available_now(perfil.id, perfil.available_now_until)

        perfil.bio = "Diez años de salón."
        guardado = await de_ella.update(perfil)

    assert guardado.bio == "Diez años de salón."
    assert guardado.available_now_until is None
    assert guardado.available_now_latitude is None
    async with session_factory() as session:
        model = (
            await session.execute(
                select(WorkerProfileModel).where(WorkerProfileModel.user_id == user.id)
            )
        ).scalar_one()
        assert model.available_now_until is None
        assert model.available_now_latitude is None
        assert model.available_now_longitude is None
