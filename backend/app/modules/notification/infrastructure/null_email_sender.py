"""`NullEmailSender`: adaptador por defecto sin credenciales de Resend.

Se inyecta cuando `settings.resend_api_key` está vacío (dev/CI/beta sin
cuenta de Resend configurada todavía). Sólo loguea el intento — nunca falla,
así el feature de email puede mergearse y desplegarse antes de tener
credenciales reales (mismo patrón que `sentry_dsn`/`mercadopago_access_token`).
"""

import logging

from app.core.log_privacy import mask_email
from app.modules.notification.domain.email_sender import EmailPriority, EmailSender

logger = logging.getLogger(__name__)


class NullEmailSender(EmailSender):
    """No-op: registra el envío que hubiera ocurrido y listo."""

    async def send(
        self,
        to: str,
        subject: str,
        html: str,
        *,
        priority: EmailPriority = EmailPriority.RESTO,
    ) -> bool:
        logger.info(
            "NullEmailSender: RESEND_API_KEY no configurada, no se envía email "
            "(to=%s, subject=%r)",
            mask_email(to),
            subject,
        )
        return False
