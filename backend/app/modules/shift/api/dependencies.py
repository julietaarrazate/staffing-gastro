"""Dependencias de FastAPI del módulo shift."""

from typing import Annotated
from uuid import UUID

from fastapi import BackgroundTasks, Depends, HTTPException, Query, status
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.config import settings
from app.core.database import get_session
from app.modules.application.infrastructure.repositories import (
    SqlAlchemyShiftApplicationRepository,
)
from app.modules.company.api.dependencies import get_company_service
from app.modules.company.application.services import CompanyProfileService
from app.modules.company.domain.exceptions import CompanyProfileNotFoundError
from app.modules.company.infrastructure.repositories import (
    SqlAlchemyCompanyProfileRepository,
)
from app.modules.identity.api.dependencies import get_current_user, require_roles
from app.modules.identity.domain.entities import User
from app.modules.identity.domain.value_objects import UserRole
from app.modules.identity.infrastructure.repositories import SqlAlchemyUserRepository
from app.modules.notification.api.dependencies import get_admin_alerts, get_email_sender
from app.modules.notification.domain.admin_alerts import AdminAlerts
from app.modules.notification.domain.email_sender import EmailSender
from app.modules.notification.infrastructure.repositories import (
    SqlAlchemyNotificationRepository,
)
from app.modules.company.infrastructure.location_repository import (
    SqlAlchemyCompanyLocationRepository,
)
from app.modules.favorite.infrastructure.repositories import SqlAlchemyFavoriteRepository
from app.modules.matching.infrastructure.repositories import (
    SqlAlchemyCandidateRepository,
)
from app.modules.shift.application.services import ShiftService
from app.modules.shift.domain.exceptions import TurnoCambioError
from app.modules.shift.domain.lugar import LocalDelComercio, LocalesDelComercio
from app.modules.shift.domain.nearby import FeedOrigin
from app.modules.shift.infrastructure.repositories import (
    SqlAlchemyInvitacionRepository,
    SqlAlchemyShiftRepository,
)
from app.modules.shift.infrastructure.support_gateway import SupportPaymentReportOpener
from app.modules.subscription.infrastructure.repositories import (
    SqlAlchemySubscriptionRepository,
)
from app.modules.verification.domain.value_objects import ClaimType
from app.modules.verification.infrastructure.repositories import SqlAlchemyClaimRepository
from app.modules.worker.api.dependencies import get_worker_service
from app.modules.worker.application.services import WorkerProfileService
from app.modules.worker.domain.entities import WorkerProfile
from app.modules.worker.domain.exceptions import WorkerProfileNotFoundError
from app.modules.worker.domain.value_objects import WorkerSkill
from app.modules.worker.infrastructure.repositories import (
    SqlAlchemyWorkerProfileRepository,
)


class LocalesDelComercioSql(LocalesDelComercio):
    """Los locales del comercio vistos desde el turno (ADR-0063). Vive en
    `api/` porque cruza al módulo `company` sólo para leer."""

    def __init__(self, session: AsyncSession) -> None:
        self._locations = SqlAlchemyCompanyLocationRepository(session)

    async def del_comercio(self, company_id: UUID) -> list[LocalDelComercio]:
        return [
            LocalDelComercio(
                id=local.id,
                name=local.name,
                address=local.address,
                city=local.city,
                latitude=local.latitude,
                longitude=local.longitude,
                validado=local.validado,
                rechazado=local.status.value == "rechazado",
            )
            for local in await self._locations.list_by_company(company_id)
        ]


def get_shift_service(
    session: Annotated[AsyncSession, Depends(get_session)],
    email_sender: Annotated[EmailSender, Depends(get_email_sender)],
    background_tasks: BackgroundTasks,
    admin_alerts: Annotated[AdminAlerts, Depends(get_admin_alerts)],
) -> ShiftService:
    return ShiftService(
        shifts=SqlAlchemyShiftRepository(session),
        workers=SqlAlchemyWorkerProfileRepository(session),
        companies=SqlAlchemyCompanyProfileRepository(session),
        notifications=SqlAlchemyNotificationRepository(session),
        applications=SqlAlchemyShiftApplicationRepository(session),
        subscriptions=SqlAlchemySubscriptionRepository(session),
        users=SqlAlchemyUserRepository(session),
        email_sender=email_sender,
        # Habilita el aviso a los trabajadores mejor rankeados cerca al
        # publicar un turno (ver `application/tandas.py`).
        candidates=SqlAlchemyCandidateRepository(session),
        favorites=SqlAlchemyFavoriteRepository(session),
        # El email de aceptación sale después de la respuesta.
        run_after_response=background_tasks.add_task,
        reconfirmacion_activa=settings.reconfirmacion_enabled,
        verificacion_obligatoria=settings.verificacion_obligatoria,
        urgente_directo=settings.urgente_directo,
        identity_verified=lambda user_ids: SqlAlchemyClaimRepository(session).verified_user_ids(
            user_ids, ClaimType.DOCUMENTO_VERIFICADO
        ),
        # «No cobré» abre un ticket de pagos en nombre de la persona.
        payment_reports=SupportPaymentReportOpener(session),
        invitaciones=SqlAlchemyInvitacionRepository(session),
        admin_alerts=admin_alerts,
        locales=LocalesDelComercioSql(session),
        locales_obligatorios=settings.locales_validados_obligatorio,
    )


