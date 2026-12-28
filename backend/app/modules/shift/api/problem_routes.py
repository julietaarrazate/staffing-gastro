"""Rutas de «Hubo un problema» (ADR-0057).

Aparte de `routes.py`, que ya es largo. Dos routers: el de las dos partes del
turno (`POST /shifts/{id}/problem`) y el de la administración, que vive acá y
no en el módulo `admin` por lo mismo que ocultar el comentario de una reseña:
la regla es del turno, y `admin` no importa casos de uso ajenos.
"""

from typing import Annotated
from uuid import UUID

from fastapi import APIRouter, Depends, HTTPException, status

from app.core.config import settings
from app.core.idempotency import IdempotencyRecorder, idempotent
from app.core.rate_limit import RateLimiter
from app.modules.admin.api.dependencies import anotar_sin_frenar, get_admin_action_log
from app.modules.admin.application import ports as registro
from app.modules.admin.application.ports import AdminActionLog
from app.modules.company.api.dependencies import get_company_repository
from app.modules.company.domain.repositories import CompanyProfileRepository
from app.modules.identity.api.dependencies import get_current_user, require_roles
from app.modules.identity.domain.entities import User
from app.modules.identity.domain.value_objects import UserRole
from app.modules.shift.api.dependencies import get_shift_service
from app.modules.shift.api.schemas import (
    ArrivalReviewResponse,
    ReportProblemRequest,
    ResolveArrivalReviewRequest,
    ResolveProblemRequest,
    ShiftProblemResponse,
    ShiftResponse,
    for_worker,
)
from app.modules.shift.application.problemas import ProblemaEnTurno
from app.modules.shift.application.services import ShiftService
from app.modules.shift.domain.exceptions import (
    InvalidShiftTransitionError,
    ProblemReportNotAllowedError,
    ShiftConcurrentModificationError,
    ShiftNotAssignedToWorkerError,
    ShiftNotFoundError,
)
from app.modules.shift.domain.problema import (
    ETIQUETA_DEL_MOTIVO,
    responde_hasta,
    se_cierra_solo_el,
)
from app.modules.worker.api.dependencies import get_worker_repository
from app.modules.worker.domain.repositories import WorkerProfileRepository

router = APIRouter(prefix="/shifts", tags=["shifts"])
admin_router = APIRouter(prefix="/admin", tags=["admin"])

ServiceDep = Annotated[ShiftService, Depends(get_shift_service)]
AuthUserDep = Annotated[User, Depends(get_current_user)]
AdminDep = Annotated[User, Depends(require_roles(UserRole.ADMIN))]
CompaniesDep = Annotated[CompanyProfileRepository, Depends(get_company_repository)]
WorkersDep = Annotated[WorkerProfileRepository, Depends(get_worker_repository)]
# Último, como en `routes.py`: un 404 falla antes de reservar la key.
RecorderDep = Annotated[IdempotencyRecorder, Depends(idempotent)]

# Hay un solo aviso por turno, así que el tope sólo frena a quien le pega a la
# ruta con turnos que no puede avisar. Por cuenta y por día.
_problem_daily_limit = RateLimiter(
    max_attempts=20, window_seconds=86_400, name="shift-problem-day"
)


def _not_found() -> HTTPException:
    return HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Turno no encontrado")


@router.post(
    "/{shift_id}/problem",
    response_model=ShiftResponse,
    summary="«Hubo un problema»: una de las dos partes avisa que el turno salió mal",
)
async def report_problem(
    shift_id: UUID,
    payload: ReportProblemRequest,
    current_user: AuthUserDep,
    service: ServiceDep,
    companies: CompaniesDep,
    workers: WorkersDep,
    recorder: RecorderDep,
):
    """La persona asignada o el comercio dueño. Para cualquier otra cuenta el
    turno no existe (404), como en el resto de las rutas de un turno."""
    if settings.rate_limit_enabled and _problem_daily_limit.is_exceeded(str(current_user.id)):
        _problem_daily_limit.reject(str(current_user.id))
    _problem_daily_limit.record(str(current_user.id))
    try:
        if current_user.role == UserRole.WORKER:
            profile = await workers.get_by_user_id(current_user.id)
            if profile is None:
                raise _not_found()
            shift = await service.report_problem_as_worker(
                profile.id, shift_id, reason=payload.reason, detail=payload.detail
            )
            response = for_worker(ShiftResponse.model_validate(shift), profile.id)
        elif current_user.role == UserRole.EMPLOYER:
            company = await companies.get_by_user_id(current_user.id)
            if company is None:
                raise _not_found()
            shift = await service.report_problem_as_company(
                company.id, shift_id, reason=payload.reason, detail=payload.detail
            )
            response = ShiftResponse.model_validate(shift)
        else:
            raise _not_found()
    except (ShiftNotFoundError, ShiftNotAssignedToWorkerError) as exc:
        raise _not_found() from exc
    except ProblemReportNotAllowedError as exc:
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail=str(exc)) from exc
    await recorder.save(status.HTTP_200_OK, response.model_dump(mode="json"))
    return response


