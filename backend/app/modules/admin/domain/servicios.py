"""Los servicios externos de Oído vistos desde el panel: qué tan cerca está
cada uno de su cupo y qué vence pronto (ADR-0030).

Reglas puras. El uso lo trae un puerto; los vencimientos los carga la admin a
mano, porque ningún proveedor los informa de una forma que se pueda leer (el
dominio, una renovación anual, el fin de una prueba gratis).
"""

import calendar
from dataclasses import dataclass
from datetime import date
from decimal import Decimal
from typing import Literal
from uuid import UUID

Semaforo = Literal["verde", "amarillo", "rojo", "sin_dato", "a_mano"]
# Cada cuánto vuelve a vencer: una sola vez, el mismo día de cada mes o el
# mismo día de cada año.
Repeticion = Literal["no", "mensual", "anual"]
# Nunca se suman entre sí: la pantalla da un total por moneda.
Moneda = Literal["ARS", "USD"]

# Días antes del vencimiento en que sale el mail a la admin.
AVISO_LEJANO = 30
AVISO_CERCANO = 7
# Tope de filas: es una lista que se carga a mano, no un registro.
MAX_VENCIMIENTOS = 100
# Cuánto abarca el almanaque de la pantalla, contando desde el mes de hoy: un
# año para atrás (qué se pagó) y dos para adelante (alcanza a ver dos veces lo
# anual). Es también el tope de fechas que viaja por cada vencimiento.
ALMANAQUE_MESES_ATRAS = 12
ALMANAQUE_MESES_ADELANTE = 24

_ORDEN = {"verde": 0, "amarillo": 1, "rojo": 2}


@dataclass(frozen=True)
class Servicio:
    clave: str
    nombre: str
    para_que: str
    plan: str
    panel_url: str
    # `True`: el backend lee el uso. `False`: se mira en el panel del servicio.
    medido: bool
    que_mirar: str = ""
    # El mismo «qué mirar» en pocas palabras, para la ficha del teléfono.
    que_mirar_corto: str = ""


# Cómo se llama cada medición en la ficha del teléfono, donde el nombre largo no
# entra. La clave es la de la lectura (`neon_espacio` y `neon_computo` son dos
# cupos de Neon), la misma de `quota_watch.py`.
ROTULOS_DE_MEDICION: dict[str, str] = {
    "neon_espacio": "espacio",
    "neon_computo": "cómputo",
    "cloudinary": "créditos del mes",
    "gemini": "llamadas hoy",
    "resend": "mails de hoy",
}


# El plan de cada uno sale del inventario del ADR-0030: si cambia allá, cambia
# acá en el mismo PR.
CATALOGO: tuple[Servicio, ...] = (
    Servicio(
        "neon", "Neon", "La base de datos", "Gratis",
        "https://console.neon.tech", True,
    ),
    Servicio(
        "resend", "Resend", "Los mails", "Gratis",
        "https://resend.com/emails", True,
    ),
    Servicio(
        "gemini", "Gemini", "El asistente y «describí el turno»", "Gratis",
        "https://aistudio.google.com/usage", True,
    ),
    Servicio(
        "cloudinary", "Cloudinary", "Fotos, DNI, selfies y CV", "Gratis",
        "https://console.cloudinary.com", True,
    ),
    Servicio(
        "render", "Render", "El backend", "Free; pasa a Starter (USD 7 por mes) el 31/12",
        "https://dashboard.render.com", False,
        "Las horas gratis del mes mientras siga en Free; desde enero, el ancho de banda.",
        que_mirar_corto="Las horas gratis",
    ),
    Servicio(
        "cloudflare", "Cloudflare", "La web, el dominio y el límite de intentos",
        "Workers Paid, unos USD 5 por mes",
        "https://dash.cloudflare.com", False,
        "Los pedidos del mes del Worker y el aviso de facturación.",
        que_mirar_corto="Los pedidos del mes",
    ),
    Servicio(
        "sentry", "Sentry", "Los errores y el monitor de la base", "Gratis",
        "https://sentry.io", False,
        "Los errores del mes contra el cupo; el gasto extra está en USD 0.",
        que_mirar_corto="Los errores del mes",
    ),
    Servicio(
        "github", "GitHub Actions", "Las pruebas de cada cambio", "Gratis",
        "https://github.com/settings/billing", False,
        "Los minutos del mes; el tope de gasto está en USD 0.",
        que_mirar_corto="Los minutos del mes",
    ),
    Servicio(
        "posthog", "PostHog", "La medición de uso y la grabación de sesiones (ADR-0044)",
        "Gratis", "https://eu.posthog.com", False,
        "Los eventos y las grabaciones del mes contra el cupo; sin tarjeta cargada.",
        que_mirar_corto="Eventos y grabaciones",
    ),
)


@dataclass(frozen=True)
class Medicion:
    """Una lectura de uso de un servicio (Neon tiene dos)."""

    servicio: str  # clave del catálogo
    nombre: str
    porcentaje: float
    detalle: str
    al_tope: str
    rotulo: str | None = None


