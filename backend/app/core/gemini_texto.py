"""Lo que el pedido DICE, leído en código y no por el modelo (2026-12-20).

Caso real (Julieta, comercio, por voz): «Necesito un mozo para hoy son 6 horas
pago $70,000 a partir de las 8 de la noche». El modelo devolvió el inicio
pero no el fin ni el pago, y el chequeo previo quedó con «Falta completar» en
cosas que el texto decía con todas las letras. Las fechas, las horas, la
duración y el monto se pueden leer de forma determinista: acá se leen, y lo
que el texto dice explícitamente manda sobre lo que devolvió el modelo.

Es deliberadamente conservador. Sólo lee formas claras («hoy», «mañana», un
día de la semana, «a las 8 de la noche», «a las 8 y media», «a las 22», «de
20 a 2», «hasta las 2», «son 6 horas», «$70,000», «45.000», «45 mil», «70
lucas», «pago 8000»). Lo que no reconoce, o reconoce con dudas, lo deja como
vino del modelo; nunca borra un dato del modelo.

Funciones puras con la hora actual como argumento (`now_art()` la pone quien
llama), sin frameworks.
"""

import re
import unicodedata
from dataclasses import dataclass
from datetime import date, datetime, time, timedelta

from app.core.gemini_horarios import dia_de_referencia, fecha_en_rango
from app.core.tz import ARG_TZ

# Un turno dura de 1 a 16 horas (`shift/domain/schedule.py`): una "duración"
# fuera de eso no es una duración.
_DURACION_MAXIMA = 16

_NUMEROS = {
    "una": 1,
    "un": 1,
    "uno": 1,
    "dos": 2,
    "tres": 3,
    "cuatro": 4,
    "cinco": 5,
    "seis": 6,
    "siete": 7,
    "ocho": 8,
    "nueve": 9,
    "diez": 10,
    "once": 11,
    "doce": 12,
}
_NUMERO = r"(\d{1,2}|" + "|".join(sorted(_NUMEROS, key=len, reverse=True)) + r")"

# La parte del día que acompaña a una hora: «8 de la noche», «8 pm».
_MARCA = (
    r"(?:\s*(de la manana|a la manana|de la tarde|a la tarde|de la noche|a la noche|"
    r"de la madrugada|am|pm|a\.\s?m\.?|p\.\s?m\.?))?"
)
# Los minutos: «20:30», «8.30», «8 y media», «8 y cuarto», «8 y 10», «8 menos cuarto».
# «y 10» a «y 59» sólo si no sigue una palabra: «de 20 a 2 y 2 bartenders» no son minutos.
_MINUTOS = (
    r"(?:[:.](\d{2})|\s+y\s+(media|cuarto|[1-5]\d(?!\s+(?!de\b|hs?\b)[a-z]))\b"
    r"|\s+menos\s+(cuarto|[1-5]\d?(?!\s+(?!de\b|hs?\b)[a-z]))\b)?"
)
# Una hora: «8», «20:30», «8 y media», «20hs», «8 hs» (minutos y «hs» opcionales).
# Son seis grupos: número, minutos con dos puntos, «y …», «menos …», «hs» y marca.
_HORA = _NUMERO + _MINUTOS + r"(?:\s*(hs|h)\b\.?)?" + _MARCA
_GRUPOS_DE_HORA = 6
# Lo que sigue a una hora y no se entendió («8 y pico», «8 y algo»): ante la
# duda esa hora no se lee.
_SUFIJO_DUDOSO = re.compile(
    r"\s+(?:y|menos)\s+(?!(?:son|por|pago|paga|\$|\d+\s+(?!de\b|hs?\b)[a-z]|\d{3,}))\w"
)

_DIAS_NORMALIZADOS = ["lunes", "martes", "miercoles", "jueves", "viernes", "sabado", "domingo"]
_DIAS_CON_TILDE = ["lunes", "martes", "miércoles", "jueves", "viernes", "sábado", "domingo"]


