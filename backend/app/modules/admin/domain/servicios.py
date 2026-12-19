"""Los servicios externos de Oído vistos desde el panel: qué tan cerca está
cada uno de su cupo y qué vence pronto (ADR-0030).

Reglas puras. El uso lo trae un puerto; los vencimientos los carga la admin a
mano, porque ningún proveedor los informa de una forma que se pueda leer (el
dominio, una renovación anual, el fin de una prueba gratis).
"""

from dataclasses import dataclass
from datetime import date
from typing import Literal
from uuid import UUID

Semaforo = Literal["verde", "amarillo", "rojo", "sin_dato", "a_mano"]

# Días antes del vencimiento en que sale el mail a la admin.
AVISO_LEJANO = 30
AVISO_CERCANO = 7
# Tope de filas: es una lista que se carga a mano, no un registro.
MAX_VENCIMIENTOS = 100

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
    ),
    Servicio(
        "cloudflare", "Cloudflare", "La web, el dominio y el límite de intentos",
        "Workers Paid, unos USD 5 por mes",
        "https://dash.cloudflare.com", False,
        "Los pedidos del mes del Worker y el aviso de facturación.",
    ),
    Servicio(
        "sentry", "Sentry", "Los errores y el monitor de la base", "Gratis",
        "https://sentry.io", False,
        "Los errores del mes contra el cupo; el gasto extra está en USD 0.",
    ),
    Servicio(
        "github", "GitHub Actions", "Las pruebas de cada cambio", "Gratis",
        "https://github.com/settings/billing", False,
        "Los minutos del mes; el tope de gasto está en USD 0.",
    ),
    Servicio(
        "posthog", "PostHog", "La medición de uso y la grabación de sesiones (ADR-0044)",
        "Gratis", "https://eu.posthog.com", False,
        "Los eventos y las grabaciones del mes contra el cupo; sin tarjeta cargada.",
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


@dataclass(frozen=True)
class Vencimiento:
    id: UUID
    servicio: str
    concepto: str
    vence: date
    nota: str | None = None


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


def semaforo_de_vencimiento(vence: date, hoy: date) -> Semaforo:
    dias = dias_que_faltan(vence, hoy)
    if dias <= AVISO_CERCANO:
        return "rojo"
    if dias <= AVISO_LEJANO:
        return "amarillo"
    return "verde"


def aviso_que_toca(vence: date, hoy: date) -> int | None:
    """Qué mail corresponde hoy: el de 30 días, el de 7 o ninguno. Algo que se
    carga con menos de 7 días por delante recibe sólo el de 7. Lo ya vencido
    no avisa: queda en rojo en la pantalla."""
    dias = dias_que_faltan(vence, hoy)
    if dias < 0:
        return None
    if dias <= AVISO_CERCANO:
        return AVISO_CERCANO
    if dias <= AVISO_LEJANO:
        return AVISO_LEJANO
    return None
