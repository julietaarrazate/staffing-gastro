"""Rutas HTTP del módulo chat."""

from typing import Annotated
from uuid import UUID

from fastapi import (
    APIRouter,
    Depends,
    HTTPException,
    WebSocket,
    WebSocketDisconnect,
    status,
)

from app.core.idempotency import IdempotencyRecorder, idempotent
from app.core.rate_limit import RateLimiter
from app.core.ws_manager import ws_manager
from app.core.ws_vigencia import receive_text_until
from app.modules.chat.api.dependencies import get_chat_service, get_ws_thread
from app.modules.chat.api.schemas import (
    ConversationResponse,
    ConversationStateResponse,
    MessageResponse,
    SendMessageRequest,
)
from app.modules.chat.application.services import ChatService
from app.modules.chat.domain.entities import Thread
from app.modules.chat.domain.exceptions import (
    ConversationClosedError,
    ConversationNotFoundError,
    EmptyMessageError,
    MessageNotAllowedError,
)
from app.modules.chat.domain.content_policy import (
    MAX_MESSAGE_LENGTH,
    MOTIVO_CONTACTO,
    MOTIVO_CONTENIDO,
    MOTIVO_LARGO,
    MOTIVO_LINK,
)
from app.modules.identity.api.dependencies import (
    get_current_session,
    get_current_user,
    get_current_ws_session,
)
from app.modules.identity.application.dtos import AuthenticatedSession
from app.modules.identity.domain.entities import User

router = APIRouter(prefix="/chats", tags=["chat"])

ServiceDep = Annotated[ChatService, Depends(get_chat_service)]
CurrentUserDep = Annotated[User, Depends(get_current_user)]
RecorderDep = Annotated[IdempotencyRecorder, Depends(idempotent)]

# PRODUCTION_HARDENING.md: antes sin ningún límite — es un endpoint
# autenticado (no anónimo como login/register), así que se limita por
# usuario, no por IP (ver RateLimiter.check en app/core/rate_limit.py).
# Lo lee el frontend para cambiar el campo de escribir por el aviso.
# El código, no el 409: ese status también lo da un reintento con la misma
# `Idempotency-Key` mientras el primer envío sigue en curso.
CONVERSATION_CLOSED_DETAIL = {
    "code": "chat_cerrado",
    "message": (
        "Esta conversación está cerrada. Si necesitás algo de este turno, "
        "escribinos por Soporte."
    ),
}

# Qué se le dice a la persona cuando su mensaje no sale (422, con el motivo
# estable en `code`). Tono simple: no se explica cómo se detecta.
MENSAJES_BLOQUEO = {
    MOTIVO_LINK: "En este chat no se pueden mandar links.",
    MOTIVO_CONTACTO: (
        "Los teléfonos y otros contactos se pueden compartir recién cuando "
        "el turno esté confirmado."
    ),
    MOTIVO_CONTENIDO: "Ese mensaje no se puede enviar. Este chat es sólo para coordinar el turno.",
    MOTIVO_LARGO: f"El mensaje es muy largo: el máximo es de {MAX_MESSAGE_LENGTH} caracteres.",
}

_send_message_rate_limit = RateLimiter(
    max_attempts=30, window_seconds=60, name="chat_send_message"
)
# TECH_DEBT.md S2: el POST de arriba ya limitaba mensajes reales, pero el
# WS en sí no tenía ningún tope sobre cuántos frames podía mandar el
# cliente por la conexión — un cliente con bug o malicioso podía mandar
# frames sin parar (el servidor los descarta, pero cada uno igual entra al
# loop). Más generoso que el POST (30/min) porque acá cuenta cualquier
# frame, no sólo mensajes de verdad enviados.
_ws_frame_rate_limit = RateLimiter(
    max_attempts=120, window_seconds=60, name="chat_ws_frame"
)


@router.get(
    "",
    response_model=list[ConversationResponse],
    summary="Mis conversaciones (inbox)",
)
async def my_conversations(current_user: CurrentUserDep, service: ServiceDep):
    return await service.list_conversations(current_user.id)


