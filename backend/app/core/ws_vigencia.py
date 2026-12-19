"""Vigencia de una conexión WebSocket (PRI-04).

Un WebSocket autoriza una sola vez, en el handshake. Sin esto, una conexión
abierta seguía entregando lo de la cuenta después de que venciera el access
token de quien la abrió. El socket espera frames del cliente sólo hasta ese
vencimiento y después se corta (1008): el cliente reconecta con el token
renovado (`frontend/lib/useWebSocket.ts`)."""

import asyncio
import time

from fastapi import WebSocket, WebSocketDisconnect


async def _receive_text_or_none(websocket: WebSocket) -> str | None:
    """Próximo frame de texto; `None` si llegó un frame binario (la app sólo
    habla texto: el caller corta con 1008). Si el cliente se va, tira
    `WebSocketDisconnect`."""
    message = await websocket.receive()
    if message["type"] == "websocket.disconnect":
        raise WebSocketDisconnect(message.get("code", 1000))
    return message.get("text")


async def receive_text_until(websocket: WebSocket, expires_at: float | None) -> str | None:
    """Espera el próximo frame de texto del cliente. Devuelve `None` si el
    token venció antes o si el frame fue binario (el caller cierra la
    conexión con 1008). Sin vencimiento
    conocido espera sin tope. Si el cliente se va, tira `WebSocketDisconnect`
    como `receive_text`."""
    if expires_at is None:
        return await _receive_text_or_none(websocket)
    remaining = expires_at - time.time()
    if remaining <= 0:
        return None
    try:
        return await asyncio.wait_for(_receive_text_or_none(websocket), timeout=remaining)
    except asyncio.TimeoutError:
        return None
