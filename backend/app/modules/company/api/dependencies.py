"""Dependencias de FastAPI del módulo company."""

from collections.abc import Awaitable, Callable
from typing import Annotated
from uuid import UUID

from fastapi import Depends
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.database import get_session
from app.modules.company.application.locations import CompanyLocationService
from app.modules.company.application.services import CompanyProfileService
from app.modules.company.domain.repositories import CompanyProfileRepository
from app.modules.company.infrastructure.location_repository import (
    SqlAlchemyCompanyLocationRepository,
)
from app.modules.company.infrastructure.repositories import (
    SqlAlchemyCompanyProfileRepository,
)
from app.modules.identity.domain.repositories import UserRepository
from app.modules.identity.infrastructure.repositories import SqlAlchemyUserRepository
from app.modules.shift.domain.value_objects import COMMITTED_STATUSES, ShiftStatus
from app.modules.shift.infrastructure.repositories import SqlAlchemyShiftRepository
from app.modules.verification.domain.value_objects import ClaimType
from app.modules.verification.infrastructure.repositories import SqlAlchemyClaimRepository
from app.modules.worker.infrastructure.repositories import (
    SqlAlchemyWorkerProfileRepository,
)


def get_company_service(
    session: Annotated[AsyncSession, Depends(get_session)],
) -> CompanyProfileService:
    repository = SqlAlchemyCompanyProfileRepository(session)
    return CompanyProfileService(repository, SqlAlchemyCompanyLocationRepository(session))


def get_company_location_service(
    session: Annotated[AsyncSession, Depends(get_session)],
) -> CompanyLocationService:
    return CompanyLocationService(
        SqlAlchemyCompanyProfileRepository(session),
        SqlAlchemyCompanyLocationRepository(session),
    )


# Qué cuentas de comercio tienen el negocio verificado (ADR-0013). Lo mira
# quien valida un local: un lugar de un negocio sin verificar no se valida a
# ciegas. Cruce a `verification` sólo para leer, por su repositorio.
BusinessVerified = Callable[[list[UUID]], Awaitable[set[UUID]]]


def get_business_verified(
    session: Annotated[AsyncSession, Depends(get_session)],
) -> BusinessVerified:
    claims = SqlAlchemyClaimRepository(session)

    async def verified(user_ids: list[UUID]) -> set[UUID]:
        return await claims.verified_user_ids(user_ids, ClaimType.NEGOCIO_VERIFICADO)

    return verified


def get_company_repository(
    session: Annotated[AsyncSession, Depends(get_session)],
) -> CompanyProfileRepository:
    return SqlAlchemyCompanyProfileRepository(session)


def get_user_repository(
    session: Annotated[AsyncSession, Depends(get_session)],
) -> UserRepository:
    return SqlAlchemyUserRepository(session)


# Turnos que cuentan como «vigentes» para ver quién está a cargo: desde que
# el comercio eligió a la persona (ASIGNADO) hasta que el turno se cierra.
# CHECK_OUT entra: la persona ya salió pero el turno sigue abierto (falta
# finalizar y pagar). FINALIZADO, PAGADO, CANCELADO y NO_CUBIERTO, no.
_CURRENT_ASSIGNMENT_STATUSES: frozenset[ShiftStatus] = COMMITTED_STATUSES | frozenset(
    {ShiftStatus.ASIGNADO}
)


class AssignedWorkerRelation:
    """¿Esta persona está asignada o confirmada en un turno vigente de este
    comercio? Decide quién ve el nombre del titular de la cuenta del comercio
    (regla del 2026-12-19: la ficha pública muestra sólo el nombre del
    comercio). Es el espejo de `EmployerWorkerRelation` (worker/api): vive en
    `api/` porque cruza dos módulos (worker, shift) sólo para leer."""

    def __init__(self, session: AsyncSession) -> None:
        self._workers = SqlAlchemyWorkerProfileRepository(session)
        self._shifts = SqlAlchemyShiftRepository(session)

    async def exists(self, worker_user_id: UUID, company_id: UUID) -> bool:
        worker = await self._workers.get_by_user_id(worker_user_id)
        if worker is None:
            return False
        current = await self._shifts.list_by_worker_and_statuses(
            worker.id, _CURRENT_ASSIGNMENT_STATUSES
        )
        return any(shift.company_id == company_id for shift in current)


def get_assigned_worker_relation(
    session: Annotated[AsyncSession, Depends(get_session)],
) -> AssignedWorkerRelation:
    return AssignedWorkerRelation(session)
