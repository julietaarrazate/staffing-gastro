"""Los tickets de soporte en la exportación de datos de una cuenta
(2026-12-19).

Van los tickets que abrió esa cuenta, con lo que escribió y lo que le
contestó Soporte (sin el nombre de quien atendió). En la baja no se tocan:
quedan a nombre de «Cuenta eliminada» (el nombre sale de la fila del
usuario). Pueden ser el registro de un reclamo contra otra cuenta (un turno
que no se pagó), y borrarlos le sacaría ese respaldo a la otra persona.
"""

from typing import Any

from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.modules.identity.application.account_data import AccountDataSection, iso
from app.modules.identity.domain.entities import User
from app.modules.support.infrastructure.models import SupportMessageModel, SupportTicketModel


class SupportAccountData(AccountDataSection):
    def __init__(self, session: AsyncSession) -> None:
        self._session = session

    async def export(self, user: User) -> dict[str, Any]:
        tickets = (
            await self._session.execute(
                select(SupportTicketModel)
                .where(SupportTicketModel.user_id == user.id)
                .order_by(SupportTicketModel.created_at)
            )
        ).scalars().all()
        if not tickets:
            return {}
        messages = (
            await self._session.execute(
                select(SupportMessageModel)
                .where(SupportMessageModel.ticket_id.in_([t.id for t in tickets]))
                .order_by(SupportMessageModel.created_at)
            )
        ).scalars().all()
        by_ticket: dict[Any, list[dict[str, Any]]] = {}
        for message in messages:
            by_ticket.setdefault(message.ticket_id, []).append(
                {
                    "de": "vos" if message.sender_user_id == user.id else "Soporte de Oído",
                    "texto": message.body,
                    "fecha": iso(message.created_at),
                }
            )
        return {
            "soporte": [
                {
                    "asunto": ticket.subject,
                    "categoria": ticket.category,
                    "estado": ticket.status,
                    "turno_id": str(ticket.shift_id) if ticket.shift_id else None,
                    "abierto_el": iso(ticket.created_at),
                    "mensajes": by_ticket.get(ticket.id, []),
                }
                for ticket in tickets
            ]
        }
