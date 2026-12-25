"""Un socket abierto no se queda con una conexión a la base.

La necesita para saber quién se conecta y si participa del turno. Después
puede quedar abierto horas, esperando lo que le llega por `ws_manager`, sin
base. El pool tiene once conexiones para toda la app (`core/database.py`).
"""

import asyncio
from contextlib import ExitStack

import pytest
from fastapi.testclient import TestClient
from sqlalchemy.ext.asyncio import AsyncSession, async_sessionmaker, create_async_engine
from starlette.websockets import WebSocketDisconnect

from app.core.database import Base, get_session
from app.main import app
from tests.conftest import ws_ticket_of
from tests.test_chat import _setup_assigned_shift_sync


@pytest.fixture
def dos_conexiones(tmp_path):
    """La base en un archivo, para usar el mismo tipo de pool que producción
    (el `:memory:` de los otros tests es una sola conexión fija), con dos."""
    engine = create_async_engine(
        f"sqlite+aiosqlite:///{tmp_path / 'chat.db'}",
        pool_size=1,
        max_overflow=1,
        pool_timeout=2,
    )
    sesiones = async_sessionmaker(bind=engine, class_=AsyncSession, expire_on_commit=False)

    async def crear() -> None:
        async with engine.begin() as conn:
            await conn.run_sync(Base.metadata.create_all)
        await engine.dispose()

    async def una_sesion():
        async with sesiones() as session:
            yield session

    asyncio.run(crear())
    app.dependency_overrides[get_session] = una_sesion
    yield engine
    app.dependency_overrides.clear()


@pytest.mark.parametrize("socket", ["chats/{turno}/ws", "notifications/ws"])
def test_con_mas_sockets_abiertos_que_conexiones_la_app_sigue_andando(dos_conexiones, socket):
    with TestClient(app) as client:
        turno, comercio, token, _ = _setup_assigned_shift_sync(
            client, "conexiones_emp@staffya.com", "conexiones_w@staffya.com"
        )
        ruta = f"/api/v1/{socket.format(turno=turno)}"
        with ExitStack() as abiertos:
            sockets = [
                abiertos.enter_context(
                    client.websocket_connect(f"{ruta}?ticket={ws_ticket_of(client, token)}")
                )
                for _ in range(4)
            ]
            assert dos_conexiones.pool.checkedout() == 0

            enviado = client.post(
                f"/api/v1/chats/{turno}/messages", headers=comercio, json={"body": "¿Llegás bien?"}
            )
            assert enviado.status_code == 201
            for ws in sockets:
                assert ws.receive_json()["type"] in ("message", "chat_message")


def test_a_quien_no_participa_se_le_corta_y_la_conexion_vuelve(dos_conexiones):
    with TestClient(app) as client:
        turno, _, _, _ = _setup_assigned_shift_sync(
            client, "corta_emp@staffya.com", "corta_w@staffya.com"
        )
        _, _, ajeno, _ = _setup_assigned_shift_sync(
            client, "ajeno_emp@staffya.com", "ajeno_w@staffya.com"
        )
        for _ in range(3):
            with pytest.raises(WebSocketDisconnect) as corte:
                with client.websocket_connect(
                    f"/api/v1/chats/{turno}/ws?ticket={ws_ticket_of(client, ajeno)}"
                ):
                    pass
            assert corte.value.code == 1008
        assert dos_conexiones.pool.checkedout() == 0
