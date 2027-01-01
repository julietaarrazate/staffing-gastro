"""Adaptador SQLAlchemy del ReviewRepository."""

from collections.abc import Sequence
from datetime import datetime
from uuid import UUID

from sqlalchemy import and_, func, or_, select, update
from sqlalchemy.orm import aliased
from sqlalchemy.exc import IntegrityError
from sqlalchemy.ext.asyncio import AsyncSession

from app.modules.identity.infrastructure.cuentas_de_prueba import ids_de_cuentas_de_prueba
from app.modules.review.domain.entities import Review
from app.modules.review.domain.exceptions import DuplicateReviewError
from app.modules.review.domain.plazo import REVIEW_WINDOW
from app.modules.review.domain.repositories import ReviewRepository
from app.modules.review.infrastructure.models import ReviewModel


def _es_resena_repetida(exc: IntegrityError) -> bool:
    """La violación es la de la fila única (turno, calificador): Postgres
    nombra la restricción; SQLite, las columnas."""
    texto = str(exc.orig)
    return "uq_reviews_shift_reviewer" in texto or (
        "reviews.shift_id" in texto and "reviewer_user_id" in texto
    )


def _to_entity(model: ReviewModel) -> Review:
    return Review(
        id=model.id,
        shift_id=model.shift_id,
        reviewer_user_id=model.reviewer_user_id,
        reviewee_user_id=model.reviewee_user_id,
        rating=model.rating,
        comment=model.comment,
        created_at=model.created_at,
        comment_hidden_at=model.comment_hidden_at,
        comment_hidden_by=model.comment_hidden_by,
        published_at=model.published_at,
        window_closes_at=model.window_closes_at,
    )


def _cuenta_para_quien_la_recibe():
    """Una reseña cuenta para quien la recibe salvo que la deje una cuenta
    de prueba a una real (ADR-0049): no entra en su promedio ni en sus
    reseñas públicas. Entre cuentas de prueba, y entre reales, cuenta."""
    return or_(
        ReviewModel.reviewer_user_id.not_in(ids_de_cuentas_de_prueba()),
        ReviewModel.reviewee_user_id.in_(ids_de_cuentas_de_prueba()),
    )


