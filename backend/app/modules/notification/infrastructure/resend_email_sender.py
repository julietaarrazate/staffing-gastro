"""`ResendEmailSender`: adaptador real contra la API HTTPS de Resend.

Llamada HTTP directa (`POST /emails`) con `httpx` — sin SDK de Resend, para no
sumar una dependencia nueva sólo por un único endpoint simple. Activo sólo si
`settings.resend_api_key` está configurado (ver `NullEmailSender` y
`app/modules/notification/api/dependencies.py::get_email_sender`).

Cero import de la capa de aplicación de otro módulo — sólo `app.core.config`
(mismo criterio que `MercadoPagoCheckoutAdapter`).

Antes de cada envío pide lugar en la cuenta diaria propia (`email_quota.py`,
ADR-0030): sin lugar para su prioridad, el mail no se manda.
"""

import logging
from datetime import datetime, timezone

import httpx

from app.core.config import Settings
from app.core.database import AsyncSessionLocal
from app.core.log_privacy import mask_email
from app.modules.identity.domain.value_objects import is_deleted_account_email
from app.modules.notification.domain.email_sender import (
    EmailPriority,
    EmailSender,
    SendOutcome,
)
from app.modules.notification.infrastructure.email_quota import (
    NOTICE_AGOTADO,
    NOTICE_RECORTE,
    EmailDailyQuota,
    Reserva,
)

logger = logging.getLogger(__name__)

_RESEND_API_URL = "https://api.resend.com/emails"
# Nombres de error con los que Resend rechaza por cupo (HTTP 429). El 429 por
# ritmo (`rate_limit_exceeded`) no es cupo: ese mail sólo se perdió.
_QUOTA_ERRORS = frozenset({"daily_quota_exceeded", "monthly_quota_exceeded"})

# Un aviso en el registro por día y por prioridad cortada, no uno por mail:
# con el cupo agotado serían cientos de líneas (y de eventos en el monitoreo).
_logged_cuts: set[tuple[str, str]] = set()


def reset_logged_cuts() -> None:
    """Uso en tests."""
    _logged_cuts.clear()


def limpiar_asunto(subject: str) -> str:
    """Un asunto es una sola línea: los datos de una persona (nombre del
    comercio, del puesto) pueden traer saltos de línea o caracteres de
    control. Se reemplazan por un espacio y se colapsan los espacios. Es el
    único punto donde se limpia: los textos de los asuntos no cambian."""
    sin_control = "".join(" " if (c.isspace() or not c.isprintable()) else c for c in subject)
    return " ".join(sin_control.split())


