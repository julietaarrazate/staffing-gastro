"""Red de seguridad de los horarios que interpreta la IA (2026-12-19).

El modelo resuelve "a las 6" o "son 6 horas" casi siempre bien, pero un turno
no puede quedar en el pasado ni terminar antes de empezar por un descuido
suyo. Acá está lo que NO depende del modelo: funciones puras, con la hora
actual como argumento, que corrigen el horario y dejan escrito —en frases
cortas armadas en código— qué se dedujo, para que la persona lo confirme
antes de publicar.

El modelo sólo aporta pistas con forma fija (números, booleanos, enums): qué
hora se dijo, si era ambigua, si se nombró el día, si el fin sale de una
duración. Ninguna frase que ve el usuario la redacta el modelo.
"""

from dataclasses import dataclass, field
from datetime import date, datetime, timedelta

from app.core.dt import parse_iso_datetime
from app.core.tz import _DIAS, ARG_TZ

FECHAS_DICHAS = ["ninguna", "hoy", "otra"]

# Antes de esta hora, una hora ambigua ("a las 6") casi nunca es de la mañana
# en gastronomía: se toma la de la tarde/noche.
_PRIMERA_HORA_DE_LA_MANANA = 7


@dataclass(frozen=True)
class PistasDeHorario:
    """Lo que el modelo declara sobre CÓMO llegó al horario."""

    # La hora de inicio tal como se dijo, de 1 a 12 ("a las 6" -> 6).
    hora_dicha: int | None = None
    # True: se dijo sin mañana/tarde/noche/am/pm/hs. False: estaba clara.
    # None: el modelo no lo informó.
    hora_ambigua: bool | None = None
    # "ninguna": el texto no nombra el día. "hoy". "otra": mañana, un día de
    # la semana o una fecha.
    fecha_dicha: str | None = None
    # El fin no se dijo: sale de inicio + duración.
    fin_calculado: bool = False
    duracion_horas: float | None = None


@dataclass(frozen=True)
class HorarioResuelto:
    start_at: str | None
    end_at: str | None
    assumptions: list[str] = field(default_factory=list)


def pistas_desde(data: dict) -> PistasDeHorario:
    """Lee las pistas de la respuesta del modelo, descartando lo que no tenga
    la forma esperada."""
    hora = data.get("hora_inicio_dicha")
    if isinstance(hora, bool) or not isinstance(hora, int) or not 1 <= hora <= 12:
        hora = None
    ambigua = data.get("hora_inferida")
    if not isinstance(ambigua, bool):
        ambigua = None
    fecha = data.get("fecha_dicha")
    if fecha not in FECHAS_DICHAS:
        fecha = None
    duracion = data.get("duracion_horas")
    if isinstance(duracion, bool) or not isinstance(duracion, (int, float)) or not 0 < duracion <= 24:
        duracion = None
    return PistasDeHorario(
        hora_dicha=hora,
        hora_ambigua=ambigua,
        fecha_dicha=fecha,
        fin_calculado=data.get("fin_calculado") is True,
        duracion_horas=duracion,
    )


def _en_art(valor: str | None) -> datetime | None:
    parsed = parse_iso_datetime(valor)
    return parsed.astimezone(ARG_TZ) if parsed is not None else None


def dia_en_palabras(dia: date, hoy: date) -> str:
    """"hoy", "mañana" o "el sábado 26/12"."""
    if dia == hoy:
        return "hoy"
    if dia == hoy + timedelta(days=1):
        return "mañana"
    return f"el {_DIAS[dia.weekday()]} {dia:%d/%m}"


def horas_en_palabras(horas: float) -> str:
    if horas == int(horas):
        return f"{int(horas)} hora" + ("" if int(horas) == 1 else "s")
    return f"{horas:.1f}".replace(".", ",") + " horas"