class SqlAlchemyReviewRepository(ReviewRepository):
    def __init__(self, session: AsyncSession) -> None:
        self._session = session

    async def add(self, review: Review) -> Review:
        model = ReviewModel(
            id=review.id,
            shift_id=review.shift_id,
            reviewer_user_id=review.reviewer_user_id,
            reviewee_user_id=review.reviewee_user_id,
            rating=review.rating,
            comment=review.comment,
            published_at=review.published_at,
            window_closes_at=review.window_closes_at,
        )
        self._session.add(model)
        try:
            await self._session.commit()
        except IntegrityError as exc:
            # La sesión queda inválida hasta el `rollback`.
            await self._session.rollback()
            # Dos envíos a la vez (dos dispositivos) pasaron el chequeo de
            # «ya calificó» y la fila única por turno y calificador frenó al
            # segundo: es el mismo caso que calificar de nuevo, no un 500.
            if _es_resena_repetida(exc):
                raise DuplicateReviewError(str(review.shift_id)) from None
            raise
        await self._session.refresh(model)
        return _to_entity(model)

    async def get_by_shift_and_reviewer(
        self, shift_id: UUID, reviewer_user_id: UUID
    ) -> Review | None:
        stmt = select(ReviewModel).where(
            ReviewModel.shift_id == shift_id,
            ReviewModel.reviewer_user_id == reviewer_user_id,
        )
        result = await self._session.execute(stmt)
        model = result.scalar_one_or_none()
        return _to_entity(model) if model else None

    async def get_by_id(self, review_id: UUID) -> Review | None:
        model = await self._session.get(ReviewModel, review_id)
        return _to_entity(model) if model else None

    async def by_reviewer_in_shifts(
        self, reviewer_user_id: UUID, shift_ids: Sequence[UUID]
    ) -> dict[UUID, Review]:
        if not shift_ids:
            return {}
        stmt = select(ReviewModel).where(
            ReviewModel.shift_id.in_(shift_ids),
            ReviewModel.reviewer_user_id == reviewer_user_id,
        )
        result = await self._session.execute(stmt)
        return {m.shift_id: _to_entity(m) for m in result.scalars().all()}

    async def list_involving(self, user_id: UUID, *, limit: int, offset: int) -> list[Review]:
        stmt = (
            select(ReviewModel)
            .where(
                or_(
                    ReviewModel.reviewee_user_id == user_id,
                    ReviewModel.reviewer_user_id == user_id,
                )
            )
            .order_by(ReviewModel.created_at.desc(), ReviewModel.id)
            .limit(limit)
            .offset(offset)
        )
        result = await self._session.execute(stmt)
        return [_to_entity(m) for m in result.scalars().all()]

    async def set_comment_hidden(
        self, review_id: UUID, *, by: UUID | None, at: datetime | None
    ) -> None:
        await self._session.execute(
            update(ReviewModel)
            .where(ReviewModel.id == review_id)
            .values(comment_hidden_at=at, comment_hidden_by=by)
        )
        await self._session.commit()

    async def list_by_shift(self, shift_id: UUID) -> list[Review]:
        stmt = select(ReviewModel).where(ReviewModel.shift_id == shift_id)
        result = await self._session.execute(stmt)
        return [_to_entity(m) for m in result.scalars().all()]

    async def list_received_by_user(self, user_id: UUID) -> list[Review]:
        stmt = (
            select(ReviewModel)
            .where(
                ReviewModel.reviewee_user_id == user_id,
                ReviewModel.published_at.is_not(None),
                _cuenta_para_quien_la_recibe(),
            )
            .order_by(ReviewModel.created_at.desc())
        )
        result = await self._session.execute(stmt)
        return [_to_entity(m) for m in result.scalars().all()]

    async def average_rating(self, user_id: UUID) -> float:
        stmt = select(func.avg(ReviewModel.rating)).where(
            ReviewModel.reviewee_user_id == user_id,
            ReviewModel.published_at.is_not(None),
            _cuenta_para_quien_la_recibe(),
        )
        result = await self._session.execute(stmt)
        average = result.scalar_one()
        return float(average) if average is not None else 0.0

    async def publish(self, review_id: UUID, at: datetime) -> bool:
        result = await self._session.execute(
            update(ReviewModel)
            .where(ReviewModel.id == review_id, ReviewModel.published_at.is_(None))
            .values(published_at=at)
        )
        await self._session.commit()
        return result.rowcount == 1

    async def list_due_for_publication(self, now: datetime) -> list[Review]:
        otra = aliased(ReviewModel)
        la_otra_parte_califico = (
            select(otra.id)
            .where(
                otra.shift_id == ReviewModel.shift_id,
                otra.reviewer_user_id == ReviewModel.reviewee_user_id,
            )
            .exists()
        )
        stmt = (
            select(ReviewModel)
            .where(
                ReviewModel.published_at.is_(None),
                or_(
                    ReviewModel.window_closes_at <= now,
                    # Una fila sin cierre: la guardó la versión anterior de
                    # la app mientras se desplegaba esta. Se cuenta desde
                    # que se escribió.
                    and_(
                        ReviewModel.window_closes_at.is_(None),
                        ReviewModel.created_at <= now - REVIEW_WINDOW,
                    ),
                    la_otra_parte_califico,
                ),
            )
            .order_by(ReviewModel.created_at)
        )
        result = await self._session.execute(stmt)
        return [_to_entity(m) for m in result.scalars().all()]

    async def next_window_close(self) -> datetime | None:
        stmt = select(func.min(ReviewModel.window_closes_at)).where(
            ReviewModel.published_at.is_(None)
        )
        return (await self._session.execute(stmt)).scalar_one_or_none()

    async def reviewee_ids_by_reviewer(self, reviewer_user_id: UUID) -> set[UUID]:
        stmt = select(ReviewModel.reviewee_user_id).where(
            ReviewModel.reviewer_user_id == reviewer_user_id
        )
        return {row[0] for row in (await self._session.execute(stmt)).all()}
