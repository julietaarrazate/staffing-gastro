"""Rutas HTTP del módulo review (calificación bidireccional por turno)."""

from collections.abc import Awaitable, Callable
from typing import Annotated
from uuid import UUID

from fastapi import APIRouter, Depends, HTTPException, Query, status

from app.core.paginacion import OffsetDep
from app.core.idempotency import IdempotencyRecorder, idempotent
from app.modules.admin.api.dependencies import (
    anotar_sin_frenar,
    get_admin_action_log,
    get_user_names,
)
from app.modules.admin.application import ports as registro
from app.modules.admin.application.ports import AdminActionLog
from app.modules.identity.api.dependencies import get_current_user, require_roles
from app.modules.identity.domain.entities import User
from app.modules.identity.domain.value_objects import UserRole
from app.modules.review.api.dependencies import get_review_service
from app.modules.review.api.schemas import (
    AdminReviewResponse,
    CommentVisibilityRequest,
    PublicReviewResponse,
    ReviewResponse,
    SubmitReviewRequest,
)
from app.modules.review.application.services import ReviewService
from app.modules.review.domain.comment_policy import (
    MOTIVO_CONTACTO,
    MOTIVO_CONTENIDO,
    MOTIVO_LINK,
)
from app.modules.review.domain.exceptions import (
    CommentNotAllowedError,
    DuplicateReviewError,
    InvalidRatingError,
    ReviewNotFoundError,
    ReviewWindowClosedError,
    ShiftNotReviewableError,
)

router = APIRouter(prefix="/reviews", tags=["reviews"])
admin_router = APIRouter(prefix="/admin", tags=["admin"])

ServiceDep = Annotated[ReviewService, Depends(get_review_service)]
CurrentUserDep = Annotated[User, Depends(get_current_user)]
AdminDep = Annotated[User, Depends(require_roles(UserRole.ADMIN))]
# Idempotencia (product/IDEMPOTENCIA_SPEC.md).
RecorderDep = Annotated[IdempotencyRecorder, Depends(idempotent)]

_NOT_REVIEWABLE = HTTPException(
    status_code=status.HTTP_404_NOT_FOUND,
    detail="Turno no encontrado o todavía no se puede calificar",
)

# Lo lee quien está calificando: dice qué sacar para poder enviarla.
MENSAJES_COMENTARIO = {
    MOTIVO_CONTACTO: (
        "El comentario lo puede leer cualquiera. Sacá el teléfono, el mail, el "
        "usuario de redes o el documento, y volvé a enviarlo."
    ),
    MOTIVO_LINK: "El comentario no puede llevar links. Sacalo y volvé a enviarlo.",
    MOTIVO_CONTENIDO: (
        "Ese comentario tiene algo que no se puede publicar. Contá qué pasó sin "
        "insultos ni amenazas, y volvé a enviarlo."
    ),
}


@router.get(
    "/received",
    response_model=list[ReviewResponse],
    summary="Reseñas que recibí (para mi reputación)",
)
async def my_received_reviews(current_user: CurrentUserDep, service: ServiceDep):
    return await service.list_received(current_user.id)


@router.get(
    "/workers/{worker_profile_id}",
    response_model=list[PublicReviewResponse],
    summary="Reseñas públicas de un trabajador (para vetearlo antes de asignar)",
)
async def worker_reviews(
    worker_profile_id: UUID, _current_user: CurrentUserDep, service: ServiceDep
):
    return await service.list_for_worker(worker_profile_id)


@router.get(
    "/companies/{company_id}",
    response_model=list[PublicReviewResponse],
    summary="Reseñas públicas de un comercio (para mirarlo antes de postularse)",
)
async def company_reviews(
    company_id: UUID, _current_user: CurrentUserDep, service: ServiceDep
):
    return await service.list_for_company(company_id)


@router.get(
    "/shifts/{shift_id}",
    response_model=list[ReviewResponse],
    summary="Reseñas ya dejadas en un turno cerrado",
)
async def shift_reviews(shift_id: UUID, current_user: CurrentUserDep, service: ServiceDep):
    try:
        return await service.list_for_shift(current_user.id, shift_id)
    except ShiftNotReviewableError as exc:
        raise _NOT_REVIEWABLE from exc