def _normalizar(texto: str) -> str:
    """Minúsculas, sin tildes (la ñ pasa a n) y espacios simples."""
    sin_tildes = "".join(
        c for c in unicodedata.normalize("NFD", texto.lower()) if unicodedata.category(c) != "Mn"
    )
    return " ".join(sin_tildes.split())


def _numero(valor: str) -> int:
    return _NUMEROS[valor] if valor in _NUMEROS else int(valor)


@dataclass(frozen=True)
class HoraDicha:
    hora: int
    minuto: int
    # True: «a las 8» sin mañana/tarde/noche/am/pm/hs; la hora está entre 1 y 12.
    ambigua: bool
    # La hora tal como se dijo (1 a 12), para la nota «dijiste "a las 8"».
    dicha: int
    # «12 de la noche», «1 de la madrugada», «00:30»: la madrugada siguiente
    # al día nombrado («hoy a las 12 de la noche» es mañana a las 00:00).
    madrugada: bool = False


@dataclass(frozen=True)
class LoDicho:
    # "hoy", "mañana", "pasado_mañana", un día de la semana o None. "fecha"
    # si nombra una fecha que acá no se lee («el 24», «el sábado que viene»)
    # o el día es dudoso («turno mañana»): queda el del modelo.
    dia: str | None = None
    inicio: HoraDicha | None = None
    fin: HoraDicha | None = None
    duracion_horas: float | None = None
    monto: int | None = None
    # El texto trae algo que parece un monto (aunque no se haya podido leer).
    habla_de_plata: bool = False


def _hora(
    numero: str,
    con_dos_puntos: str | None,
    y_minutos: str | None,
    menos: str | None,
    hs: str | None,
    marca: str | None,
) -> HoraDicha | None:
    h = _numero(numero)
    if con_dos_puntos:
        m = int(con_dos_puntos)
    elif y_minutos:
        m = {"media": 30, "cuarto": 15}.get(y_minutos) or int(y_minutos)
    elif menos:
        m = 60 - ({"cuarto": 15}.get(menos) or int(menos))
        h -= 1
    else:
        m = 0
    if not 0 <= h <= 24 or not 0 <= m <= 59:
        return None
    dicha = h if 1 <= h <= 12 else (h - 12 if 13 <= h <= 23 else 12)
    if h == 24:
        h = 0
    if marca:
        if "tarde" in marca or "noche" in marca or marca.startswith("p"):
            if 1 <= h <= 11:
                h += 12
            elif h == 12 and "noche" in marca:
                h = 0
        elif h == 12 and ("manana" in marca or "madrugada" in marca or marca.startswith("a")):
            h = 0
        madrugada = h < 7 and ("madrugada" in marca or "noche" in marca)
        return HoraDicha(hora=h, minuto=m, ambigua=False, dicha=dicha, madrugada=madrugada)
    # Sin marca: en 24 h (13 a 23, 0, con dos puntos o con «hs») es clara.
    ambigua = 1 <= h <= 12 and not hs and not con_dos_puntos
    return HoraDicha(hora=h, minuto=m, ambigua=ambigua, dicha=dicha, madrugada=h == 0)


def _hora_de(match: re.Match, desde: int, t: str) -> HoraDicha | None:
    """La hora de los seis grupos desde `desde`; nada si lo que sigue no se
    entiende («a las 8 y pico»)."""
    sin_minutos = not any(match.group(desde + i) for i in (1, 2, 3))
    if sin_minutos and _SUFIJO_DUDOSO.match(t, match.end(desde)):
        return None
    return _hora(*(match.group(desde + i) for i in range(_GRUPOS_DE_HORA)))


