"""Tests del módulo chat (conversación trabajador ↔ comercio por turno)."""

import pytest
from fastapi.testclient import TestClient
from httpx import AsyncClient
from sqlalchemy.ext.asyncio import AsyncSession, async_sessionmaker, create_async_engine
from starlette.websockets import WebSocketDisconnect

from app.core.database import Base, get_session
from app.main import app
from tests.conftest import access_token_of, ws_ticket_of, auth_headers


async def _employer_with_company(client: AsyncClient, email: str) -> dict:
    headers = await auth_headers(client, "employer", email, "Bar Palermo")
    await client.post(
        "/api/v1/companies/me/profile",
        headers=headers,
        json={"name": "Bar Palermo", "city": "Palermo"},
    )
    return headers


async def _worker_with_profile(client: AsyncClient, email: str, name: str):
    headers = await auth_headers(client, "worker", email, name)
    profile = await client.post(
        "/api/v1/workers/me/profile",
        headers=headers,
        json={"skills": ["mozo"]},
    )
    return headers, profile.json()["id"]


async def _assigned_shift(client: AsyncClient, emp_email: str, worker_email: str):
    employer_headers = await _employer_with_company(client, emp_email)
    created = await client.post(
        "/api/v1/shifts",
        headers=employer_headers,
        json={
            "position": "mozo",
            "quantity": 1,
            "start_at": "2026-06-28T20:00:00",
            "end_at": "2026-06-29T03:00:00",
            "pay_amount": "70000.00",
            "city": "Palermo",
        },
    )
    shift_id = created.json()["id"]
    await client.post(f"/api/v1/shifts/{shift_id}/publish", headers=employer_headers)

    worker_headers, worker_profile_id = await _worker_with_profile(
        client, worker_email, "Juana Trabajadora"
    )
    await client.post(
        f"/api/v1/shifts/{shift_id}/assign",
        headers=employer_headers,
        json={"worker_profile_id": worker_profile_id},
    )
    return shift_id, employer_headers, worker_headers


@pytest.mark.asyncio
async def test_send_and_read_messages(client: AsyncClient):
    shift_id, employer_headers, worker_headers = await _assigned_shift(
        client, "chat_emp1@staffya.com", "chat_w1@staffya.com"
    )

    sent = await client.post(
        f"/api/v1/chats/{shift_id}/messages",
        headers=employer_headers,
        json={"body": "Hola! ¿Confirmás que venís?"},
    )
    assert sent.status_code == 201
    assert sent.json()["body"] == "Hola! ¿Confirmás que venís?"

    reply = await client.post(
        f"/api/v1/chats/{shift_id}/messages",
        headers=worker_headers,
        json={"body": "Sí, ahí voy"},
    )
    assert reply.status_code == 201

    messages = await client.get(
        f"/api/v1/chats/{shift_id}/messages", headers=worker_headers
    )
    assert messages.status_code == 200
    bodies = [m["body"] for m in messages.json()]
    assert bodies == ["Hola! ¿Confirmás que venís?", "Sí, ahí voy"]


@pytest.mark.asyncio
async def test_recipient_gets_notification(client: AsyncClient):
    shift_id, employer_headers, worker_headers = await _assigned_shift(
        client, "chat_emp2@staffya.com", "chat_w2@staffya.com"
    )
    await client.post(
        f"/api/v1/chats/{shift_id}/messages",
        headers=employer_headers,
        json={"body": "Traé tu uniforme negro"},
    )
    notifications = await client.get("/api/v1/notifications", headers=worker_headers)
    assert any(n["type"] == "chat_message" for n in notifications.json())


