"""Los avisos y los dispositivos de aviso en la exportación de datos y en la
baja de una cuenta (2026-12-19).

Exportar: los avisos que recibió y cuántos dispositivos tiene registrados
para los avisos push, con la fecha. Nunca la dirección del dispositivo ni
sus claves: con eso se le podría mandar un aviso. El aviso de un mensaje de
chat va sin su texto, que es lo que escribió la otra persona.

Baja: se borran los dos. Sin dispositivos no le llega nada más.
"""

from typing import Any

from sqlalchemy import delete, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.modules.identity.application.account_data import (
    AccountDataEraser,
    AccountDataSection,
    iso,
)
from app.modules.identity.domain.entities import User
from app.modules.notification.domain.value_objects import NotificationType
from app.modules.notification.infrastructure.models import (
    NotificationModel,
    PushSubscriptionModel,
)


class NotificationAccountData(AccountDataSection, AccountDataEraser):
    def __init__(self, session: AsyncSession) -> None:
        self._session = session

    async def export(self, user: User) -> dict[str, Any]:
        notifications = (
            await self._session.execute(
                select(
                    NotificationModel.type,
                    NotificationModel.title,
                    NotificationModel.message,
                    NotificationModel.read,
                    NotificationModel.created_at,
                )
                .where(NotificationModel.user_id == user.id)
                .order_by(NotificationModel.created_at)
            )
        ).all()
        devices = (
            await self._session.execute(
                select(PushSubscriptionModel.created_at)
                .where(PushSubscriptionModel.user_id == user.id)
                .order_by(PushSubscriptionModel.created_at)
            )
        ).scalars().all()
        return {
            "avisos": [
                {
                    "tipo": kind,
                    "titulo": title,
                    "texto": None if kind == NotificationType.CHAT_MESSAGE.value else message,
                    "leido": read,
                    "fecha": iso(created_at),
                }
                for kind, title, message, read, created_at in notifications
            ],
            "dispositivos_con_avisos_activados": [
                {"registrado_el": iso(created_at)} for created_at in devices
            ],
        }

    async def erase(self, user: User) -> None:
        for model in (PushSubscriptionModel, NotificationModel):
            await self._session.execute(
                delete(model)
                .where(model.user_id == user.id)
                .execution_options(synchronize_session=False)
            )
