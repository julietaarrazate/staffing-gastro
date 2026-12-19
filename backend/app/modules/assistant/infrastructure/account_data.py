"""Lo que el comercio le pidió al asistente, en la exportación de datos y en
la baja de una cuenta (2026-12-19). Es texto libre que escribió esa cuenta:
en la baja se borra."""

from typing import Any

from sqlalchemy import delete, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.modules.assistant.infrastructure.models import AssistantQueryLogModel
from app.modules.company.infrastructure.models import CompanyProfileModel
from app.modules.identity.application.account_data import (
    AccountDataEraser,
    AccountDataSection,
    iso,
)
from app.modules.identity.domain.entities import User


def _company_id_of(user: User):
    return (
        select(CompanyProfileModel.id)
        .where(CompanyProfileModel.user_id == user.id)
        .scalar_subquery()
    )


class AssistantAccountData(AccountDataSection, AccountDataEraser):
    def __init__(self, session: AsyncSession) -> None:
        self._session = session

    async def export(self, user: User) -> dict[str, Any]:
        rows = (
            await self._session.execute(
                select(AssistantQueryLogModel.text, AssistantQueryLogModel.created_at)
                .where(AssistantQueryLogModel.company_id == _company_id_of(user))
                .order_by(AssistantQueryLogModel.created_at)
            )
        ).all()
        if not rows:
            return {}
        return {
            "pedidos_al_asistente": [
                {"texto": text, "fecha": iso(created_at)} for text, created_at in rows
            ]
        }

    async def erase(self, user: User) -> None:
        await self._session.execute(
            delete(AssistantQueryLogModel)
            .where(AssistantQueryLogModel.company_id == _company_id_of(user))
            .execution_options(synchronize_session=False)
        )