@pytest.mark.asyncio
async def test_inbox_lists_conversation_with_unread_count(client: AsyncClient):
    shift_id, employer_headers, worker_headers = await _assigned_shift(
        client, "chat_emp3@staffya.com", "chat_w3@staffya.com"
    )
    await client.post(
        f"/api/v1/chats/{shift_id}/messages",
        headers=employer_headers,
        json={"body": "¿Llegás en horario?"},
    )

    inbox = await client.get("/api/v1/chats", headers=worker_headers)
    assert inbox.status_code == 200
    convos = inbox.json()
    assert len(convos) == 1
    assert convos[0]["shift_id"] == shift_id
    assert convos[0]["other_party_name"] == "Bar Palermo"
    assert convos[0]["last_message"] == "¿Llegás en horario?"
    assert convos[0]["unread_count"] == 1

    # Al abrir la conversación, los mensajes recibidos quedan leídos.
    await client.get(f"/api/v1/chats/{shift_id}/messages", headers=worker_headers)
    inbox_after = await client.get("/api/v1/chats", headers=worker_headers)
    assert inbox_after.json()[0]["unread_count"] == 0


@pytest.mark.asyncio
async def test_el_chat_de_un_turno_con_alguien_elegido_figura_antes_del_primer_mensaje(
    client: AsyncClient,
):
    """«Cuando un turno tiene a alguien elegido se abre su chat»: figura en la
    lista de los dos aunque nadie haya escrito. Uno que ya terminó, no."""
    from datetime import datetime, timedelta, timezone

    employer = await _employer_with_company(client, "chat_abierto_emp@staffya.com")
    worker, worker_profile_id = await _worker_with_profile(
        client, "chat_abierto_w@staffya.com", "Juana Trabajadora"
    )
    inicio = (datetime.now(timezone.utc) + timedelta(days=2)).replace(microsecond=0)

    async def turno_asignado(start: datetime) -> str:
        created = await client.post(
            "/api/v1/shifts",
            headers=employer,
            json={
                "position": "mozo",
                "quantity": 1,
                "start_at": start.isoformat(),
                "end_at": (start + timedelta(hours=6)).isoformat(),
                "pay_amount": "70000.00",
                "city": "Palermo",
            },
        )
        assert created.status_code == 201, created.text
        shift_id = created.json()["id"]
        await client.post(f"/api/v1/shifts/{shift_id}/publish", headers=employer)
        asignado = await client.post(
            f"/api/v1/shifts/{shift_id}/assign",
            headers=employer,
            json={"worker_profile_id": worker_profile_id},
        )
        assert asignado.status_code == 200, asignado.text
        return shift_id

    # Sin nadie elegido todavía, las dos listas vacías.
    assert (await client.get("/api/v1/chats", headers=employer)).json() == []

    que_viene = await turno_asignado(inicio)
    # El de junio ya terminó: sin mensajes, no hay nada que listar.
    await _assigned_shift(client, "chat_abierto_emp2@staffya.com", "chat_abierto_w2@staffya.com")

    [del_comercio] = (await client.get("/api/v1/chats", headers=employer)).json()
    assert del_comercio["shift_id"] == que_viene
    assert del_comercio["other_party_name"] == "Juana Trabajadora"
    assert del_comercio["has_messages"] is False
    assert del_comercio["last_message"] == ""
    assert del_comercio["unread_count"] == 0

    [de_ella] = (await client.get("/api/v1/chats", headers=worker)).json()
    assert de_ella["shift_id"] == que_viene
    assert de_ella["other_party_name"] == "Bar Palermo"
    assert de_ella["has_messages"] is False

    # Con el primer mensaje pasa a ser una conversación como cualquiera.
    await client.post(
        f"/api/v1/chats/{que_viene}/messages", headers=worker, json={"body": "¿Por dónde entro?"}
    )
    [con_mensaje] = (await client.get("/api/v1/chats", headers=employer)).json()
    assert con_mensaje["has_messages"] is True
    assert con_mensaje["last_message"] == "¿Por dónde entro?"
    assert con_mensaje["unread_count"] == 1


