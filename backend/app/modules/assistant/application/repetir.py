"""Repetir un turno ya publicado (asistente del comercio, 2026-12-19).

El modelo sólo aporta la REFERENCIA ("el mozo del sábado pasado, pero para
mañana"): puesto, fecha aproximada del original y fecha/hora nueva. Elegir el
turno y armar el borrador se hace acá, en código, sobre los turnos del propio
comercio. El resultado es un BORRADOR para confirmar: nada se publica solo.
"""

from dataclasses import dataclass, field
from datetime import date, datetime, time, timedelta
from decimal import Decimal
from uuid import UUID

from app.core.gemini_horarios import dia_en_palabras, fecha_en_rango, horas_en_palabras
from app.core.tz import _DIAS, ARG_TZ, to_art
from app.modules.shift.domain.entities import Shift
from app.modules.shift.domain.value_objects import ShiftStatus


_NO_SE_REPITEN = frozenset({ShiftStatus.BORRADOR, ShiftStatus.CANCELADO})


@dataclass(frozen=True)
class RepeatDraft:
    source_shift_id: UUID
    position: str
    start_at: datetime
    end_at: datetime
    pay_amount: Decimal
    tips: bool
    meal: bool
    dress_code: str | None
    message: str
    assumptions: list[str] = field(default_factory=list)


def elegir_turno_a_repetir(
    shifts: list[Shift], position: str | None, date_hint: str | None
) -> tuple[Shift, list[str]] | None:
    """El turno que mejor coincide con la referencia, y lo que hubo que
    suponer para elegirlo. Los borradores no cuentan (no se publicaron) ni
    los cancelados (el comercio los dio de baja)."""
    candidatos = [s for s in shifts if s.status not in _NO_SE_REPITEN]
    if position:
        candidatos = [s for s in candidatos if s.position.value == position]
    if not candidatos:
        return None
    notas: list[str] = []
    if date_hint:
        de_esa_fecha = [s for s in candidatos if to_art(s.start_at).date().isoformat() == date_hint]
        if de_esa_fecha:
            candidatos = de_esa_fecha
        else:
            notas.append("No encontré un turno de esa fecha: usé el más reciente")
    candidatos.sort(key=lambda s: to_art(s.start_at), reverse=True)
    if len(candidatos) > 1 and not notas:
        notas.append(f"Había {len(candidatos)} turnos que coincidían: usé el más reciente")
    return candidatos[0], notas


def _horario(inicio: datetime, fin: datetime) -> str:
    return f"de {inicio:%H:%M} a {fin:%H:%M}"


def armar_borrador(
    shift: Shift,
    notas_de_eleccion: list[str],
    new_date: str | None,
    new_time: str | None,
    ahora: datetime,
) -> RepeatDraft:
    """Mismos datos que el original, con la fecha nueva. Misma hora y
    duración si el pedido no dice otra; sin fecha nueva, el próximo mismo día
    de la semana."""
    ahora = ahora.astimezone(ARG_TZ)
    hoy = ahora.date()
    original_inicio = to_art(shift.start_at)
    original_fin = to_art(shift.end_at)
    duracion = original_fin - original_inicio

    hora = time.fromisoformat(new_time) if new_time else original_inicio.time().replace(tzinfo=None)
    notas: list[str] = [
        f"Copié tu turno de {shift.position.label} del "
        f"{_DIAS[original_inicio.weekday()]} {original_inicio:%d/%m}, "
        f"{_horario(original_inicio, original_fin)}",
        *notas_de_eleccion,
    ]

    # La fecha nueva viene del modelo: fuera de rango no se usa (una fecha en
    # el borde del calendario desbordaba la suma de la duración).
    if new_date and not fecha_en_rango(date.fromisoformat(new_date), hoy):
        new_date = None
        notas.append("No pude usar la fecha que pediste")
    if new_date:
        inicio = datetime.combine(date.fromisoformat(new_date), hora, tzinfo=ARG_TZ)
        if inicio <= ahora:
            notas.append("Ese horario ya pasó: revisá el día o la hora")
    else:
        dias = (original_inicio.weekday() - hoy.weekday()) % 7
        inicio = datetime.combine(hoy + timedelta(days=dias), hora, tzinfo=ARG_TZ)
        if inicio <= ahora:
            inicio += timedelta(days=7)
        notas.append(
            f"No dijiste el día: lo puse para {dia_en_palabras(inicio.date(), hoy)}, "
            f"el mismo día de la semana que el original"
        )
    fin = inicio + duracion

    if new_time:
        notas.append(
            f"Cambié el inicio a las {inicio:%H:%M} y mantuve la duración "
            f"({horas_en_palabras(duracion.total_seconds() / 3600)})"
        )
    else:
        notas.append(f"Mantuve el horario: {_horario(inicio, fin)}")

    return RepeatDraft(
        source_shift_id=shift.id,
        position=shift.position.value,
        start_at=inicio,
        end_at=fin,
        pay_amount=shift.pay_amount,
        tips=shift.tips,
        meal=shift.meal,
        dress_code=shift.dress_code,
        message=(
            f"Armé un borrador igual a tu turno de {shift.position.label} para "
            f"{dia_en_palabras(inicio.date(), hoy)}, {_horario(inicio, fin)}. "
            "Revisalo antes de publicar."
        ),
        assumptions=notas,
    )
