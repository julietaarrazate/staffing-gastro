"""Los favoritos en la exportación de datos y en la baja de una cuenta
(2026-12-19). En la baja se borran los dos lados: los que marcó el comercio
que se va y las marcas que otros comercios le pusieron a quien se va."""

from typing import Any

from sqlalchemy import delete, or_, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.modules.company.infrastructure.models import CompanyProfileModel
from app.modules.favorite.infrastructure.models import FavoriteModel
from app.modules.identity.application.account_data import (
    AccountDataEraser,
    AccountDataSection,
    iso,
)
from app.modules.identity.domain.entities import User
from app.modules.identity.infrastructure.models import UserModel
from app.modules.worker.infrastructure.models import WorkerProfileModel


def _company_id_of(user: User):
    return (
        select(CompanyProfileModel.id)
        .where(CompanyProfileModel.user_id == user.id)
        .scalar_subquery()
    )


def _worker_id_of(user: User):
    return (
        select(WorkerProfileModel.id)
        .where(WorkerProfileModel.user_id == user.id)
        .scalar_subquery()
    )


class FavoriteAccountData(AccountDataSection, AccountDataEraser):
    def __init__(self, session: AsyncSession) -> None:
        self._session = session

    async def export(self, user: User) -> dict[str, Any]:
        """Los favoritos que marcó el comercio. Qué comercios marcaron a
        quien trabaja no va: la app no se lo muestra."""
        rows = (
            await self._session.execute(
                select(FavoriteModel.created_at, UserModel.full_name)
                .join(WorkerProfileModel, WorkerProfileModel.id == FavoriteModel.worker_profile_id)
                .join(UserModel, UserModel.id == WorkerProfileModel.user_id)
                .where(FavoriteModel.company_id == _company_id_of(user))
                .order_by(FavoriteModel.created_at)
            )
        ).all()
        if not rows:
            return {}
        return {
            "favoritos": [
                {"persona": full_name, "agregado_el": iso(created_at)}
                for created_at, full_name in rows
            ]
        }

    async def erase(self, user: User) -> None:
        await self._session.execute(
            delete(FavoriteModel)
            .where(
                or_(
                    FavoriteModel.company_id == _company_id_of(user),
                    FavoriteModel.worker_profile_id == _worker_id_of(user),
                )
            )
            .execution_options(synchronize_session=False)
        )
