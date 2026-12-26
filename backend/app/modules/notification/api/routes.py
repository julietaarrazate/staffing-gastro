"""Rutas HTTP del módulo notification."""

from typing import Annotated
from uuid import UUID

from fastapi import (
    APIRouter,
    Depends,
    HTTPException,
    Query,
    Response,
    WebSocket,
    WebSocketDisconnect,
    status,
)

from app.core.paginacion import OffsetDep
from app.core.config import settings as app_settings
from app.core.rate_limit import RateLimiter
from app.core.ws_manager import ws_manager
from app.core.ws_vigencia import receive_text_until
from app.modules.identity.api.dependencies import get_current_user, get_current_ws_session
from app.modules.identity.application.dtos import AuthenticatedSession
from app.modules.identity.domain.entities import User
from app.modules.notification.api.dependencies import (
    get_notification_service,
    get_push_service,
)
from app.modules.notification.api.schemas import (
    MarkAllReadRequest,
    MarkAllReadResponse,
    NotificationResponse,
    PushPublicKeyResponse,
    PushReleaseRequest,
    PushSubscribeRequest,
    PushUnsubscribeRequest,
)
from app.modules.notification.application.services import NotificationService, PushService
from app.modules.notification.domain.exceptions import NotificationNotFoundError

router = APIRouter(prefix="/notifications", tags=["notification"])
push_router = APIRouter(prefix="/push", tags=["push"])

# TECH_DEBT.md S2: mismo tope que el WS de chat (`chat/api/routes.py`) —
# el servidor descarta cualquier frame que mande el cliente acá (es un
# canal push-only), pero sin límite un cliente con bug o malicioso podía
# mandarlos sin parar.
_ws_frame_rate_limit = RateLimiter(
    max_attempts=120, window_seconds=60, name="notification_ws_frame"
)

# La baja sin sesión (`POST /push/release`) es pública: límite por IP, como
# las demás rutas sin autenticar. La clave `auth` no se adivina (16 bytes al
# azar); el tope es para que nadie la use de martillo contra la base. Holgado
# a propósito: varias personas de un mismo local salen por la misma IP.
_release_rate_limit = RateLimiter(max_attempts=30, window_seconds=60, name="push_release")

ServiceDep = Annotated[NotificationService, Depends(get_notification_service)]
PushServiceDep = Annotated[PushService, Depends(get_push_service)]
CurrentUserDep = Annotated[User, Depends(get_current_user)]
LimitDep = Annotated[int, Query(ge=1, le=100)]


@router.get(
    "",
    response_model=list[NotificationResponse],
    summary="Mis notificaciones",
)
async def my_notifications(
    current_user: CurrentUserDep,
    service: ServiceDep,
    limit: LimitDep = 50,
    offset: OffsetDep = 0,
):
    return await service.list_mine(current_user.id, limit=limit, offset=offset)


@router.post(
    "/read-all",
    response_model=MarkAllReadResponse,
    summary="Marcar todas mis notificaciones como leídas",
)
async def mark_all_as_read(
    current_user: CurrentUserDep,
    service: ServiceDep,
    payload: MarkAllReadRequest | None = None,
) -> MarkAllReadResponse:
    """Marca como leídos los avisos de `ids` (lo que la campanita mostró). Sin
    cuerpo, todos los no leídos de la cuenta: compatibilidad con la app
    vieja que quedó en caché; el cliente actual siempre manda `ids`."""
    ids = None if payload is None else payload.ids
    return MarkAllReadResponse(marked=await service.mark_all_read(current_user.id, ids))


@router.post(
    "/{notification_id}/read",
    response_model=NotificationResponse,
    summary="Marcar una notificación como leída",
)
async def mark_as_read(
    notification_id: UUID, current_user: CurrentUserDep, service: ServiceDep
):
    try:
        return await service.mark_read(current_user.id, notification_id)
    except NotificationNotFoundError as exc:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Notificación no encontrada",
        ) from exc


@router.websocket("/ws")
async def notifications_stream(
    websocket: WebSocket,
    auth: Annotated[AuthenticatedSession, Depends(get_current_ws_session)],
):
    """Push en tiempo real de notificaciones nuevas para el usuario autenticado.

    Se corta (1008) cuando vence el token con el que se conectó (PRI-04): el
    cliente reconecta con el token renovado."""
    current_user = auth.user
    await websocket.accept()
    if not ws_manager.connect_notification(current_user.id, websocket):
        # Tope de conexiones concurrentes por usuario (PRODUCTION_HARDENING.md).
        await websocket.close(code=status.WS_1013_TRY_AGAIN_LATER)
        return
    try:
        while True:
            if await receive_text_until(websocket, auth.token_expires_at) is None:
                await websocket.close(code=status.WS_1008_POLICY_VIOLATION)
                break
            try:
                _ws_frame_rate_limit.check(str(current_user.id))
            except HTTPException:
                await websocket.close(code=status.WS_1008_POLICY_VIOLATION)
                break
    except WebSocketDisconnect:
        pass
    finally:
        ws_manager.disconnect_notification(current_user.id, websocket)


# --- Web Push (ver docs/reference/ACCESO_MODERNO.md) -------------------------------


@push_router.get(
    "/public-key",
    response_model=PushPublicKeyResponse,
    summary="Clave pública VAPID (para suscribirse desde el browser)",
)
async def push_public_key(response: Response) -> PushPublicKeyResponse:
    """Sin autenticar a propósito: es una clave pública, la necesita el
    frontend antes de saber si conviene mostrar el toggle de notificaciones
    (`vapid_public_key=None` = push desactivado en este servidor).

    Igual para todos y fija mientras no se rote la clave: cacheable 5 minutos
    (mismo criterio que `/subscription/plans/public`)."""
    response.headers["Cache-Control"] = "public, max-age=300"
    return PushPublicKeyResponse(vapid_public_key=app_settings.vapid_public_key or None)


@push_router.post(
    "/subscribe",
    status_code=status.HTTP_201_CREATED,
    summary="Suscribir este dispositivo a notificaciones push",
)
async def push_subscribe(
    payload: PushSubscribeRequest, current_user: CurrentUserDep, service: PushServiceDep
) -> dict[str, bool]:
    await service.subscribe(
        current_user.id,
        endpoint=payload.endpoint,
        p256dh_key=payload.keys.p256dh,
        auth_key=payload.keys.auth,
    )
    return {"ok": True}


@push_router.delete(
    "/subscribe",
    status_code=status.HTTP_204_NO_CONTENT,
    summary="Desuscribir este dispositivo de notificaciones push",
)
async def push_unsubscribe(
    payload: PushUnsubscribeRequest, current_user: CurrentUserDep, service: PushServiceDep
) -> None:
    await service.unsubscribe(current_user.id, payload.endpoint)


@push_router.post(
    "/release",
    status_code=status.HTTP_204_NO_CONTENT,
    summary="Dar de baja este dispositivo sin sesión (con la clave de la suscripción)",
    dependencies=[Depends(_release_rate_limit)],
)
async def push_release(payload: PushReleaseRequest, service: PushServiceDep) -> None:
    """Sin autenticar a propósito: la manda el navegador cuando la sesión ya
    no está (cierre de sesión con el token vencido o sin red en ese momento,
    sesión vencida, suspendida o revocada). La prueba es la clave `auth` de
    la suscripción, no un token. Responde 204 siempre, coincida o no: no
    revela si el endpoint existe, de quién es ni si la clave era la buena."""
    await service.release(
        endpoint=payload.endpoint, auth_key=payload.auth, user_id=payload.user_id
    )