@router.post(
    "/shifts/{shift_id}",
    response_model=ReviewResponse,
    status_code=status.HTTP_201_CREATED,
    summary="Calificar al otro participante de un turno cerrado",
)
async def submit_review(
    shift_id: UUID,
    payload: SubmitReviewRequest,
    current_user: CurrentUserDep,
    service: ServiceDep,
    recorder: RecorderDep,
):
    try:
        review = await service.submit_review(
            current_user.id, shift_id, payload.rating, payload.comment
        )
    except ShiftNotReviewableError as exc:
        raise _NOT_REVIEWABLE from exc
    except DuplicateReviewError as exc:
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail="Ya calificaste este turno. La calificación es definitiva: no se puede cambiar ni borrar.",
        ) from exc
    except ReviewWindowClosedError as exc:
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail={
                "code": "plazo_para_calificar_cerrado",
                "message": "El plazo para calificar este turno ya cerró: son 14 días desde que termina.",
            },
        ) from exc
    except CommentNotAllowedError as exc:
        raise HTTPException(
            status_code=status.HTTP_422_UNPROCESSABLE_CONTENT,
            detail={
                "code": f"resena_{exc.motivo}",
                "message": MENSAJES_COMENTARIO[exc.motivo],
            },
        ) from exc
    except InvalidRatingError as exc:
        raise HTTPException(
            status_code=status.HTTP_422_UNPROCESSABLE_CONTENT,
            detail="La calificación debe ser entre 1 y 5",
        ) from exc
    response = ReviewResponse.model_validate(review)
    await recorder.save(status.HTTP_201_CREATED, response.model_dump(mode="json"))
    return response


@admin_router.get(
    "/users/{user_id}/reviews",
    response_model=list[AdminReviewResponse],
    summary="Reseñas que recibió y que dejó una persona (las más nuevas primero)",
)
async def user_reviews(
    user_id: UUID,
    _: AdminDep,
    service: ServiceDep,
    names: Annotated[
        Callable[[list[UUID]], Awaitable[dict[UUID, str]]], Depends(get_user_names)
    ],
    limit: Annotated[int, Query(ge=1, le=100)] = 50,
    offset: OffsetDep = 0,
):
    reviews = await service.list_for_admin(user_id, limit=limit, offset=offset)
    otros = {
        r.id: r.reviewee_user_id if r.reviewer_user_id == user_id else r.reviewer_user_id
        for r in reviews
    }
    nombres = await names([user_id, *set(otros.values())])
    if user_id not in nombres:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND, detail="Usuario no encontrado"
        )
    return [
        AdminReviewResponse(
            id=r.id,
            shift_id=r.shift_id,
            written_by_them=r.reviewer_user_id == user_id,
            other_user_id=otros[r.id],
            other_name=nombres.get(otros[r.id]),
            rating=r.rating,
            comment=r.comment,
            comment_hidden=r.comment_hidden,
            created_at=r.created_at,
            published_at=r.published_at,
        )
        for r in reviews
    ]


@admin_router.put(
    "/reviews/{review_id}/comment-visibility",
    status_code=status.HTTP_204_NO_CONTENT,
    summary="Ocultar el comentario de una reseña o volver a mostrarlo (la nota no cambia)",
)
async def set_comment_visibility(
    review_id: UUID,
    payload: CommentVisibilityRequest,
    admin: AdminDep,
    service: ServiceDep,
    audit: Annotated[AdminActionLog, Depends(get_admin_action_log)],
):
    try:
        review, cambio = await service.set_comment_hidden(
            admin.id, review_id, hidden=payload.hidden
        )
    except ReviewNotFoundError as exc:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND, detail="Reseña no encontrada"
        ) from exc
    if cambio:
        # En el registro va quien la escribió: es de quién se ocultó algo.
        await anotar_sin_frenar(
            audit,
            admin.id,
            registro.ACTION_HIDE_COMMENT if payload.hidden else registro.ACTION_SHOW_COMMENT,
            registro.TARGET_USER,
            review.reviewer_user_id,
        )
