"""El lugar de un turno normal: un local del comercio (ADR-0063).

El pedido trae el local (`location_id`) y **la dirección se copia de ahí**: lo
que mande la pantalla en dirección, barrio y punto no se usa. Con el
interruptor prendido (`LOCALES_VALIDADOS_OBLIGATORIO`), el local además tiene
que estar validado.

Los locales son del módulo `company`; acá se los ve por un puerto
(`LocalesDelComercio`), con lo mínimo que el turno necesita.
"""

from abc import ABC, abstractmethod
from dataclasses import dataclass
from uuid import UUID

from app.core.geo import haversine_km
from app.modules.shift.domain.exceptions import ShiftPlaceNotAllowedError

# Una app de antes no manda el local: manda la dirección. Se la reconoce si
# es la de un local validado, o si el punto cae a esta distancia de uno.
_CERCA_DEL_LOCAL_KM = 0.1


@dataclass(frozen=True)
class LocalDelComercio:
    id: UUID
    name: str
    address: str
    city: str
    latitude: float
    longitude: float
    validado: bool
    rechazado: bool = False


@dataclass(frozen=True)
class Lugar:
    location_id: UUID | None
    address: str | None
    city: str | None
    latitude: float | None
    longitude: float | None

    def mismo_sitio(self, otro: "Lugar") -> bool:
        return (self.address, self.city, self.latitude, self.longitude) == (
            otro.address,
            otro.city,
            otro.latitude,
            otro.longitude,
        )


class LocalesDelComercio(ABC):
    """Puerto: los locales de un comercio, vistos desde el turno."""

    @abstractmethod
    async def del_comercio(self, company_id: UUID) -> list[LocalDelComercio]:
        """Todos los locales del comercio, en cualquier estado."""


def en_el_local(local: LocalDelComercio) -> Lugar:
    return Lugar(
        location_id=local.id,
        address=local.address,
        city=local.city,
        latitude=local.latitude,
        longitude=local.longitude,
    )


def _texto(valor: str | None) -> str:
    return " ".join((valor or "").split()).casefold()


def _sin_validar(local: LocalDelComercio) -> ShiftPlaceNotAllowedError:
    if local.rechazado:
        return ShiftPlaceNotAllowedError(
            f"No pudimos validar tu local «{local.name}». Corregilo desde tu perfil "
            "y lo volvemos a mirar."
        )
    return ShiftPlaceNotAllowedError(
        f"Tu local «{local.name}» todavía está en revisión. Te avisamos apenas "
        "esté validado y ahí vas a poder publicar."
    )


def _reconocer(locales: list[LocalDelComercio], pedido: Lugar) -> LocalDelComercio | None:
    """El local validado al que corresponde una dirección suelta."""
    validados = [local for local in locales if local.validado]
    if pedido.address:
        for local in validados:
            if _texto(local.address) == _texto(pedido.address) and _texto(local.city) == _texto(
                pedido.city
            ):
                return local
    if pedido.latitude is not None and pedido.longitude is not None:
        for local in validados:
            distancia = haversine_km(
                local.latitude, local.longitude, pedido.latitude, pedido.longitude
            )
            if distancia <= _CERCA_DEL_LOCAL_KM:
                return local
    return None


def resolver_lugar(
    locales: list[LocalDelComercio], pedido: Lugar, *, obligatorio: bool
) -> Lugar:
    """Dónde se hace el turno, según lo que pidió el comercio.

    - Con `location_id`: tiene que ser un local suyo (ajeno o inexistente es
      el mismo error). El lugar se copia del local. Con `obligatorio`, además
      tiene que estar validado.
    - Sin `location_id` (una app de antes): con `obligatorio`, la dirección
      tiene que ser la de un local validado; si no lo es, se rechaza diciendo
      qué hacer. Sin `obligatorio`, queda como vino.
    """
    if pedido.location_id is not None:
        local = next((x for x in locales if x.id == pedido.location_id), None)
        if local is None:
            raise ShiftPlaceNotAllowedError(
                "Ese local no está entre los tuyos. Elegí uno de tu lista."
            )
        if obligatorio and not local.validado:
            raise _sin_validar(local)
        return en_el_local(local)

    if not obligatorio:
        return pedido

    reconocido = _reconocer(locales, pedido)
    if reconocido is not None:
        return en_el_local(reconocido)
    if not locales:
        raise ShiftPlaceNotAllowedError(
            "Para publicar un turno primero cargá la dirección de tu local en el "
            "perfil. La revisamos y te avisamos."
        )
    if not any(local.validado for local in locales):
        raise _sin_validar(locales[0])
    raise ShiftPlaceNotAllowedError(
        "Un turno se publica en uno de tus locales validados. Elegí el local de la lista."
    )


def exigir_un_local_validado(locales: list[LocalDelComercio]) -> None:
    """Un evento puede ser en otro lugar, pero lo pide un comercio al que ya
    se le validó un local (ADR-0063, punto 6)."""
    if any(local.validado for local in locales):
        return
    if not locales:
        raise ShiftPlaceNotAllowedError(
            "Para publicar un evento primero cargá la dirección de tu local en el "
            "perfil. La revisamos y te avisamos."
        )
    raise _sin_validar(locales[0])
