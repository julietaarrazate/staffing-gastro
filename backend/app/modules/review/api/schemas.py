"""Esquemas HTTP (Pydantic) del módulo review."""

from datetime import datetime
from uuid import UUID

from pydantic import BaseModel, ConfigDict, Field


class ReviewResponse(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: UUID
    shift_id: UUID
    reviewer_user_id: UUID
    reviewee_user_id: UUID
    rating: int
    comment: str | None
    # Sólo lo ve quien lo escribió: la administración ocultó su comentario.
    comment_hidden: bool = False
    created_at: datetime
    # Cuándo se le empezó a mostrar a la otra parte (`None`: todavía no) y
    # cuándo cierra el plazo, que es cuando se publica sola.
    published_at: datetime | None = None
    window_closes_at: datetime | None = None


class PublicReviewResponse(BaseModel):
    """Una reseña como la ve cualquiera con sesión, en el perfil de una
    persona o de un comercio: sin autor y sin turno. La pantalla nunca los
    mostró; viajaban igual, y con ellos un comercio ajeno al turno sabía qué
    persona había escrito qué de otro comercio (y al revés). Las dos partes
    del turno siguen recibiendo `ReviewResponse`."""

    model_config = ConfigDict(from_attributes=True)

    id: UUID
    rating: int
    comment: str | None
    # Acá siempre `False`: que la administración ocultó un comentario lo sabe
    # sólo quien lo escribió (`Review.vista_por`).
    comment_hidden: bool = False
    created_at: datetime


class AdminReviewResponse(BaseModel):
    """Una reseña en la ficha de una persona, para la administración."""

    id: UUID
    shift_id: UUID
    # ¿La dejó la persona de la ficha, o la recibió?
    written_by_them: bool
    # La otra parte del turno. `None` si la cuenta ya no existe.
    other_user_id: UUID
    other_name: str | None
    rating: int
    comment: str | None
    comment_hidden: bool
    created_at: datetime
    # `None`: todavía no se le muestra a quien la recibió.
    published_at: datetime | None = None


class CommentVisibilityRequest(BaseModel):
    hidden: bool


class SubmitReviewRequest(BaseModel):
    rating: int = Field(ge=1, le=5)
    comment: str | None = Field(default=None, max_length=1000)
