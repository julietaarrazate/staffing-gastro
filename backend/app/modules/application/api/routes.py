"""Rutas HTTP del módulo application (postulación del trabajador a un turno)."""

from typing import Annotated
from uuid import UUID

from fastapi import APIRouter, Depends, HTTPException, Query, Request, status

from app.core.paginacion import OffsetDep
from app.core.config import settings
from app.core.idempotency import IdempotencyRecorder, idempotent
from app.core.rate_limit import RateLimiter
from app.modules.company.api.dependencies import get_company_repository
from app.modules.company.domain.repositories import CompanyProfileRepository
from app.modules.application.api.dependencies import get_application_service
from app.modules.application.api.schemas import (
    ApplicantResponse,
    ApplicationResponse,
    ApplyRequest,
)
from app.modules.application.application.services import ApplicationService
from app.modules.application.domain.value_objects import ApplicationStatus
from app.modules.application.domain.exceptions import (
    AlreadyAppliedError,
    AlreadyUnassignedError,
    ApplicationNotFoundError,
    InvalidApplicationTransitionError,
    PuedoIrYaRequeridoError,
    ShiftAlreadyStartedError,
    ShiftNotApplicableError,
)
from app.modules.identity.api.dependencies import (
    get_current_user,
    per_account_quota_key,
    require_confirmed_email,
)
from app.modules.identity.domain.entities import User
from app.modules.matching.api.dependencies import get_matching_service
from app.modules.matching.application.services import MatchingService
from app.modules.shift.api.dependencies import (
    get_my_company_id,
    get_my_worker_profile_id,
    turno_cambio,
)
from app.modules.shift.api.schemas import ShiftResponse, for_worker
from app.modules.shift.domain.entities import Shift
from app.modules.shift.domain.exceptions import ShiftNotFoundError, TurnoCambioError
from app.modules.verification.api.dependencies import get_verification_service
from app.modules.verification.application.services import VerificationService

router = APIRouter(prefix="/applications", tags=["applications"])

ServiceDep = Annotated[ApplicationService, Depends(get_application_service)]
WorkerProfileIdDep = Annotated[UUID, Depends(get_my_worker_profile_id)]
CompanyIdDep = Annotated[UUID, Depends(get_my_company_id)]
VerificationDep = Annotated[VerificationService, Depends(get_verification_service)]
MatchingDep = Annotated[MatchingService, Depends(get_matching_service)]
CompaniesDep = Annotated[CompanyProfileRepository, Depends(get_company_repository)]
LimitDep = Annotated[int, Query(ge=1, le=100)]
# Idempotencia (product/IDEMPOTENCIA_SPEC.md): último parámetro de
# dependencia, después de `worker_profile_id`/`company_id`.
RecorderDep = Annotated[IdempotencyRecorder, Depends(idempotent)]

# Tope de intentos de postularse a UN mismo turno, por cuenta (la invitada
# compartida, por cuenta + IP: ver `per_account_quota_key`). Cada postulación
# que entra, también la que reactiva una retirada, le avisa al comercio; el
# tope acota esos avisos sin tocar a quien se postula a muchos turnos
# distintos. Una respuesta repetida por idempotencia no llega acá y no cuenta.
_apply_to_shift_rate_limit = RateLimiter(
    max_attempts=5, window_seconds=3600, name="apply-to-shift"
)

_SHIFT_NOT_FOUND = HTTPException(
    status_code=status.HTTP_404_NOT_FOUND,
    detail="Turno no encontrado o no disponible para postularse",
)


