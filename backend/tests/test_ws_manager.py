"""Tests de ConnectionManager: el tope de conexiones concurrentes
(PRODUCTION_HARDENING.md, TECH_DEBT S2) y la entrega del chat por hilo. No
pasa por HTTP/WS real: alcanza con ejercitar la lógica del gestor."""

import asyncio
from uuid import uuid4

from app.core.ws_manager import (
    MAX_CHAT_CONNECTIONS_PER_USER,
    MAX_CONNECTIONS_PER_KEY,
    ConnectionManager,
)


class FakeWebSocket:
    """Lo mínimo que usa el gestor de un WebSocket: anota lo que le mandan y
    si lo cerraron. Con `broken=True` falla al enviar, como un socket caído."""

    def __init__(self, broken: bool = False) -> None:
        self.sent: list[dict] = []
        self.close_code: int | None = None
        self.broken = broken

    async def send_json(self, payload: dict) -> None:
        if self.broken:
            raise RuntimeError("socket caído")
        self.sent.append(payload)

    async def close(self, code: int = 1000) -> None:
        self.close_code = code


def test_connect_chat_rejects_past_the_cap():
    manager = ConnectionManager()
    shift_id, worker = uuid4(), uuid4()
    accepted = [
        manager.connect_chat(shift_id, worker, object())
        for _ in range(MAX_CONNECTIONS_PER_KEY + 3)
    ]
    assert accepted.count(True) == MAX_CONNECTIONS_PER_KEY
    assert accepted.count(False) == 3


def test_connect_notification_rejects_past_the_cap():
    manager = ConnectionManager()
    user_id = uuid4()
    accepted = [
        manager.connect_notification(user_id, object()) for _ in range(MAX_CONNECTIONS_PER_KEY + 2)
    ]
    assert accepted.count(True) == MAX_CONNECTIONS_PER_KEY
    assert accepted.count(False) == 2


def test_disconnect_frees_a_slot():
    manager = ConnectionManager()
    shift_id, worker = uuid4(), uuid4()
    sockets = [object() for _ in range(MAX_CONNECTIONS_PER_KEY)]
    for ws in sockets:
        assert manager.connect_chat(shift_id, worker, ws) is True
    # Al tope: la próxima conexión se rechaza.
    assert manager.connect_chat(shift_id, worker, object()) is False
    # Libera una conexión existente: la próxima ya entra.
    manager.disconnect_chat(shift_id, sockets[0])
    assert manager.connect_chat(shift_id, worker, object()) is True


def test_different_shifts_have_independent_caps():
    manager = ConnectionManager()
    shift_a, shift_b, worker = uuid4(), uuid4(), uuid4()
    for _ in range(MAX_CONNECTIONS_PER_KEY):
        assert manager.connect_chat(shift_a, worker, object()) is True
    # El tope de un turno no consume el cupo de otro.
    assert manager.connect_chat(shift_b, worker, object()) is True


def test_the_cap_is_per_thread():
    """El tope es por hilo: las conexiones que quedaron abiertas sobre un hilo
    anterior (de quien ya no tiene el turno) no le quitan lugar a la persona
    asignada ahora ni al comercio en el hilo vigente."""
    manager = ConnectionManager()
    shift_id = uuid4()
    previous_worker, current_worker = uuid4(), uuid4()
    for _ in range(MAX_CONNECTIONS_PER_KEY):
        assert manager.connect_chat(shift_id, previous_worker, object()) is True
    assert manager.connect_chat(shift_id, previous_worker, object()) is False
    for _ in range(MAX_CONNECTIONS_PER_KEY):
        assert manager.connect_chat(shift_id, current_worker, object()) is True
    assert manager.connect_chat(shift_id, current_worker, object()) is False


async def test_broadcast_chat_delivers_only_to_that_thread_and_closes_the_rest():
    """El chat es del comercio con UNA persona asignada: lo que se manda en un
    hilo llega sólo a las conexiones abiertas sobre ese hilo. Las del mismo
    turno abiertas sobre otro hilo (quedaron de antes de una reasignación) no
    reciben nada y se cortan; las de otros turnos ni se tocan."""
    manager = ConnectionManager()
    shift_id, other_shift = uuid4(), uuid4()
    previous_worker, current_worker = uuid4(), uuid4()
    stale, current, elsewhere = FakeWebSocket(), FakeWebSocket(), FakeWebSocket()
    manager.connect_chat(shift_id, previous_worker, stale)
    manager.connect_chat(shift_id, current_worker, current)
    manager.connect_chat(other_shift, previous_worker, elsewhere)

    await manager.broadcast_chat(shift_id, current_worker, {"type": "message"})
    # El cierre sale en segundo plano (no frena el envío): un paso del loop.
    await asyncio.sleep(0)

    assert current.sent == [{"type": "message"}]
    assert current.close_code is None
    assert stale.sent == []
    assert stale.close_code == 1008
    assert elsewhere.sent == []
    assert elsewhere.close_code is None

    # La conexión cortada dejó de ocupar lugar y no vuelve a recibir, aunque
    # después se escriba en el hilo sobre el que se había abierto.
    await manager.broadcast_chat(shift_id, previous_worker, {"type": "message"})
    assert stale.sent == []


async def test_broadcast_chat_drops_a_broken_connection():
    manager = ConnectionManager()
    shift_id, worker = uuid4(), uuid4()
    broken, healthy = FakeWebSocket(broken=True), FakeWebSocket()
    manager.connect_chat(shift_id, worker, broken)
    manager.connect_chat(shift_id, worker, healthy)

    await manager.broadcast_chat(shift_id, worker, {"type": "message"})
    await manager.broadcast_chat(shift_id, worker, {"type": "read"})

    assert healthy.sent == [{"type": "message"}, {"type": "read"}]
    assert broken.sent == []


def test_connect_chat_cuenta_por_persona_entre_turnos():
    manager = ConnectionManager()
    persona = uuid4()
    aceptadas = [
        manager.connect_chat(uuid4(), uuid4(), object(), user_id=persona)
        for _ in range(MAX_CHAT_CONNECTIONS_PER_USER + 2)
    ]
    assert aceptadas.count(True) == MAX_CHAT_CONNECTIONS_PER_USER == 12
    # Otra persona no se ve afectada.
    assert manager.connect_chat(uuid4(), uuid4(), object(), user_id=uuid4()) is True


def test_receive_text_until_un_frame_binario_no_rompe():
    from app.core.ws_vigencia import receive_text_until

    class Socket:
        def __init__(self, mensajes):
            self.mensajes = list(mensajes)

        async def receive(self):
            return self.mensajes.pop(0)

    async def correr():
        binario = Socket([{"type": "websocket.receive", "bytes": b"\x00\x01"}])
        assert await receive_text_until(binario, None) is None
        assert await receive_text_until(binario_con_texto(), None) == "ping"

    def binario_con_texto():
        return Socket([{"type": "websocket.receive", "text": "ping"}])

    asyncio.run(correr())


def test_receive_text_until_propaga_la_desconexion():
    import pytest
    from fastapi import WebSocketDisconnect

    from app.core.ws_vigencia import receive_text_until

    class Socket:
        async def receive(self):
            return {"type": "websocket.disconnect", "code": 1001}

    with pytest.raises(WebSocketDisconnect):
        asyncio.run(receive_text_until(Socket(), None))
