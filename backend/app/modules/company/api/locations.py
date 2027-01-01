"""Rutas de los locales del comercio (ADR-0063): las del comercio
(`/companies/me/locations`) y la cola de administración (`/admin/locations`)."""

import logging
from typing import Annotated
from uuid import UUID

from fastapi import APIRouter, Depends, HTTPException, Response, status

from app.modules.company.api.dependencies import (
    BusinessVerified,
    get_business_verified,
    get_company_location_service,
)
from app.modules.company.api.schemas import (
    CompanyLocationInput,
    CompanyLocationResponse,
    PendingLocationResponse,
    PendingLocationsResponse,
    PendingLocationsSummary,
    RejectLocationInput,
    ReviewedPlace,
)
from app.modules.company.application.locations import (
    CompanyLocationService,
    LocationData,
    PendingLocation,
)
from app.modules.company.domain.exceptions import CompanyProfileNotFoundError
from app.modules.company.domain.locations import (
    CompanyLocationChangedError,
    CompanyLocationNotAllowedError,
    CompanyLocationNotFoundError,
    LocationStatus,
)
from app.modules.identity.api.dependencies import require_roles
from app.modules.identity.domain.entities import User
from app.modules.identity.domain.value_objects import UserRole
from app.modules.notification.api.dependencies import get_notification_repository
from app.modules.notification.domain.entities import Notification
from app.modules.notification.domain.repositories import NotificationRepository
from app.modules.notification.domain.value_objects import NotificationType

logger = logging.getLogger(__name__)

router = APIRouter(prefix="/companies/me/locations", tags=["company-locations"])
admin_router = APIRouter(prefix="/admin/locations", tags=["admin-locations"])

ServiceDep = Annotated[CompanyLocationService, Depends(get_company_location_service)]
EmployerDep = Annotated[User, Depends(require_roles(UserRole.EMPLOYER))]
AdminDep = Annotated[User, Depends(require_roles(UserRole.ADMIN))]
NotificationsDep = Annotated[NotificationRepository, Depends(get_notification_repository)]
BusinessVerifiedDep = Annotated[BusinessVerified, Depends(get_business_verified)]

# Ajeno o inexistente: la misma respuesta (no se revela que existe).
_NOT_FOUND = HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Local no encontrado")
_NO_PROFILE = HTTPException(
    status_code=status.HTTP_404_NOT_FOUND, detail="Todavía no creaste tu perfil de comercio"
)
LOCATION_CHANGED_DETAIL = "El comercio cambió el lugar mientras revisabas. Miralo de nuevo."
# Lo mismo, del lado del comercio: alguien (otra pestaña, o la revisión de
# Oído) tocó el local mientras lo guardaba. No se pisa; se vuelve a abrir.
_CAMBIO_MIENTRAS_TANTO = HTTPException(
    status_code=status.HTTP_409_CONFLICT,
    detail="Tu local cambió mientras lo guardabas. Volvé a abrirlo y probá de nuevo.",
)


def _to_data(payload: CompanyLocationInput) -> LocationData:
    return LocationData(
        name=payload.name,
        address=payload.address,
        city=payload.city,
        latitude=payload.latitude,
        longitude=payload.longitude,
    )


def _unprocessable(exc: Exception) -> HTTPException:
    return HTTPException(status_code=status.HTTP_422_UNPROCESSABLE_ENTITY, detail=str(exc))


# --- El comercio ---


@router.get("", response_model=list[CompanyLocationResponse], summary="Mis locales")
async def list_my_locations(current_user: EmployerDep, service: ServiceDep):
    try:
        return await service.list_mine(current_user.id)
    except CompanyProfileNotFoundError as exc:
        raise _NO_PROFILE from exc


@router.post(
    "",
    response_model=CompanyLocationResponse,
    status_code=status.HTTP_201_CREATED,
    summary="Cargar un local (queda en revisión)",
)
async def add_my_location(
    payload: CompanyLocationInput, current_user: EmployerDep, service: ServiceDep
):
    try:
        return await service.add(current_user.id, _to_data(payload))
    except CompanyProfileNotFoundError as exc:
        raise _NO_PROFILE from exc
    except CompanyLocationChangedError as exc:
        raise _CAMBIO_MIENTRAS_TANTO from exc
    except CompanyLocationNotAllowedError as exc:
        raise _unprocessable(exc) from exc


@router.put(
    "/{location_id}",
    response_model=CompanyLocationResponse,
    summary="Editar un local (si cambia el lugar, vuelve a revisión)",
)
async def edit_my_location(
    location_id: UUID,
    payload: CompanyLocationInput,
    current_user: EmployerDep,
    service: ServiceDep,
):
    try:
        return await service.edit(current_user.id, location_id, _to_data(payload))
    except CompanyProfileNotFoundError as exc:
        raise _NO_PROFILE from exc
    except CompanyLocationNotFoundError as exc:
        raise _NOT_FOUND from exc
    except CompanyLocationChangedError as exc:
        raise _CAMBIO_MIENTRAS_TANTO from exc
    except CompanyLocationNotAllowedError as exc:
        raise _unprocessable(exc) from exc