@router.post(
    "/shifts/{shift_id}",
    response_model=ApplicationResponse,
    status_code=status.HTTP_201_CREATED,
    summary="Postularme a un turno abierto (trabajador)",
)
async def apply_to_shift(
    shift_id: UUID,
    request: Request,
    current_user: Annotated[User, Depends(get_current_user)],
    worker_profile_id: WorkerProfileIdDep,
    # Postularse pide el email confirmado (403 `email_not_confirmed`).
    _confirmed: Annotated[User, Depends(require_confirmed_email)],
    service: ServiceDep,
    recorder: RecorderDep,
    payload: ApplyRequest | None = None,
):
    _apply_to_shift_rate_limit.check(
        f"{per_account_quota_key(current_user, request)}:{shift_id}"
    )
    try:
        application = await service.apply(
            worker_profile_id,
            shift_id,
            puedo_ir_ya=bool(payload and payload.puedo_ir_ya),
            visto=payload.visto.to_domain() if payload and payload.visto else None,
        )
    except TurnoCambioError as exc:
        raise turno_cambio(exc) from exc
    except ShiftAlreadyStartedError as exc:
        # Va antes que su clase madre. Con código, para que la pantalla saque
        # el botón; el texto lo lee tal cual una pantalla anterior.
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail={
                "code": "turno_ya_empezo",
                "message": "Este turno ya empezó: ya no se puede postular.",
            },
        ) from exc
    except ShiftNotApplicableError as exc:
        raise _SHIFT_NOT_FOUND from exc
    except PuedoIrYaRequeridoError as exc:
        # Código estable: la pantalla abre «¿Podés ir a este turno?» y reintenta.
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail={
                "code": "puedo_ir_ya_requerido",
                # Lo lee tal cual un cliente viejo (PWA con caché) que no tiene el
                # diálogo; el nuevo no lo muestra: abre la pregunta por el `code`.
                "message": (
                    "Este turno empieza pronto. Cerrá la app y volvé a abrirla "
                    "para poder postularte."
                ),
            },
        ) from exc
    # Con código, como `puedo_ir_ya_requerido`: las pantallas distinguen «ya
    # estabas en la lista» de un 409 que no es una postulación hecha, como el de
    # un reintento que alcanza al primer pedido todavía en curso.
    except AlreadyUnassignedError as exc:
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail={
                "code": "ya_tuvo_el_turno",
                "message": (
                    "Ya tuviste este turno asignado. Si el comercio te vuelve a "
                    "elegir, te avisamos."
                ),
            },
        ) from exc
    except AlreadyAppliedError as exc:
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail={"code": "ya_postulado", "message": "Ya te postulaste a este turno"},
        ) from exc
    response = ApplicationResponse.model_validate(application)
    await recorder.save(status.HTTP_201_CREATED, response.model_dump(mode="json"))
    return response


@router.post(
    "/{application_id}/withdraw",
    response_model=ApplicationResponse,
    summary="Cancelar mi postulación pendiente (trabajador)",
)
async def withdraw_application(
    application_id: UUID, worker_profile_id: WorkerProfileIdDep, service: ServiceDep
):
    try:
        return await service.withdraw(worker_profile_id, application_id)
    except ApplicationNotFoundError as exc:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Postulación no encontrada",
        ) from exc
    except InvalidApplicationTransitionError as exc:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail=str(exc),
        ) from exc


@router.get(
    "/mine",
    response_model=list[ApplicationResponse],
    summary="Mis postulaciones (trabajador)",
)
async def my_applications(
    worker_profile_id: WorkerProfileIdDep,
    service: ServiceDep,
    companies: CompaniesDep,
    verification: VerificationDep,
    limit: LimitDep = 50,
    offset: OffsetDep = 0,
):
    # El service ya resolvió el turno de cada postulación con UN batch
    # (`list_by_ids`), no con un GET por postulación: se embebe acá para que la
    # pantalla de Matches haga 1 request en vez de N (ver PERFORMANCE_REPORT.md).
    enriched = await service.list_my_applications(
        worker_profile_id, limit=limit, offset=offset
    )
    # Nombre/logo del comercio de cada turno: el mismo que el trabajador ya ve
    # en el turno (`/shifts/mine`, el detalle) y resuelto igual, con UN
    # `list_by_ids` para todos los comercios de la página.
    company_ids = list({s.company_id for _, s in enriched if s is not None})
    companies_by_id = await companies.list_by_ids(company_ids)
    owner_ids = [c.user_id for c in companies_by_id.values()]
    verified_owner_ids = (
        await verification.verified_business_user_ids(owner_ids) if owner_ids else set()
    )
    return [
        ApplicationResponse(
            id=application.id,
            shift_id=application.shift_id,
            worker_profile_id=application.worker_profile_id,
            status=application.status.value,
            motivo=application.motivo.value if application.motivo else None,
            created_at=application.created_at,
            shift=_shift_for_applicant(
                shift, worker_profile_id, companies_by_id, verified_owner_ids
            ),
            # Sólo el reconocimiento guardado al postular (ADR-0034).
            se_ofrecio_para_ya=(
                settings.urgente_directo
                and application.status == ApplicationStatus.PENDIENTE
                and application.se_ofrecio_para_ya
            ),
        )
        for application, shift in enriched
    ]