@dataclass(frozen=True)
class Vencimiento:
    id: UUID
    servicio: str
    concepto: str
    # La primera vez que vence. Si se repite, las siguientes salen de acá.
    vence: date
    nota: str | None = None
    # Sin importe es un recordatorio (el dominio, el fin de una prueba).
    importe: Decimal | None = None
    moneda: Moneda = "USD"
    repite: Repeticion = "no"


def semaforo_de_uso(porcentaje: float, aviso: int, critico: int) -> Semaforo:
    """Mismos cortes que los mails de cupo: amarillo desde el aviso, rojo
    desde el crítico."""
    if porcentaje >= max(critico, aviso):
        return "rojo"
    if porcentaje >= aviso:
        return "amarillo"
    return "verde"


def peor(semaforos: list[Semaforo]) -> Semaforo:
    conocidos = [s for s in semaforos if s in _ORDEN]
    if not conocidos:
        return "sin_dato"
    return max(conocidos, key=lambda s: _ORDEN[s])


def dias_que_faltan(vence: date, hoy: date) -> int:
    return (vence - hoy).days


def _aviso_lejano_aplica(repite: Repeticion) -> bool:
    """Lo mensual está siempre a menos de 30 días de su próxima fecha: con la
    ventana lejana viviría en amarillo y mandaría un mail por mes que no dice
    nada. Le queda sólo la de 7 días."""
    return repite != "mensual"


def semaforo_de_vencimiento(vence: date, hoy: date, repite: Repeticion = "no") -> Semaforo:
    dias = dias_que_faltan(vence, hoy)
    if dias <= AVISO_CERCANO:
        return "rojo"
    if dias <= AVISO_LEJANO and _aviso_lejano_aplica(repite):
        return "amarillo"
    return "verde"


def aviso_que_toca(vence: date, hoy: date, repite: Repeticion = "no") -> int | None:
    """Qué mail corresponde hoy: el de 30 días, el de 7 o ninguno. Algo que se
    carga con menos de 7 días por delante recibe sólo el de 7. Lo ya vencido
    no avisa: queda en rojo en la pantalla. `vence` es la próxima fecha (ver
    `proximo`)."""
    dias = dias_que_faltan(vence, hoy)
    if dias < 0:
        return None
    if dias <= AVISO_CERCANO:
        return AVISO_CERCANO
    if dias <= AVISO_LEJANO and _aviso_lejano_aplica(repite):
        return AVISO_LEJANO
    return None


# --- Lo que se repite --------------------------------------------------------


def _dia_en_mes(anio: int, mes: int, dia: int) -> date:
    """Ese día de ese mes, o el último si el mes no llega (el 31 en febrero
    es el 28 o el 29): algo que vence a fin de mes no se saltea ningún mes."""
    return date(anio, mes, min(dia, calendar.monthrange(anio, mes)[1]))


def _mes_mas(anio: int, mes: int, cuantos: int) -> tuple[int, int]:
    total = anio * 12 + (mes - 1) + cuantos
    return total // 12, total % 12 + 1


def fechas_de(vencimiento: Vencimiento, desde: date, hasta: date) -> list[date]:
    """Los días en que vence entre `desde` y `hasta`, los dos incluidos. Nunca
    antes de su primera fecha: lo cargado hoy no inventa pagos del pasado."""
    primera = vencimiento.vence
    if vencimiento.repite == "no":
        candidatas = [primera]
    elif vencimiento.repite == "mensual":
        anio, mes = max((primera.year, primera.month), (desde.year, desde.month))
        candidatas = []
        while (anio, mes) <= (hasta.year, hasta.month):
            candidatas.append(_dia_en_mes(anio, mes, primera.day))
            anio, mes = _mes_mas(anio, mes, 1)
    else:
        candidatas = [
            _dia_en_mes(anio, primera.month, primera.day)
            for anio in range(max(primera.year, desde.year), hasta.year + 1)
        ]
    return [f for f in candidatas if f >= primera and desde <= f <= hasta]


def proximo(vencimiento: Vencimiento, hoy: date) -> date:
    """La próxima vez que vence, de hoy en adelante. Lo que no se repite vence
    una sola vez: si ya pasó, sigue siendo esa fecha (y queda en rojo)."""
    primera = vencimiento.vence
    if vencimiento.repite == "no" or primera >= hoy:
        return primera
    if vencimiento.repite == "mensual":
        fecha = _dia_en_mes(hoy.year, hoy.month, primera.day)
        if fecha < hoy:
            fecha = _dia_en_mes(*_mes_mas(hoy.year, hoy.month, 1), primera.day)
        return fecha
    fecha = _dia_en_mes(hoy.year, primera.month, primera.day)
    if fecha < hoy:
        fecha = _dia_en_mes(hoy.year + 1, primera.month, primera.day)
    return fecha


def ventana_del_almanaque(hoy: date) -> tuple[date, date]:
    """Del primer día del mes de hace un año al último del mes de acá a dos."""
    desde = date(*_mes_mas(hoy.year, hoy.month, -ALMANAQUE_MESES_ATRAS), 1)
    anio, mes = _mes_mas(hoy.year, hoy.month, ALMANAQUE_MESES_ADELANTE)
    return desde, date(anio, mes, calendar.monthrange(anio, mes)[1])