@pytest.mark.asyncio
async def test_inbox_with_multiple_conversations_both_sides(client: AsyncClient):
    """Cubre la query agregada del inbox (P1) con más de una conversación: un
    comercio con turno propio y, por separado, un trabajador viendo su propio
    inbox — ambos armados con la consulta JOIN + batch, sin loop de queries."""
    shift_id_1, employer_headers_1, worker_headers_1 = await _assigned_shift(
        client, "chat_multi_emp1@staffya.com", "chat_multi_w1@staffya.com"
    )
    shift_id_2, _employer_headers_2, worker_headers_2 = await _assigned_shift(
        client, "chat_multi_emp2@staffya.com", "chat_multi_w2@staffya.com"
    )

    await client.post(
        f"/api/v1/chats/{shift_id_1}/messages",
        headers=worker_headers_1,
        json={"body": "Primer mensaje"},
    )
    await client.post(
        f"/api/v1/chats/{shift_id_2}/messages",
        headers=worker_headers_2,
        json={"body": "Segundo mensaje, más reciente"},
    )

    # Son dos comercios distintos (uno por turno armado por
    # `_assigned_shift`), así que el comercio del turno 1 sólo ve esa
    # conversación.
    inbox_1 = await client.get("/api/v1/chats", headers=employer_headers_1)
    assert inbox_1.status_code == 200
    convos_1 = inbox_1.json()
    assert len(convos_1) == 1
    assert convos_1[0]["shift_id"] == shift_id_1
    assert convos_1[0]["other_party_name"] == "Juana Trabajadora"
    assert convos_1[0]["last_message"] == "Primer mensaje"

    # El trabajador del turno 2 ve su propia conversación con el nombre del
    # comercio como contraparte.
    inbox_worker_2 = await client.get("/api/v1/chats", headers=worker_headers_2)
    assert inbox_worker_2.status_code == 200
    convos_w2 = inbox_worker_2.json()
    assert len(convos_w2) == 1
    assert convos_w2[0]["shift_id"] == shift_id_2
    assert convos_w2[0]["other_party_name"] == "Bar Palermo"
    assert convos_w2[0]["last_message"] == "Segundo mensaje, más reciente"


@pytest.mark.asyncio
async def test_outsider_cannot_access_conversation(client: AsyncClient):
    shift_id, _employer_headers, _worker_headers = await _assigned_shift(
        client, "chat_emp4@staffya.com", "chat_w4@staffya.com"
    )
    intruder_headers, _ = await _worker_with_profile(
        client, "chat_intruder@staffya.com", "Intruso"
    )
    response = await client.get(
        f"/api/v1/chats/{shift_id}/messages", headers=intruder_headers
    )
    assert response.status_code == 404

    send = await client.post(
        f"/api/v1/chats/{shift_id}/messages",
        headers=intruder_headers,
        json={"body": "déjenme entrar"},
    )
    assert send.status_code == 404


def _setup_in_memory_db():
    """Esquema SQLite en memoria + override de `get_session`, para los tests
    de WS que necesitan el `TestClient` sync de Starlette (no el fixture
    `client: AsyncClient` de conftest, que no soporta `websocket_connect`)."""
    engine = create_async_engine("sqlite+aiosqlite:///:memory:", future=True)
    factory = async_sessionmaker(bind=engine, class_=AsyncSession, expire_on_commit=False)

    async def _create_schema() -> None:
        async with engine.begin() as conn:
            await conn.run_sync(Base.metadata.create_all)

    async def override_get_session():
        async with factory() as session:
            yield session

    import asyncio

    # `asyncio.run()`, no `get_event_loop().run_until_complete()`: este
    # helper es sync (lo llaman tests deliberadamente no-async, con el
    # `TestClient` sync de Starlette para `websocket_connect`) y corre
    # después de tests async en el mismo módulo — con pytest-asyncio 1.x
    # ya no queda un loop "ambiente" seteado en el hilo principal entre
    # tests, así que `get_event_loop()` sin loop activo revienta con
    # "There is no current event loop in thread". `asyncio.run()` crea y
    # cierra su propio loop, sin depender de estado dejado por otro test.
    asyncio.run(_create_schema())
    app.dependency_overrides[get_session] = override_get_session