# Para `dia_nombrado` (el día dicho sin hora): si el texto parece traer una
# fecha o un calificador («9 de enero», «de mayo», «la semana que viene», «en
# quince días», «sábado 9»), no se calcula y el chequeo pide el día. Acá un
# falso positivo sólo hace preguntar, por eso es generoso. No toca `_leer_dia`:
# con hora, el día se corrige igual que siempre.
_UN_DIA = "(?:" + "|".join(_DIAS_NORMALIZADOS) + ")"
# Un día del mes escrito con letras («viernes quince»).
_EN_LETRAS = (
    "(?:dos|tres|cuatro|cinco|seis|siete|ocho|nueve|diez|once|doce|trece|catorce|quince|"
    "dieci[a-z]+|veint[a-z]+|treinta(?: y uno)?)"
)
_FECHA_O_CALIFICADOR = re.compile(
    r"\b(?:enero|febrero|marzo|abril|mayo|junio|julio|agosto|sep?tiembre|setiembre|"
    r"octubre|noviembre|diciembre)\b"
    r"|\bque viene\b|\bdentro de\b|\bde aca a\b|\bentrante\b|\b(?:sub)?siguiente\b"
    r"|\b(?:otra|proxima) semana\b|\bsemana proxima\b|\botro " + _UN_DIA + r"\b"
    r"|\bdia (?:\d|" + _EN_LETRAS + r"\b)|\ben (?:8|15|ocho|quince)\b"
    r"|\ben (?:\d+|un|una|dos|tres|cuatro|cinco|seis|siete|diez|veinte) "
    r"(?:dias?|semanas?|mes(?:es)?)\b"
)
# «sábado 9» es una fecha. No lo es si el número es una cantidad («2 mozos»),
# una hora («21 hs», «20 a 02», «9 de la noche»), una duración o plata.
_DIA_Y_NUMERO = re.compile(
    r"\b" + _UN_DIA + r"[\s,(:\-]+(?:primero\b|(?:\d{1,2}(?!\d)[°º]?|" + _EN_LETRAS + r"\b)"
    r"(?!\s*(?:hs?|horas?|am|pm|mil|lucas)\b|[:.]\d|\s+(?:a|hasta)\s+\d|\s+hasta\b"
    r"|\s+(?:de|a) la (?:manana|tarde|noche|madrugada)\b|\s+y (?:media|cuarto)\b|\s+en punto\b"
    r"|(?:\s+(?:o|y) \d+)?\s+(?:moz|camarer|bartender|barman|barista|bacher|cociner|cajer|runner|"
    r"ayudante|parriller|pizzer|encargad|recepcionista|hostess|lavacopas|persona|chic|emplead)))"
)


def parece_una_fecha(texto: str) -> bool:
    t = _normalizar(texto)
    return bool(_FECHA_O_CALIFICADOR.search(t) or _DIA_Y_NUMERO.search(t))


def _leer_dia(t: str) -> str | None:
    encontrados: set[str] = set()
    if re.search(r"\b(?:hoy|esta noche|esta tarde|ahora|ya mismo)\b", t):
        encontrados.add("hoy")
    if re.search(r"\bpasado manana\b", t):
        encontrados.add("pasado_mañana")
    # «mañana» como día, no la parte del día («de/a/por/en la mañana», «esta
    # mañana», «turno mañana») ni «pasado mañana».
    if re.search(r"(?<!la )(?<!esta )(?<!turno )(?<!turno de )(?<!pasado )\bmanana\b", t):
        encontrados.add("mañana")
    for normal, con_tilde in zip(_DIAS_NORMALIZADOS, _DIAS_CON_TILDE, strict=True):
        if re.search(rf"\b{normal}\b", t):
            if re.search(rf"\b{normal}\s+(?:que viene|proximo|pasado)\b|\bproximo\s+{normal}\b", t):
                return "fecha"
            encontrados.add(con_tilde)
    if re.search(r"\b\d{1,2}/\d{1,2}\b|\bel \d{1,2}\b(?!\s*(?:hs|h)\b)", t):
        return "fecha"
    # «turno mañana» puede ser el turno de la mañana o el de mañana: ante la
    # duda, el día queda como lo puso el modelo.
    if not encontrados and re.search(r"\bturno (?:de )?manana\b", t):
        return "fecha"
    return encontrados.pop() if len(encontrados) == 1 else None


