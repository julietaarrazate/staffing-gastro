"""El dispositivo de una sesión, tal como se le muestra a su dueña (2026-12-19).

De cada sesión se guarda el `User-Agent` del navegador que la abrió o la
renovó por última vez, y nada más: ni IP ni ubicación. Acá se lo pasa a algo
que una persona reconoce («Chrome en Android») y se decide si dos sesiones
son «el mismo dispositivo».

El criterio es a propósito grueso: navegador y sistema, sin versión. Una
actualización del navegador no convierte a un teléfono en un dispositivo
nuevo. La contracara: otro equipo con el mismo navegador y el mismo sistema
se ve igual que uno conocido.
"""

from dataclasses import dataclass
from datetime import datetime
from uuid import UUID

USER_AGENT_MAX_LENGTH = 255
UNKNOWN_DEVICE = "Dispositivo sin identificar"

# El orden importa: Edge, Opera y Samsung Internet también dicen «Chrome», y
# Chrome también dice «Safari».
_BROWSERS: tuple[tuple[str, str], ...] = (
    ("edg/", "Edge"),
    ("edga/", "Edge"),
    ("edgios/", "Edge"),
    ("opr/", "Opera"),
    ("samsungbrowser/", "Samsung Internet"),
    ("firefox/", "Firefox"),
    ("fxios/", "Firefox"),
    ("crios/", "Chrome"),
    ("chrome/", "Chrome"),
    ("safari/", "Safari"),
)
# Android dice «Linux», y el iPad y el iPhone dicen «Mac OS X».
_SYSTEMS: tuple[tuple[str, str], ...] = (
    ("android", "Android"),
    ("iphone", "iPhone"),
    ("ipad", "iPad"),
    ("windows", "Windows"),
    ("cros", "ChromeOS"),
    ("mac os x", "Mac"),
    ("macintosh", "Mac"),
    ("linux", "Linux"),
)


def clean_user_agent(raw: str | None) -> str | None:
    """El `User-Agent` de un pedido, listo para guardar: sin caracteres de
    control y recortado. `None` si no vino o quedó vacío. Lo manda quien
    arma el pedido: es un dato para mostrar, nunca una prueba de nada."""
    if not raw:
        return None
    cleaned = "".join(ch for ch in raw if ch.isprintable()).strip()
    return cleaned[:USER_AGENT_MAX_LENGTH] or None


def _first_match(text: str, table: tuple[tuple[str, str], ...]) -> str | None:
    return next((name for mark, name in table if mark in text), None)


def device_label(user_agent: str | None) -> str:
    """«Chrome en Android», «Safari en iPhone»… o `UNKNOWN_DEVICE` si del
    `User-Agent` no se saca ni el navegador ni el sistema."""
    text = (user_agent or "").lower()
    browser = _first_match(text, _BROWSERS)
    system = _first_match(text, _SYSTEMS)
    if browser and system:
        return f"{browser} en {system}"
    return browser or system or UNKNOWN_DEVICE


def is_known_device(user_agent: str | None, seen_user_agents: list[str]) -> bool:
    """Si desde un dispositivo así ya se entró a la cuenta: alguno de los
    `User-Agent` vistos da el mismo navegador y sistema. Uno que no se puede
    identificar nunca es conocido."""
    label = device_label(user_agent)
    if label == UNKNOWN_DEVICE:
        return False
    return any(device_label(seen) == label for seen in seen_user_agents)


@dataclass(frozen=True)
class OpenSession:
    """Una sesión abierta de la cuenta, para mostrársela a su dueña. No
    lleva el `jti` ni nada que sirva para usarla."""

    id: UUID
    device: str
    started_at: datetime | None
    last_used_at: datetime | None
    current: bool
