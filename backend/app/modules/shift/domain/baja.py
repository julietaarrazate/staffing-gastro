"""Qué turnos frenan la baja de una cuenta (2026-12-19).

Reglas puras. Una cuenta no se elimina mientras tenga un compromiso en
curso con otra persona:

- **Quien trabaja:** un turno asignado, confirmado o empezado que todavía no
  terminó. Tiene que cancelarlo (o esperar a que termine) primero: si no, el
  comercio se quedaría esperando a alguien que ya no existe.
- **Comercio:** un turno publicado (abierto a postulaciones), o con alguien
  asignado, confirmado o trabajando. Los borradores y lo terminado, cancelado
  o no cubierto no frenan nada. Tampoco puede irse debiendo: un turno
  trabajado (finalizado, con persona asignada) sin marcar como pagado, o con
  un aviso de «no cobré» sin resolver, frena la baja. El aviso también puede
  venir de uno que canceló con la persona ya en el local (ADR-0053). Se
  destraba marcándolo como pagado o, si hubo aviso, cuando la persona confirma
  que cobró. Quien trabaja no tiene este impedimento: a esa persona le deben,
  no debe.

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
COMPANY_HAS_UNPAID_SHIFTS = (
    "Tenés turnos trabajados sin marcar como pagados. Marcalos como pagados "
    "antes de eliminar tu cuenta."
)


def motivo_que_frena_la_baja(
    *, como_trabajador: int, como_comercio: int, como_comercio_sin_pagar: int = 0
) -> str | None:
    """El mensaje para la persona, o `None` si ningún turno frena la baja.
    Recibe cuántos turnos en `BLOCKING_STATUSES` tiene de cada lado y cuántos
    turnos trabajados le debe el comercio a otra persona."""
    if como_trabajador > 0:
        return WORKER_HAS_ACTIVE_SHIFTS
    if como_comercio > 0:
        return COMPANY_HAS_ACTIVE_SHIFTS
    if como_comercio_sin_pagar > 0:
        return COMPANY_HAS_UNPAID_SHIFTS
    return None
