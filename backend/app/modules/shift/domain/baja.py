"""Qué turnos frenan la baja de una cuenta (2026-12-19).

Reglas puras. Una cuenta no se elimina mientras tenga un compromiso en
curso con otra persona:

- **Quien trabaja:** un turno asignado, confirmado o empezado que todavía no
  terminó. Tiene que cancelarlo (o esperar a que termine) primero: si no, el
  comercio se quedaría esperando a alguien que ya no existe.
- **Comercio:** un turno publicado (abierto a postulaciones), o con alguien
  asignado, confirmado o trabajando. Los borradores y lo terminado, cancelado
  o no cubierto no frenan nada.

Lo que pasa con los turnos que quedan lo hace el adaptador de la baja
(`shift/infrastructure/account_data.py`).
"""

from app.modules.shift.domain.value_objects import TERMINAL_STATUSES, ShiftStatus

# Todo lo que no es borrador ni terminó.
BLOCKING_STATUSES: frozenset[ShiftStatus] = (
    frozenset(ShiftStatus) - TERMINAL_STATUSES - {ShiftStatus.BORRADOR}
)

WORKER_HAS_ACTIVE_SHIFTS = (
    "Tenés un turno asignado o en curso. Cancelalo o esperá a que termine, "
    "y después vas a poder eliminar tu cuenta."
)
COMPANY_HAS_ACTIVE_SHIFTS = (
    "Tenés turnos publicados o en curso. Cancelalos o esperá a que terminen, "
    "y después vas a poder eliminar tu cuenta."
)


def motivo_que_frena_la_baja(*, como_trabajador: int, como_comercio: int) -> str | None:
    """El mensaje para la persona, o `None` si ningún turno frena la baja.
    Recibe cuántos turnos en `BLOCKING_STATUSES` tiene de cada lado."""
    if como_trabajador > 0:
        return WORKER_HAS_ACTIVE_SHIFTS
    if como_comercio > 0:
        return COMPANY_HAS_ACTIVE_SHIFTS
    return None