def turno_cambio(exc: TurnoCambioError) -> HTTPException:
    """El 409 de «Voy», «Confirmar» y «Puedo ir ya» a un turno que cambió. Con
    código, para que la app lo vuelva a leer y muestre cómo quedó."""
    return HTTPException(
        status_code=status.HTTP_409_CONFLICT,
        detail={"code": "turno_cambio", "message": str(exc)},
    )


async def get_my_company_id(
    current_user: Annotated[User, Depends(require_roles(UserRole.EMPLOYER))],
    company_service: Annotated[CompanyProfileService, Depends(get_company_service)],
) -> UUID:
    """Resuelve el id del perfil de comercio del empleador autenticado.

    Un comercio debe tener su perfil creado antes de publicar turnos.
    """
    try:
        profile = await company_service.get_my_profile(current_user.id)
    except CompanyProfileNotFoundError as exc:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Primero creá tu perfil de comercio para publicar turnos",
        ) from exc
    return profile.id


async def get_my_worker_profile_id(
    current_user: Annotated[User, Depends(require_roles(UserRole.WORKER))],
    worker_service: Annotated[WorkerProfileService, Depends(get_worker_service)],
) -> UUID:
    """Resuelve el id del perfil de trabajador del usuario autenticado."""
    try:
        profile = await worker_service.get_my_profile(current_user.id)
    except WorkerProfileNotFoundError as exc:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Primero creá tu perfil de trabajador",
        ) from exc
    return profile.id


async def get_my_worker_profile_or_none(
    current_user: Annotated[User, Depends(get_current_user)],
    worker_service: Annotated[WorkerProfileService, Depends(get_worker_service)],
) -> WorkerProfile | None:
    """Perfil del trabajador autenticado, o `None` si no aplica.

    A diferencia de `get_my_worker_profile_id`, nunca tira error: la usa el
    feed (`GET /shifts/feed`) para filtrar por relevancia sin romperle la
    pantalla a nadie que no sea trabajador con perfil completo (comercio,
    trabajador recién registrado sin perfil todavía, etc. simplemente no
    filtran). FastAPI la resuelve una sola vez por pedido aunque la usen
    varias dependencias (rubros y zona): una consulta, no dos."""
    if current_user.role != UserRole.WORKER:
        return None
    try:
        return await worker_service.get_my_profile(current_user.id)
    except WorkerProfileNotFoundError:
        return None


async def get_my_worker_skills(
    profile: Annotated[WorkerProfile | None, Depends(get_my_worker_profile_or_none)],
) -> list[WorkerSkill] | None:
    """Rubros del perfil del trabajador autenticado, o `None` si no aplica
    (no es trabajador, no tiene perfil o no eligió ninguno)."""
    if profile is None:
        return None
    return profile.skills or None


async def get_feed_origin(
    profile: Annotated[WorkerProfile | None, Depends(get_my_worker_profile_or_none)],
    latitude: Annotated[float | None, Query(ge=-90, le=90)] = None,
    longitude: Annotated[float | None, Query(ge=-180, le=180)] = None,
) -> FeedOrigin | None:
    """Desde dónde se mide «cerca» en `GET /shifts/feed`.

    Por orden:

    1. `latitude`/`longitude` en la query: un punto de búsqueda. Lo manda la
       búsqueda del asistente ("turnos en Palermo") con el centro de la zona
       que la persona escribió. NO es para la posición del dispositivo
       ("Estoy acá", el GPS del mapa): ésa no sale del teléfono para armar el
       feed.
    2. "Disponible ahora" prendido y vigente (ADR-0043): la posición que la
       persona compartió al prenderlo. Es el mismo punto desde el que ya miden
       el aviso «Turno cerca tuyo» y los recomendados (ADR-0014), así que el
       aviso y el Inicio miran el mismo lugar. Al apagarlo o al vencer
       (`WorkerProfile.available_now_position` devuelve `None`) se vuelve solo
       al punto 3. La ciudad sigue siendo la del perfil, igual que en el
       aviso: sólo decide por los turnos que no tienen coordenadas.
    3. La zona del perfil del trabajador (coordenadas y ciudad).

    Quien no es trabajador o no tiene perfil no tiene origen (`None`) y ve
    todo, como siempre."""
    if latitude is not None and longitude is not None:
        return FeedOrigin(latitude=latitude, longitude=longitude)
    if profile is None:
        return None
    live = profile.available_now_position
    if live is not None:
        return FeedOrigin(latitude=live[0], longitude=live[1], city=profile.city)
    return FeedOrigin(
        latitude=profile.latitude, longitude=profile.longitude, city=profile.city
    )


FeedOriginDep = Annotated[FeedOrigin | None, Depends(get_feed_origin)]
