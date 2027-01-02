"""Casos de uso de los recordatorios de verificación (ADR-0065).

El aviso en la app sale siempre. El mail sólo si están prendidos
(`VERIFICATION_REMINDER_EMAILS_ENABLED`), la cuenta tiene el suyo
confirmado y queda lugar en el cupo del día, con la prioridad más baja
(`EmailPriority.RECORDATORIO`, ADR-0030).
"""

import logging
from dataclasses import dataclass
from datetime import datetime
from enum import Enum
from uuid import UUID

from app.core.config import settings
from app.modules.identity.domain.entities import User
from app.modules.identity.domain.repositories import UserRepository
from app.modules.identity.domain.value_objects import UserRole
from app.modules.notification.domain.email_sender import (
    EmailPriority,
    EmailSender,
    SendOutcome,
)
from app.modules.notification.domain.email_templates import (
    render_business_verification_reminder_email_html,
    render_identity_verification_email_html,
)
from app.modules.notification.domain.entities import Notification
from app.modules.notification.domain.repositories import NotificationRepository
from app.modules.notification.domain.value_objects import NotificationType
from app.modules.verification.domain.reminders import (
    MANUAL_REMINDER_COOLDOWN,
    ReminderNotForRoleError,
    ReminderNotNeededError,
    ReminderTargetNotFoundError,
    ReminderTooSoonError,
    como_utc,
)
from app.modules.verification.domain.repositories import (
    BusinessReminderQueue,
    ClaimRepository,
)
from app.modules.verification.domain.services import has_verified_identity
from app.modules.verification.domain.value_objects import ClaimStatus, ClaimType

logger = logging.getLogger(__name__)

BUSINESS_REMINDER_SUBJECT = "Subí tu constancia para verificar tu negocio"
IDENTITY_REMINDER_SUBJECT = "Verificá tu identidad y sumá la insignia de perfil verificado"
# Donde el comercio sube la constancia.
BUSINESS_UPLOAD_PATH = "/profile#verificacion"


class ReminderEmail(str, Enum):
    """Qué pasó con el mail de un recordatorio."""

    SENT = "enviado"
    UNCONFIRMED = "sin_confirmar"
    NO_ROOM = "sin_cupo"
    NOT_SENT = "no_salio"
    DISABLED = "apagado"


async def _mail(
    email_sender: EmailSender, user: User, subject: str, html: str
) -> ReminderEmail:
    """Best-effort: un mail que falla no deshace el aviso que ya quedó."""
    if not settings.verification_reminder_emails_enabled:
        return ReminderEmail.DISABLED
    if not user.is_verified:
        return ReminderEmail.UNCONFIRMED
    try:
        outcome = await email_sender.send_with_outcome(
            to=user.email, subject=subject, html=html, priority=EmailPriority.RECORDATORIO
        )
        if outcome is SendOutcome.SENT:
            return ReminderEmail.SENT
        if not await email_sender.has_room(EmailPriority.RECORDATORIO):
            return ReminderEmail.NO_ROOM
    except Exception:
        logger.exception("No se pudo mandar el recordatorio de verificación a %s", user.id)
    return ReminderEmail.NOT_SENT


async def _notify(
    notifications: NotificationRepository, user_id: UUID, title: str, message: str, link: str
) -> None:
    await notifications.add(
        Notification(
            user_id=user_id,
            type=NotificationType.VERIFICATION_REMINDER,
            title=title,
            message=message,
            link=link,
        )
    )


