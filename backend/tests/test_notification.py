"""Tests del módulo notification y su integración con el ciclo de vida de turnos."""

import re

import pytest
from httpx import AsyncClient

from tests._turno_empezado import correr_reloj_del_turno
from tests.conftest import access_token_of, ws_ticket_of, auth_headers, make_admin


async def _employer_with_company(client: AsyncClient, email: str) -> dict:
    headers = await auth_headers(client, "employer", email)
    await client.post(
        "/api/v1/companies/me/profile",
        headers=headers,
        json={"name": "Bar Palermo", "city": "Palermo"},
    )
    return headers


async def _worker_with_profile(client: AsyncClient, email: str) -> tuple[dict, str]:
    headers = await auth_headers(client, "worker", email)
    profile = await client.post(
        "/api/v1/workers/me/profile",
        headers=headers,
        # Con zona, la misma del turno de `_shift_payload`: el aviso de
        # "turno cerca tuyo" sólo le llega a quien está cerca (sin
        # coordenadas, a quien es de la misma ciudad).
        json={"skills": ["mozo"], "city": "Palermo"},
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
        "dress_code": "Camisa negra",
        "urgent": True,
        "city": "Palermo",
    }
    payload.update(overrides)
    return payload


@pytest.mark.asyncio
async def test_no_notifications_initially(client: AsyncClient):
    headers = await auth_headers(client, "worker", "n1@staffya.com")
    response = await client.get("/api/v1/notifications", headers=headers)
    assert response.status_code == 200
    assert response.json() == []


@pytest.mark.asyncio
async def test_mark_unknown_notification_as_read_returns_404(client: AsyncClient):
    headers = await auth_headers(client, "worker", "n2@staffya.com")
    response = await client.post(
        "/api/v1/notifications/00000000-0000-0000-0000-000000000000/read",
        headers=headers,
    )
    assert response.status_code == 404


@pytest.mark.asyncio
async def test_assign_notifies_worker(client: AsyncClient):
    employer_headers = await _employer_with_company(client, "n_emp1@staffya.com")
    created = await client.post(
        "/api/v1/shifts", headers=employer_headers, json=_shift_payload()
    )
    shift_id = created.json()["id"]
    await client.post(f"/api/v1/shifts/{shift_id}/publish", headers=employer_headers)

    worker_headers, worker_profile_id = await _worker_with_profile(
        client, "n_worker1@staffya.com"
    )
    await client.post(
        f"/api/v1/shifts/{shift_id}/assign",
        headers=employer_headers,
        json={"worker_profile_id": worker_profile_id},
    )

    notifications = await client.get("/api/v1/notifications", headers=worker_headers)
    assert notifications.status_code == 200
    body = notifications.json()
    assert len(body) == 1
    assert body[0]["type"] == "shift_assigned"
    assert body[0]["read"] is False
    # Voz de la app (2026-11-28): el local elige, quien trabaja confirma.
    assert body[0]["title"] == "Te eligieron para Mozo/a"
    # El horario entero y el pago (2026-12-24): pudo cambiar desde que se postuló.
    assert body[0]["message"].startswith("Bar Palermo te eligió para el domingo 28/06, de ")
    # Con la hora límite (ADR-0053).
    assert re.search(
        r"\. Paga \$[\d.]+\. Falta que digas «¡oído!»: confirmá que vas, tenés hasta "
        r"las \d{2}:\d{2} del \w+ \d{2}/\d{2}\.$",
        body[0]["message"],
    )

    mark_read = await client.post(
        f"/api/v1/notifications/{body[0]['id']}/read", headers=worker_headers
    )
    assert mark_read.status_code == 200
    assert mark_read.json()["read"] is True