def _leer_horario(t: str) -> tuple[HoraDicha | None, HoraDicha | None]:
    # Rango: «de 20 a 2», «desde las 21 hasta las 5», «20 a 2 hs».
    rango = re.search(
        r"\b(?:de|desde)\s+(?:las?\s+)?" + _HORA + r"\s+(?:a|hasta)\s+(?:las?\s+)?" + _HORA, t
    )
    if rango and not re.match(r"\s*horas?\b", t[rango.end() :]):
        return _hora_de(rango, 1, t), _hora_de(rango, 1 + _GRUPOS_DE_HORA, t)
    inicio = None
    m = re.search(
        r"\b(?:a partir de las?|desde las?|a las?|arranca(?:ndo|mos)?(?: a las?)?|"
        r"empieza(?: a las?)?|entrada a las?|entrando a las?|de las?|tipo)\s+" + _HORA,
        t,
    )
    if m and not re.match(r"\s*horas?\b", t[m.end() :]):
        inicio = _hora_de(m, 1, t)
    fin = None
    m = re.search(r"\b(?:hasta las?|termina(?: a las?)?|salida a las?)\s+" + _HORA, t)
    if m:
        fin = _hora_de(m, 1, t)
    return inicio, fin


def _leer_duracion(t: str) -> float | None:
    numero = r"(\d{1,2}(?:[.,]5)?|" + "|".join(_NUMEROS) + r")"
    for m in re.finditer(r"(?<![\d:.])" + numero + r"\s*(?:y media\s+)?(horas?|hs)\b", t):
        antes = t[: m.start()]
        # «a las 20hs», «arrancando 18hs»: es una hora, no una duración.
        if re.search(r"(?:\blas?|arranca\w*|empieza|desde|entrada|hasta|termina)\s*$", antes):
            continue
        valor = m.group(1)
        horas = float(valor.replace(",", ".")) if valor[0].isdigit() else float(_NUMEROS[valor])
        if "y media" in m.group(0):
            horas += 0.5
        if 1 <= horas <= _DURACION_MAXIMA:
            return horas
    return None


# Palabras de plata antes de un número: «pago 8000», «ofrezco 4500», «a 6000».
_CONTEXTO_DE_PLATA = re.compile(
    r"\b(?:pago|pagan|pagamos|paga|pagas|se paga|cobra|cobras|cobran|ofrezco|ofrecemos|"
    r"ofrece|abono|abonamos|abona|sueldo|sueldo de|a|son|por)\s*(?:de\s*)?$"
)
_MONTO_MAXIMO = 10_000_000


def _leer_monto(t: str) -> tuple[int | None, bool]:
    montos: set[int] = set()
    # Las horas y fechas no son plata: se sacan antes de buscar montos.
    sin_horas = re.sub(r"\b\d{1,2}[:]\d{2}\b|\b\d{1,2}/\d{1,2}(?:/\d{2,4})?\b", " ", t)
    for m in re.finditer(
        r"(\$\s*)?(\d{1,3}(?:[.,]\d{3})+|\d+(?:[.,]\d+)?)\s*(mil\b|lucas?\b|k\b)?", sin_horas
    ):
        signo, numero, mil = m.group(1), m.group(2), m.group(3)
        separador = re.fullmatch(r"\d{1,3}(?:[.,]\d{3})+", numero) is not None
        if separador:
            valor = float(re.sub(r"[.,]", "", numero))
        else:
            valor = float(numero.replace(",", "."))
        if mil:
            valor *= 1000
        elif not signo:
            antes = sin_horas[: m.start()]
            con_contexto = _CONTEXTO_DE_PLATA.search(antes)
            # Sin «$», «mil» ni «lucas», un número es monto sólo con separador
            # de miles o después de una palabra de plata («pago 8000», «a
            # 6000»), y de 4 cifras o más. Un CUIT, un legajo o un teléfono no.
            if not ((separador or con_contexto) and valor >= 1000):
                continue
        if valor == int(valor) and 0 < valor <= _MONTO_MAXIMO:
            montos.add(int(valor))
    habla = bool(montos) or bool(re.search(r"\$|\bpesos\b|\blucas?\b|\bmil\b", t))
    return (montos.pop() if len(montos) == 1 else None), habla


