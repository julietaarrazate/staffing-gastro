"""Casos de uso del módulo review (calificación bidireccional al cerrar un turno)."""

from collections.abc import Awaitable, Callable
from datetime import datetime, timezone
from uuid import UUID

from app.modules.company.domain.repositories import CompanyProfileRepository
from app.modules.notification.domain.entities import Notification
from app.modules.notification.domain.repositories import NotificationRepository
from app.modules.notification.domain.value_objects import NotificationType
from app.modules.review.domain.comment_policy import verificar_comentario
from app.modules.review.domain.entities import Review
from app.modules.review.domain.exceptions import (
    DuplicateReviewError,
    InvalidRatingError,
    ReviewNotFoundError,
    ShiftNotReviewableError,
)
from app.modules.review.domain.repositories import ReviewRepository
from app.modules.shift.domain.entities import Shift
from app.modules.shift.domain.repositories import ShiftRepository
from app.modules.shift.domain.value_objects import ShiftStatus
from app.modules.worker.domain.repositories import WorkerProfileRepository

# Un turno se puede calificar una vez cerrado: trabajado (FINALIZADO) o ya
# pagado (PAGADO). No se califica un turno CANCELADO porque no se llegó a dar.
REVIEWABLE_STATUSES = frozenset({ShiftStatus.FINALIZADO, ShiftStatus.PAGADO})