@pytest.mark.asyncio
async def test_confirm_notifies_company(client: AsyncClient):
    employer_headers = await _employer_with_company(client, "n_emp2@staffya.com")
    created = await client.post(
        "/api/v1/shifts", headers=employer_headers, json=_shift_payload()
    )
    shift_id = created.json()["id"]
    await client.post(f"/api/v1/shifts/{shift_id}/publish", headers=employer_headers)

    worker_headers, worker_profile_id = await _worker_with_profile(
        client, "n_worker2@staffya.com"
    )
    await client.post(
        f"/api/v1/shifts/{shift_id}/assign",
        headers=employer_headers,
        json={"worker_profile_id": worker_profile_id},
    )
    await client.post(f"/api/v1/shifts/{shift_id}/confirm", headers=worker_headers)

    notifications = await client.get("/api/v1/notifications", headers=employer_headers)
    assert notifications.status_code == 200
    body = notifications.json()
    assert len(body) == 1
    assert body[0]["type"] == "shift_confirmed"
    # Nombre propio antes que rol; «¡Oído!» porque alguien dijo que sí. No
    # promete el aviso de «Va en camino»: lo prende la persona, si quiere.
    nombre = (await client.get("/api/v1/auth/me", headers=worker_headers)).json()["full_name"]
    assert body[0]["title"] == f"¡Oído! {nombre} confirmó"
    assert body[0]["message"].startswith("Va el domingo 28/06 a las ")
    assert body[0]["message"].endswith(
        " a cubrir Mozo/a. Si avisa que sale para allá, te llega otro aviso."
    )


@pytest.mark.asyncio
async def test_reject_notifies_company(client: AsyncClient):
    employer_headers = await _employer_with_company(client, "n_emp3@staffya.com")
    created = await client.post(
        "/api/v1/shifts", headers=employer_headers, json=_shift_payload()
    )
    shift_id = created.json()["id"]
    await client.post(f"/api/v1/shifts/{shift_id}/publish", headers=employer_headers)

    worker_headers, worker_profile_id = await _worker_with_profile(
        client, "n_worker3@staffya.com"
    )
    await client.post(
        f"/api/v1/shifts/{shift_id}/assign",
        headers=employer_headers,
        json={"worker_profile_id": worker_profile_id},
    )
    # El rechazo tiene que caer antes del inicio: con el horario ya terminado
    # el turno pasa a «no cubierto» y el aviso es otro (U080).
    await correr_reloj_del_turno(shift_id, -(60 * 24 * 365))
    await client.post(f"/api/v1/shifts/{shift_id}/reject", headers=worker_headers)

    notifications = await client.get("/api/v1/notifications", headers=employer_headers)
    assert notifications.status_code == 200
    body = notifications.json()
    assert len(body) == 1
    assert body[0]["type"] == "shift_rejected"


@pytest.mark.asyncio
async def test_notifications_pagination(client: AsyncClient):
    """R2.1: `/notifications` pagina con `limit`/`offset`."""
    employer_headers = await _employer_with_company(client, "n_pag_emp@staffya.com")
    worker_headers, worker_profile_id = await _worker_with_profile(
        client, "n_pag_worker@staffya.com"
    )

    shift_ids = []
    for _ in range(3):
        created = await client.post(
            "/api/v1/shifts", headers=employer_headers, json=_shift_payload()
        )
        shift_id = created.json()["id"]
        await client.post(f"/api/v1/shifts/{shift_id}/publish", headers=employer_headers)
        await client.post(
            f"/api/v1/shifts/{shift_id}/assign",
            headers=employer_headers,
            json={"worker_profile_id": worker_profile_id},
        )
        shift_ids.append(shift_id)

    all_notifications = await client.get("/api/v1/notifications", headers=worker_headers)
    todas = all_notifications.json()
    # Cada turno le genera DOS avisos al trabajador: el de "turno nuevo cerca
    # tuyo" al publicarse y el de "te asignaron" al asignárselo.
    assert len(todas) == 6
    assert len([n for n in todas if n["type"] == "urgent_shift_nearby"]) == 3
    assert len([n for n in todas if n["type"] == "shift_assigned"]) == 3

    limited = await client.get(
        "/api/v1/notifications", headers=worker_headers, params={"limit": 1, "offset": 0}
    )
    assert limited.status_code == 200
    assert len(limited.json()) == 1

    rest = await client.get(
        "/api/v1/notifications", headers=worker_headers, params={"limit": 5, "offset": 1}
    )
    assert len(rest.json()) == 5
    # Paginar no pierde ni duplica: las dos páginas reconstruyen el total.
    assert {n["id"] for n in limited.json()} | {n["id"] for n in rest.json()} == {
        n["id"] for n in todas
    }


