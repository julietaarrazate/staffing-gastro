"""Tope de tamaño de un pedido.

Sin tope, cualquiera podía mandar un cuerpo de varios megas a cualquier ruta
y el servidor lo cargaba entero en memoria antes de validarlo (512 MB en
total, compartidos por todos). El pedido legítimo más grande ronda los 20 KB:
las fotos y los documentos van directo a Cloudinary, no pasan por acá.

Cuenta los bytes que LLEGAN, no sólo el tamaño declarado: un pedido puede
venir en partes y sin `Content-Length`, o declarar menos de lo que manda.

ASGI puro, y agregado antes que CORS (queda más adentro): así la respuesta
413 sale con los encabezados de CORS y la web puede leerla y explicarla. Los
WebSocket tienen su propio tope (`--ws-max-size`, `backend/Dockerfile`).
"""

import json

from fastapi import HTTPException, status
from starlette.datastructures import Headers
from starlette.types import ASGIApp, Message, Receive, Scope, Send

MAX_BODY_BYTES = 256 * 1024
TOO_LARGE_DETAIL = "Lo que mandaste es demasiado grande. Acortalo y probá de nuevo."


class BodySizeLimitMiddleware:
    def __init__(self, app: ASGIApp, max_bytes: int = MAX_BODY_BYTES) -> None:
        self.app = app
        self.max_bytes = max_bytes

    async def __call__(self, scope: Scope, receive: Receive, send: Send) -> None:
        if scope["type"] != "http":
            await self.app(scope, receive, send)
            return

        declared = Headers(scope=scope).get("content-length", "")
        if declared.isdigit() and int(declared) > self.max_bytes:
            # Lo dice el propio pedido: se corta sin leer nada.
            body = json.dumps({"detail": TOO_LARGE_DETAIL}).encode()
            await send(
                {
                    "type": "http.response.start",
                    "status": status.HTTP_413_REQUEST_ENTITY_TOO_LARGE,
                    "headers": [
                        (b"content-type", b"application/json"),
                        (b"content-length", str(len(body)).encode()),
                    ],
                }
            )
            await send({"type": "http.response.body", "body": body})
            return

        received = 0

        async def counted_receive() -> Message:
            nonlocal received
            message = await receive()
            if message["type"] == "http.request":
                received += len(message.get("body", b""))
                if received > self.max_bytes:
                    # Quien lee el cuerpo es la ruta: la excepción sale por el
                    # manejo de errores de siempre (FastAPI deja pasar una
                    # `HTTPException` que viene de un middleware).
                    raise HTTPException(
                        status_code=status.HTTP_413_REQUEST_ENTITY_TOO_LARGE,
                        detail=TOO_LARGE_DETAIL,
                    )
            return message

        await self.app(scope, counted_receive, send)
