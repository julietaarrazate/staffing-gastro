"""Rutas HTTP del módulo company (perfil del comercio)."""

from typing import Annotated
from uuid import UUID

from fastapi import APIRouter, Depends, HTTPException, status

from app.core.url import MENSAJE_IMAGEN_NO_ACEPTADA
from app.modules.company.api.dependencies import (
    AssignedWorkerRelation,
    get_assigned_worker_relation,
    get_company_service,
    get_user_repository,
)
from app.modules.company.api.schemas import (
    CompanyProfileInput,
    CompanyProfileResponse,
)
from app.modules.company.application.dtos import UNSET, CompanyProfileData
from app.modules.company.application.services import CompanyProfileService
from app.modules.company.domain.entities import CompanyProfile
from app.modules.company.domain.exceptions import (
    CompanyProfileAlreadyExistsError,
    CompanyProfileNotFoundError,
    ImageNotAcceptedError,
)
from app.modules.company.domain.locations import CompanyLocationChangedError
from app.modules.identity.api.dependencies import get_current_user, require_roles
from app.modules.identity.domain.entities import User
from app.modules.identity.domain.repositories import UserRepository
from app.modules.identity.domain.value_objects import UserRole

_IMAGE_NOT_ACCEPTED = HTTPException(
    status_code=422, detail=MENSAJE_IMAGEN_NO_ACEPTADA
)
# El perfil se guardó, pero su local principal cambió en el mismo momento
# (otra pestaña, o la revisión de Oído) y no se pisa (ADR-0063).
_LOCAL_CAMBIO = HTTPException(
    status_code=409,
    detail="Tu local cambió mientras guardabas. Volvé a abrir tu perfil y probá de nuevo.",
)

router = APIRouter(prefix="/companies", tags=["companies"])

ServiceDep = Annotated[CompanyProfileService, Depends(get_company_service)]
UsersDep = Annotated[UserRepository, Depends(get_user_repository)]
EmployerDep = Annotated[User, Depends(require_roles(UserRole.EMPLOYER))]
AssignedDep = Annotated[AssignedWorkerRelation, Depends(get_assigned_worker_relation)]


_CAMPOS_PARCIALES = (
    "cover_photo_url",
    "category",
    "description",
    "capacity",
    "opening_hours",
)


def _to_data(payload: CompanyProfileInput) -> CompanyProfileData:
    fields = payload.model_dump()
    # "No vino" y "vino en null" no son lo mismo: lo que no vino no se toca
    # (foto del local, rubro, descripción, capacidad y horarios).
    for campo in _CAMPOS_PARCIALES:
        if campo not in payload.model_fields_set:
            fields[campo] = UNSET
    return CompanyProfileData(**fields)


async def _to_response(
    profile: CompanyProfile, users: UserRepository, *, with_owner: bool = True
) -> CompanyProfileResponse:
    """`with_owner` en falso: el nombre del titular de la cuenta no viaja
    (no se busca siquiera). Ver `_sees_owner`."""
    response = CompanyProfileResponse.model_validate(profile)
    if with_owner:
        user = await users.get_by_id(profile.user_id)
        response.owner_full_name = user.full_name if user else None
    return response


async def _sees_owner(user: User, profile: CompanyProfile, assigned: AssignedWorkerRelation) -> bool:
    """¿Puede ver el nombre del titular? El propio comercio, la admin y quien
    trabaja y está asignado o confirmado en un turno vigente de ese comercio
    (regla del 2026-12-19). Para el resto la ficha pública muestra sólo el
    nombre del comercio: el del titular es el de una persona."""
    if user.id == profile.user_id or user.role == UserRole.ADMIN:
        return True
    return user.role == UserRole.WORKER and await assigned.exists(user.id, profile.id)


@router.post(
    "/me/profile",
    response_model=CompanyProfileResponse,
    status_code=status.HTTP_201_CREATED,
    summary="Crear mi perfil de comercio",
)
async def create_my_profile(
    payload: CompanyProfileInput, current_user: EmployerDep, service: ServiceDep, users: UsersDep
):
    try:
        profile = await service.create_profile(current_user.id, _to_data(payload))
    except ImageNotAcceptedError as exc:
        raise _IMAGE_NOT_ACCEPTED from exc
    except CompanyLocationChangedError as exc:
        raise _LOCAL_CAMBIO from exc
    except CompanyProfileAlreadyExistsError as exc:
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail="El perfil de comercio ya existe",
        ) from exc
    return await _to_response(profile, users)


@router.get(
    "/me/profile",
    response_model=CompanyProfileResponse,
    summary="Ver mi perfil de comercio",
)
async def get_my_profile(current_user: EmployerDep, service: ServiceDep, users: UsersDep):
    try:
        profile = await service.get_my_profile(current_user.id)
    except CompanyProfileNotFoundError as exc:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Todavía no creaste tu perfil de comercio",
        ) from exc
    return await _to_response(profile, users)


@router.put(
    "/me/profile",
    response_model=CompanyProfileResponse,
    summary="Actualizar mi perfil de comercio",
)
async def update_my_profile(
    payload: CompanyProfileInput, current_user: EmployerDep, service: ServiceDep, users: UsersDep
):
    try:
        profile = await service.update_profile(current_user.id, _to_data(payload))
    except ImageNotAcceptedError as exc:
        raise _IMAGE_NOT_ACCEPTED from exc
    except CompanyLocationChangedError as exc:
        raise _LOCAL_CAMBIO from exc
    except CompanyProfileNotFoundError as exc:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Todavía no creaste tu perfil de comercio",
        ) from exc
    return await _to_response(profile, users)


@router.get(
    "/{profile_id}",
    response_model=CompanyProfileResponse,
    summary="Ver el perfil público de un comercio",
)
async def get_profile(
    profile_id: UUID,
    service: ServiceDep,
    users: UsersDep,
    assigned: AssignedDep,
    current_user: Annotated[User, Depends(get_current_user)],
):
    try:
        profile = await service.get_profile(profile_id)
    except CompanyProfileNotFoundError as exc:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Perfil no encontrado",
        ) from exc
    # La cuenta se dio de baja: su perfil ya no existe para nadie (la fila
    # queda sólo porque de ella cuelgan los turnos que alguien trabajó).
    owner = await users.get_by_id(profile.user_id)
    if owner is None or owner.is_deleted:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Perfil no encontrado",
        )
    return await _to_response(
        profile, users, with_owner=await _sees_owner(current_user, profile, assigned)
    )
