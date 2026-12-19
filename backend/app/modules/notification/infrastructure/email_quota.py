"""Tope propio de mails por día, debajo del cupo del proveedor (ADR-0030).

El plan gratis de Resend da 100 mails por día. Pasado el cupo rechaza los
envíos y el código, que es best-effort, seguía como si nada: «recuperar
contraseña» contestaba «te mandamos un mail» y no llegaba. Esta cuenta corta
antes y por prioridad (`EmailPriority`): primero deja de salir lo que no frena
a nadie, y siempre queda lugar para lo urgente.

La cuenta vive en la base (`email_daily_usage`, una fila por día UTC, que es
como cuenta Resend) y no en la memoria del proceso: el backend se reinicia
varias veces por día y en cada deploy. Cada reserva es una transacción corta
en una sesión propia, nunca la del pedido.

Un lugar reservado no se devuelve si después el envío falla: no se sabe si el
proveedor lo contó, y contar de más sólo adelanta el corte.
"""

import logging
from dataclasses import dataclass
from datetime import date, datetime, timezone

from sqlalchemy import select, update
from sqlalchemy.exc import IntegrityError
from sqlalchemy.ext.asyncio import AsyncSession, async_sessionmaker

from app.core.config import Settings
from app.modules.notification.domain.email_sender import EmailPriority
from app.modules.notification.infrastructure.models import EmailDailyUsageModel

logger = logging.getLogger(__name__)

# Avisos a la admin: 1 = se empezó a recortar, 2 = cupo agotado.
NOTICE_RECORTE = 1
NOTICE_AGOTADO = 2


@dataclass(frozen=True)
class Reserva:
    """Resultado de pedir lugar para un mail."""

    allowed: bool
    sent: int  # mails contados hoy, con este incluido si entró
    notice: int = 0  # aviso que le toca mandar a quien llamó (0 = ninguno)


def _hoy_utc() -> date:
    return datetime.now(timezone.utc).date()


class EmailDailyQuota:
    def __init__(
        self,
        settings: Settings,
        session_factory: async_sessionmaker[AsyncSession],
    ) -> None:
        self._settings = settings
        self._sessions = session_factory

    def limit_for(self, priority: EmailPriority) -> int:
        limit = int(getattr(self._settings, f"email_daily_limit_{priority.value}"))
        if priority is EmailPriority.RECORDATORIO:
            # Lo último de la fila nunca pasa por encima de «resto», aunque
            # su tope propio esté apagado (0) o mal puesto. Y con «resto»
            # sin tope (plan pago) tampoco lo tiene: los tres topes de
            # siempre en 0 siguen queriendo decir «sin cuenta».
            resto = self.limit_for(EmailPriority.RESTO)
            if resto <= 0 or limit <= 0:
                return resto
            return min(limit, resto)
        return limit

    @property
    def enabled(self) -> bool:
        return any(self.limit_for(p) > 0 for p in EmailPriority)

    async def reserve(self, priority: EmailPriority) -> Reserva:
        """Pide lugar para un mail de esta prioridad. Atómico: el `UPDATE`
        con la condición del tope es el que decide, así dos pedidos a la vez
        no pasan los dos por el último lugar."""
        if not self.enabled:
            return Reserva(allowed=True, sent=0)
        limit = self.limit_for(priority)
        today = _hoy_utc()
        async with self._sessions() as session:
            allowed = await self._take(session, today, limit)
            row = (
                await session.execute(
                    select(EmailDailyUsageModel.sent, EmailDailyUsageModel.notified).where(
                        EmailDailyUsageModel.day == today
                    )
                )
            ).one_or_none()
            sent, notified = (row.sent, row.notified) if row is not None else (0, 0)
            notice = await self._claim_notice(session, today, sent, notified)
            await session.commit()
        return Reserva(allowed=allowed, sent=sent, notice=notice)

    async def has_room(self, priority: EmailPriority) -> bool:
        """Si queda lugar hoy para esta prioridad, sin reservarlo. Es una
        foto: entre mirar y mandar otro pedido puede ocupar el último lugar."""
        limit = self.limit_for(priority)
        if not self.enabled or limit <= 0:
            return True
        async with self._sessions() as session:
            sent = await session.scalar(
                select(EmailDailyUsageModel.sent).where(EmailDailyUsageModel.day == _hoy_utc())
            )
        return (sent or 0) < limit

    async def _take(self, session: AsyncSession, today: date, limit: int) -> bool:
        for _ in range(2):
            stmt = update(EmailDailyUsageModel).where(EmailDailyUsageModel.day == today)
            if limit > 0:
                stmt = stmt.where(EmailDailyUsageModel.sent < limit)
            result = await session.execute(
                stmt.values(sent=EmailDailyUsageModel.sent + 1)
            )
            if result.rowcount == 1:
                return True
            # O no hay fila del día todavía, o el tope ya se alcanzó.
            exists = await session.scalar(
                select(EmailDailyUsageModel.day).where(EmailDailyUsageModel.day == today)
            )
            if exists is not None:
                return False
            try:
                async with session.begin_nested():
                    session.add(EmailDailyUsageModel(day=today, sent=0, notified=0))
                    await session.flush()
            except IntegrityError:
                # La creó otro pedido recién: la segunda vuelta lo resuelve.
                continue
        return False

    async def _claim_notice(
        self, session: AsyncSession, today: date, sent: int, notified: int
    ) -> int:
        """Qué aviso corresponde según lo enviado, y lo marca como dado. Sólo
        un pedido gana cada aviso (el `UPDATE` condicionado)."""
        level = 0
        resto = self.limit_for(EmailPriority.RESTO)
        urgente = self.limit_for(EmailPriority.URGENTE)
        if resto > 0 and sent >= resto:
            level = NOTICE_RECORTE
        if urgente > 0 and sent >= urgente:
            level = NOTICE_AGOTADO
        if level <= notified:
            return 0
        result = await session.execute(
            update(EmailDailyUsageModel)
            .where(EmailDailyUsageModel.day == today)
            .where(EmailDailyUsageModel.notified < level)
            .values(notified=level)
        )
        return level if result.rowcount == 1 else 0

    async def mark_exhausted(self) -> None:
        """El proveedor dijo que su cupo se agotó (contó envíos que esta
        cuenta no vio: otro entorno, el panel). Se deja de intentar por hoy."""
        top = max(self.limit_for(p) for p in EmailPriority)
        if top <= 0:
            return
        today = _hoy_utc()
        async with self._sessions() as session:
            await session.execute(
                update(EmailDailyUsageModel)
                .where(EmailDailyUsageModel.day == today)
                .where(EmailDailyUsageModel.sent < top)
                .values(sent=top)
            )
            await session.commit()
