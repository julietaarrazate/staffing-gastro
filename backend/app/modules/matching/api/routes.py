"""Rutas HTTP del módulo matching (top de candidatos recomendados y mapa de búsqueda)."""

from typing import Annotated
from uuid import UUID

from fastapi import APIRouter, Depends, HTTPException, Query, status

from app.core.paginacion import OffsetDep
from app.core.config import settings
from app.core.rate_limit import RateLimiter
from app.modules.identity.api.dependencies import (
    EMAIL_NOT_CONFIRMED_CODE,
    EMAIL_NOT_CONFIRMED_MESSAGE,
    require_roles,
)
from app.modules.identity.domain.cuentas_de_prueba import arenero_de
from app.modules.identity.domain.entities import User
from app.modules.identity.domain.value_objects import UserRole
from app.modules.matching.api.dependencies import get_matching_service
from app.modules.matching.api.schemas import CandidateMatchResponse, WorkerMapResponse
from app.modules.matching.application.services import MatchingService
from app.modules.shift.api.dependencies import get_my_company_id
from app.modules.shift.domain.exceptions import ShiftNotFoundError
from app.modules.verification.api.dependencies import get_verification_service
from app.modules.verification.application.services import VerificationService
from app.modules.worker.api.dependencies import (
    EmployerWorkerRelation,
    get_employer_worker_relation,
)
from app.modules.worker.domain.nombre_visible import nombre_visible
from app.modules.worker.domain.value_objects import WorkerSkill

router = APIRouter(prefix="/shifts", tags=["matching"])
search_router = APIRouter(prefix="/matching", tags=["matching"])

ServiceDep = Annotated[MatchingService, Depends(get_matching_service)]
VerificationDep = Annotated[VerificationService, Depends(get_verification_service)]
CompanyIdDep = Annotated[UUID, Depends(get_my_company_id)]
EmployerDep = Annotated[User, Depends(require_roles(UserRole.EMPLOYER))]
# El admin puede explorar el mapa de trabajadores en modo sólo-lectura (mismo
# pedido de Julieta que "Ver como", pero sin tener que impersonar a nadie
# puntual) — sólo se relaja acá, no en `/candidates` (asignar sigue siendo
# exclusivo del comercio dueño del turno, vía `get_my_company_id`).
EmployerOrAdminDep = Annotated[
    User, Depends(require_roles(UserRole.EMPLOYER, UserRole.ADMIN))
]
RelationDep = Annotated[EmployerWorkerRelation, Depends(get_employer_worker_relation)]
# «Buscar personas» pide de a 50 (`frontend/app/search/page.tsx`); antes el
# servidor aceptaba 100 por pedido y 200 km de radio, que la pantalla no usa.
LimitDep = Annotated[int, Query(ge=1, le=50)]

# Quién puede buscar personas (auditoría antes de la beta, W1 / decisión C20):
# antes alcanzaba con registrarse como comercio. Ahora hace falta el mail
# confirmado y el perfil del local, y hay un tope de búsquedas por cuenta.
# El tope no impide recorrer la lista (con pocas búsquedas se la ve entera):
# frena a quien la pide sin parar. Lo que cuida a las personas es quién puede
# buscar y que el apellido no viaje (`worker/domain/nombre_visible.py`).
SEARCH_NEEDS_COMPANY_DETAIL = "Primero creá el perfil de tu local para buscar personas."
_search_per_account = RateLimiter(
    max_attempts=30, window_seconds=600, name="worker_search"
)
_search_per_account_per_day = RateLimiter(
    max_attempts=200,
    window_seconds=86_400,
    name="worker_search_day",
    exceeded_message="Hoy ya hiciste muchas búsquedas. Probá de nuevo mañana.",
)


async def require_people_search(
    current_user: EmployerOrAdminDep, relation: RelationDep
) -> User:
    """Quien busca personas: admin, o un comercio con el mail confirmado y el
    perfil de su local creado. Cuenta contra el tope de búsquedas."""
    if current_user.role != UserRole.ADMIN:
        if current_user.email_confirmation_required:
            raise HTTPException(
                status_code=status.HTTP_403_FORBIDDEN,
                detail={
                    "code": EMAIL_NOT_CONFIRMED_CODE,
                    "message": EMAIL_NOT_CONFIRMED_MESSAGE,
                },
            )
        if not await relation.has_company(current_user.id):
            raise HTTPException(
                status_code=status.HTTP_400_BAD_REQUEST,
                detail=SEARCH_NEEDS_COMPANY_DETAIL,
            )
        key = str(current_user.id)
        if _search_per_account_per_day.is_exceeded(key):
            _search_per_account_per_day.reject(key)
        _search_per_account.check(key)
        _search_per_account_per_day.record(key)
    return current_user


