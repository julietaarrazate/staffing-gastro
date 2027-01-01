"""Las reseñas en la exportación de datos de una cuenta (2026-12-19).

En la baja las reseñas no se tocan: son historia compartida. Las que la
cuenta dejó siguen en el perfil de la otra persona, a nombre de «Cuenta
eliminada» (el nombre sale de la fila del usuario, que queda anonimizada).

Una reseña recibida que todavía no se publicó no va en la exportación
(2026-12-29): la persona la ve cuando califica o cuando cierra el plazo, y
por acá la leería antes de escribir la suya. Las que dejó van siempre.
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
            oculto = review.comment_hidden_at is not None
            es_suyo = review.reviewer_user_id == user.id
            return {
                "turno_id": str(review.shift_id),
                other_key: names.get(other_id),
                "puntaje": review.rating,
                # Un comentario que la administración ocultó va entero para
                # quien lo escribió. A quien lo recibió se le dice que está
                # guardado, sin el texto: puede llevar datos de otra persona.
                "comentario": review.comment if es_suyo or not oculto else None,
                **({"comentario_oculto_en_la_app": True} if oculto else {}),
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
                if r.reviewee_user_id == user.id and r.published_at is not None
            ],
        }