def leer_lo_dicho(texto: str) -> LoDicho:
    t = _normalizar(texto)
    inicio, fin = _leer_horario(t)
    # «esta noche a las 8», «a la noche a las 9»: la noche aclara la hora.
    noche = re.search(r"\b(?:esta noche|a la noche|de noche|por la noche)\b", t)
    # «por la mañana a las 10»: la mañana aclara la hora (no el día).
    manana = re.search(r"\b(?:esta|a la|por la|en la) manana\b", t)
    if inicio and inicio.ambigua and bool(noche) != bool(manana):
        hora = inicio.hora % 12 + (12 if noche else 0)
        inicio = HoraDicha(hora=hora, minuto=inicio.minuto, ambigua=False, dicha=inicio.dicha)
    monto, habla = _leer_monto(t)
    return LoDicho(
        dia=_leer_dia(t),
        inicio=inicio,
        fin=fin,
        duracion_horas=_leer_duracion(t),
        monto=monto,
        habla_de_plata=habla,
    )


def _iso(valor: object, hoy: date) -> datetime | None:
    """Un horario del modelo en hora argentina; nada si está mal formado o
    fuera de [ayer, hoy + 366 días] (lo descarta igual `resolver_horario`)."""
    if not isinstance(valor, str):
        return None
    try:
        parsed = datetime.fromisoformat(valor)
        if parsed.tzinfo is None:
            parsed = parsed.replace(tzinfo=ARG_TZ)
        parsed = parsed.astimezone(ARG_TZ)
    except (OverflowError, ValueError):
        return None
    return parsed if fecha_en_rango(parsed.date(), hoy) else None


def _dia_del_inicio(dicho: LoDicho, inicio_modelo: datetime | None, hoy: date) -> date | None:
    """El día en que arranca el turno según el texto.

    Con inicio del modelo se conserva su día salvo que el texto lo contradiga
    sin ambigüedad: «hoy» (menos la madrugada siguiente: «hoy hasta la 1»),
    «mañana» o «pasado mañana». Un día de la semana lo corrige después
    `resolver_horario` (sabe si «el sábado» dicho un sábado es hoy o el
    próximo). Sin inicio del modelo, el día nombrado o, si no nombró ninguno,
    hoy (`resolver_horario` lo pasa a mañana si la hora ya pasó)."""
    if dicho.dia == "fecha":
        return inicio_modelo.date() if inicio_modelo else None
    nombrado = dia_de_referencia(dicho.dia, hoy) if dicho.dia else None
    if inicio_modelo is None:
        return nombrado or hoy
    if dicho.dia in ("mañana", "pasado_mañana"):
        return nombrado
    if dicho.dia == "hoy" and not (
        inicio_modelo.date() == hoy + timedelta(days=1) and inicio_modelo.hour < 7
    ):
        return hoy
    return inicio_modelo.date()


def _fin_despues_de(inicio: datetime, fin: HoraDicha) -> datetime:
    """La primera vez que se da la hora de fin después del inicio (dentro de
    las 16 horas que puede durar un turno); con una hora ambigua («hasta las
    6») vale la de la mañana o la de la tarde, la que llegue primero."""
    horas = [fin.hora] if not fin.ambigua else sorted({fin.hora % 12, fin.hora % 12 + 12})
    opciones = sorted(
        datetime.combine(inicio.date() + timedelta(days=d), time(h, fin.minuto), tzinfo=ARG_TZ)
        for d in (0, 1)
        for h in horas
    )
    for opcion in opciones:
        if inicio < opcion <= inicio + timedelta(hours=_DURACION_MAXIMA):
            return opcion
    return next((o for o in opciones if o > inicio), opciones[-1])