@router.delete(
    "/{location_id}",
    status_code=status.HTTP_204_NO_CONTENT,
    summary="Borrar un local (el principal no se borra)",
)
async def remove_my_location(location_id: UUID, current_user: EmployerDep, service: ServiceDep):
    try:
        await service.remove(current_user.id, location_id)
    except CompanyProfileNotFoundError as exc:
        raise _NO_PROFILE from exc
    except CompanyLocationNotFoundError as exc:
        raise _NOT_FOUND from exc
    except CompanyLocationNotAllowedError as exc:
        raise _unprocessable(exc) from exc
    return Response(status_code=status.HTTP_204_NO_CONTENT)


# --- Administración ---


def _pending_response(item: PendingLocation, verified: set[UUID]) -> PendingLocationResponse:
    local = item.location
    return PendingLocationResponse(
        id=local.id,
        company_id=local.company_id,
        company_user_id=item.company_user_id,
        company_name=item.company_name,
        business_verified=item.company_user_id in verified,
        company_validated_locations=item.validated_locations,
        name=local.name,
        address=local.address,
        city=local.city,
        latitude=local.latitude,
        longitude=local.longitude,
        is_main=local.is_main,
        status=local.status,
        updated_at=local.updated_at,
    )


async def _notify_decision(item: PendingLocation, notifications: NotificationRepository) -> None:
    """Le avisa al comercio qué pasó con su local. Si el aviso falla, la
    decisión ya quedó guardada y no se deshace."""
    local = item.location
    if local.status == LocationStatus.VALIDADO:
        title = "Local validado"
        message = f"Revisamos tu local «{local.name}» y quedó validado."
    else:
        title = "Revisá tu local"
        message = f"No pudimos validar tu local «{local.name}»."
        if local.rejection_reason:
            message += f" Motivo: {local.rejection_reason}"
        message += " Corregilo desde tu perfil y lo volvemos a mirar."
    try:
        await notifications.add(
            Notification(
                user_id=item.company_user_id,
                type=NotificationType.VERIFICATION_DECIDED,
                title=title,
                message=message,
                link="/profile",
            )
        )
    except Exception:
        logger.exception("No se pudo avisar la decisión del local %s", local.id)


@admin_router.get(
    "/pending",
    response_model=PendingLocationsResponse,
    summary="Locales que esperan validación (admin)",
)
async def list_pending_locations(
    _admin: AdminDep, service: ServiceDep, business_verified: BusinessVerifiedDep
):
    items = await service.pending()
    verified = await business_verified([item.company_user_id for item in items])
    return PendingLocationsResponse(
        total=await service.pending_count(),
        items=[_pending_response(item, verified) for item in items],
    )


@admin_router.get(
    "/pending/summary",
    response_model=PendingLocationsSummary,
    summary="Cuántos locales esperan validación (admin)",
)
async def pending_locations_summary(_admin: AdminDep, service: ServiceDep):
    """El número para el menú y la portada de administración, sin traer la cola."""
    return PendingLocationsSummary(total=await service.pending_count())


@admin_router.post(
    "/{location_id}/validate",
    response_model=PendingLocationResponse,
    summary="Validar un local (admin)",
)
async def validate_location(
    location_id: UUID,
    payload: ReviewedPlace,
    current_user: AdminDep,
    service: ServiceDep,
    notifications: NotificationsDep,
    business_verified: BusinessVerifiedDep,
):
    try:
        item = await service.validate(
            location_id,
            admin_id=current_user.id,
            reviewed=(payload.address, payload.city, payload.latitude, payload.longitude),
        )
    except CompanyLocationNotFoundError as exc:
        raise _NOT_FOUND from exc
    except CompanyLocationChangedError as exc:
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT, detail=LOCATION_CHANGED_DETAIL
        ) from exc
    except CompanyLocationNotAllowedError as exc:
        raise HTTPException(status_code=status.HTTP_409_CONFLICT, detail=str(exc)) from exc
    await _notify_decision(item, notifications)
    return _pending_response(item, await business_verified([item.company_user_id]))


@admin_router.post(
    "/{location_id}/reject",
    response_model=PendingLocationResponse,
    summary="Rechazar un local con su motivo (admin)",
)
async def reject_location(
    location_id: UUID,
    payload: RejectLocationInput,
    current_user: AdminDep,
    service: ServiceDep,
    notifications: NotificationsDep,
    business_verified: BusinessVerifiedDep,
):
    try:
        item = await service.reject(
            location_id,
            admin_id=current_user.id,
            reason=payload.reason,
            reviewed=(payload.address, payload.city, payload.latitude, payload.longitude),
        )
    except CompanyLocationNotFoundError as exc:
        raise _NOT_FOUND from exc
    except CompanyLocationChangedError as exc:
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT, detail=LOCATION_CHANGED_DETAIL
        ) from exc
    except CompanyLocationNotAllowedError as exc:
        raise HTTPException(status_code=status.HTTP_409_CONFLICT, detail=str(exc)) from exc
    await _notify_decision(item, notifications)
    return _pending_response(item, await business_verified([item.company_user_id]))
