"""Los mails para confirmar el email de una cuenta: el del alta, el reenvío
y el seguimiento (reintento de la confirmación que no pudo salir y los dos
recordatorios).

Regla que sostiene este archivo (2026-12-19): una cuenta sin confirmar no
puede publicar ni postularse, pero sólo si el mail de confirmación le salió
alguna vez (`User.email_confirmation_required`). Por eso acá se anota cuándo
el proveedor lo aceptó (`users.confirmation_sent_at`): si no salió por falta
de cupo o porque el envío falló, la cuenta sigue operando y la pasada diaria
se lo vuelve a mandar.

Nada de esto borra ni desactiva cuentas.
"""

import hashlib
import logging
import secrets
from dataclasses import dataclass, field
from datetime import datetime, timedelta, timezone

from app.core.config import settings
from app.modules.identity.domain.entities import EmailVerificationToken, User
from app.modules.identity.domain.repositories import (
    EmailVerificationTokenRepository,
    UserRepository,
)
from app.modules.identity.domain.value_objects import UserRole
from app.modules.notification.domain.email_sender import (
    EmailPriority,
    EmailSender,
    SendOutcome,
)
from app.modules.notification.domain.email_templates import (
    render_confirm_email_html,
    render_confirm_reminder_email_html,
)

logger = logging.getLogger(__name__)

# Vigencia del enlace de confirmación.
EMAIL_VERIFICATION_TOKEN_TTL = timedelta(hours=48)

# Cuánto después de que salió la confirmación va cada recordatorio. En el
# caso normal la confirmación sale en el alta, así que son «a los 3 y a los 7
# días del alta»; si salió más tarde (cupo agotado, cuenta anterior a la
# marca) se cuenta desde que salió, para no recordar algo que recién llega.
FIRST_REMINDER_AFTER = timedelta(days=3)
SECOND_REMINDER_AFTER = timedelta(days=7)

# Cuántas veces la pasada diaria le intenta mandar la confirmación a una
# dirección que el proveedor no acepta (habiendo cupo). Después no insiste:
# cada intento gasta un lugar del cupo del día. La cuenta sigue operando (no
# tiene marca de enviado) y la persona puede pedir «Reenviar mail» a mano.
MAX_CONFIRMATION_FAILED_ATTEMPTS = 3
# Rechazos del proveedor en una pasada sin ningún envío que hacen sospechar de la
# configuración (remitente, cuerpo) y no de las direcciones: queda un error en el registro.
SUSPICIOUS_REJECTIONS = 3

_REMINDER_SUBJECTS = {
    1: "Te falta confirmar tu email en Oído",
    2: "Último recordatorio: confirmá tu email en Oído",
}


def hash_token(raw_token: str) -> str:
    """sha256 de un token de un solo uso: nunca se guarda ni se busca por el
    valor en claro (sólo viaja en el enlace del mail)."""
    return hashlib.sha256(raw_token.encode("utf-8")).hexdigest()


@dataclass(frozen=True)
class FollowUpResult:
    """Qué salió en una pasada del seguimiento."""

    confirmations: int = 0  # confirmaciones iniciales que no habían salido
    first_reminders: int = 0  # recordatorio de los 3 días
    second_reminders: int = 0  # recordatorio de los 7 días
    # Cuánto del máximo de la pasada se usó (envíos que llegaron al proveedor,
    # salieran o no): lo que sobra queda para lo que corre después.
    attempts: int = field(default=0, compare=False)

    @property
    def total(self) -> int:
        return self.confirmations + self.first_reminders + self.second_reminders


