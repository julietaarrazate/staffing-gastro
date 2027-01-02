"""El recordatorio de la constancia, dentro de la pasada diaria de mails.

Corre después de las confirmaciones y los recordatorios de email
(`identity/infrastructure/confirmation_followup_job.py`), con lo que quedó
libre de su máximo por pasada (ADR-0065).
"""

import logging
from datetime import datetime

from sqlalchemy.ext.asyncio import AsyncSession, async_sessionmaker

from app.modules.identity.application.services import SHARED_ACCOUNT_EMAILS
from app.modules.identity.infrastructure.confirmation_followup_job import (
    run_confirmation_follow_ups,
)
from app.modules.identity.infrastructure.repositories import SqlAlchemyUserRepository
from app.modules.notification.domain.email_sender import EmailSender
from app.modules.notification.infrastructure.repositories import (
    SqlAlchemyNotificationRepository,
)
from app.modules.verification.application.reminders import BusinessReminders
from app.modules.verification.infrastructure.reminder_queue import (
    SqlAlchemyBusinessReminderQueue,
)

logger = logging.getLogger(__name__)


async def remind_businesses(
    session: AsyncSession, email_sender: EmailSender, now: datetime, limit: int
) -> None:
    reminders = BusinessReminders(
        SqlAlchemyBusinessReminderQueue(session, excluded_emails=SHARED_ACCOUNT_EMAILS),
        SqlAlchemyUserRepository(session),
        SqlAlchemyNotificationRepository(session),
        email_sender,
    )
    done = await reminders.run(now=now, limit=limit)
    if done:
        logger.info("verificacion.recordatorio_constancia", extra={"comercios": done})


async def run_daily_follow_ups(
    *,
    email_sender: EmailSender | None = None,
    sessions: async_sessionmaker[AsyncSession] | None = None,
    now: datetime | None = None,
) -> datetime | None:
    """El chequeo que registra `app/main.py`: la pasada de mails con este
    recordatorio enganchado al final."""
    return await run_confirmation_follow_ups(
        email_sender=email_sender, sessions=sessions, now=now, then=remind_businesses
    )