def resolver_horario(
    start_raw: str | None,
    end_raw: str | None,
    pistas: PistasDeHorario,
    ahora: datetime,
) -> HorarioResuelto:
    """Corrige el horario que devolvió el modelo y anota lo que se dedujo.

    - Inicio en el pasado sin día fijado en el texto: +12 h si eso lo deja en
      el futuro el mismo día y la hora no era explícita ("a las 6" dicho a las
      10:00 = 18:00); si no, la próxima vez que se dé esa hora (mañana).
    - Si el texto dijo "hoy", el día no se mueve: sólo vale el +12 h.
    - Si el texto fijó otro día y ya pasó, no se toca: se avisa.
    - El fin se recalcula desde la duración cuando el modelo dice que lo
      dedujo; y si queda antes del inicio, cruza la medianoche (+1 día).
    """
    start = _en_art(start_raw)
    end = _en_art(end_raw)
    if start is None:
        return HorarioResuelto(start_at=None, end_at=end.isoformat() if end else None)

    ahora = ahora.astimezone(ARG_TZ)
    hoy = ahora.date()
    notas: list[str] = []
    original = start
    cambio_de_dia = False
    aviso_pasado: str | None = None

    if start <= ahora:
        ambigua = pistas.hora_ambigua is not False
        doce_despues = start + timedelta(hours=12)
        if pistas.fecha_dicha == "otra":
            aviso_pasado = "Esa fecha ya pasó: revisá el día."
        elif ambigua and start.date() == hoy and start.hour < 12 and doce_despues > ahora:
            start = doce_despues
        elif pistas.fecha_dicha == "hoy":
            aviso_pasado = "Ese horario ya pasó hoy: revisá el día o la hora."
        else:
            base = doce_despues if ambigua and start.hour < _PRIMERA_HORA_DE_LA_MANANA else start
            start = datetime.combine(hoy, base.timetz().replace(tzinfo=None), tzinfo=ARG_TZ)
            if start <= ahora:
                start += timedelta(days=1)
            cambio_de_dia = True

    if end is not None:
        end += start - original

    # Qué hora se entendió.
    if pistas.hora_ambigua and pistas.hora_dicha is not None and start.hour % 12 == pistas.hora_dicha % 12:
        notas.append(f'Entendí {start:%H:%M} (dijiste "a las {pistas.hora_dicha}")')
    elif pistas.hora_ambigua or (start != original and not cambio_de_dia):
        notas.append(f"Entendí que arranca a las {start:%H:%M}")

    # Qué día se entendió, cuando el texto no lo dijo o hubo que moverlo.
    if cambio_de_dia:
        notas.append(f"Ese horario ya había pasado: lo puse para {dia_en_palabras(start.date(), hoy)}")
    elif pistas.fecha_dicha == "ninguna":
        notas.append(f"No dijiste el día: lo tomé para {dia_en_palabras(start.date(), hoy)}")
    if aviso_pasado:
        notas.append(aviso_pasado)

    if pistas.fin_calculado and pistas.duracion_horas is not None:
        end = start + timedelta(hours=pistas.duracion_horas)
        notas.append(
            f"Calculé el fin: {end:%H:%M}"
            + (" del día siguiente" if end.date() > start.date() else "")
            + f" ({horas_en_palabras(pistas.duracion_horas)})"
        )
    elif end is not None and end <= start:
        end += timedelta(days=1)
        if end <= start:
            end = None
        else:
            notas.append(f"Termina al día siguiente, a las {end:%H:%M}")

    return HorarioResuelto(
        start_at=start.isoformat(),
        end_at=end.isoformat() if end else None,
        assumptions=notas,
    )


def nota_de_urgente(urgent: bool, start_at: str | None, ahora: datetime) -> list[str]:
    start = _en_art(start_at)
    if urgent and start is not None and start.date() == ahora.astimezone(ARG_TZ).date():
        return ["Lo tomé como urgente porque es para hoy"]
    return []