def _setup_assigned_shift_sync(client: TestClient, emp_email: str, worker_email: str):
    """Mismo flujo que `_assigned_shift` (async) pero con el `TestClient`
    sync, para los tests de WS."""
    employer = client.post(
        "/api/v1/auth/register",
        json={
            "email": emp_email,
            "password": "supersecreta123",
            "full_name": "Bar WS",
            "role": "employer",
            "accepted_terms": True,
        "birth_date": "1995-05-20",
        },
    )
    assert employer.status_code == 201
    employer_login = client.post(
        "/api/v1/auth/login",
        json={"email": emp_email, "password": "supersecreta123"},
    )
    employer_token = access_token_of(employer_login)
    employer_headers = {"Authorization": f"Bearer {employer_token}"}
    client.post(
        "/api/v1/companies/me/profile",
        headers=employer_headers,
        json={"name": "Bar WS", "city": "Palermo"},
    )

    worker_register = client.post(
        "/api/v1/auth/register",
        json={
            "email": worker_email,
            "password": "supersecreta123",
            "full_name": "Worker WS",
            "role": "worker",
            "accepted_terms": True,
        "birth_date": "1995-05-20",
        },
    )
    assert worker_register.status_code == 201
    worker_user_id = worker_register.json()["user"]["id"]
    worker_login = client.post(
        "/api/v1/auth/login",
        json={"email": worker_email, "password": "supersecreta123"},
    )
    worker_token = access_token_of(worker_login)
    worker_headers = {"Authorization": f"Bearer {worker_token}"}
    worker_profile = client.post(
        "/api/v1/workers/me/profile",
        headers=worker_headers,
        json={"skills": ["mozo"]},
    )
    worker_profile_id = worker_profile.json()["id"]

    created = client.post(
        "/api/v1/shifts",
        headers=employer_headers,
        json={
            "position": "mozo",
            "quantity": 1,
            "start_at": "2026-06-28T20:00:00",
            "end_at": "2026-06-29T03:00:00",
            "pay_amount": "70000.00",
            "city": "Palermo",
        },
    )
    shift_id = created.json()["id"]
    client.post(f"/api/v1/shifts/{shift_id}/publish", headers=employer_headers)
    client.post(
        f"/api/v1/shifts/{shift_id}/assign",
        headers=employer_headers,
        json={"worker_profile_id": worker_profile_id},
    )
    return shift_id, employer_headers, worker_token, worker_user_id


def test_chat_websocket_pushes_new_messages():
    """El websocket de la conversación entrega en vivo el mensaje que llega por HTTP."""
    _setup_in_memory_db()

    try:
        with TestClient(app) as client:
            shift_id, employer_headers, worker_token, worker_user_id = (
                _setup_assigned_shift_sync(client, "ws_emp@staffya.com", "ws_worker@staffya.com")
            )
            worker_headers = {"Authorization": f"Bearer {worker_token}"}

            with client.websocket_connect(
                f"/api/v1/chats/{shift_id}/ws?ticket={ws_ticket_of(client, worker_token)}"
            ) as ws:
                client.post(
                    f"/api/v1/chats/{shift_id}/messages",
                    headers=employer_headers,
                    json={"body": "¡Llegó tu turno!"},
                )
                received = ws.receive_json()
                assert received["body"] == "¡Llegó tu turno!"
                assert received["type"] == "message"

                # El trabajador lee la conversación (GET marca como leído lo
                # que no mandó él): el comercio se entera en vivo, por el
                # mismo socket, de que ya se lo vieron (confirmación de
                # lectura, Julieta 2026-07-30).
                read = client.get(
                    f"/api/v1/chats/{shift_id}/messages", headers=worker_headers
                )
                assert read.status_code == 200
                read_event = ws.receive_json()
                assert read_event == {"type": "read", "reader_user_id": worker_user_id}

            # Sin token, el handshake se rechaza.
            with pytest.raises(WebSocketDisconnect):
                with client.websocket_connect(f"/api/v1/chats/{shift_id}/ws"):
                    pass
    finally:
        app.dependency_overrides.clear()


