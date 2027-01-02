"""Recordatorios de verificación (ADR-0065).

Al comercio sin constancia, dos automáticos; a quien trabaja sin identidad
verificada, uno a mano desde su ficha de administración.
"""

from dataclasses import dataclass
from datetime import UTC, datetime, timedelta
from uuid import UUID

from app.core.tz import to_art

# Comercio: el primero desde los 3 días de creado su perfil; el segundo desde
# los 7 y con al menos 4 de separación. Nunca un tercero.
FIRST_BUSINESS_REMINDER_AFTER = timedelta(days=3)
SECOND_BUSINESS_REMINDER_AFTER = timedelta(days=7)
MIN_BETWEEN_BUSINESS_REMINDERS = timedelta(days=4)

# El aviso del rechazo ya le dijo qué hacer: tres días sin el genérico.
QUIET_AFTER_BUSINESS_REJECTION = timedelta(days=3)

# Persona: a mano, no más de uno cada 3 días.
MANUAL_REMINDER_COOLDOWN = timedelta(days=3)


@dataclass(frozen=True)
class DueBusinessReminder:
    user_id: UUID
    number: int  # 1 o 2


class ReminderError(Exception):
    """El mensaje se le muestra a quien administra."""


class ReminderTargetNotFoundError(ReminderError):
    """La cuenta no existe (o se dio de baja)."""


class ReminderNotForRoleError(ReminderError):
    """La verificación de identidad es de quien trabaja."""


class ReminderNotNeededError(ReminderError):
    """No hay nada que recordarle."""


class ReminderTooSoonError(ReminderError):
    def __init__(self, last_sent_at: datetime, next_allowed_at: datetime) -> None:
        self.last_sent_at = last_sent_at
        self.next_allowed_at = next_allowed_at
        super().__init__(
            f"Le recordaste el {dia_y_mes(last_sent_at)}. "
            f"Podés volver a hacerlo el {dia_y_mes(next_allowed_at)}."
        )


def como_utc(value: datetime) -> datetime:
    """SQLite devuelve las fechas sin zona: lo guardado es UTC."""
    return value if value.tzinfo else value.replace(tzinfo=UTC)


def dia_y_mes(value: datetime) -> str:
    """«2/1», en hora de Argentina."""
    local = to_art(como_utc(value))
    return f"{local.day}/{local.month}"