@pytest.mark.asyncio
async def test_cannot_mark_someone_elses_notification_as_read(client: AsyncClient):
    employer_headers = await _employer_with_company(client, "n_emp4@staffya.com")
    created = await client.post(
        "/api/v1/shifts", headers=employer_headers, json=_shift_payload()
    )
    shift_id = created.json()["id"]
    await client.post(f"/api/v1/shifts/{shift_id}/publish", headers=employer_headers)

    worker_headers, worker_profile_id = await _worker_with_profile(
        client, "n_worker4@staffya.com"
    )
    await client.post(
        f"/api/v1/shifts/{shift_id}/assign",
        headers=employer_headers,
        json={"worker_profile_id": worker_profile_id},
    )
    notifications = await client.get("/api/v1/notifications", headers=worker_headers)
    notification_id = notifications.json()[0]["id"]

    other_headers = await auth_headers(client, "worker", "n_other@staffya.com")
    response = await client.post(
        f"/api/v1/notifications/{notification_id}/read", headers=other_headers
    )
    assert response.status_code == 404


def test_notifications_websocket_closes_after_too_many_frames():
    """TECH_DEBT.md S2: mismo tope que el WS de chat — antes no había límite
    sobre cuántos frames podía mandar el cliente por esta conexión (el
    servidor los descarta, es un canal push-only, pero cada uno igual
    entraba al loop sin parar)."""
    from fastapi.testclient import TestClient
    from starlette.websockets import WebSocketDisconnect

    from app.core.config import settings
    from app.core.rate_limit import reset_all_rate_limiters
    from app.main import app
    from tests.test_chat import _setup_in_memory_db

    _setup_in_memory_db()
    settings.rate_limit_enabled = True
    reset_all_rate_limiters()

    try:
        with TestClient(app) as client:
            register = client.post(
                "/api/v1/auth/register",
                json={
                    "email": "ws_notif_flood@staffya.com",
                    "password": "supersecreta123",
                    "full_name": "Worker Flood",
                    "role": "worker",
                    "accepted_terms": True,
                "birth_date": "1995-05-20",
                },
            )
            assert register.status_code == 201
            login = client.post(
                "/api/v1/auth/login",
                json={"email": "ws_notif_flood@staffya.com", "password": "supersecreta123"},
            )
            token = access_token_of(login)

            with client.websocket_connect(f"/api/v1/notifications/ws?ticket={ws_ticket_of(client, token)}") as ws:
                for _ in range(120):
                    ws.send_text("ping")
                ws.send_text("ping")
                with pytest.raises(WebSocketDisconnect):
                    ws.receive_text()
    finally:
        settings.rate_limit_enabled = False
        reset_all_rate_limiters()
        app.dependency_overrides.clear()