PeopleSearchDep = Annotated[User, Depends(require_people_search)]


@router.get(
    "/{shift_id}/candidates",
    response_model=list[CandidateMatchResponse],
    summary="Top de candidatos recomendados para un turno propio",
)
async def get_top_candidates(
    shift_id: UUID,
    company_id: CompanyIdDep,
    current_user: EmployerDep,
    service: ServiceDep,
    verification: VerificationDep,
    relation: RelationDep,
    limit: Annotated[int, Query(ge=1, le=50)] = 10,
):
    try:
        # Arenero (ADR-0049): un comercio de prueba sólo ve trabajadores de
        # prueba recomendados, y uno real sólo reales.
        results = await service.get_top_candidates(
            shift_id, company_id, limit=limit, arenero=current_user.is_test_account
        )
    except ShiftNotFoundError as exc:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND, detail="Turno no encontrado"
        ) from exc
    # Enriquecemos con "Identidad verificada" (dominio Identity, por puerto):
    # el matching no sabe de identidad; se compone acá, en la capa API.
    verified = await verification.verified_user_ids([r.user_id for r in results])
    # El nombre completo, sólo de quien ya tuvo trato con este comercio.
    known = await relation.company_with_full_name(company_id, [r.profile_id for r in results])
    responses: list[CandidateMatchResponse] = []
    for r in results:
        response = CandidateMatchResponse.model_validate(r)
        response.full_name = nombre_visible(r.full_name, hay_trato=r.profile_id in known)
        response.identidad_verificada = r.user_id in verified
        response.falta_verificar = (
            settings.verificacion_obligatoria and not response.identidad_verificada
        )
        responses.append(response)
    # Primero quienes se pueden elegir; el orden entre pares no cambia.
    responses.sort(key=lambda r: r.falta_verificar)
    return responses


@search_router.get(
    "/search",
    response_model=list[WorkerMapResponse],
    summary="Buscar trabajadores disponibles para el mapa, por rol y distancia",
)
async def search_workers(
    service: ServiceDep,
    current_user: PeopleSearchDep,
    verification: VerificationDep,
    relation: RelationDep,
    skill: WorkerSkill | None = None,
    latitude: float | None = Query(default=None, ge=-90, le=90),
    longitude: float | None = Query(default=None, ge=-180, le=180),
    radius_km: float | None = Query(default=None, ge=1, le=100),
    limit: LimitDep = 50,
    offset: OffsetDep = 0,
):
    results = await service.search_workers(
        skill=skill,
        latitude=latitude,
        longitude=longitude,
        radius_km=radius_km,
        limit=limit,
        offset=offset,
        # Arenero (ADR-0049): la admin ve a todos.
        arenero=arenero_de(
            current_user.is_test_account, ve_todo=current_user.role == UserRole.ADMIN
        ),
    )
    # Para «Invitar» (ADR-0046): quién verificó su identidad, en una sola
    # consulta, compuesto acá como en `/candidates`.
    verified = await verification.verified_user_ids([r.user_id for r in results])
    # El nombre completo, sólo de quien ya tuvo trato con este comercio (la
    # admin ve a todas con su nombre).
    es_admin = current_user.role == UserRole.ADMIN
    known = (
        set()
        if es_admin
        else await relation.with_full_name(current_user.id, [r.profile_id for r in results])
    )
    responses: list[WorkerMapResponse] = []
    for r in results:
        response = WorkerMapResponse.model_validate(r)
        response.full_name = nombre_visible(
            r.full_name, hay_trato=es_admin or r.profile_id in known
        )
        response.identidad_verificada = r.user_id in verified
        response.falta_verificar = (
            settings.verificacion_obligatoria and not response.identidad_verificada
        )
        responses.append(response)
    return responses
