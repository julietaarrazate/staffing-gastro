"""Aviso diario a la admin: cuántas identidades esperan revisión.

La cola de identidad se revisa a mano y de eso depende que una persona pueda
tomar un turno. Sin aviso, la admin se entera sólo si entra al panel (revisión
previa a la beta, 2026-12-16). Una vez por día, a las 9 de Argentina, sale un
mail con el tamaño de la cola, cuántas tienen una postulación esperando,
cuántas pasaron el plazo de revisión (48 horas hábiles,
`domain/review_deadline.py`) y desde cuándo espera la más vieja. Con la cola vacía no sale nada.

Es un chequeo del planificador (`shift/application/scheduler.py`), con su
mismo contrato: devuelve cuándo quiere volver a correr. Lo registra
`app/main.py`.
"""

import logging
from datetime import UTC, date, datetime, time, timedelta

from sqlalchemy import delete
from sqlalchemy.exc import IntegrityError
from sqlalchemy.ext.asyncio import AsyncSession, async_sessionmaker

from app.core.database import AsyncSessionLocal
from app.core.config import settings
from app.core.tz import format_desde_art, now_art
from app.modules.notification.api.dependencies import get_email_sender
from app.modules.notification.domain.email_sender import EmailPriority, EmailSender
from app.modules.notification.infrastructure.models import DailyNoticeModel
from app.modules.notification.infrastructure.notice_retry import (
    MAX_FAILED_ATTEMPTS_PER_DAY,
    record_failed_attempt,
)
from app.modules.notification.infrastructure.quota_watch import resumen_de_cupos_html
from app.modules.verification.domain.repositories import PendingSummary
from app.modules.verification.domain.review_deadline import (
    REVIEW_BUSINESS_HOURS,
    review_overdue_cutoff,
)
from app.modules.verification.infrastructure.repositories import SqlAlchemyClaimRepository

logger = logging.getLogger(__name__)

NOTICE_NAME = "cola_de_identidad"
DIGEST_HOUR_ART = 9

# El día (de Argentina) en que este proceso ya resolvió el aviso: evita ir a la
# base en cada pasada del planificador. La fila de `daily_notices` es la que
# manda entre procesos y reinicios.
_done_day: date | None = None

# Si el mail no le llegó a nadie, cada cuánto se vuelve a probar (hasta
# `MAX_FAILED_ATTEMPTS_PER_DAY` veces por día: ver `notice_retry.py`), y desde
# cuándo: el planificador pasa seguido cuando hay movimiento y cada intento es
# una espera al proveedor de mails.
RETRY_EVERY = timedelta(hours=1)
_retry_at: datetime | None = None


def reset_done_day() -> None:
    """Para las pruebas."""
    global _done_day, _retry_at
    _done_day = None
    _retry_at = None


def _naive_utc(value: datetime) -> datetime:
    return value.astimezone(UTC).replace(tzinfo=None)


def digest_html(summary: PendingSummary) -> str:
    lineas = [f"<p>Hay <strong>{summary.total}</strong> identidades esperando revisión.</p>"]
    if summary.waiting_application:
        lineas.append(
            f"<p><strong>{summary.waiting_application}</strong> ya se postularon a un "
            "turno y no pueden ser elegidas hasta que se revise su identidad. "
            "Aparecen primero en la cola.</p>"
        )
    if summary.overdue:
        cuantas = (
            "<strong>1</strong> ya pasó"
            if summary.overdue == 1
            else f"<strong>{summary.overdue}</strong> ya pasaron"
        )
        lineas.append(
            f"<p>{cuantas} las {REVIEW_BUSINESS_HOURS} horas hábiles de revisión que "
            "se le dicen a la persona al enviar. En la cola figuran como «Vencida».</p>"
        )
    if summary.oldest_submitted_at is not None:
        lineas.append(
            f"<p>La más vieja espera {format_desde_art(summary.oldest_submitted_at)}.</p>"
        )
    lineas.append(
        f'<p><a href="{settings.frontend_url}/admin/verificacion">Abrir la cola de identidad</a></p>'
    )
    # El último uso leído de los cupos de los servicios externos (ADR-0030).
    lineas.append(resumen_de_cupos_html())
    return "".join(lineas)


