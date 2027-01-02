"""A qué comercios les toca el recordatorio de la constancia (ADR-0065).

Lee `users`, `company_profiles` y los claims en una sola consulta.
"""

from datetime import datetime

from sqlalchemy import and_, exists, or_, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.modules.company.infrastructure.models import CompanyProfileModel
from app.modules.identity.domain.value_objects import UserRole, UserStatus
from app.modules.identity.infrastructure.models import UserModel
from app.modules.verification.domain.reminders import (
    FIRST_BUSINESS_REMINDER_AFTER,
    MIN_BETWEEN_BUSINESS_REMINDERS,
    QUIET_AFTER_BUSINESS_REJECTION,
    SECOND_BUSINESS_REMINDER_AFTER,
    DueBusinessReminder,
)
from app.modules.verification.domain.repositories import BusinessReminderQueue
from app.modules.verification.domain.value_objects import ClaimStatus, ClaimType
from app.modules.verification.infrastructure.models import IdentityClaimModel


class SqlAlchemyBusinessReminderQueue(BusinessReminderQueue):
    def __init__(self, session: AsyncSession, *, excluded_emails: frozenset[str]) -> None:
        self._session = session
        # Las cuentas compartidas (invitado y de prueba): no son de nadie y su
        # dirección no existe.
        self._excluded_emails = excluded_emails

    async def list_due(self, *, now: datetime, limit: int) -> list[DueBusinessReminder]:
        verificado_o_en_revision = exists().where(
            IdentityClaimModel.user_id == UserModel.id,
            IdentityClaimModel.claim_type == ClaimType.NEGOCIO_VERIFICADO.value,
            IdentityClaimModel.status.in_(
                (ClaimStatus.VERIFICADA.value, ClaimStatus.PENDIENTE.value)
            ),
        )
        recien_rechazado = exists().where(
            IdentityClaimModel.user_id == UserModel.id,
            IdentityClaimModel.claim_type == ClaimType.NEGOCIO_VERIFICADO.value,
            IdentityClaimModel.status == ClaimStatus.RECHAZADA.value,
            IdentityClaimModel.decided_at > now - QUIET_AFTER_BUSINESS_REJECTION,
        )
        primero = and_(
            UserModel.verification_reminders == 0,
            CompanyProfileModel.created_at <= now - FIRST_BUSINESS_REMINDER_AFTER,
        )
        segundo = and_(
            UserModel.verification_reminders == 1,
            CompanyProfileModel.created_at <= now - SECOND_BUSINESS_REMINDER_AFTER,
            UserModel.verification_reminded_at <= now - MIN_BETWEEN_BUSINESS_REMINDERS,
        )
        stmt = (
            select(UserModel.id, UserModel.verification_reminders)
            .join(CompanyProfileModel, CompanyProfileModel.user_id == UserModel.id)
            .where(
                UserModel.role == UserRole.EMPLOYER.value,
                UserModel.status == UserStatus.ACTIVE.value,
                UserModel.email.not_in(self._excluded_emails),
                ~verificado_o_en_revision,
                ~recien_rechazado,
                or_(primero, segundo),
            )
            .order_by(CompanyProfileModel.created_at, UserModel.id)
            .limit(limit)
        )
        rows = await self._session.execute(stmt)
        return [DueBusinessReminder(user_id, sent + 1) for user_id, sent in rows.all()]
