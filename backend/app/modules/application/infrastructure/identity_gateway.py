"""Adaptador del puerto `IdentityReviewNudge`: cruza al módulo `verification` por
su caso de uso, que sabe si la identidad está en revisión y si ya se avisó."""

from uuid import UUID

from sqlalchemy.ext.asyncio import AsyncSession

from app.modules.application.domain.repositories import IdentityReviewNudge
from app.modules.notification.domain.admin_alerts import AdminAlerts
from app.modules.verification.application.services import VerificationService
from app.modules.verification.infrastructure.repositories import SqlAlchemyClaimRepository


class VerificationReviewNudge(IdentityReviewNudge):
    def __init__(self, session: AsyncSession, admin_alerts: AdminAlerts) -> None:
        self._verification = VerificationService(
            SqlAlchemyClaimRepository(session), admin_alerts=admin_alerts
        )

    async def postulacion_nueva(self, worker_user_id: UUID) -> None:
        await self._verification.avisar_si_frena_un_turno(worker_user_id)