async def run_identity_queue_digest(
    *,
    email_sender: EmailSender | None = None,
    sessions: async_sessionmaker[AsyncSession] | None = None,
    now: datetime | None = None,
) -> datetime | None:
    """Una pasada. Devuelve la próxima vez que hay que mirar (naive UTC): hoy
    a las 9 si todavía no es la hora, mañana a las 9, o dentro de una hora si
    el mail de hoy no salió."""
    global _done_day, _retry_at
    ahora = now or now_art()
    hoy = ahora.date()
    a_las_9 = datetime.combine(hoy, time(DIGEST_HOUR_ART), tzinfo=ahora.tzinfo)
    manana = _naive_utc(a_las_9 + timedelta(days=1))
    if ahora < a_las_9:
        return _naive_utc(a_las_9)
    if _done_day == hoy:
        return manana
    if _retry_at is not None:
        if ahora < _retry_at:
            return _naive_utc(_retry_at)
        _retry_at = None
    admins = settings.admin_emails_list
    if not admins:
        _done_day = hoy
        return manana

    async with (sessions or AsyncSessionLocal)() as session:
        # El resumen va ANTES de marcar el día: si la consulta falla, el
        # planificador reintenta en un rato y el aviso de hoy no se pierde.
        summary = await SqlAlchemyClaimRepository(session).pending_summary(
            overdue_before=review_overdue_cutoff(ahora).astimezone(UTC)
        )
        try:
            session.add(DailyNoticeModel(name=NOTICE_NAME, day=hoy))
            await session.commit()
        except IntegrityError:
            # Ya lo resolvió otro proceso (o este mismo antes de reiniciarse).
            await session.rollback()
            _done_day = hoy
            return manana
    _done_day = hoy
    if summary.total == 0:
        return manana

    sender = email_sender or get_email_sender()
    subject = (
        "Oído: 1 identidad espera revisión"
        if summary.total == 1
        else f"Oído: {summary.total} identidades esperan revisión"
    )
    html = digest_html(summary)
    # `send` nunca lanza (contrato del puerto): devuelve si el mail salió.
    salio = [
        await sender.send(admin, subject, html, priority=EmailPriority.IMPORTANTE)
        for admin in admins
    ]
    # Sin proveedor configurado el mail no va a salir nunca: el día queda
    # marcado y no se prueba cada hora.
    hay_proveedor = email_sender is not None or bool(settings.resend_api_key)
    if not any(salio) and hay_proveedor:
        # No le llegó a nadie (proveedor caído o cupo de mails gastado): se
        # saca la marca del día y se reintenta en un rato. Si no, las
        # identidades en espera no se avisaban hasta mañana.
        async with (sessions or AsyncSessionLocal)() as session:
            fallos = await record_failed_attempt(session, NOTICE_NAME, hoy)
            if fallos >= MAX_FAILED_ATTEMPTS_PER_DAY:
                # Hoy ya falló el tope de veces: la marca del día queda puesta
                # (vale también tras un reinicio) y sale mañana, sin gastar
                # más lugares del cupo de mails.
                logger.warning(
                    "identidad.cola.aviso_no_salio",
                    extra={"total": summary.total, "fallos_de_hoy": fallos},
                )
                return manana
            await session.execute(
                delete(DailyNoticeModel).where(
                    DailyNoticeModel.name == NOTICE_NAME, DailyNoticeModel.day == hoy
                )
            )
            await session.commit()
        _done_day = None
        _retry_at = ahora + RETRY_EVERY
        logger.warning(
            "identidad.cola.aviso_no_salio",
            extra={"total": summary.total, "fallos_de_hoy": fallos},
        )
        return _naive_utc(_retry_at)
    logger.info(
        "identidad.cola.aviso_diario",
        extra={
            "total": summary.total,
            "con_postulacion": summary.waiting_application,
            "vencidas": summary.overdue,
        },
    )
    return manana
