"""`FakeEmailSender`: doble de `EmailSender` para tests.

No llama a ningún proveedor; registra los envíos (`sent`) para asserts, y
opcionalmente puede simular que el proveedor "explota" (`raise_on_send`) para
probar que los call sites nunca dejan que un fallo de envío rompa el flujo de
negocio que lo dispara (mismo rol que `FakeBillingGateway` para `subscription`).
"""

from dataclasses import dataclass, field

from app.modules.notification.domain.email_sender import (
    EmailPriority,
    EmailSender,
    SendOutcome,
)


@dataclass
class SentEmail:
    to: str
    subject: str
    html: str
    priority: EmailPriority = EmailPriority.RESTO


@dataclass
class FakeEmailSender(EmailSender):
    raise_on_send: bool = False
    # Prioridades que el «cupo» no deja salir: `send` devuelve `False` y el
    # mail no queda en `sent` (lo que hace el adaptador real sin lugar).
    blocked: set[EmailPriority] = field(default_factory=set)
    # Direcciones que el «proveedor» rechaza siempre aunque haya cupo
    # (`send` devuelve `False`); cada intento queda en `rejected_attempts`.
    rejected: set[str] = field(default_factory=set)
    rejected_attempts: list[str] = field(default_factory=list)
    # Proveedor caído (timeout, 5xx): no salió y no es culpa de la dirección.
    provider_down: bool = False
    down_attempts: list[str] = field(default_factory=list)
    sent: list[SentEmail] = field(default_factory=list)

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
        if self.raise_on_send:
            raise RuntimeError("FakeEmailSender: fallo simulado del proveedor")
        if priority in self.blocked:
            return SendOutcome.UNAVAILABLE
        if self.provider_down:
            self.down_attempts.append(to)
            return SendOutcome.UNAVAILABLE
        if to in self.rejected:
            self.rejected_attempts.append(to)
            return SendOutcome.REJECTED
        self.sent.append(SentEmail(to=to, subject=subject, html=html, priority=priority))
        return SendOutcome.SENT

    async def has_room(self, priority: EmailPriority) -> bool:
        return priority not in self.blocked
