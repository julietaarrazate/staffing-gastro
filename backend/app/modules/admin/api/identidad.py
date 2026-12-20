"""El estado de la identidad de una persona, para su ficha de admin, y la
reputación que se recalcula cuando una cuenta cambia de marca de prueba.

`AdminService` lo recibe como una función (`identity_status`): este es el
adaptador que la arma sobre el repositorio de verificación.
"""

from collections.abc import Awaitable, Callable
from uuid import UUID

from sqlalchemy.ext.asyncio import AsyncSession

from app.modules.company.infrastructure.repositories import SqlAlchemyCompanyProfileRepository
from app.modules.identity.domain.value_objects import UserRole
from app.modules.notification.infrastructure.repositories import (
    SqlAlchemyNotificationRepository,
)
from app.modules.review.application.services import ReviewService
from app.modules.review.infrastructure.repositories import SqlAlchemyReviewRepository
from app.modules.shift.infrastructure.repositories import SqlAlchemyShiftRepository
from app.modules.verification.domain.value_objects import ClaimStatus, ClaimType
from app.modules.verification.infrastructure.repositories import SqlAlchemyClaimRepository
from app.modules.worker.infrastructure.repositories import SqlAlchemyWorkerProfileRepository

# Qué claim es «la identidad» de cada rol: el documento de la persona o la
# constancia del negocio.
_CLAIM_DEL_ROL = {
    UserRole.WORKER: ClaimType.DOCUMENTO_VERIFICADO,
    UserRole.EMPLOYER: ClaimType.NEGOCIO_VERIFICADO,
}


def nombre_verificado_con(
    session: AsyncSession,
) -> Callable[[UUID, str], Awaitable[None]]:
    """Asienta el nombre corregido por la admin en la identidad verificada."""

    async def asentar(user_id: UUID, full_name: str) -> None:
        await SqlAlchemyClaimRepository(session).set_verified_name(user_id, full_name)

    return asentar


def estado_de_identidad_con(
    session: AsyncSession,
) -> Callable[[UUID, UserRole], Awaitable[str]]:
    async def estado(user_id: UUID, role: UserRole) -> str:
        claim_type = _CLAIM_DEL_ROL.get(role)
        claims = await SqlAlchemyClaimRepository(session).list_for_user(user_id)
        for claim in claims:
            if claim.claim_type == claim_type:
                return claim.status.value
        return ClaimStatus.NO_PRESENTADA.value

    return estado


def reputacion_con(session: AsyncSession) -> Callable[[UUID], Awaitable[None]]:
    """Recalcula los promedios de reseñas que dependían de una cuenta que
    cambió de marca de prueba (ADR-0049), por el caso de uso de reseñas."""

    async def recalcular(user_id: UUID) -> None:
        service = ReviewService(
            reviews=SqlAlchemyReviewRepository(session),
            shifts=SqlAlchemyShiftRepository(session),
            workers=SqlAlchemyWorkerProfileRepository(session),
            companies=SqlAlchemyCompanyProfileRepository(session),
            notifications=SqlAlchemyNotificationRepository(session),
        )
        await service.refresh_after_test_flag(user_id)

    return recalcular
