"""Casos de uso del módulo company (perfil del comercio)."""

from uuid import UUID

from app.core.url import imagen_cambiada_es_aceptable
from app.modules.company.application.dtos import UNSET, CompanyProfileData
from app.modules.company.application.locations import sincronizar_local_principal
from app.modules.company.domain.entities import CompanyProfile
from app.modules.company.domain.exceptions import (
    CompanyProfileAlreadyExistsError,
    CompanyProfileNotFoundError,
    ImageNotAcceptedError,
)
from app.modules.company.domain.repositories import (
    CompanyLocationRepository,
    CompanyProfileRepository,
)


class CompanyProfileService:
    """Servicio de aplicación para gestionar el perfil del comercio."""

    def __init__(
        self, profiles: CompanyProfileRepository, locations: CompanyLocationRepository
    ) -> None:
        self._profiles = profiles
        # La dirección del perfil es el local principal (ADR-0063): cada vez
        # que se guarda el perfil, el local se pone al día y, si el lugar
        # cambió, vuelve a revisión.
        self._locations = locations

    async def create_profile(
        self, user_id: UUID, data: CompanyProfileData
    ) -> CompanyProfile:
        """Crea el perfil del comercio. Falla si el usuario ya tiene uno."""
        if await self._profiles.exists_by_user_id(user_id):
            raise CompanyProfileAlreadyExistsError(str(user_id))

        profile = CompanyProfile(user_id=user_id, name=data.name)
        _check_images(profile, data)
        _apply(profile, data)
        saved = await self._profiles.add(profile)
        await sincronizar_local_principal(self._locations, saved)
        return saved

    async def update_profile(
        self, user_id: UUID, data: CompanyProfileData
    ) -> CompanyProfile:
        profile = await self._profiles.get_by_user_id(user_id)
        if profile is None:
            raise CompanyProfileNotFoundError(str(user_id))
        _check_images(profile, data)
        _apply(profile, data)
        saved = await self._profiles.update(profile)
        await sincronizar_local_principal(self._locations, saved)
        return saved

    async def get_my_profile(self, user_id: UUID) -> CompanyProfile:
        profile = await self._profiles.get_by_user_id(user_id)
        if profile is None:
            raise CompanyProfileNotFoundError(str(user_id))
        return profile

    async def get_profile(self, profile_id: UUID) -> CompanyProfile:
        profile = await self._profiles.get_by_id(profile_id)
        if profile is None:
            raise CompanyProfileNotFoundError(str(profile_id))
        return profile


def _check_images(profile: CompanyProfile, data: CompanyProfileData) -> None:
    """Logo y portada sólo se validan si cambian: un comercio con una imagen
    vieja de otro sitio sigue guardando lo demás."""
    nuevas = [(data.logo_url, profile.logo_url)]
    if data.cover_photo_url is not UNSET:
        nuevas.append((data.cover_photo_url, profile.cover_photo_url))
    for nueva, actual in nuevas:
        if not imagen_cambiada_es_aceptable(nueva, actual, profile.user_id):
            raise ImageNotAcceptedError()


def _apply(profile: CompanyProfile, data: CompanyProfileData) -> None:
    """Vuelca los datos editables sobre la entidad (sin tocar métricas)."""
    profile.name = data.name
    profile.logo_url = data.logo_url
    if data.category is not UNSET:
        profile.category = data.category
    if data.description is not UNSET:
        profile.description = data.description
    profile.address = data.address
    profile.city = data.city
    profile.latitude = data.latitude
    profile.longitude = data.longitude
    if data.capacity is not UNSET:
        profile.capacity = data.capacity
    if data.opening_hours is not UNSET:
        profile.opening_hours = data.opening_hours
    if data.cover_photo_url is not UNSET:
        profile.cover_photo_url = data.cover_photo_url
