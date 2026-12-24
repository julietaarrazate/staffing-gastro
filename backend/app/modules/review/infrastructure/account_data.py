"""Las reseñas en la exportación de datos de una cuenta (2026-12-19).

En la baja las reseñas no se tocan: son historia compartida. Las que la
cuenta dejó siguen en el perfil de la otra persona, a nombre de «Cuenta
eliminada» (el nombre sale de la fila del usuario, que queda anonimizada).
"""

from typing import Any

from sqlalchemy import or_, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.modules.company.infrastructure.account_data import visible_names
from app.modules.identity.application.account_data import AccountDataSection, iso
from app.modules.identity.domain.entities import User
from app.modules.review.infrastructure.models import ReviewModel


class ReviewAccountData(AccountDataSection):
    def __init__(self, session: AsyncSession) -> None:
        self._session = session

    async def export(self, user: User) -> dict[str, Any]:
        reviews = (
            await self._session.execute(
                select(ReviewModel)
                .where(
                    or_(
                        ReviewModel.reviewer_user_id == user.id,
                        ReviewModel.reviewee_user_id == user.id,
                    )
                )
                .order_by(ReviewModel.created_at)
            )
        ).scalars().all()
        if not reviews:
            return {}
        names = await visible_names(
            self._session,
            {r.reviewer_user_id for r in reviews} | {r.reviewee_user_id for r in reviews},
        )

        def _row(review: ReviewModel, other_key: str, other_id: Any) -> dict[str, Any]:
            return {
                "turno_id": str(review.shift_id),
                other_key: names.get(other_id),
                "puntaje": review.rating,
                "comentario": review.comment,
                # Es un dato suyo aunque la administración lo haya ocultado.
                **({"comentario_oculto_en_la_app": True} if review.comment_hidden_at else {}),
                "fecha": iso(review.created_at),
            }

        return {
            "resenas_que_dejaste": [
                _row(r, "para", r.reviewee_user_id)
                for r in reviews
                if r.reviewer_user_id == user.id
            ],
            "resenas_que_recibiste": [
                _row(r, "de", r.reviewer_user_id)
                for r in reviews
                if r.reviewee_user_id == user.id
            ],
        }