def _shift_for_applicant(
    shift: Shift | None,
    worker_profile_id: UUID,
    companies_by_id: dict,
    verified_owner_ids: set,
) -> ShiftResponse | None:
    """Postularse no te hace parte del turno: si lo tomó otro, el postulante
    no ve quién ni dónde está (su postulación rechazada sigue en la lista).
    El comercio sí se ve: es el mismo dato público del turno."""
    if shift is None:
        return None
    response = ShiftResponse.model_validate(shift)
    company = companies_by_id.get(shift.company_id)
    if company:
        response.company_name = company.name
        response.company_logo_url = company.logo_url
        response.company_cover_url = company.cover_photo_url
        response.company_verified = company.user_id in verified_owner_ids
    return for_worker(response, worker_profile_id)


@router.get(
    "/shifts/{shift_id}",
    response_model=list[ApplicantResponse],
    summary="Postulantes de un turno propio (comercio)",
)
async def shift_applicants(
    shift_id: UUID,
    company_id: CompanyIdDep,
    service: ServiceDep,
    verification: VerificationDep,
    matching: MatchingDep,
):
    try:
        applicants = await service.list_applicants(company_id, shift_id)
    except ShiftNotApplicableError as exc:
        raise _SHIFT_NOT_FOUND from exc

    # Enriquecido ya viene resuelto del repo (JOIN, sin N+1). «Identidad
    # verificada» (dominio Identity, por puerto, igual que en matching) se
    # pide en UNA consulta para todos. El orden lo decide matching (ADR-0031):
    # la pantalla muestra la lista como llega.
    verified = await verification.verified_user_ids(
        [a.user_id for a in applicants if a.user_id is not None]
    )
    try:
        ordenados = await matching.ordenar_postulantes(
            shift_id, company_id, applicants, verified
        )
    except ShiftNotFoundError as exc:
        raise _SHIFT_NOT_FOUND from exc
    respuestas = [
        ApplicantResponse(
            application_id=applicant.application_id,
            worker_profile_id=applicant.worker_profile_id,
            full_name=applicant.full_name,
            photo_url=applicant.photo_url,
            rating=applicant.rating,
            is_available=applicant.is_available,
            status=applicant.status.value,
            motivo=applicant.motivo.value if applicant.motivo else None,
            created_at=applicant.created_at,
            events_completed=applicant.events_completed,
            punctuality_rate=applicant.punctuality_rate,
            punctuality_samples=applicant.punctuality_samples,
            years_experience=applicant.years_experience,
            badges=list(applicant.badges),
            level=applicant.level,
            identidad_verificada=fila.identidad_verificada,
            falta_verificar=(
                settings.verificacion_obligatoria and not fila.identidad_verificada
            ),
            ocupado_a_esa_hora=fila.ocupado_a_esa_hora,
            es_favorito=fila.es_favorito,
            trabajo_aca=fila.trabajo_aca,
            turnos_en_el_puesto=fila.turnos_en_el_puesto,
            nuevo_verificado=fila.nuevo_verificado,
            # Carril urgente: se ofreció para ya (se mide contra cuándo se
            # postuló). El comercio ve «Puede ir ya» y «Aceptar».
            se_ofrecio_para_ya=(
                settings.urgente_directo
                and applicant.status == ApplicationStatus.PENDIENTE
                and applicant.se_ofrecio_para_ya
            ),
        )
        for fila in ordenados
        for applicant in (fila.postulante,)
    ]
    # La primera persona de la lista tiene que ser una que el comercio pueda
    # elegir. Después de esas van, en este orden: a quien le falta verificar su
    # identidad (lo puede resolver), quien ya tuvo el turno y lo dejó, y quien
    # ya tiene otro turno a esa hora (ADR-0053). El orden entre pares no cambia
    # (`sort` es estable).
    respuestas.sort(key=_lugar_en_la_lista)
    return respuestas


def _lugar_en_la_lista(postulante: ApplicantResponse) -> int:
    if postulante.ocupado_a_esa_hora:
        return 3
    if postulante.motivo is not None:
        return 2
    return int(postulante.falta_verificar)
