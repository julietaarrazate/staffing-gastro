"""Locales del comercio (ADR-0063): el lugar donde se hace un turno normal.

Un local nace **en revisión**. Lo valida una persona del equipo desde
administración. Si después le cambian la dirección o el punto, vuelve a
revisión: lo que se validó era otro lugar. Cambiarle el nombre no.

El **local principal** es la dirección del perfil del comercio: son el mismo
dato (ver `CompanyProfileService`), para que lo que hoy lee la dirección del
perfil (mapa, «cerca», ficha pública) siga andando.
"""

from dataclasses import dataclass, field
from datetime import datetime
from enum import Enum
from uuid import UUID, uuid4

from app.core.geo import haversine_km

# Tope técnico, no comercial: cuántos locales entran en un plan es otra
# decisión y no vive acá. Esto sólo evita que una cuenta llene la cola de
# revisión.
MAX_LOCALES_POR_COMERCIO = 20

# Mover el punto menos que esto no es «otro lugar»: buscar dos veces la misma
# dirección devuelve puntos que difieren en metros.
_MISMO_PUNTO_KM = 0.03

MAX_NOMBRE = 60
MAX_MOTIVO = 300


class LocationStatus(str, Enum):
    EN_REVISION = "en_revision"
    VALIDADO = "validado"
    RECHAZADO = "rechazado"


class CompanyLocationError(Exception):
    """Base de los errores de locales. El mensaje se le muestra al comercio."""


class CompanyLocationNotFoundError(CompanyLocationError):
    """El local no existe o es de otro comercio (no se distingue)."""


class CompanyLocationNotAllowedError(CompanyLocationError):
    """La operación no se puede hacer sobre ese local."""


class CompanyLocationChangedError(CompanyLocationError):
    """El local cambió desde que se leyó: el comercio lo mudó mientras alguien
    lo revisaba (lo que se iba a decidir era sobre otra dirección), o la
    administración lo decidió mientras el comercio lo editaba. No se pisa."""


def _texto(valor: str) -> str:
    """Para comparar direcciones: sin mayúsculas ni espacios de más."""
    return " ".join(valor.split()).casefold()


def _limpio(valor: str) -> str:
    return " ".join(valor.split())


@dataclass
class CompanyLocation:
    company_id: UUID
    name: str
    address: str
    city: str
    latitude: float
    longitude: float
    is_main: bool = False
    status: LocationStatus = LocationStatus.EN_REVISION
    rejection_reason: str | None = None
    reviewed_at: datetime | None = None
    reviewed_by: UUID | None = None

    id: UUID = field(default_factory=uuid4)
    created_at: datetime | None = None
    updated_at: datetime | None = None
    # Con qué versión se leyó. El guardado la compara con la de la base: si
    # alguien lo cambió en el medio (el comercio lo mudó mientras lo
    # validaban, o al revés), no se pisa (como en los turnos, ADR-0016).
    version: int = 1

    def __post_init__(self) -> None:
        self.name = _limpio(self.name)
        self.address = _limpio(self.address)
        self.city = _limpio(self.city)
        if not self.name:
            raise CompanyLocationNotAllowedError("Ponele un nombre al local.")
        if not self.address or not self.city:
            raise CompanyLocationNotAllowedError("Al local le falta la dirección o el barrio.")

    @property
    def validado(self) -> bool:
        return self.status == LocationStatus.VALIDADO

    def es_el_mismo_lugar(
        self, *, address: str, city: str, latitude: float, longitude: float
    ) -> bool:
        """Misma dirección escrita, mismo barrio y el punto a metros."""
        if _texto(address) != _texto(self.address) or _texto(city) != _texto(self.city):
            return False
        return haversine_km(self.latitude, self.longitude, latitude, longitude) <= _MISMO_PUNTO_KM

    def esta_exactamente_en(
        self, *, address: str, city: str, latitude: float, longitude: float
    ) -> bool:
        """El lugar guardado es ése, sin ninguna diferencia (ni de metros)."""
        return (_limpio(address), _limpio(city), latitude, longitude) == (
            self.address,
            self.city,
            self.latitude,
            self.longitude,
        )

    def renombrar(self, name: str) -> None:
        name = _limpio(name)
        if not name:
            raise CompanyLocationNotAllowedError("Ponele un nombre al local.")
        self.name = name

    def mudar(self, *, address: str, city: str, latitude: float, longitude: float) -> bool:
        """Cambia el lugar. Devuelve si volvió a revisión (o sea, si era otro
        lugar). Un local rechazado que se corrige también vuelve a revisión,
        aunque sólo le hayan movido el punto unos metros: alguien tiene que
        mirarlo de nuevo.

        **Un local validado no se corre de a poco.** Si lo que llega es «el
        mismo lugar» (misma dirección y el punto a metros), queda guardado lo
        que se validó, letra por letra y con su punto. Si se guardara el punto
        nuevo, la tolerancia se mediría cada vez contra el último y, de a
        treinta metros, un local validado terminaría a kilómetros sin que
        nadie lo volviera a mirar."""
        address, city = _limpio(address), _limpio(city)
        if not address or not city:
            raise CompanyLocationNotAllowedError("Al local le falta la dirección o el barrio.")
        mismo = self.es_el_mismo_lugar(
            address=address, city=city, latitude=latitude, longitude=longitude
        )
        if mismo and self.status == LocationStatus.VALIDADO:
            return False
        self.address, self.city = address, city
        self.latitude, self.longitude = latitude, longitude
        if mismo and self.status == LocationStatus.EN_REVISION:
            return False
        self.status = LocationStatus.EN_REVISION
        self.rejection_reason = None
        self.reviewed_at = None
        self.reviewed_by = None
        return True

    def validar(self, *, admin_id: UUID, now: datetime) -> None:
        if self.status != LocationStatus.EN_REVISION:
            raise CompanyLocationNotAllowedError("Ese local ya no está en revisión.")
        self.status = LocationStatus.VALIDADO
        self.rejection_reason = None
        self.reviewed_at = now
        self.reviewed_by = admin_id

    def rechazar(self, *, admin_id: UUID, reason: str, now: datetime) -> None:
        if self.status != LocationStatus.EN_REVISION:
            raise CompanyLocationNotAllowedError("Ese local ya no está en revisión.")
        reason = _limpio(reason)
        if not reason:
            raise CompanyLocationNotAllowedError("Decile al comercio por qué no se validó.")
        self.status = LocationStatus.RECHAZADO
        self.rejection_reason = reason[:MAX_MOTIVO]
        self.reviewed_at = now
        self.reviewed_by = admin_id