class ReviewService:
    """Servicio de aplicación para las reseñas bidireccionales de un turno.

    El comercio y el trabajador asignado se califican mutuamente una sola
    vez cada uno por turno. Cada reseña nueva recalcula el promedio de
    reputación del calificado, que alimenta directamente al matching.
    """

    def __init__(
        self,
        reviews: ReviewRepository,
        shifts: ShiftRepository,
        workers: WorkerProfileRepository,
        companies: CompanyProfileRepository,
        notifications: NotificationRepository,
        account_deleted: Callable[[UUID], Awaitable[bool]] | None = None,
    ) -> None:
        self._reviews = reviews
        self._shifts = shifts
        self._workers = workers
        self._companies = companies
        self._notifications = notifications
        # Si la cuenta de un usuario se dio de baja. Su perfil público ya no
        # existe, así que tampoco se listan las reseñas que recibió (las que
        # dejó siguen en el perfil de la otra persona).
        self._account_deleted = account_deleted

    async def _gone(self, user_id: UUID) -> bool:
        return self._account_deleted is not None and await self._account_deleted(user_id)

    async def submit_review(
        self,
        reviewer_user_id: UUID,
        shift_id: UUID,
        rating: int,
        comment: str | None,
    ) -> Review:
        """Registra la calificación de un participante hacia el otro."""
        if not 1 <= rating <= 5:
            raise InvalidRatingError(str(rating))
        comment = (comment or "").strip() or None
        if comment:
            verificar_comentario(comment)

        company_user_id, worker_user_id = await self._authorize(
            reviewer_user_id, shift_id
        )
        if await self._reviews.get_by_shift_and_reviewer(shift_id, reviewer_user_id):
            raise DuplicateReviewError(str(shift_id))

        reviewee_user_id = (
            worker_user_id if reviewer_user_id == company_user_id else company_user_id
        )
        review = await self._reviews.add(
            Review(
                shift_id=shift_id,
                reviewer_user_id=reviewer_user_id,
                reviewee_user_id=reviewee_user_id,
                rating=rating,
                comment=comment,
            )
        )
        await self._update_aggregate_rating(reviewee_user_id)
        await self._notifications.add(
            Notification(
                user_id=reviewee_user_id,
                type=NotificationType.REVIEW_RECEIVED,
                title="Te dejaron una reseña",
                message="Te calificaron por un turno que ya cerró.",
            )
        )
        return review

    async def list_for_shift(self, user_id: UUID, shift_id: UUID) -> list[Review]:
        """Reseñas ya dejadas en un turno (para saber si falta calificar)."""
        await self._authorize(user_id, shift_id)
        return [r.vista_por(user_id) for r in await self._reviews.list_by_shift(shift_id)]

    async def list_received(self, user_id: UUID) -> list[Review]:
        """Reseñas recibidas por el usuario, para mostrar en su reputación."""
        reviews = await self._reviews.list_received_by_user(user_id)
        return [r.vista_por(user_id) for r in reviews]

    async def list_for_worker(
        self, worker_profile_id: UUID, *, limit: int = 20
    ) -> list[Review]:
        """Reseñas públicas de un trabajador (el comercio lo vetea antes de
        asignar, ver perfil `/workers/{id}`). Resuelve el perfil a su usuario y
        devuelve sus reseñas recibidas, ya ordenadas de más nueva a más vieja
        por el repo. Perfil inexistente → lista vacía (no-disclosure, mismo
        criterio que el resto del dominio)."""
        worker = await self._workers.get_by_id(worker_profile_id)
        if worker is None or await self._gone(worker.user_id):
            return []
        reviews = await self._reviews.list_received_by_user(worker.user_id)
        return [r.vista_por(None) for r in reviews[:limit]]

    async def list_for_company(self, company_id: UUID, *, limit: int = 20) -> list[Review]:
        """Reseñas públicas de un comercio (quien trabaja lo mira antes de
        postularse, ver `/companies/{id}`): el espejo de `list_for_worker`.
        Comercio inexistente → lista vacía (no-disclosure)."""
        company = await self._companies.get_by_id(company_id)
        if company is None or await self._gone(company.user_id):
            return []
        reviews = await self._reviews.list_received_by_user(company.user_id)
        return [r.vista_por(None) for r in reviews[:limit]]

    # --- moderación (sólo administración) ---

    async def list_for_admin(self, user_id: UUID, *, limit: int, offset: int) -> list[Review]:
        """Las que recibió y dejó una persona, con el comentario completo."""
        return await self._reviews.list_involving(user_id, limit=limit, offset=offset)

    async def set_comment_hidden(
        self, admin_user_id: UUID, review_id: UUID, *, hidden: bool
    ) -> tuple[Review, bool]:
        """Oculta el comentario o lo vuelve a mostrar. La nota no cambia.
        Devuelve la reseña y si hubo un cambio: repetir la acción no es error
        ni se anota de nuevo."""
        review = await self._reviews.get_by_id(review_id)
        if review is None or review.comment is None:
            raise ReviewNotFoundError(str(review_id))
        if review.comment_hidden == hidden:
            return review, False
        review.comment_hidden_at = datetime.now(timezone.utc) if hidden else None
        review.comment_hidden_by = admin_user_id if hidden else None
        await self._reviews.set_comment_hidden(
            review_id, by=review.comment_hidden_by, at=review.comment_hidden_at
        )
        return review, True

    async def refresh_after_test_flag(self, user_id: UUID) -> None:
        """La cuenta cambió de marca de prueba (ADR-0049): las reseñas que
        dejó pueden empezar o dejar de contar para quien las recibió, y las
        que recibió de cuentas de prueba, para ella. Se recalculan los
        promedios guardados de todos ellos."""
        for reviewee in {user_id} | await self._reviews.reviewee_ids_by_reviewer(user_id):
            await self._update_aggregate_rating(reviewee)

    # --- helpers ---

    async def _authorize(self, user_id: UUID, shift_id: UUID) -> tuple[UUID, UUID]:
        """Verifica que el turno esté cerrado y el usuario sea participante."""
        shift = await self._shifts.get_by_id(shift_id)
        if shift is None or shift.status not in REVIEWABLE_STATUSES:
            raise ShiftNotReviewableError(str(shift_id))
        company_user_id, worker_user_id = await self._participants(shift)
        if user_id not in (company_user_id, worker_user_id):
            raise ShiftNotReviewableError(str(shift_id))
        return company_user_id, worker_user_id

    async def _participants(self, shift: Shift) -> tuple[UUID, UUID]:
        if shift.worker_profile_id is None:
            raise ShiftNotReviewableError(str(shift.id))
        company = await self._companies.get_by_id(shift.company_id)
        worker = await self._workers.get_by_id(shift.worker_profile_id)
        if company is None or worker is None:
            raise ShiftNotReviewableError(str(shift.id))
        return company.user_id, worker.user_id

    async def _update_aggregate_rating(self, reviewee_user_id: UUID) -> None:
        average = await self._reviews.average_rating(reviewee_user_id)
        worker = await self._workers.get_by_user_id(reviewee_user_id)
        if worker is not None:
            await self._workers.update_rating(worker.id, average)
            return
        company = await self._companies.get_by_user_id(reviewee_user_id)
        if company is not None:
            await self._companies.update_rating(company.id, average)
