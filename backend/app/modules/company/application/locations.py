"""Casos de uso de los locales del comercio (ADR-0063)."""

from collections.abc import Awaitable, Callable
from dataclasses import dataclass
from datetime import datetime, timezone
from uuid import UUID

from app.modules.company.domain.entities import CompanyProfile
from app.modules.company.domain.exceptions import CompanyProfileNotFoundError
from app.modules.company.domain.locations import (
    MAX_LOCALES_POR_COMERCIO,
    MAX_NOMBRE,
    CompanyLocation,
    CompanyLocationChangedError,
    CompanyLocationNotAllowedError,
    CompanyLocationNotFoundError,
    LocationStatus,
)
from app.modules.company.domain.repositories import (
    CompanyLocationRepository,
    CompanyProfileRepository,
)


@dataclass(frozen=True)
class LocationData:
    name: str
    address: str
    city: str
    latitude: float
    longitude: float


# Dirección, barrio, latitud y longitud que quien revisa tenía a la vista.
ReviewedPlace = tuple[str, str, float, float]

# Cuántas veces se vuelve a leer y a decidir cuando otro pedido cambió el
# local en el medio.
_REINTENTOS = 3

# Tope de renglones de la cola de administración.
_MAX_EN_COLA = 200

# Qué cuentas de comercio (`CompanyProfile.user_id`) tienen el negocio
# verificado (ADR-0013). Es un puerto: `company` no conoce a `verification`.
BusinessVerified = Callable[[list[UUID]], Awaitable[set[UUID]]]

NEGOCIO_SIN_VERIFICAR = "Este negocio todavía no está verificado. Falta su constancia."


@dataclass(frozen=True)
class PendingLocation:
    """Un local de la cola de administración, con lo que hace falta para
    decidir: de qué comercio es y de quién es la cuenta."""

    location: CompanyLocation
    company_name: str
    company_user_id: UUID
    # Cuántos locales ya tiene validados ese comercio (sin contar éste).
    validated_locations: int = 0
    # Con el negocio verificado el local está listo para decidir; sin eso,
    # espera la constancia y no se puede validar.
    business_verified: bool = False


@dataclass(frozen=True)
class PendingQueue:
    """La cola: primero los listos y después los que esperan la constancia."""

    items: list[PendingLocation]
    ready: int
    waiting_verification: int


async def sincronizar_local_principal(
    locations: CompanyLocationRepository, profile: CompanyProfile
) -> CompanyLocation | None:
    """La dirección del perfil ES el local principal (ADR-0063, punto 5).

    Se llama después de guardar el perfil. Si el perfil tiene el lugar
    completo, crea el local principal (en revisión) o lo muda; si el lugar
    cambió, el local vuelve a revisión. Sin dirección o sin barrio no toca
    nada: no hay qué validar.

    Si llega la dirección escrita pero **sin el punto** y ya hay un local
    principal, el local toma la dirección nueva, conserva su punto y vuelve a
    revisión: el perfil no puede mostrar una dirección que nadie miró al lado
    de un local que dice «validado»."""
    if not (profile.address and profile.address.strip() and profile.city and profile.city.strip()):
        return None
    sin_punto = profile.latitude is None or profile.longitude is None
    # Si otro pedido tocó el principal en el medio (dos «Guardar» seguidos, o la
    # administración que justo lo validó), se vuelve a leer y se decide de
    # nuevo sobre lo que hay: no se pisa una validación ni se crea un segundo
    # principal.
    for _intento in range(_REINTENTOS):
        existentes = await locations.list_by_company(profile.id)
        principal = next((local for local in existentes if local.is_main), None)
        if sin_punto and principal is None:
            return None
        try:
            if principal is None:
                return await locations.add(
                    CompanyLocation(
                        company_id=profile.id,
                        name=profile.city.strip()[:MAX_NOMBRE],
                        address=profile.address,
                        city=profile.city,
                        latitude=profile.latitude,
                        longitude=profile.longitude,
                        is_main=True,
                    )
                )
            lugar = {
                "address": profile.address,
                "city": profile.city,
                "latitude": principal.latitude if sin_punto else profile.latitude,
                "longitude": principal.longitude if sin_punto else profile.longitude,
            }
            # Guardar el perfil sin tocar la dirección no mueve el local: uno
            # rechazado no vuelve solo a la cola por cambiar la descripción.
            if principal.esta_exactamente_en(**lugar):
                return principal
            antes = (principal.address, principal.city, principal.latitude, principal.longitude)
            estado = principal.status
            principal.mudar(**lugar)
            # Un local validado al que le corrieron el punto unos metros queda
            # como se validó: no hay nada que guardar.
            if principal.status == estado and principal.esta_exactamente_en(
                address=antes[0], city=antes[1], latitude=antes[2], longitude=antes[3]
            ):
                return principal
            return await locations.update(principal)
        except CompanyLocationChangedError:
            continue
    raise CompanyLocationChangedError(str(profile.id))


