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
from datetime import date, datetime, time, timedelta

from app.core.dt import parse_iso_datetime
from app.core.tz import _DIAS, ARG_TZ

FECHAS_DICHAS = ["ninguna", "hoy", "otra"]

# Qué día nombró el texto, como referencia de forma fija. La fecha la calcula
# el servidor (`dia_de_referencia`), no el modelo: un modelo chico se corre un
# día al deducir "el jueves" (juego de casos del 2026-12-19).
DIAS_DICHOS = [
    "ninguno",
    "hoy",
    "mañana",
    "pasado_mañana",
    "lunes",
    "martes",
    "miércoles",
    "jueves",
    "viernes",
    "sábado",
    "domingo",
    "fecha",
]


def dia_de_referencia(ref: object, hoy: date) -> date | None:
    """"jueves" -> el próximo jueves (hoy incluido); "mañana" -> mañana. Nada
    si el texto no nombró el día o dio una fecha suelta ("el 31"), que queda
    como la puso el modelo."""
    if ref == "hoy":
        return hoy
    if ref == "mañana":
        return hoy + timedelta(days=1)
    if ref == "pasado_mañana":
        return hoy + timedelta(days=2)
    if ref in _DIAS:
        return hoy + timedelta(days=(_DIAS.index(ref) - hoy.weekday()) % 7)
    return None

# Antes de esta hora, una hora ambigua ("a las 6") casi nunca es de la mañana
# en gastronomía: se toma la de la tarde/noche.
_PRIMERA_HORA_DE_LA_MANANA = 7

# Toda fecha que venga del modelo se acota a [ayer, hoy + 366 días] (igual que
# la del trabajador, `_fecha_de_referencia`): fuera de eso el campo se
# descarta y la persona lo completa. Sin este tope, "9999-12-31" desbordaba
# las cuentas de fechas y la ruta contestaba 500.
DIAS_HACIA_ADELANTE = 366


def fecha_en_rango(dia: date, hoy: date) -> bool:
    return hoy - timedelta(days=1) <= dia <= hoy + timedelta(days=DIAS_HACIA_ADELANTE)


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
    # El día tal como se nombró ("jueves", "mañana"); ver `DIAS_DICHOS`.
    dia_dicho: str | None = None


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
        dia_dicho=dia if (dia := data.get("dia_dicho")) in DIAS_DICHOS else None,
    )


def _en_art(valor: str | None) -> datetime | None:
    try:
        parsed = parse_iso_datetime(valor)
        return parsed.astimezone(ARG_TZ) if parsed is not None else None
    except (OverflowError, ValueError):
        # Una fecha en el borde del calendario no se puede pasar de zona.
        return None


def _en_art_acotado(valor: str | None, hoy: date) -> datetime | None:
    parsed = _en_art(valor)
    if parsed is None or not fecha_en_rango(parsed.date(), hoy):
        return None
    return parsed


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


def _corregir_dia(
    start: datetime, pistas: PistasDeHorario, ahora: datetime
) -> tuple[timedelta, str] | None:
    """Cuánto hay que correr el inicio para que caiga en el día que el texto
    nombró, y la nota que lo cuenta. Nada si no hay que tocarlo.

    Es deliberadamente conservador: sólo corrige con un día de la semana,
    "mañana" o "pasado mañana" (nunca "hoy" ni una fecha suelta), sólo si el
    modelo también declaró que el texto nombraba un día, y deja lo que puso
    el modelo cuando ya era razonable: una fecha futura con ese mismo nombre
    de día, o la madrugada siguiente a la noche del día nombrado ("el
    viernes a la 1" = la 01:00 del sábado)."""
    ref = pistas.dia_dicho
    if ref in (None, "ninguno", "hoy", "fecha") or pistas.fecha_dicha in ("ninguna", "hoy"):
        return None
    hoy = ahora.date()
    dia = dia_de_referencia(ref, hoy)
    if dia is None or dia == start.date():
        return None
    es_dia_de_semana = ref in _DIAS
    if es_dia_de_semana and start > ahora and start.date().weekday() == dia.weekday():
        return None
    if start.hour < _PRIMERA_HORA_DE_LA_MANANA and start.date() == dia + timedelta(days=1):
        return None
    if es_dia_de_semana and dia == hoy:
        # Hoy ya tiene ese nombre: si la hora pasó, es el de la semana que viene.
        if datetime.combine(dia, start.timetz().replace(tzinfo=None), tzinfo=ARG_TZ) <= ahora:
            dia += timedelta(days=7)
            if dia == start.date():
                return None
    return dia - start.date(), f"Entendí {dia_en_palabras(dia, hoy)}"


