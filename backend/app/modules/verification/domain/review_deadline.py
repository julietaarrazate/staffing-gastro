"""Plazo de revisión de una verificación: 48 horas hábiles (2026-12-19).

Es lo que se le dice a la persona al enviar su documento y selfie (y al
comercio al enviar su constancia): la revisión tarda hasta 48 horas hábiles.
Nada más: no hay aprobación automática ni compensación si se pasa. Del lado
de la admin, la cola marca como vencida la que ya pasó ese plazo.

Horas hábiles = las de lunes a viernes, hora de Argentina; sábado y domingo
no cuentan. Simplificación conocida: los feriados cuentan como día hábil.

Esta es la única definición del plazo: la API lo manda (`review_business_hours`
en el estado de identidad) y la pantalla arma su texto con ese número.
"""

from datetime import datetime, time, timedelta

from app.core.tz import ARG_TZ, to_art

REVIEW_BUSINESS_HOURS = 48

_UN_DIA = timedelta(days=1)
_SABADO = 5  # `weekday()`: lunes = 0


def _medianoche(momento: datetime) -> datetime:
    return datetime.combine(momento.date(), time.min, tzinfo=ARG_TZ)


def review_due_at(submitted_at: datetime, hours: int = REVIEW_BUSINESS_HOURS) -> datetime:
    """Cuándo vence el plazo de revisión de algo enviado en `submitted_at`
    (hora de Argentina). Un envío de viernes a las 15 vence el martes a las
    15; uno de sábado o domingo empieza a contar el lunes a las 0."""
    current = to_art(submitted_at)
    remaining = timedelta(hours=hours)
    while True:
        next_midnight = _medianoche(current) + _UN_DIA
        if current.weekday() >= _SABADO:
            current = next_midnight
            continue
        available = next_midnight - current
        if remaining <= available:
            return current + remaining
        remaining -= available
        current = next_midnight


def review_overdue_cutoff(now: datetime, hours: int = REVIEW_BUSINESS_HOURS) -> datetime:
    """El instante `hours` horas hábiles antes de `now`: todo lo enviado hasta
    ahí ya está vencido. Es la inversa de `review_due_at`, para poder contar
    las vencidas con una sola comparación en la base."""
    current = to_art(now)
    remaining = timedelta(hours=hours)
    while True:
        day_start = _medianoche(current)
        if current == day_start:
            # Justo a las 0: el tramo anterior es el día de ayer entero.
            day_start -= _UN_DIA
        if day_start.weekday() >= _SABADO:
            current = day_start
            continue
        available = current - day_start
        if remaining <= available:
            return current - remaining
        remaining -= available
        current = day_start


def is_review_overdue(submitted_at: datetime | None, now: datetime) -> bool:
    """¿Ya pasó el plazo de revisión? Sin fecha de envío no hay plazo."""
    if submitted_at is None:
        return False
    return to_art(submitted_at) <= review_overdue_cutoff(now)