@pytest.mark.asyncio
async def test_mark_all_read_marks_only_my_unread(client: AsyncClient):
    """La campanita quedaba en "9+" para siempre: cada aviso se marcaba
    leído de a uno (pedido de Julieta, 2026-10-30). `read-all` los marca
    todos en un solo UPDATE y no toca los de otra persona."""
    employer_headers = await _employer_with_company(client, "n_all_emp@staffya.com")
    worker_headers, worker_profile_id = await _worker_with_profile(
        client, "n_all_worker@staffya.com"
    )
    other_headers, _ = await _worker_with_profile(client, "n_all_other@staffya.com")

    for _ in range(2):
        created = await client.post(
            "/api/v1/shifts", headers=employer_headers, json=_shift_payload()
        )
        shift_id = created.json()["id"]
        await client.post(f"/api/v1/shifts/{shift_id}/publish", headers=employer_headers)
    await client.post(
        f"/api/v1/shifts/{shift_id}/assign",
        headers=employer_headers,
        json={"worker_profile_id": worker_profile_id},
    )

    mine = (await client.get("/api/v1/notifications", headers=worker_headers)).json()
    assert len(mine) == 3  # dos "turno cerca" + "te asignaron"
    # Uno ya leído de antes: no se cuenta de nuevo.
    await client.post(f"/api/v1/notifications/{mine[0]['id']}/read", headers=worker_headers)

    response = await client.post("/api/v1/notifications/read-all", headers=worker_headers)
    assert response.status_code == 200
    assert response.json() == {"marked": 2}

    after = (await client.get("/api/v1/notifications", headers=worker_headers)).json()
    assert len(after) == 3
    assert all(n["read"] for n in after)

    others = (await client.get("/api/v1/notifications", headers=other_headers)).json()
    assert len(others) == 2
    assert not any(n["read"] for n in others)

    again = await client.post("/api/v1/notifications/read-all", headers=worker_headers)
    assert again.json() == {"marked": 0}


@pytest.mark.asyncio
async def test_mark_all_read_requires_session(client: AsyncClient):
    response = await client.post("/api/v1/notifications/read-all")
    assert response.status_code == 401


@pytest.mark.asyncio
async def test_admin_can_mark_all_read(client: AsyncClient, session_factory):
    """La cuenta de Julieta es admin: con la verificación en dos pasos hecha,
    el botón le funciona (aunque no tenga nada sin leer)."""
    admin_headers = await make_admin(client, session_factory, "n_all_admin@staffya.com")
    response = await client.post("/api/v1/notifications/read-all", headers=admin_headers)
    assert response.status_code == 200
    assert response.json() == {"marked": 0}


def test_notification_entity_clips_long_title_and_message():
    """El tope de las columnas (255 / 500) se hace cumplir en la entidad, para
    todo aviso: SQLite no lo exige y Postgres rechaza el INSERT."""
    from uuid import uuid4

    from app.modules.notification.domain.entities import Notification
    from app.modules.notification.domain.value_objects import NotificationType

    largo = Notification(
        user_id=uuid4(),
        type=NotificationType.CHAT_MESSAGE,
        title="T" * 400,
        message="M" * 900,
    )
    assert len(largo.title) == 255 and largo.title.endswith("…")
    assert len(largo.message) == 500 and largo.message.endswith("…")

    corto = Notification(
        user_id=uuid4(), type=NotificationType.CHAT_MESSAGE, title="Hola", message="Qué tal"
    )
    assert (corto.title, corto.message) == ("Hola", "Qué tal")


@pytest.mark.asyncio
async def test_repository_stores_long_notification_clipped(session_factory):
    """Lo guardado (la fila) no pasa los topes de la columna: SQLite no los
    hace cumplir, así que se mide el largo del valor, no un error de la base."""
    from uuid import uuid4

    from sqlalchemy import select

    from app.modules.notification.domain.entities import Notification
    from app.modules.notification.domain.value_objects import NotificationType
    from app.modules.notification.infrastructure.models import NotificationModel
    from app.modules.notification.infrastructure.repositories import (
        SqlAlchemyNotificationRepository,
    )
    from app.modules.identity.infrastructure.models import UserModel

    user_id = uuid4()
    async with session_factory() as session:
        session.add(
            UserModel(
                id=user_id,
                email="notif_clip@staffya.com",
                hashed_password="x",
                full_name="Persona",
                role="employer",
            )
        )
        await session.commit()
        await SqlAlchemyNotificationRepository(session).add(
            Notification(
                user_id=user_id,
                type=NotificationType.CHAT_MESSAGE,
                title="Nuevo mensaje de " + "N" * 400,
                message="M" * 900,
            )
        )
        row = (await session.execute(select(NotificationModel))).scalars().one()
    assert len(row.title) == 255 and row.title.endswith("…")
    assert len(row.message) == 500 and row.message.endswith("…")


