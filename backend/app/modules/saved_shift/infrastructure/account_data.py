"""Los turnos guardados en la exportación de datos y en la baja de una
cuenta (2026-12-19). Son sólo de quien los guardó: en la baja se borran."""

from typing import Any

from sqlalchemy import delete, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.modules.company.infrastructure.models import CompanyProfileModel
from app.modules.identity.application.account_data import (
    AccountDataEraser,
    AccountDataSection,
    iso,
)
from app.modules.identity.domain.entities import User
from app.modules.saved_shift.infrastructure.models import SavedShiftModel
from app.modules.shift.infrastructure.models import ShiftModel
from app.modules.worker.infrastructure.models import WorkerProfileModel


def _worker_id_of(user: User):
    return (
        select(WorkerProfileModel.id)
        .where(WorkerProfileModel.user_id == user.id)
        .scalar_subquery()
    )


class SavedShiftAccountData(AccountDataSection, AccountDataEraser):
    def __init__(self, session: AsyncSession) -> None:
        self._session = session

    async def export(self, user: User) -> dict[str, Any]:
        rows = (
            await self._session.execute(
                select(SavedShiftModel, ShiftModel, CompanyProfileModel.name)
                .join(ShiftModel, ShiftModel.id == SavedShiftModel.shift_id)
                .join(CompanyProfileModel, CompanyProfileModel.id == ShiftModel.company_id)
                .where(SavedShiftModel.worker_profile_id == _worker_id_of(user))
                .order_by(SavedShiftModel.created_at)
            )
        ).all()
        if not rows:
            return {}
        return {
            "turnos_guardados": [
                {
                    "turno_id": str(shift.id),
                    "puesto": shift.position,
                    "empieza": iso(shift.start_at),
                    "comercio": company_name,
                    "guardado_el": iso(saved.created_at),
                }
                for saved, shift, company_name in rows
            ]
        }

    async def erase(self, user: User) -> None:
        await self._session.execute(
            delete(SavedShiftModel)
            .where(SavedShiftModel.worker_profile_id == _worker_id_of(user))
            .execution_options(synchronize_session=False)
        )