def test_chat_websocket_closes_after_too_many_frames():
    """TECH_DEBT.md S2: antes el WS de chat no tenía ningún tope sobre
    cuántos frames podía mandar el cliente por la conexión (el servidor los
    descarta, pero cada uno igual entraba al loop sin parar). Ahora se
    corta la conexión pasado el límite (120/min)."""
    from app.core.config import settings
    from app.core.rate_limit import reset_all_rate_limiters

    _setup_in_memory_db()
    settings.rate_limit_enabled = True
    reset_all_rate_limiters()

    try:
        with TestClient(app) as client:
            shift_id, _employer_headers, worker_token, _worker_user_id = (
                _setup_assigned_shift_sync(client, "ws_flood_emp@staffya.com", "ws_flood_w@staffya.com")
            )

            with client.websocket_connect(
                f"/api/v1/chats/{shift_id}/ws?ticket={ws_ticket_of(client, worker_token)}"
            ) as ws:
                # Los primeros 120 frames no cortan la conexión.
                for _ in range(120):
                    ws.send_text("ping")
                # El 121º hace que el servidor cierre la conexión.
                ws.send_text("ping")
                with pytest.raises(WebSocketDisconnect):
                    ws.receive_text()
    finally:
        settings.rate_limit_enabled = False
        reset_all_rate_limiters()
        app.dependency_overrides.clear()


@pytest.mark.asyncio
async def test_no_chat_before_worker_assigned(client: AsyncClient):
    employer_headers = await _employer_with_company(client, "chat_emp5@staffya.com")
    created = await client.post(
        "/api/v1/shifts",
        headers=employer_headers,
        json={
            "position": "mozo",
            "quantity": 1,
            "start_at": "2026-06-28T20:00:00",
            "end_at": "2026-06-29T03:00:00",
            "pay_amount": "70000.00",
            "city": "Palermo",
        },
    )
    shift_id = created.json()["id"]
    response = await client.post(
        f"/api/v1/chats/{shift_id}/messages",
        headers=employer_headers,
        json={"body": "hola?"},
    )
    assert response.status_code == 404


@pytest.mark.asyncio
async def test_send_message_rate_limited(client: AsyncClient):
    """Antes sin ningún límite: un usuario no podía ser frenado de floodear
    una conversación (PRODUCTION_HARDENING.md). Se limita por usuario, no
    por IP, porque es un endpoint autenticado."""
    from app.core.config import settings
    from app.core.rate_limit import reset_all_rate_limiters

    shift_id, employer_headers, _ = await _assigned_shift(
        client, "chat_emp6@staffya.com", "chat_w6@staffya.com"
    )
    settings.rate_limit_enabled = True
    reset_all_rate_limiters()
    try:
        statuses = [
            (
                await client.post(
                    f"/api/v1/chats/{shift_id}/messages",
                    headers=employer_headers,
                    json={"body": f"mensaje {i}"},
                )
            ).status_code
            for i in range(32)
        ]
    finally:
        settings.rate_limit_enabled = False
        reset_all_rate_limiters()
    # El límite es 30/min: los primeros 30 se crean (201) y luego 429.
    assert 429 in statuses
    assert statuses.index(429) >= 30