@pytest.mark.asyncio
async def test_finish_notifies_worker_to_rate_the_company(client: AsyncClient):
    """U018: al finalizar, el trabajador recibe «Cerró tu turno» con link a ese turno en Mis turnos."""
    from tests.test_admin import _run_shift_to_finish  # noqa: PLC0415

    employer_headers = await _employer_with_company(client, "n_emp_fin@staffya.com")
    worker_headers, worker_profile_id = await _worker_with_profile(
        client, "n_worker_fin@staffya.com"
    )
    await _run_shift_to_finish(client, employer_headers, worker_headers, worker_profile_id)
    mine = (await client.get("/api/v1/shifts/mine", headers=worker_headers)).json()
    shift_id = next(s["id"] for s in mine if s["status"] == "finalizado")

    body = (await client.get("/api/v1/notifications", headers=worker_headers)).json()
    finished = [n for n in body if n["type"] == "shift_finished"]
    assert len(finished) == 1
    assert finished[0]["title"] == "Cerró tu turno"
    assert finished[0]["message"].startswith("Calificá a ")
    assert finished[0]["link"] == f"/my-shifts?turno={shift_id}"
    assert "Bar Palermo" in finished[0]["message"]


@pytest.mark.asyncio
async def test_check_out_notifies_company_with_the_name(client: AsyncClient):
    """Voz de la app (2026-11-28): «Beto terminó el turno», no «El trabajador terminó»."""
    from tests.test_admin import _run_shift_to_finish  # noqa: PLC0415

    employer_headers = await _employer_with_company(client, "n_emp_out@staffya.com")
    worker_headers, worker_profile_id = await _worker_with_profile(
        client, "n_worker_out@staffya.com"
    )
    await _run_shift_to_finish(client, employer_headers, worker_headers, worker_profile_id)
    nombre = (await client.get("/api/v1/auth/me", headers=worker_headers)).json()["full_name"]

    body = (await client.get("/api/v1/notifications", headers=employer_headers)).json()
    salida = [n for n in body if n["type"] == "shift_checked_out"]
    assert len(salida) == 1
    assert salida[0]["title"] == f"{nombre} terminó el turno"
    assert salida[0]["message"].startswith("Marcó la salida de ")
    assert salida[0]["message"].endswith(". Cerralo para calificar y registrar el pago.")


@pytest.mark.asyncio
async def test_new_shift_nearby_says_when_and_how_much(client: AsyncClient):
    """Voz de la app (2026-11-28): el aviso de turno nuevo da el dato primero
    (puesto, cuándo, cuánto y por cuántas horas)."""
    worker_headers, _ = await _worker_with_profile(client, "n_worker_near@staffya.com")
    employer_headers = await _employer_with_company(client, "n_emp_near@staffya.com")
    created = await client.post(
        "/api/v1/shifts",
        headers=employer_headers,
        json=_shift_payload(
            urgent=False, start_at="2030-06-30T20:00:00", end_at="2030-07-01T03:00:00"
        ),
    )
    shift_id = created.json()["id"]
    await client.post(f"/api/v1/shifts/{shift_id}/publish", headers=employer_headers)

    body = (await client.get("/api/v1/notifications", headers=worker_headers)).json()
    cerca = [n for n in body if n["type"] == "new_shift_nearby"]
    assert len(cerca) == 1
    assert cerca[0]["title"].startswith("Mozo/a el domingo 30/06 a las ")
    # Ni el turno ni la persona tienen punto: entró por la ciudad, y sin
    # distancia medida no se dice «cerca tuyo» (test_cerca_solo_si_es_cerca.py).
    assert cerca[0]["title"].endswith(", en tu zona")
    assert cerca[0]["message"] == "Bar Palermo paga $70.000 por 7 horas. Si te sirve, postulate."