class ResendEmailSender(EmailSender):
    """Adaptador real: envía el email vía la API de Resend."""

    def __init__(self, settings: Settings, quota: EmailDailyQuota | None = None) -> None:
        self._settings = settings
        self._quota = quota or EmailDailyQuota(settings, AsyncSessionLocal)

    async def send(
        self,
        to: str,
        subject: str,
        html: str,
        *,
        priority: EmailPriority = EmailPriority.RESTO,
    ) -> bool:
        outcome = await self.send_with_outcome(to, subject, html, priority=priority)
        return outcome is SendOutcome.SENT

    async def send_with_outcome(
        self,
        to: str,
        subject: str,
        html: str,
        *,
        priority: EmailPriority = EmailPriority.RESTO,
    ) -> SendOutcome:
        # Una cuenta eliminada queda con una dirección que no existe
        # (`identity/domain/value_objects.py`): si algún aviso viejo todavía
        # la busca, no se gasta cupo ni se suma un rebote.
        if is_deleted_account_email(to):
            return SendOutcome.UNAVAILABLE
        # Degradación elegante: un fallo del proveedor (red, credenciales,
        # rate limit) o de la cuenta diaria se loguea y no se propaga — el
        # envío de email jamás debe romper el flujo de negocio que lo dispara.
        reserva = await self._reserve(priority)
        outcome = SendOutcome.UNAVAILABLE
        if reserva is None or reserva.allowed:
            try:
                delivered = await self._post(to, subject, html)
                outcome = SendOutcome.SENT if delivered else SendOutcome.UNAVAILABLE
            except Exception as exc:
                outcome = _outcome_of_failure(exc)
                logger.exception(
                    "ResendEmailSender: no se pudo enviar el email (to=%s, subject=%r)",
                    mask_email(to),
                    subject,
                )
        # El aviso a la admin va después del mail de la persona: si el
        # proveedor está lento o limita el ritmo, el que espera es el aviso.
        if reserva is not None and reserva.notice:
            try:
                await self._notify_admins(reserva.notice, reserva.sent)
            except Exception:
                logger.exception("ResendEmailSender: no se pudo avisar a la admin del cupo")
        return outcome

    async def has_room(self, priority: EmailPriority) -> bool:
        try:
            return await self._quota.has_room(priority)
        except Exception:
            # Sin cuenta no se sabe: mismo criterio que `_reserve`.
            logger.exception("ResendEmailSender: falló la cuenta diaria de mails")
            return True

    async def _reserve(self, priority: EmailPriority) -> Reserva | None:
        """Pide lugar en la cuenta del día. `None` si la cuenta falló: sin
        cuenta no se corta el mail (el proveedor gratis rechaza al pasarse, no
        cobra; peor sería dejar a alguien sin recuperar su contraseña)."""
        try:
            reserva = await self._quota.reserve(priority)
        except Exception:
            logger.exception("ResendEmailSender: falló la cuenta diaria de mails; se envía igual")
            return None
        if not reserva.allowed:
            key = (datetime.now(timezone.utc).date().isoformat(), priority.value)
            if key not in _logged_cuts:
                _logged_cuts.add(key)
                logger.warning(
                    "Mails: tope diario alcanzado para la prioridad '%s' (%s enviados hoy); "
                    "no salen más de ese nivel hasta mañana (UTC)",
                    priority.value,
                    reserva.sent,
                )
        return reserva

    async def _post(self, to: str, subject: str, html: str) -> bool:
        """`True` si el proveedor aceptó el mail; `False` si lo rechazó por
        cupo. Cualquier otro rechazo lanza."""
        async with httpx.AsyncClient(timeout=10.0) as client:
            response = await client.post(
                _RESEND_API_URL,
                json={
                    "from": self._settings.email_from,
                    "to": [to],
                    "subject": limpiar_asunto(subject),
                    "html": html,
                },
                headers={
                    "Authorization": f"Bearer {self._settings.resend_api_key}",
                    "Content-Type": "application/json",
                },
            )
        if response.status_code == 429 and _quota_error(response):
            # El proveedor contó más envíos que esta cuenta. No es un error
            # del código: una línea de aviso y se deja de intentar por hoy.
            logger.warning(
                "Mails: Resend rechazó por cupo agotado (to=%s); se corta el envío por hoy",
                mask_email(to),
            )
            await self._quota.mark_exhausted()
            return False
        response.raise_for_status()
        return True

    async def _notify_admins(self, notice: int, sent: int) -> None:
        """Le avisa a la admin que el cupo del día se está por acabar o se
        acabó. Sale por fuera de la cuenta (por eso el tope de lo urgente deja
        margen debajo del cupo del proveedor). Nunca frena el mail que lo
        disparó."""
        admins = self._settings.admin_emails_list
        if notice == NOTICE_AGOTADO:
            subject = "Oído: se agotó el cupo de mails de hoy"
            texto = (
                f"Hoy ya salieron {sent} mails y se llegó al tope propio. Hasta mañana "
                "(21:00 de Argentina) no sale ningún mail más, tampoco el de recuperar "
                "la contraseña."
            )
        elif notice == NOTICE_RECORTE:
            subject = "Oído: se están recortando los mails de hoy"
            texto = (
                f"Hoy ya salieron {sent} mails. Para cuidar el cupo gratis dejaron de "
                "salir la bienvenida y los recordatorios; siguen saliendo confirmar el "
                "email, las decisiones de identidad, el turno aceptado y recuperar la "
                "contraseña."
            )
        else:
            return
        logger.warning("Mails: %s (%s enviados hoy)", subject, sent)
        html = (
            f"<p>{texto}</p><p>Los topes se cambian con las variables "
            "<code>EMAIL_DAILY_LIMIT_*</code> del backend. Si esto pasa seguido, "
            "es momento de mirar el plan de Resend.</p>"
        )
        for admin in admins:
            try:
                await self._post(admin, subject, html)
            except Exception:
                logger.exception("ResendEmailSender: no se pudo avisar a la admin del cupo")


# 4xx con los que Resend dice «este mail, tal como es, no sirve» (dirección o
# contenido inválidos). Cualquier otro fallo (401/403 de credenciales, 429,
# 5xx, red, timeout) no habla de la dirección.
_ADDRESS_REJECTION_STATUSES = frozenset({400, 422})


def _outcome_of_failure(exc: Exception) -> SendOutcome:
    if (
        isinstance(exc, httpx.HTTPStatusError)
        and exc.response.status_code in _ADDRESS_REJECTION_STATUSES
    ):
        return SendOutcome.REJECTED
    return SendOutcome.UNAVAILABLE


def _quota_error(response: httpx.Response) -> bool:
    try:
        return response.json().get("name") in _QUOTA_ERRORS
    except Exception:
        return False
