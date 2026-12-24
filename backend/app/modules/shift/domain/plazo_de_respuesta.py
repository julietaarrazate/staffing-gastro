"""Cuánto se espera que conteste una persona, según lo urgente que es el turno.

Lo usan dos cosas distintas con el mismo criterio: la invitación a un turno
(ADR-0046) y, desde el 2026-12-23, la persona que el comercio eligió y todavía
no confirmó (ADR-0053). Que sea el mismo plazo es a propósito: para quien
contesta es la misma situación.

Sin imports de la entidad `Shift`: este módulo lo usa ella.
"""

from datetime import datetime, timedelta
from enum import Enum

from app.core.dt import naive

TURNO_INMINENTE = timedelta(hours=3)
TURNO_DEL_DIA = timedelta(hours=24)
PLAZO_TURNO_INMINENTE = timedelta(minutes=15)
PLAZO_TURNO_DEL_DIA = timedelta(hours=1)
PLAZO_TURNO_LEJANO = timedelta(hours=4)


def plazo_para(start_at: datetime, ahora: datetime) -> timedelta:
    """El plazo según cuánto falta para que empiece el turno."""
    falta = naive(start_at) - naive(ahora)
    if falta < TURNO_INMINENTE:
        return PLAZO_TURNO_INMINENTE
    if falta < TURNO_DEL_DIA:
        return PLAZO_TURNO_DEL_DIA
    return PLAZO_TURNO_LEJANO


# --- La persona elegida que todavía no confirmó (ADR-0053) -------------------
# Mientras no contesta, el turno es suyo y nadie más lo puede tomar. Por eso
# tiene un plazo: si se cumple, el turno vuelve a buscar personal.


class PasoDeConfirmacion(str, Enum):
    RECORDATORIO = "recordatorio"
    VENCIO = "vencio"


def recordatorio_de_confirmar(assigned_at: datetime, confirm_by: datetime) -> datetime:
    """Cuándo se le recuerda: a mitad de camino entre que la eligieron y que
    se cumple el plazo."""
    desde = naive(assigned_at)
    return desde + (naive(confirm_by) - desde) / 2


def paso_de_confirmacion(
    assigned_at: datetime | None,
    confirm_by: datetime | None,
    recordatorio_enviado_at: datetime | None,
    ahora: datetime,
) -> tuple[PasoDeConfirmacion | None, datetime | None]:
    """Qué le toca ahora a quien fue elegido y no confirmó, y cuándo hay que
    volver a mirarlo. Sin plazo (lo eligieron antes de que existiera) no le
    toca nada: lo resuelve la cobertura, como hasta entonces."""
    if confirm_by is None:
        return None, None
    ahora = naive(ahora)
    limite = naive(confirm_by)
    if ahora >= limite:
        return PasoDeConfirmacion.VENCIO, None
    if assigned_at is None or recordatorio_enviado_at is not None:
        return None, limite
    recordatorio = recordatorio_de_confirmar(assigned_at, confirm_by)
    if ahora >= recordatorio:
        return PasoDeConfirmacion.RECORDATORIO, limite
    return None, recordatorio