def resolver_horario(
    start_raw: str | None,
    end_raw: str | None,
    pistas: PistasDeHorario,
    ahora: datetime,
) -> HorarioResuelto:
    """Corrige el horario que devolvió el modelo y anota lo que se dedujo.

    La hora sólo se cambia cuando el modelo declaró que era ambigua
    (`hora_ambigua is True`); una hora explícita, o una de la que el modelo no
    dijo nada, no se toca.

    - Hora ambigua ("a las 6"): se resuelve acá, con la hora de reloj y
      `ahora`, sin depender del día ni de la lectura (mañana/tarde) que eligió
      el modelo. Lecturas posibles: la de la tarde/noche siempre; la de la
      mañana sólo desde las 7. Sin día dicho, es la próxima que todavía no
      pasó, hoy o mañana. Si el texto dijo "hoy", la próxima de hoy (y si
      ninguna queda, se avisa). Si nombró otro día, ese día no se mueve y la
      lectura del modelo se respeta, salvo que caiga antes de las 7.
    - Hora explícita ya pasada, sin día dicho: la próxima vez que se dé esa
      hora (mañana). Con día dicho no se mueve: se avisa.
    - Sin pista sobre la hora y ya pasada: queda como vino, con un aviso.
    - El fin se recalcula desde la duración cuando el modelo dice que lo
      dedujo; y si queda antes del inicio, cruza la medianoche (+1 día).
    - Fechas fuera de [ayer, hoy + 366 días] se descartan.
    """
    ahora = ahora.astimezone(ARG_TZ)
    hoy = ahora.date()
    start = _en_art_acotado(start_raw, hoy)
    end = _en_art_acotado(end_raw, hoy)
    if start is None:
        return HorarioResuelto(start_at=None, end_at=end.isoformat() if end else None)

    # El día que el texto nombró lo calcula el servidor: si el modelo puso
    # otro, se corrige el día y se conserva la hora (el fin se mueve igual).
    nota_de_correccion = _corregir_dia(start, pistas, ahora)
    if nota_de_correccion is not None:
        corrimiento, nota_del_dia_corregido = nota_de_correccion
        start += corrimiento
        if end is not None:
            end += corrimiento
    else:
        nota_del_dia_corregido = None

    notas: list[str] = [nota_del_dia_corregido] if nota_del_dia_corregido else []
    original = start
    nota_de_dia: str | None = None
    aviso_pasado: str | None = None

    if pistas.hora_ambigua is True:
        # Si el modelo no dijo si se nombró el día: un día futuro que no es
        # hoy se respeta; hoy o un día pasado se trata como "no lo dijo".
        fecha = pistas.fecha_dicha or ("otra" if start.date() > hoy else "ninguna")
        reloj = start.hour % 12
        if fecha == "otra":
            horas = [start.hour if start.hour >= _PRIMERA_HORA_DE_LA_MANANA else start.hour + 12]
            dias = [start.date()]
        else:
            horas = [h for h in (reloj, reloj + 12) if h >= _PRIMERA_HORA_DE_LA_MANANA]
            dias = [hoy] if fecha == "hoy" else [hoy, hoy + timedelta(days=1)]
        opciones = [
            datetime.combine(dia, time(hora, start.minute), tzinfo=ARG_TZ)
            for dia in dias
            for hora in horas
        ]
        futuras = [opcion for opcion in opciones if opcion > ahora]
        start = futuras[0] if futuras else opciones[-1]
        if pistas.hora_dicha is not None and start.hour % 12 == pistas.hora_dicha % 12:
            notas.append(f'Entendí {start:%H:%M} (dijiste "a las {pistas.hora_dicha}")')
        else:
            notas.append(f"Entendí que arranca a las {start:%H:%M}")
        # La tarde es la lectura por defecto (los turnos son de tarde/noche),
        # pero la otra se ofrece a la vista para que se corrija sin adivinar.
        otra_hora = (start.hour + 12) % 24
        if otra_hora < 12:
            notas.append(f"Si es a las {otra_hora:02d}:{start.minute:02d} de la mañana, cambialo")
        else:
            notas.append(f"Si es a las {otra_hora:02d}:{start.minute:02d}, cambialo")
        if fecha == "ninguna":
            nota_de_dia = f"No dijiste el día: lo tomé para {dia_en_palabras(start.date(), hoy)}"
        if not futuras:
            aviso_pasado = (
                "Esa fecha ya pasó: revisá el día."
                if fecha == "otra"
                else "Ese horario ya pasó hoy: revisá el día o la hora."
            )
    elif start <= ahora:
        if pistas.fecha_dicha == "otra":
            aviso_pasado = "Esa fecha ya pasó: revisá el día."
        elif pistas.fecha_dicha == "hoy":
            aviso_pasado = "Ese horario ya pasó hoy: revisá el día o la hora."
        elif pistas.hora_ambigua is False:
            start = datetime.combine(hoy, start.timetz().replace(tzinfo=None), tzinfo=ARG_TZ)
            if start <= ahora:
                start += timedelta(days=1)
            nota_de_dia = (
                f"Ese horario ya había pasado: lo puse para {dia_en_palabras(start.date(), hoy)}"
            )
        else:
            aviso_pasado = "Ese horario ya pasó: revisá el día o la hora."
    elif pistas.fecha_dicha == "ninguna":
        nota_de_dia = f"No dijiste el día: lo tomé para {dia_en_palabras(start.date(), hoy)}"

    if end is not None:
        end += start - original

    if nota_de_dia:
        notas.append(nota_de_dia)
    if aviso_pasado:
        notas.append(aviso_pasado)

    # Con duración dicha, el fin sale del inicio YA resuelto: cuando el modelo
    # dice que lo calculó, o cuando no puso fin (caso real del 2026-12-20:
    # «son 6 horas … a partir de las 8 de la noche» llegó sin fin).
    if pistas.duracion_horas is not None and (pistas.fin_calculado or end is None):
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