@pytest.mark.asyncio
async def test_send_message_twice_same_key_creates_one_message(client: AsyncClient):
    """U012: reintentar el envío (mismo `Idempotency-Key`) no duplica el mensaje
    ni el aviso a la otra parte."""
    shift_id, employer_headers, worker_headers = await _assigned_shift(
        client, "chat_emp_idem@staffya.com", "chat_w_idem@staffya.com"
    )
    headers = {**employer_headers, "Idempotency-Key": "enviar-mensaje-reintento"}
    first = await client.post(
        f"/api/v1/chats/{shift_id}/messages", headers=headers, json={"body": "Hola"}
    )
    second = await client.post(
        f"/api/v1/chats/{shift_id}/messages", headers=headers, json={"body": "Hola"}
    )
    assert first.status_code == 201
    assert second.status_code == 201
    assert second.json() == first.json()

    messages = await client.get(f"/api/v1/chats/{shift_id}/messages", headers=worker_headers)
    assert len(messages.json()) == 1
    avisos = await client.get("/api/v1/notifications", headers=worker_headers)
    assert len([n for n in avisos.json() if n["type"] == "chat_message"]) == 1

    # Sin la key sigue funcionando (modo grace): un mensaje nuevo, aparte.
    third = await client.post(
        f"/api/v1/chats/{shift_id}/messages", headers=employer_headers, json={"body": "Hola"}
    )
    assert third.status_code == 201
    assert third.json()["id"] != first.json()["id"]


@pytest.mark.asyncio
async def test_el_aviso_de_chat_del_comercio_lleva_el_nombre_del_comercio_no_el_del_titular(
    client: AsyncClient,
):
    titular = "Julieta Titular"
    emp = await auth_headers(client, "employer", "chat_tit_emp@staffya.com", titular)
    await client.post(
        "/api/v1/companies/me/profile",
        headers=emp,
        json={"name": "Bar Lavalle", "city": "Palermo"},
    )
    created = await client.post(
        "/api/v1/shifts",
        headers=emp,
        json={
            "position": "mozo",
            "quantity": 1,
            "start_at": "2026-06-28T20:00:00",
            "end_at": "2026-06-29T03:00:00",
            "pay_amount": "70000.00",
            "city": "Palermo",
        },
    )
    shift_id = created.json()["id"]
    await client.post(f"/api/v1/shifts/{shift_id}/publish", headers=emp)
    worker, worker_profile_id = await _worker_with_profile(
        client, "chat_tit_w@staffya.com", "Juana Trabajadora"
    )
    await client.post(
        f"/api/v1/shifts/{shift_id}/assign",
        headers=emp,
        json={"worker_profile_id": worker_profile_id},
    )

    sent = await client.post(
        f"/api/v1/chats/{shift_id}/messages", headers=emp, json={"body": "Hola, traé el uniforme"}
    )
    assert sent.status_code == 201
    avisos = [
        n
        for n in (await client.get("/api/v1/notifications", headers=worker)).json()
        if n["type"] == "chat_message"
    ]
    assert [a["title"] for a in avisos] == ["Nuevo mensaje de Bar Lavalle"]
    assert titular not in avisos[0]["title"] + avisos[0]["message"]

    # Lo que lee la persona (mensajes y bandeja) tampoco trae al titular.
    mensajes = await client.get(f"/api/v1/chats/{shift_id}/messages", headers=worker)
    bandeja = await client.get("/api/v1/chats", headers=worker)
    assert mensajes.status_code == bandeja.status_code == 200
    assert titular not in mensajes.text and titular not in bandeja.text
    assert bandeja.json()[0]["other_party_name"] == "Bar Lavalle"

    # Cuando escribe la persona, el aviso al comercio sigue llevando su nombre.
    await client.post(
        f"/api/v1/chats/{shift_id}/messages", headers=worker, json={"body": "Dale"}
    )
    del_comercio = [
        n["title"]
        for n in (await client.get("/api/v1/notifications", headers=emp)).json()
        if n["type"] == "chat_message"
    ]
    assert del_comercio == ["Nuevo mensaje de Juana Trabajadora"]
