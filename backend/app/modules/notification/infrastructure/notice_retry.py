"""Tope de reintentos por día para los avisos a la administración.

Un aviso cuyo mail no salió se vuelve a intentar: si no, queda por dado sin
que nadie lo haya visto. Pero cada intento que llega al proveedor ocupa un
lugar del cupo diario de mails aunque falle (`email_quota.py`), y hay fallos
que no se arreglan solos (una dirección de admin mal escrita, el remitente
mal configurado). Sin tope, un aviso que no puede salir se comería el cupo
de las confirmaciones y las bienvenidas.

Los intentos fallidos del día se anotan en `daily_notices` y no en la memoria
del proceso: el backend se reinicia varias veces por día, y cada reinicio
arrancaría la cuenta de nuevo.
"""

from datetime import date

from sqlalchemy import func, select
from sqlalchemy.exc import IntegrityError
from sqlalchemy.ext.asyncio import AsyncSession

from app.modules.notification.infrastructure.models import DailyNoticeModel

# Intentos fallidos por aviso y por día (de Argentina). Con dos admins y los
# tres avisos que usan este tope (cupos, identidades por revisar y
# vencimientos) son 18 lugares del cupo por día. El
# cupo de mails cuenta por día UTC (corta a las 21 de Argentina): si los
# primeros fallos caen de 21 a 24, ese día UTC puede sumar algunos más.
MAX_FAILED_ATTEMPTS_PER_DAY = 3


def _prefix(notice: str) -> str:
    return f"{notice}:fallo:"


async def failed_attempts_today(session: AsyncSession, notice: str, today: date) -> int:
    """Cuántas veces falló hoy el mail de ese aviso."""
    result = await session.execute(
        select(func.count())
        .select_from(DailyNoticeModel)
        .where(
            DailyNoticeModel.name.startswith(_prefix(notice), autoescape=True),
            DailyNoticeModel.day == today,
        )
    )
    return result.scalar_one()


async def record_failed_attempt(session: AsyncSession, notice: str, today: date) -> int:
    """Anota un intento fallido y devuelve cuántos van hoy."""
    attempts = await failed_attempts_today(session, notice, today) + 1
    try:
        session.add(DailyNoticeModel(name=f"{_prefix(notice)}{attempts}", day=today))
        await session.commit()
    except IntegrityError:
        # Otro proceso anotó el mismo intento a la vez: cuenta igual.
        await session.rollback()
    return attempts
