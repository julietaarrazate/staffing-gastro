"""Las postulaciones en la exportación de datos y en la baja de una cuenta
(2026-12-19).

En la baja se borran las postulaciones que no llegaron a nada (pendientes,
rechazadas, retiradas): eran sólo de quien se postuló. Las de un turno que
tuvo (aceptada, o desasignada con su motivo) quedan: son la historia de ese
turno para el comercio.
"""

from typing import Any

from sqlalchemy import delete, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.modules.application.domain.value_objects import ApplicationStatus
from app.modules.application.infrastructure.models import ShiftApplicationModel
from app.modules.company.infrastructure.models import CompanyProfileModel
from app.modules.identity.application.account_data import (
    AccountDataEraser,
    AccountDataSection,
    iso,
)
from app.modules.identity.domain.entities import User
from app.modules.shift.infrastructure.models import ShiftModel
from app.modules.worker.infrastructure.models import WorkerProfileModel

_KEPT = (ApplicationStatus.ACEPTADA.value, ApplicationStatus.DESASIGNADA.value)


def _worker_id_of(user: User):
    return (
        select(WorkerProfileModel.id)
        .where(WorkerProfileModel.user_id == user.id)
        .scalar_subquery()
    )


class ApplicationAccountData(AccountDataSection, AccountDataEraser):
    def __init__(self, session: AsyncSession) -> None:
        self._session = session

    async def export(self, user: User) -> dict[str, Any]:
        rows = (
            await self._session.execute(
                select(ShiftApplicationModel, ShiftModel, CompanyProfileModel.name)
                .join(ShiftModel, ShiftModel.id == ShiftApplicationModel.shift_id)
                .join(CompanyProfileModel, CompanyProfileModel.id == ShiftModel.company_id)
                .where(ShiftApplicationModel.worker_profile_id == _worker_id_of(user))
                .order_by(ShiftApplicationModel.created_at)
            )
        ).all()
        if not rows:
            return {}
        return {
            "postulaciones": [
                {
                    "turno_id": str(shift.id),
                    "puesto": shift.position,
                    "empieza": iso(shift.start_at),
                    "comercio": company_name,
                    "estado": application.status,
                    "motivo": application.motivo,
                    "me_postule": application.se_postulo,
                    "me_ofreci_para_ya": application.se_ofrecio_para_ya,
                    "fecha": iso(application.created_at),
                }
                for application, shift, company_name in rows
            ]
        }

    async def erase(self, user: User) -> None:
        await self._session.execute(
            delete(ShiftApplicationModel)
            .where(
                ShiftApplicationModel.worker_profile_id == _worker_id_of(user),
                ShiftApplicationModel.status.notin_(_KEPT),
            )
            .execution_options(synchronize_session=False)
        )