@router.get(
    "/{shift_id}/messages",
    response_model=list[MessageResponse],
    summary="Mensajes de la conversación de un turno",
)
async def conversation_messages(
    shift_id: UUID,
    current_user: CurrentUserDep,
    service: ServiceDep,
    session: Annotated[AuthenticatedSession, Depends(get_current_session)],
):
    try:
        # Es un GET que escribe (marca leídos y avisa el «visto»): la puerta
        # de sólo lectura de «Ver como» no lo ve por el método, se corta acá.
        return await service.list_messages(
            current_user.id, shift_id, marcar_leidos=session.impersonated_by is None
        )
    except ConversationNotFoundError as exc:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Conversación no encontrada",
        ) from exc


@router.get(
    "/{shift_id}/estado",
    response_model=ConversationStateResponse,
    summary="Si en la conversación de un turno todavía se puede escribir",
)
async def conversation_state(shift_id: UUID, current_user: CurrentUserDep, service: ServiceDep):
    """Lo pide la pantalla al abrir el chat: si ya cerró, muestra el aviso en
    lugar del campo. Sólo lee."""
    try:
        return ConversationStateResponse(
            closed=await service.esta_cerrado(current_user.id, shift_id)
        )
    except ConversationNotFoundError as exc:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Conversación no encontrada",
        ) from exc


@router.post(
    "/{shift_id}/messages",
    response_model=MessageResponse,
    status_code=status.HTTP_201_CREATED,
    summary="Enviar un mensaje en la conversación de un turno",
)
async def send_message(
    shift_id: UUID,
    payload: SendMessageRequest,
    current_user: CurrentUserDep,
    service: ServiceDep,
    recorder: RecorderDep,
):
    _send_message_rate_limit.check(str(current_user.id))
    try:
        message = await service.send_message(current_user.id, shift_id, payload.body)
    except ConversationNotFoundError as exc:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Conversación no encontrada",
        ) from exc
    except ConversationClosedError as exc:
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail=CONVERSATION_CLOSED_DETAIL,
        ) from exc
    except MessageNotAllowedError as exc:
        raise HTTPException(
            status_code=status.HTTP_422_UNPROCESSABLE_CONTENT,
            detail={
                "code": f"chat_{exc.motivo}",
                "message": MENSAJES_BLOQUEO.get(exc.motivo, MENSAJES_BLOQUEO[MOTIVO_CONTENIDO]),
            },
        ) from exc
    except EmptyMessageError as exc:
        raise HTTPException(
            status_code=status.HTTP_422_UNPROCESSABLE_CONTENT,
            detail="El mensaje no puede estar vacío",
        ) from exc
    # Un reintento con la misma Idempotency-Key devuelve este mensaje sin
    # crear otro ni volver a avisarle a la otra parte (U012).
    response = MessageResponse.model_validate(message, from_attributes=True)
    await recorder.save(status.HTTP_201_CREATED, response.model_dump(mode="json"))
    return response


@router.websocket("/{shift_id}/ws")
async def chat_stream(
    websocket: WebSocket,
    shift_id: UUID,
    auth: Annotated[AuthenticatedSession, Depends(get_current_ws_session)],
    thread: Annotated[Thread, Depends(get_ws_thread)],
):
    """Push en tiempo real de mensajes nuevos para la conversación de un turno.

    Se corta (1008) cuando vence el token con el que se conectó (PRI-04). Desde
    que se abre no usa la base: `get_ws_thread` ya devolvió la conexión."""
    current_user = auth.user
    await websocket.accept()
    # La conexión queda sobre el hilo vigente (el del comercio con la persona
    # asignada ahora): si el turno se reasigna, `ws_manager` deja de
    # entregarle y la corta.
    if not ws_manager.connect_chat(
        shift_id, thread.worker_user_id, websocket, user_id=current_user.id
    ):
        # Tope de conexiones concurrentes por turno (PRODUCTION_HARDENING.md).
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
        ws_manager.disconnect_chat(shift_id, websocket)