def _to_response(problema: ProblemaEnTurno) -> ShiftProblemResponse:
    shift = problema.shift
    assert shift.problem_reported_at is not None and shift.problem_reported_by is not None
    return ShiftProblemResponse(
        shift_id=shift.id,
        title=shift.title,
        position=shift.position,
        start_at=shift.start_at,
        end_at=shift.end_at,
        status=shift.status,
        check_in_at=shift.check_in_at,
        check_out_at=shift.check_out_at,
        check_out_by=shift.check_out_by,
        pay_amount=shift.pay_amount,
        company_name=problema.company_name,
        company_user_id=problema.company_user_id,
        worker_name=problema.worker_name,
        worker_user_id=problema.worker_user_id,
        reported_at=shift.problem_reported_at,
        reported_by=shift.problem_reported_by,
        reason=shift.problem_reason,
        reason_label=(
            ETIQUETA_DEL_MOTIVO[shift.problem_reason] if shift.problem_reason else None
        ),
        ticket_id=shift.problem_ticket_id,
        respond_by=responde_hasta(shift.problem_reported_at),
        closes_alone_at=se_cierra_solo_el(shift.problem_reported_at),
    )


@admin_router.get(
    "/shift-problems",
    response_model=list[ShiftProblemResponse],
    summary="Turnos en pausa por un aviso de problema, del más viejo al más nuevo",
)
async def list_shift_problems(_: AdminDep, service: ServiceDep):
    return [_to_response(p) for p in await service.list_open_problems()]


@admin_router.post(
    "/shift-problems/{shift_id}/resolve",
    status_code=status.HTTP_204_NO_CONTENT,
    summary="Cerrar el aviso de problema de un turno con un resultado",
)
async def resolve_shift_problem(
    shift_id: UUID,
    payload: ResolveProblemRequest,
    admin: AdminDep,
    service: ServiceDep,
    audit: Annotated[AdminActionLog, Depends(get_admin_action_log)],
):
    try:
        shift = await service.resolve_problem(admin.id, shift_id, payload.resolution)
    except ShiftNotFoundError as exc:
        raise _not_found() from exc
    except (ProblemReportNotAllowedError, InvalidShiftTransitionError) as exc:
        raise HTTPException(status_code=status.HTTP_409_CONFLICT, detail=str(exc)) from exc
    except ShiftConcurrentModificationError as exc:
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail="El turno cambió mientras lo resolvías. Volvé a mirarlo.",
        ) from exc
    await anotar_sin_frenar(
        audit,
        admin.id,
        registro.ACTION_RESOLVE_PROBLEM,
        registro.TARGET_SHIFT,
        shift_id,
        # Lo que quedó anotado en el turno, que no siempre es lo elegido: si
        # ya se había cerrado por otro camino, sólo se cierra la marca.
        (shift.problem_resolution or payload.resolution).value,
    )


# --- Llegadas avisadas sin ubicación, en revisión (ADR-0061) ----------------
#
# Acá y no en un archivo aparte: es la misma pantalla de la administración
# («Problemas») y la misma idea, un turno que espera que alguien lo destrabe.


@admin_router.get(
    "/arrival-reviews",
    response_model=list[ArrivalReviewResponse],
    summary="Llegadas avisadas sin ubicación que esperan a la administración, de la más vieja a la más nueva",
)
async def list_arrival_reviews(_: AdminDep, service: ServiceDep):
    respuestas: list[ArrivalReviewResponse] = []
    for llegada in await service.list_arrivals_in_review():
        shift = llegada.shift
        assert (
            shift.arrival_reported_at is not None
            and shift.arrival_review_at is not None
            and shift.arrival_review_closes_at is not None
        )
        respuestas.append(
            ArrivalReviewResponse(
                shift_id=shift.id,
                title=shift.title,
                position=shift.position,
                start_at=shift.start_at,
                end_at=shift.end_at,
                status=shift.status,
                company_name=llegada.company_name,
                company_user_id=llegada.company_user_id,
                worker_name=llegada.worker_name,
                worker_user_id=llegada.worker_user_id,
                worker_arrival_reports=llegada.worker_arrival_reports,
                reported_at=shift.arrival_reported_at,
                declined_at=shift.arrival_declined_at,
                review_since=shift.arrival_review_at,
                closes_alone_at=shift.arrival_review_closes_at,
            )
        )
    return respuestas


@admin_router.post(
    "/arrival-reviews/{shift_id}/resolve",
    status_code=status.HTTP_204_NO_CONTENT,
    summary="Decir si llegó la persona que avisó sin ubicación y el comercio no contestó",
)
async def resolve_arrival_review(
    shift_id: UUID,
    payload: ResolveArrivalReviewRequest,
    admin: AdminDep,
    service: ServiceDep,
    audit: Annotated[AdminActionLog, Depends(get_admin_action_log)],
):
    try:
        await service.resolve_arrival_review(shift_id, arrived=payload.arrived)
    except ShiftNotFoundError as exc:
        raise _not_found() from exc
    except InvalidShiftTransitionError as exc:
        raise HTTPException(status_code=status.HTTP_409_CONFLICT, detail=str(exc)) from exc
    except ShiftConcurrentModificationError as exc:
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail="El turno cambió mientras lo resolvías. Volvé a mirarlo.",
        ) from exc
    await anotar_sin_frenar(
        audit,
        admin.id,
        registro.ACTION_RESOLVE_ARRIVAL,
        registro.TARGET_SHIFT,
        shift_id,
        "llego" if payload.arrived else "no_se_presento",
    )
