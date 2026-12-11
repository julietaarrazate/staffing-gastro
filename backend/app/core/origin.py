"""De dónde viene un pedido que usa las cookies de la sesión (ADR-0035).

Una cookie viaja sola: el navegador la adjunta aunque el pedido lo haya
armado otro sitio. Por eso la cookie sola nunca alcanza para autenticar:

- **La marca de la app** (`X-Oido-App`). Un sitio ajeno no puede ponerla sin
  que el navegador pregunte antes (preflight de CORS), y esa pregunta sólo la
  pasan los orígenes permitidos. Una navegación directa a una dirección de la
  API tampoco la lleva.
- **El origen** (`Origin`). Si viene, tiene que ser uno de los permitidos
  (CORS). En un pedido que cambia algo es obligatorio: los navegadores lo
  mandan siempre en esos pedidos.

Un pedido con `Authorization` no pasa por acá: ese token lo puso quien armó
el pedido, no el navegador.
"""

from fastapi import HTTPException, Request, status
from starlette.requests import HTTPConnection

from app.core.config import settings

APP_HEADER = "x-oido-app"
METODOS_DE_LECTURA = frozenset({"GET", "HEAD", "OPTIONS"})
ORIGIN_REJECTED_CODE = "origin_not_allowed"


def origin_allowed(origin: str) -> bool:
    return origin.rstrip("/") in settings.cors_origins_list


def _origin_rejected() -> HTTPException:
    return HTTPException(
        status_code=status.HTTP_403_FORBIDDEN,
        detail={"code": ORIGIN_REJECTED_CODE, "message": "Origen no permitido"},
    )


async def require_allowed_origin(request: Request) -> None:
    """Para `/auth/logout`, que sólo usa la cookie de renovación: si viene
    `Origin` y no es uno de los permitidos, se rechaza. Sin `Origin`
    (clientes que no son navegador) se deja pasar: no pueden usar la cookie
    de otra persona.

    Salir no pide la marca de la app a propósito: una pestaña con una
    versión vieja de la app (que no la manda) tiene que poder cerrar la
    sesión de verdad; si no, la persona cree que salió y las cookies siguen
    ahí. Forzarle la salida a alguien desde otro sitio ya lo impiden
    `SameSite=Lax` y este chequeo."""
    origin = request.headers.get("origin")
    if origin is None:
        return
    if not origin_allowed(origin):
        raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail="Origen no permitido")


async def require_app_request(request: Request) -> None:
    """Para `/auth/refresh`. Lo mismo que a un pedido autenticado con la
    cookie de la sesión: tiene que traer **la marca de la app**, y sin ella
    cuenta como un pedido sin credenciales (401, sin tocar las cookies).
    Además, el chequeo de origen de `require_allowed_origin`."""
    if not carries_app_mark(request):
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Not authenticated",
            headers={"WWW-Authenticate": "Bearer"},
        )
    await require_allowed_origin(request)


def carries_app_mark(request: Request) -> bool:
    """¿El pedido trae la marca de la app? Sin ella, la cookie de la sesión
    no se mira: el pedido cuenta como sin credenciales."""
    return APP_HEADER in request.headers


def require_app_origin(request: Request) -> None:
    """Para un pedido autenticado con la cookie de la sesión: el origen, si
    viene, tiene que ser de los permitidos; si el pedido cambia algo, tiene
    que venir."""
    origin = request.headers.get("origin")
    if origin is None:
        if request.method not in METODOS_DE_LECTURA:
            raise _origin_rejected()
        return
    if not origin_allowed(origin):
        raise _origin_rejected()


def connection_origin_allowed(connection: HTTPConnection) -> bool:
    """Para el handshake de un WebSocket, que no pasa por CORS: una página
    ajena puede abrirlo. Si el navegador dice de dónde viene, tiene que ser
    un origen permitido. Sin `Origin` no es un navegador."""
    origin = connection.headers.get("origin")
    return origin is None or origin_allowed(origin)
