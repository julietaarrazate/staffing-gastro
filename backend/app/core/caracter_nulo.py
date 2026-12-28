"""Un carácter nulo no entra a la app.

Postgres no guarda el carácter nulo (`\\x00`) en un texto. Pegado en cualquier
campo (una consulta a soporte, una reseña, un mensaje) llegaba a la base y
volvía como error del servidor; y si la ruta guarda en dos pasos, dejaba el
primero hecho (una consulta sin su mensaje). SQLite lo acepta, así que las
pruebas comunes no lo veían.

Se rechaza en la entrada, para toda la app, con un 422 que dice qué hacer:

- en la dirección (`?q=%00`), antes de llegar a la ruta;
- en un cuerpo JSON, cuando la ruta termina de leerlo: el carácter crudo o
  escapado (`\\u0000`). El texto «\\u0000» escrito tal cual (la barra
  escapada) no es un carácter nulo y pasa.

Lo que entre por otro lado (un formulario, un encabezado) lo ataja el manejo
de `DataError` de `app/main.py`, que contesta lo mismo.

ASGI puro y agregado antes que el tope de tamaño (queda más adentro): lo que
junta ya pasó por ese tope, y la respuesta sale con los encabezados de CORS.
"""

import json
import re

from fastapi import HTTPException, status
from starlette.datastructures import Headers
from starlette.types import ASGIApp, Message, Receive, Scope, Send

TEXTO_CON_CARACTER_NULO = (
    "Ese texto trae un carácter que no se puede guardar. Escribilo de nuevo, sin copiar y pegar."
)

# `\u0000` con una cantidad impar de barras: es el carácter nulo escapado. Con
# una cantidad par, la barra está escapada y es el texto «\u0000» tal cual.
_NULO_ESCAPADO = re.compile(rb"(?<!\\)(?:\\\\)*\\u0000")


def trae_caracter_nulo(cuerpo_json: bytes) -> bool:
    """Si un cuerpo JSON trae el carácter nulo, crudo o escapado."""
    return b"\x00" in cuerpo_json or _NULO_ESCAPADO.search(cuerpo_json) is not None


class CaracterNuloMiddleware:
    def __init__(self, app: ASGIApp) -> None:
        self.app = app

    async def __call__(self, scope: Scope, receive: Receive, send: Send) -> None:
        if scope["type"] != "http":
            await self.app(scope, receive, send)
            return

        if b"%00" in scope.get("query_string", b""):
            body = json.dumps({"detail": TEXTO_CON_CARACTER_NULO}).encode()
            await send(
                {
                    "type": "http.response.start",
                    "status": status.HTTP_422_UNPROCESSABLE_ENTITY,
                    "headers": [
                        (b"content-type", b"application/json"),
                        (b"content-length", str(len(body)).encode()),
                    ],
                }
            )
            await send({"type": "http.response.body", "body": body})
            return

        if "json" not in Headers(scope=scope).get("content-type", "").lower():
            await self.app(scope, receive, send)
            return

        partes: list[bytes] = []

        async def receive_sin_nulo() -> Message:
            message = await receive()
            if message["type"] == "http.request":
                partes.append(message.get("body", b""))
                if not message.get("more_body", False):
                    cuerpo = b"".join(partes)
                    partes.clear()
                    if trae_caracter_nulo(cuerpo):
                        # Quien lee el cuerpo es la ruta: la excepción sale por
                        # el manejo de errores de siempre, igual que el tope
                        # de tamaño (`app/core/body_limit.py`).
                        raise HTTPException(
                            status_code=status.HTTP_422_UNPROCESSABLE_ENTITY,
                            detail=TEXTO_CON_CARACTER_NULO,
                        )
            return message

        await self.app(scope, receive_sin_nulo, send)
