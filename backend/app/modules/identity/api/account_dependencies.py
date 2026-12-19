"""Armado de «Descargar mis datos» y «Eliminar mi cuenta» (2026-12-19).

Acá se enchufan los adaptadores de cada módulo a los puertos de
`identity/application/account_data.py`. Va aparte de `dependencies.py`
porque importa la infraestructura de casi todos los módulos, y ese archivo
lo importan todos.
"""

from functools import partial
from typing import Annotated
from uuid import UUID

from fastapi import Depends
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.database import get_session, release_connection
from app.core.security import GatedPasswordHasher
from app.core.ws_manager import ws_manager
from app.modules.application.infrastructure.account_data import ApplicationAccountData
from app.modules.assistant.infrastructure.account_data import AssistantAccountData
from app.modules.chat.infrastructure.account_data import ChatAccountData
from app.modules.company.infrastructure.account_data import CompanyAccountData
from app.modules.favorite.infrastructure.account_data import FavoriteAccountData
from app.modules.identity.application.account_data import (
    AccountDeletionService,
    AccountExportService,
    AccountLooseEnds,
)
from app.modules.identity.application.ports import LiveConnectionCloser
from app.modules.identity.application.services import SHARED_ACCOUNT_EMAILS
from app.modules.identity.infrastructure.account_data import (
    IdentityAccountData,
    SqlAlchemyAccountCloser,
)
from app.modules.notification.api.dependencies import get_email_sender
from app.modules.notification.domain.email_sender import EmailSender
from app.modules.notification.infrastructure.account_data import NotificationAccountData
from app.modules.review.infrastructure.account_data import ReviewAccountData
from app.modules.saved_shift.infrastructure.account_data import SavedShiftAccountData
from app.modules.shift.api.dependencies import get_shift_service
from app.modules.shift.application.services import ShiftService
from app.modules.shift.infrastructure.account_data import ShiftAccountData
from app.modules.subscription.infrastructure.account_data import SubscriptionAccountData
from app.modules.support.infrastructure.account_data import SupportAccountData
from app.modules.verification.infrastructure.account_data import VerificationAccountData
from app.modules.worker.infrastructure.account_data import WorkerAccountData


class _WsConnectionCloser(LiveConnectionCloser):
    async def close_for_user(self, user_id: UUID) -> int:
        return await ws_manager.close_user_connections(user_id)


class _ShiftLooseEnds(AccountLooseEnds):
    """Lo mismo que hace la suspensión con los turnos tomados que no
    empezaron (ADR-0024): reabrir los de quien trabaja y cancelar los del
    comercio, con sus avisos. Acá es sólo la red para el turno que alguien
    asignó en el instante de la baja; lo normal es que no encuentre nada."""

    def __init__(self, shifts: ShiftService) -> None:
        self._shifts = shifts

    async def settle(self, user_id: UUID) -> None:
        await self._shifts.apply_account_suspension(user_id)


def get_account_export_service(
    session: Annotated[AsyncSession, Depends(get_session)],
) -> AccountExportService:
    # El orden es el del archivo: primero quién es, después lo que hizo.
    return AccountExportService(
        [
            IdentityAccountData(session),
            WorkerAccountData(session),
            CompanyAccountData(session),
            VerificationAccountData(session),
            ShiftAccountData(session),
            ApplicationAccountData(session),
            SavedShiftAccountData(session),
            FavoriteAccountData(session),
            ReviewAccountData(session),
            ChatAccountData(session),
            SupportAccountData(session),
            SubscriptionAccountData(session),
            AssistantAccountData(session),
            NotificationAccountData(session),
        ],
        shared_emails=SHARED_ACCOUNT_EMAILS,
    )


def get_account_deletion_service(
    session: Annotated[AsyncSession, Depends(get_session)],
    email_sender: Annotated[EmailSender, Depends(get_email_sender)],
    # Misma sesión que el resto: FastAPI resuelve `get_session` una sola vez
    # por pedido.
    shift_service: Annotated[ShiftService, Depends(get_shift_service)],
) -> AccountDeletionService:
    shifts = ShiftAccountData(session)
    return AccountDeletionService(
        SqlAlchemyAccountCloser(session),
        shifts,
        # Todos escriben sobre `session` sin confirmar; confirma el cierre.
        # Los turnos van antes que el perfil del comercio a propósito: no
        # dependen de sus datos, pero así se lee en el orden en que se piensa.
        [
            shifts,
            ApplicationAccountData(session),
            SavedShiftAccountData(session),
            FavoriteAccountData(session),
            VerificationAccountData(session),
            SubscriptionAccountData(session),
            AssistantAccountData(session),
            NotificationAccountData(session),
            WorkerAccountData(session),
            CompanyAccountData(session),
            IdentityAccountData(session),
        ],
        # Antes del hash la sesión devuelve su conexión al pool (ADR-0040).
        GatedPasswordHasher(before_hash=partial(release_connection, session)),
        email_sender,
        shared_emails=SHARED_ACCOUNT_EMAILS,
        live_connections=_WsConnectionCloser(),
        loose_ends=_ShiftLooseEnds(shift_service),
    )
