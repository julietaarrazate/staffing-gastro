"""Dependencias de FastAPI del módulo chat."""

from typing import Annotated
from uuid import UUID

from fastapi import Depends, WebSocketException, status
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.database import get_session
from app.modules.chat.application.services import ChatService
from app.modules.chat.domain.entities import Thread
from app.modules.chat.domain.exceptions import ConversationNotFoundError
from app.modules.chat.infrastructure.repositories import (
    SqlAlchemyChatMessageRepository,
)
from app.modules.company.infrastructure.repositories import (
    SqlAlchemyCompanyProfileRepository,
)
from app.modules.identity.api.dependencies import get_current_ws_session
from app.modules.identity.application.dtos import AuthenticatedSession
from app.modules.identity.infrastructure.repositories import (
    SqlAlchemyUserRepository,
)
from app.modules.notification.infrastructure.repositories import (
    SqlAlchemyNotificationRepository,
)
from app.modules.shift.infrastructure.repositories import SqlAlchemyShiftRepository
from app.modules.worker.infrastructure.repositories import (
    SqlAlchemyWorkerProfileRepository,
)


def get_chat_service(
    session: Annotated[AsyncSession, Depends(get_session)],
) -> ChatService:
    return ChatService(
        messages=SqlAlchemyChatMessageRepository(session),
        shifts=SqlAlchemyShiftRepository(session),
        workers=SqlAlchemyWorkerProfileRepository(session),
        companies=SqlAlchemyCompanyProfileRepository(session),
        users=SqlAlchemyUserRepository(session),
        notifications=SqlAlchemyNotificationRepository(session),
    )


async def get_ws_thread(
    shift_id: UUID,
    auth: Annotated[AuthenticatedSession, Depends(get_current_ws_session)],
    service: Annotated[ChatService, Depends(get_chat_service)],
    session: Annotated[AsyncSession, Depends(get_session)],
) -> Thread:
    """El hilo sobre el que queda abierto el chat en vivo, si quien se conecta
    participa de ese turno.

    Devuelve la conexión a la base apenas lo comprueba, igual que
    `get_current_ws_session`: en un WebSocket la sesión de `get_session` dura
    lo que dura la conexión, y con un chat abierto la tenía tomada sin usarla.
    El pool tiene once para toda la app (`core/database.py`)."""
    try:
        return await service.assert_participant(auth.user.id, shift_id)
    except ConversationNotFoundError as exc:
        raise WebSocketException(code=status.WS_1008_POLICY_VIOLATION) from exc
    finally:
        await session.close()