class ConfirmationMailer:
    def __init__(
        self,
        users: UserRepository,
        tokens: EmailVerificationTokenRepository,
        email_sender: EmailSender,
    ) -> None:
        self._users = users
        self._tokens = tokens
        self._email_sender = email_sender

    async def _new_link(self, user: User, now: datetime) -> str:
        raw_token = secrets.token_urlsafe(32)
        await self._tokens.add(
            EmailVerificationToken(
                user_id=user.id,
                token_hash=hash_token(raw_token),
                expires_at=now + EMAIL_VERIFICATION_TOKEN_TTL,
                # El enlace vale para la dirección a la que sale: si la
                # persona la corrige después, deja de confirmar la cuenta.
                email_version=user.email_version,
            )
        )
        return f"{settings.frontend_url}/verificar-email?token={raw_token}"

    async def _send(
        self, user: User, subject: str, html: str, priority: EmailPriority
    ) -> SendOutcome:
        """Best-effort: un fallo del envío nunca rompe el flujo que lo pidió.
        Una excepción del adaptador es `UNAVAILABLE`: no habla de la dirección."""
        try:
            return await self._email_sender.send_with_outcome(
                to=user.email, subject=subject, html=html, priority=priority
            )
        except Exception:
            logger.exception("No se pudo enviar el email de verificación a %s", user.id)
            return SendOutcome.UNAVAILABLE

    async def send_confirmation(self, user: User) -> bool:
        """Genera un enlace nuevo y manda el mail de confirmación (alta,
        reenvío o reintento). Si el proveedor lo aceptó, deja anotado cuándo
        (sólo la primera vez) y devuelve `True`."""
        return await self._attempt_confirmation(user) is SendOutcome.SENT

    async def _attempt_confirmation(self, user: User) -> SendOutcome:
        now = datetime.now(timezone.utc)
        link = await self._new_link(user, now)
        outcome = await self._send(
            user,
            "Confirmá tu email en Oído",
            render_confirm_email_html(user.full_name, link),
            EmailPriority.IMPORTANTE,
        )
        if outcome is SendOutcome.SENT:
            await self._users.mark_confirmation_sent(user, now)
        return outcome

    async def send_reminder(self, user: User, number: int) -> bool:
        """Recordatorio `number` (1 o 2) con un enlace nuevo. Devuelve si
        salió; el detalle está en `send_reminder_with_outcome`."""
        return await self.send_reminder_with_outcome(user, number) is SendOutcome.SENT

    async def send_reminder_with_outcome(self, user: User, number: int) -> SendOutcome:
        """Recordatorio `number` (1 o 2) con un enlace nuevo. Va con la
        prioridad más baja: si el cupo del día está justo o el proveedor no
        responde, no sale, no queda anotado y se intenta en la próxima pasada.
        Si el proveedor rechazó la dirección, queda anotado como hecho: a esa
        dirección no le va a llegar, y sin la marca quedaría primera en la
        fila cortándole el recordatorio a todos los demás."""
        now = datetime.now(timezone.utc)
        link = await self._new_link(user, now)
        action = "publicar turnos" if user.role == UserRole.EMPLOYER else "postularte a turnos"
        outcome = await self._send(
            user,
            _REMINDER_SUBJECTS[number],
            render_confirm_reminder_email_html(user.full_name, link, action),
            EmailPriority.RECORDATORIO,
        )
        if outcome is not SendOutcome.UNAVAILABLE:
            await self._users.mark_confirmation_reminder(user, number)
        return outcome

    async def run_follow_ups(self, *, now: datetime, limit: int) -> FollowUpResult:
        """Una pasada del seguimiento, con `limit` intentos de envío como
        mucho (para no gastar el cupo del día de un saque).

        1. Confirmaciones que nunca salieron (alta sin cupo, envío fallido,
           cuentas anteriores a la marca): hasta tres cuartos de `limit`.
           Primero las que nunca se intentaron y después las de intento más
           viejo. Si una no sale porque no hay cupo o porque el proveedor no
           respondió (excepción, timeout, 5xx, 429), se cortan las
           confirmaciones del día (mañana se sigue, sin contarle un fallo a
           nadie); si el proveedor respondió y rechazó esa dirección
           (`SendOutcome.REJECTED`), se le anota el fallo, pasa al final de
           la fila y al tercero (`MAX_CONFIRMATION_FAILED_ATTEMPTS`) no se
           insiste más.
        2. Recordatorios con lo que queda, descontando todas las
           confirmaciones que llegaron al proveedor, hayan salido o no: así
           `limit` es el tope de intentos de la pasada (confirmaciones más
           recordatorios). Un corte por cupo o por proveedor caído no
           descuenta nada, porque no hubo intento. Primero el de los 7 días, después
           el de los 3. A quien se le pasó el de los 3 (el cupo no dio) le
           llega sólo el de los 7: nunca dos recordatorios seguidos.

        Un recordatorio que no sale por cupo o por proveedor caído corta los
        recordatorios de la pasada: sin lugar para uno no hay lugar para los
        demás. Uno que el proveedor rechazó por la dirección no corta nada:
        se sigue con el siguiente.

        Si la pasada tuvo varios rechazos y ningún envío, queda un error en
        el registro: lo más probable es un problema de configuración (el
        remitente, el cuerpo) y no de las direcciones."""
        if limit <= 0:
            return FollowUpResult()
        confirmations = 0
        rejected = 0
        attempts = 0  # confirmaciones que llegaron al proveedor (salieron o las rechazó)
        retry_room = max(1, limit - limit // 4)
        pending = await self._users.list_unconfirmed_never_mailed(
            limit=retry_room, max_failed_attempts=MAX_CONFIRMATION_FAILED_ATTEMPTS
        )
        for user in pending:
            outcome = await self._attempt_confirmation(user)
            if outcome is SendOutcome.SENT:
                confirmations += 1
                attempts += 1
                continue
            if outcome is SendOutcome.UNAVAILABLE:
                # Sin cupo, o el proveedor no respondió (timeout, 5xx, red):
                # no es culpa de la dirección, no se anota como fallo, y se
                # cortan las confirmaciones del día para no esperar al
                # proveedor una vez por cuenta. Mañana se sigue.
                break
            attempts += 1
            rejected += 1
            await self._users.mark_confirmation_attempt_failed(user, now)
        room = limit - attempts

        sent_by_number = {2: 0, 1: 0}
        windows = (
            (2, now - SECOND_REMINDER_AFTER, None),
            (1, now - FIRST_REMINDER_AFTER, now - SECOND_REMINDER_AFTER),
        )
        cut = False
        for number, sent_before, sent_since in windows:
            if room <= 0 or cut:
                break
            due = await self._users.list_unconfirmed_due_reminder(
                number=number, sent_before=sent_before, sent_since=sent_since, limit=room
            )
            for user in due:
                room -= 1
                outcome = await self.send_reminder_with_outcome(user, number)
                if outcome is SendOutcome.UNAVAILABLE:
                    room += 1  # no hubo intento
                    cut = True
                    break
                if outcome is SendOutcome.REJECTED:
                    rejected += 1
                    continue
                sent_by_number[number] += 1
        sent_total = confirmations + sent_by_number[1] + sent_by_number[2]
        if rejected >= SUSPICIOUS_REJECTIONS and sent_total == 0:
            logger.error(
                "Seguimiento de confirmación: %s rechazos del proveedor y ningún envío; "
                "revisar el remitente y la configuración de mails",
                rejected,
            )
        return FollowUpResult(
            confirmations=confirmations,
            first_reminders=sent_by_number[1],
            second_reminders=sent_by_number[2],
            attempts=limit - room,
        )