class BusinessReminders:
    """Los dos recordatorios automáticos al comercio sin constancia."""

    def __init__(
        self,
        queue: BusinessReminderQueue,
        users: UserRepository,
        notifications: NotificationRepository,
        email_sender: EmailSender,
    ) -> None:
        self._queue = queue
        self._users = users
        self._notifications = notifications
        self._email_sender = email_sender

    async def run(self, *, now: datetime, limit: int) -> int:
        """Hasta `limit` recordatorios (lo que dejó libre la pasada de mails);
        el resto va mañana. Cada uno cuenta como hecho aunque el mail no
        salga: queda el aviso. Devuelve cuántos hizo."""
        if limit <= 0:
            return 0
        done = 0
        for due in await self._queue.list_due(now=now, limit=limit):
            user = await self._users.get_by_id(due.user_id)
            # Se anota antes de mandar: nunca dos veces el mismo.
            if user is None or not await self._users.claim_automatic_verification_reminder(
                user.id, number=due.number, when=now
            ):
                continue
            done += 1
            try:
                await _notify(
                    self._notifications,
                    user.id,
                    "Subí tu constancia",
                    "Con la constancia de inscripción de AFIP tu negocio queda verificado, "
                    "tus turnos salen con el sello y tus locales se pueden validar.",
                    BUSINESS_UPLOAD_PATH,
                )
            except Exception:
                logger.exception("No se pudo dejar el aviso de la constancia a %s", user.id)
            await _mail(
                self._email_sender,
                user,
                BUSINESS_REMINDER_SUBJECT,
                render_business_verification_reminder_email_html(
                    user.full_name, f"{settings.frontend_url}{BUSINESS_UPLOAD_PATH}"
                ),
            )
        return done


@dataclass(frozen=True)
class IdentityReminderResult:
    email: ReminderEmail
    sent_at: datetime
    next_allowed_at: datetime


class IdentityReminder:
    """El botón «Recordarle» de la ficha de quien trabaja."""

    def __init__(
        self,
        users: UserRepository,
        claims: ClaimRepository,
        notifications: NotificationRepository,
        email_sender: EmailSender,
        *,
        shared_emails: frozenset[str],
    ) -> None:
        self._shared_emails = shared_emails
        self._users = users
        self._claims = claims
        self._notifications = notifications
        self._email_sender = email_sender

    async def remind(self, user_id: UUID, *, now: datetime) -> IdentityReminderResult:
        user = await self._users.get_by_id(user_id)
        if user is None or user.is_deleted:
            raise ReminderTargetNotFoundError("Usuario no encontrado")
        if user.role != UserRole.WORKER:
            raise ReminderNotForRoleError(
                "La verificación de identidad sólo aplica a trabajadores"
            )
        if user.email in self._shared_emails:
            raise ReminderNotNeededError("Es una cuenta compartida: no es de nadie")
        if not user.is_active:
            raise ReminderNotNeededError("La cuenta está suspendida: no puede entrar a la app")
        claims = await self._claims.list_for_user(user_id)
        if has_verified_identity(claims):
            raise ReminderNotNeededError("Este trabajador ya tiene la identidad verificada")
        if any(
            c.claim_type == ClaimType.DOCUMENTO_VERIFICADO and c.status == ClaimStatus.PENDIENTE
            for c in claims
        ):
            raise ReminderNotNeededError("Ya mandó su documento: está esperando revisión")
        if not await self._users.claim_manual_verification_reminder(
            user.id, when=now, not_since=now - MANUAL_REMINDER_COOLDOWN
        ):
            current = await self._users.get_by_id(user_id)
            last = como_utc((current and current.verification_reminded_at) or now)
            raise ReminderTooSoonError(last, last + MANUAL_REMINDER_COOLDOWN)
        await _notify(
            self._notifications,
            user.id,
            "Verificá tu identidad",
            "Subí tu DNI y tu selfie desde tu perfil. "
            + (
                "Sin la identidad verificada un comercio no puede elegirte."
                if settings.verificacion_obligatoria
                else "Con la identidad verificada los comercios te eligen con más confianza."
            ),
            "/profile",
        )
        email = await _mail(
            self._email_sender,
            user,
            IDENTITY_REMINDER_SUBJECT,
            render_identity_verification_email_html(
                user.full_name,
                f"{settings.frontend_url}/profile",
                verificacion_obligatoria=settings.verificacion_obligatoria,
            ),
        )
        return IdentityReminderResult(
            email=email, sent_at=now, next_allowed_at=now + MANUAL_REMINDER_COOLDOWN
        )