def aplicar_lo_dicho(data: dict, texto: str, ahora: datetime) -> dict:
    """La respuesta del modelo con lo que el texto dice explícitamente encima.

    - Día nombrado («hoy», «mañana», «el sábado»): se declara como pista para
      que `resolver_horario` lo use, y el inicio se arma con ese día.
    - Hora de inicio clara («8 de la noche», «22», «20:30»): manda sobre la
      del modelo. Ambigua («a las 8»): si el modelo no puso inicio o puso
      otra hora, se arma con esa hora y se declara ambigua (la resuelve
      `resolver_horario`).
    - Fin: una hora de fin dicha manda; si no, la duración («son 6 horas»)
      lo calcula `resolver_horario` desde el inicio ya resuelto.
    - Pago: un único monto leído sin dudas manda; si no, queda el del modelo.

    Criterio: el código completa lo que el modelo dejó vacío y corrige sólo
    cuando lo leído es inequívoco. Ante la duda no lee nada, y nunca borra un
    dato del modelo por no encontrarlo en el texto: lo confirma la persona en
    el chequeo previo.
    """
    dicho = leer_lo_dicho(texto)
    datos = dict(data)
    ahora = ahora.astimezone(ARG_TZ)
    hoy = ahora.date()

    if dicho.dia not in (None, "fecha"):
        datos["dia_dicho"] = dicho.dia
        datos["fecha_dicha"] = "hoy" if dicho.dia == "hoy" else "otra"
    elif dicho.dia is None and dicho.inicio is not None and not datos.get("dia_dicho"):
        datos["dia_dicho"] = "ninguno"
        datos["fecha_dicha"] = "ninguna"

    inicio_modelo = _iso(datos.get("start_at"), hoy)
    inicio = inicio_modelo
    dia = _dia_del_inicio(dicho, inicio_modelo, hoy)
    if dia is not None and dicho.inicio is not None and dicho.inicio.madrugada:
        # «hoy a las 12 de la noche», «a la 1 de la madrugada»: la madrugada
        # siguiente al día nombrado (si no la puso ya el modelo).
        if dia == (dia_de_referencia(dicho.dia, hoy) if dicho.dia != "fecha" else None) or (
            dicho.dia is None and dia == hoy
        ):
            dia += timedelta(days=1)
    if dicho.inicio is not None and dia is not None:
        hora = dicho.inicio.hora
        if (
            dicho.inicio.ambigua
            and inicio_modelo is not None
            and inicio_modelo.hour % 12 == dicho.inicio.hora % 12
            and inicio_modelo.minute == dicho.inicio.minuto
        ):
            # El modelo ya eligió mañana o tarde para «a las 8»: se respeta
            # (la red de seguridad de la hora ambigua es `resolver_horario`).
            hora = inicio_modelo.hour
        inicio = datetime.combine(dia, time(hora, dicho.inicio.minuto), tzinfo=ARG_TZ)
        # «el domingo» dicho un domingo a una hora que ya pasó: el próximo.
        ya_paso = dia == hoy and inicio <= ahora
        if dicho.dia in _DIAS_CON_TILDE and inicio_modelo is None and ya_paso:
            inicio += timedelta(days=7)
        datos["hora_inferida"] = dicho.inicio.ambigua
        datos["hora_inicio_dicha"] = dicho.inicio.dicha if dicho.inicio.ambigua else None
    elif inicio_modelo is not None and dia is not None and dia != inicio_modelo.date():
        inicio = datetime.combine(dia, inicio_modelo.timetz().replace(tzinfo=None), tzinfo=ARG_TZ)
    if inicio is not None and inicio != inicio_modelo:
        datos["start_at"] = inicio.isoformat()
        datos["end_at"] = _correr(datos.get("end_at"), inicio_modelo, inicio, hoy)

    if inicio is not None:
        if dicho.fin is not None:
            fin = _fin_despues_de(inicio, dicho.fin)
            # Del día del inicio: si queda antes, `resolver_horario` lo pasa al
            # día siguiente y lo anota («Termina al día siguiente…»).
            datos["end_at"] = datetime.combine(inicio.date(), fin.timetz()).isoformat()
            datos["fin_calculado"] = False
            datos["duracion_horas"] = None
        elif dicho.duracion_horas is not None:
            datos["duracion_horas"] = dicho.duracion_horas
            datos["fin_calculado"] = True

    if dicho.monto is not None:
        datos["pay_amount"] = dicho.monto
    return datos


def _correr(fin: object, antes: datetime | None, despues: datetime, hoy: date) -> str | None:
    """El fin del modelo, movido lo mismo que se movió el inicio."""
    fin_dt = _iso(fin, hoy)
    if fin_dt is None or antes is None:
        return None
    return (fin_dt + (despues - antes)).isoformat()
