"""`BackgroundEmailSender`: manda el mail después de responder.

Envuelve a otro `EmailSender` y devuelve el control en el acto: el envío real
(la llamada al proveedor, hasta varios segundos) sale en una tarea de fondo,
con las mismas garantías que los push (`push_tasks.py`: la tarea queda
referenciada hasta terminar y el apagado la espera un rato).

Para qué: «Olvidé mi contraseña» y «Reenviar verificación» contestan igual
exista o no la cuenta, pero esperaban el envío dentro del pedido, así que
tardaban distinto en un caso y en el otro y con eso alcanzaba para saber qué
emails tienen cuenta (revisión previa a la beta, 2026-12-16).
"""

import logging

from app.modules.notification.domain.email_sender import (
    EmailPriority,
    EmailSender,
    SendOutcome,
)
from app.modules.notification.infrastructure.push_tasks import spawn_push_task

logger = logging.getLogger(__name__)


class BackgroundEmailSender(EmailSender):
    def __init__(self, inner: EmailSender) -> None:
        self._inner = inner

    async def send(
        self,
        to: str,
        subject: str,
        html: str,
        *,
        priority: EmailPriority = EmailPriority.RESTO,
    ) -> bool:
        spawn_push_task(self._deliver(to, subject, html, priority))
        # Todavía no salió: quien llama no puede darlo por enviado.
        return False

    async def send_with_outcome(
        self,
        to: str,
        subject: str,
        html: str,
        *,
        priority: EmailPriority = EmailPriority.RESTO,
    ) -> SendOutcome:
        spawn_push_task(self._deliver(to, subject, html, priority))
        return SendOutcome.UNAVAILABLE

    async def has_room(self, priority: EmailPriority) -> bool:
        return await self._inner.has_room(priority)

    async def _deliver(
        self, to: str, subject: str, html: str, priority: EmailPriority
    ) -> None:
        try:
            await self._inner.send(to, subject, html, priority=priority)
        except Exception:
            # El contrato del puerto es no lanzar; si un adaptador lo rompe,
            # que quede en el log y no como una tarea que murió en silencio.
            logger.exception("BackgroundEmailSender: el envío en segundo plano falló")
