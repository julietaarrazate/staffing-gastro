"""El chat en la exportación de datos de una cuenta (2026-12-19).

Sólo los mensajes que esa cuenta MANDÓ: los que recibió los escribió otra
persona y no son suyos para llevarse. En la baja los mensajes no se tocan:
la conversación sigue existiendo para la otra parte, a nombre de «Cuenta
eliminada» (el nombre sale de la fila del usuario, que queda anonimizada).
"""

from typing import Any

from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.modules.chat.infrastructure.models import ChatMessageModel
from app.modules.company.infrastructure.account_data import visible_names
from app.modules.company.infrastructure.models import CompanyProfileModel
from app.modules.identity.application.account_data import AccountDataSection, iso
from app.modules.identity.domain.entities import User
from app.modules.shift.infrastructure.models import ShiftModel


class ChatAccountData(AccountDataSection):
    def __init__(self, session: AsyncSession) -> None:
        self._session = session

    async def export(self, user: User) -> dict[str, Any]:
        rows = (
            await self._session.execute(
                select(ChatMessageModel, ShiftModel.position, CompanyProfileModel.user_id)
                .join(ShiftModel, ShiftModel.id == ChatMessageModel.shift_id)
                .join(CompanyProfileModel, CompanyProfileModel.id == ShiftModel.company_id)
                .where(ChatMessageModel.sender_user_id == user.id)
                .order_by(ChatMessageModel.created_at)
            )
        ).all()
        if not rows:
            return {}

        def _other(message: ChatMessageModel, company_user_id: Any) -> Any:
            # La otra punta de la conversación: si escribió el comercio, la
            # persona del hilo; si escribió quien trabaja, el comercio.
            return message.worker_user_id if company_user_id == user.id else company_user_id

        names = await visible_names(
            self._session,
            {_other(m, company_user_id) for m, _, company_user_id in rows} - {None},
        )
        return {
            "mensajes_que_mandaste": [
                {
                    "turno_id": str(message.shift_id),
                    "puesto": position,
                    "para": names.get(_other(message, company_user_id)),
                    "texto": message.body,
                    "fecha": iso(message.created_at),
                }
                for message, position, company_user_id in rows
            ]
        }
