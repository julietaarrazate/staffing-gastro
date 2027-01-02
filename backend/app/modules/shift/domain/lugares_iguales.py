"""Lugares iguales de un evento (ADR-0064).

Un evento publica un turno por persona (ADR-0003): «3 mozos» son tres turnos.
Son «lugares iguales» los del mismo evento que tienen el mismo puesto, la misma
hora de inicio y de fin y el mismo pago. Postularse a uno es postularse a
todos. Un turno sin evento no tiene lugares iguales, y uno que el comercio
edita (otro pago, otro horario) deja de ser igual a los demás.

La pantalla agrupa con la misma clave (`frontend/lib/lugares-iguales.ts`).
"""

from collections.abc import Iterable

from app.core.dt import naive as _naive
from app.modules.shift.domain.entities import Shift


def clave_de_lugar(shift: Shift) -> tuple | None:
    """Lo que comparten los lugares iguales; `None` en un turno sin evento."""
    if shift.event_id is None:
        return None
    return (
        shift.event_id,
        shift.position,
        _naive(shift.start_at),
        _naive(shift.end_at),
        shift.pay_amount,
        shift.currency,
    )


def lugares_iguales(shift: Shift, puestos: Iterable[Shift]) -> list[Shift]:
    """De `puestos`, los iguales a `shift`, sin contarlo a él."""
    clave = clave_de_lugar(shift)
    if clave is None:
        return []
    return [p for p in puestos if p.id != shift.id and clave_de_lugar(p) == clave]
