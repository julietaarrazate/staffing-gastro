"""Plazo para calificar un turno y cuándo se publica una reseña (2026-12-29).

Hasta esta fecha una reseña se le mostraba a quien la recibía en el momento:
la otra parte la leía y recién ahí escribía la suya, cuando quisiera, incluso
meses después (auditoría antes de la beta, S5). Desde ahora:

- Un turno se califica hasta `REVIEW_WINDOW` después de su horario de fin.
- La reseña se le muestra a quien la recibe, y cuenta en su promedio, cuando
  las dos partes calificaron o cuando cierra ese plazo, lo que pase primero.

Es la regla de las apps de dos lados (hospedaje, viajes): nadie califica
mirando lo que le pusieron.
"""

from datetime import UTC, datetime, timedelta

REVIEW_WINDOW = timedelta(days=14)


def cierre_del_plazo(shift_end_at: datetime) -> datetime:
    """Hasta cuándo se puede calificar un turno que terminó en ese horario.
    Un horario sin zona se toma como UTC (así vuelven de SQLite)."""
    fin = shift_end_at if shift_end_at.tzinfo else shift_end_at.replace(tzinfo=UTC)
    return fin.astimezone(UTC) + REVIEW_WINDOW