class CompanyLocationService:
    def __init__(
        self,
        profiles: CompanyProfileRepository,
        locations: CompanyLocationRepository,
        business_verified: BusinessVerified,
    ) -> None:
        self._profiles = profiles
        self._locations = locations
        self._business_verified = business_verified

    async def _profile(self, user_id: UUID) -> CompanyProfile:
        profile = await self._profiles.get_by_user_id(user_id)
        if profile is None:
            raise CompanyProfileNotFoundError(str(user_id))
        return profile

    async def _own(self, profile: CompanyProfile, location_id: UUID) -> CompanyLocation:
        location = await self._locations.get(location_id)
        # Ajeno o inexistente: la misma respuesta.
        if location is None or location.company_id != profile.id:
            raise CompanyLocationNotFoundError(str(location_id))
        return location

    async def _llevar_al_perfil(self, profile: CompanyProfile, location: CompanyLocation) -> None:
        """El principal y la dirección del perfil son el mismo dato."""
        if not location.is_main:
            return
        profile.address = location.address
        profile.city = location.city
        profile.latitude = location.latitude
        profile.longitude = location.longitude
        await self._profiles.update(profile)

    async def list_mine(self, user_id: UUID) -> list[CompanyLocation]:
        profile = await self._profile(user_id)
        return await self._locations.list_by_company(profile.id)

    async def add(self, user_id: UUID, data: LocationData) -> CompanyLocation:
        profile = await self._profile(user_id)
        # Dos pedidos a la vez cargando el primer local: el segundo choca con
        # «un solo principal por comercio», vuelve a leer y entra como sucursal
        # (o se rechaza por repetido, si era el mismo lugar).
        for _intento in range(_REINTENTOS):
            existentes = await self._locations.list_by_company(profile.id)
            if len(existentes) >= MAX_LOCALES_POR_COMERCIO:
                raise CompanyLocationNotAllowedError(
                    f"Podés cargar hasta {MAX_LOCALES_POR_COMERCIO} locales. "
                    "Si necesitás más, escribinos desde Soporte."
                )
            for otro in existentes:
                if otro.es_el_mismo_lugar(
                    address=data.address,
                    city=data.city,
                    latitude=data.latitude,
                    longitude=data.longitude,
                ):
                    raise CompanyLocationNotAllowedError(
                        f"Ya tenés cargado ese lugar: es «{otro.name}»."
                    )
            location = CompanyLocation(
                company_id=profile.id,
                name=data.name,
                address=data.address,
                city=data.city,
                latitude=data.latitude,
                longitude=data.longitude,
                # El primero que se carga es el principal.
                is_main=not any(otro.is_main for otro in existentes),
            )
            try:
                saved = await self._locations.add(location)
            except CompanyLocationChangedError:
                continue
            await self._llevar_al_perfil(profile, saved)
            return saved
        raise CompanyLocationChangedError(str(profile.id))

    async def edit(self, user_id: UUID, location_id: UUID, data: LocationData) -> CompanyLocation:
        profile = await self._profile(user_id)
        location = await self._own(profile, location_id)
        location.renombrar(data.name)
        location.mudar(
            address=data.address,
            city=data.city,
            latitude=data.latitude,
            longitude=data.longitude,
        )
        saved = await self._locations.update(location)
        await self._llevar_al_perfil(profile, saved)
        return saved

    async def remove(self, user_id: UUID, location_id: UUID) -> None:
        profile = await self._profile(user_id)
        location = await self._own(profile, location_id)
        if location.is_main:
            raise CompanyLocationNotAllowedError(
                "El local principal no se borra. Si te mudaste, cambiale la dirección."
            )
        await self._locations.delete(location.id)

    # --- Administración ---

    async def pending(self) -> PendingQueue:
        """Los locales en revisión, cada uno marcado como listo o esperando la
        constancia (se calcula al leer, no se guarda). El orden y las cuentas
        se arman sobre todos antes de cortar la lista: así cien locales sin
        constancia no dejan afuera a uno que ya se puede decidir."""
        en_revision = await self._locations.list_by_status(LocationStatus.EN_REVISION, limit=None)
        comercios = list({local.company_id for local in en_revision})
        perfiles = await self._profiles.list_by_ids(comercios)
        verificados = await self._business_verified([p.user_id for p in perfiles.values()])
        validados = await self._locations.validated_count_by_company(comercios)
        items = [
            PendingLocation(
                location=local,
                company_name=perfiles[local.company_id].name,
                company_user_id=perfiles[local.company_id].user_id,
                validated_locations=validados.get(local.company_id, 0),
                business_verified=perfiles[local.company_id].user_id in verificados,
            )
            for local in en_revision
            if local.company_id in perfiles
        ]
        # Estable: dentro de cada grupo queda el que hace más que espera.
        items.sort(key=lambda item: not item.business_verified)
        ready = sum(item.business_verified for item in items)
        return PendingQueue(
            items=items[:_MAX_EN_COLA], ready=ready, waiting_verification=len(items) - ready
        )

    async def _for_review(
        self, location_id: UUID, reviewed: ReviewedPlace
    ) -> tuple[CompanyLocation, CompanyProfile]:
        location = await self._locations.get(location_id)
        if location is None:
            raise CompanyLocationNotFoundError(str(location_id))
        profile = await self._profiles.get_by_id(location.company_id)
        if profile is None:
            raise CompanyLocationNotFoundError(str(location_id))
        # Lo que se decide es lo que se miró. Si el comercio cambió el lugar
        # mientras tanto, no se valida (ni se rechaza) lo que nadie vio.
        if reviewed != (location.address, location.city, location.latitude, location.longitude):
            raise CompanyLocationChangedError(str(location_id))
        return location, profile

    async def validate(
        self, location_id: UUID, *, admin_id: UUID, reviewed: ReviewedPlace
    ) -> PendingLocation:
        location, profile = await self._for_review(location_id, reviewed)
        location.validar(admin_id=admin_id, now=datetime.now(timezone.utc))
        # Un lugar de un negocio sin verificar no se valida, lo mire quien lo
        # mire (ADR-0063). Rechazarlo sí se puede.
        if profile.user_id not in await self._business_verified([profile.user_id]):
            raise CompanyLocationNotAllowedError(NEGOCIO_SIN_VERIFICAR)
        saved = await self._locations.update(location)
        return PendingLocation(saved, profile.name, profile.user_id, business_verified=True)

    async def reject(
        self, location_id: UUID, *, admin_id: UUID, reason: str, reviewed: ReviewedPlace
    ) -> PendingLocation:
        location, profile = await self._for_review(location_id, reviewed)
        location.rechazar(admin_id=admin_id, reason=reason, now=datetime.now(timezone.utc))
        saved = await self._locations.update(location)
        verificados = await self._business_verified([profile.user_id])
        return PendingLocation(
            saved,
            profile.name,
            profile.user_id,
            business_verified=profile.user_id in verificados,
        )
