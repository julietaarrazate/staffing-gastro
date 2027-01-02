"""Pasada diaria del seguimiento de la confirmación del email.

Una vez por día, a las 9 de Argentina (la misma hora que el aviso de la cola
de identidad, `verification/infrastructure/queue_digest.py`):

- le manda la confirmación a quien nunca le salió (alta con el cupo de mails
  agotado, envío fallido, cuentas anteriores a la marca);
- manda el recordatorio de los 3 días y el de los 7 a quien sigue sin
  confirmar, uno solo de cada uno y con la prioridad más baja del tope de
  mails (`EmailPriority.RECORDATORIO`).

Con un máximo de envíos por pasada (`email_confirmation_followups_per_run`):
lo que no entra hoy sale mañana. Nada de esto borra ni desactiva cuentas.

Es un chequeo del planificador (`shift/application/scheduler.py`), con su
mismo contrato: devuelve cuándo quiere volver a correr. Lo registra
`app/main.py`. La lógica vive en `application/email_confirmation.py`.
"""

import logging
from collections.abc import Awaitable, Callable
from datetime import UTC, date, datetime, time, timedelta

from sqlalchemy.exc import IntegrityError
from sqlalchemy.ext.asyncio import AsyncSession, async_sessionmaker

from app.core.config import settings
from app.core.database import AsyncSessionLocal
from app.core.tz import now_art
from app.modules.identity.application.email_confirmation import (
    ConfirmationMailer,
    FollowUpResult,
)
from app.modules.identity.infrastructure.repositories import (
    SqlAlchemyEmailVerificationTokenRepository,
    SqlAlchemyUserRepository,
)
from app.modules.notification.api.dependencies import get_email_sender
from app.modules.notification.domain.email_sender import EmailSender
from app.modules.notification.infrastructure.models import DailyNoticeModel

logger = logging.getLogger(__name__)

# Lo que otro módulo suma al final de la pasada: recibe la sesión, el
# proveedor de mails, la hora (UTC) y cuántos envíos quedan libres.
AfterFollowUps = Callable[[AsyncSession, EmailSender, datetime, int], Awaitable[None]]

NOTICE_NAME = "seguimiento_confirmacion_email"
RUN_HOUR_ART = 9

# El día (de Argentina) en que este proceso ya hizo la pasada: evita ir a la
# base en cada vuelta del planificador. La fila de `daily_notices` es la que
# manda entre procesos y reinicios.
_done_day: date | None = None


def reset_done_day() -> None:
    """Para las pruebas."""
    global _done_day
    _done_day = None


def _naive_utc(value: datetime) -> datetime:
    return value.astimezone(UTC).replace(tzinfo=None)


async def run_confirmation_follow_ups(
    *,
    email_sender: EmailSender | None = None,
    sessions: async_sessionmaker[AsyncSession] | None = None,
    now: datetime | None = None,
    then: AfterFollowUps | None = None,
) -> datetime | None:
    """Una pasada. Devuelve la próxima vez que hay que mirar (naive UTC): hoy
    a las 9 si todavía no es la hora, o mañana a las 9."""
    global _done_day
    ahora = now or now_art()
    hoy = ahora.date()
    a_las_9 = datetime.combine(hoy, time(RUN_HOUR_ART), tzinfo=ahora.tzinfo)
    manana = _naive_utc(a_las_9 + timedelta(days=1))
    if ahora < a_las_9:
        return _naive_utc(a_las_9)
    if _done_day == hoy:
        return manana
    sin_proveedor = email_sender is None and not settings.resend_api_key
    if sin_proveedor and then is None:
        # Sin proveedor de mails no hay nada que mandar: no se generan
        # enlaces que nadie va a recibir.
        _done_day = hoy
        return manana

    async with (sessions or AsyncSessionLocal)() as session:
        try:
            session.add(DailyNoticeModel(name=NOTICE_NAME, day=hoy))
            await session.commit()
        except IntegrityError:
            # Ya la hizo otro proceso (o este mismo antes de reiniciarse).
            await session.rollback()
            _done_day = hoy
            return manana
        _done_day = hoy
        sender = email_sender or get_email_sender()
        limit = settings.email_confirmation_followups_per_run
        result = FollowUpResult()
        # Sin proveedor no se generan enlaces de confirmación, pero lo que va
        # después deja sus avisos en la app igual.
        if not sin_proveedor:
            mailer = ConfirmationMailer(
                SqlAlchemyUserRepository(session),
                SqlAlchemyEmailVerificationTokenRepository(session),
                sender,
            )
            result = await mailer.run_follow_ups(now=ahora.astimezone(UTC), limit=limit)
        if then is not None:
            await then(session, sender, ahora.astimezone(UTC), limit - result.attempts)
    if result.total:
        logger.info(
            "identidad.confirmacion.seguimiento",
            extra={
                "confirmaciones": result.confirmations,
                "recordatorio_3_dias": result.first_reminders,
                "recordatorio_7_dias": result.second_reminders,
            },
        )
    return manana
