"""Entidades del dominio de reseñas (calificación bidireccional por turno)."""

from dataclasses import dataclass, field, replace
from datetime import datetime
from uuid import UUID, uuid4


@dataclass
class Review:
    """Una calificación que un participante de un turno le deja al otro.

    El turno define quién califica a quién: comercio y trabajador asignado
    se califican mutuamente una vez que el turno está cerrado (FINALIZADO o
    PAGADO). Cada uno puede dejar una sola reseña por turno.
    """

    shift_id: UUID
    reviewer_user_id: UUID
    reviewee_user_id: UUID
    rating: int
    comment: str | None = None

    id: UUID = field(default_factory=uuid4)
    created_at: datetime | None = None
    # La administración ocultó el comentario. La nota sigue contando.
    comment_hidden_at: datetime | None = None
    comment_hidden_by: UUID | None = None
    # Publicación (`domain/plazo.py`): cuándo se le empezó a mostrar a quien
    # la recibe y a contar en su promedio. `None`: todavía no (falta que la
    # otra parte califique o que cierre el plazo).
    published_at: datetime | None = None
    # Hasta cuándo se podía calificar ese turno: ese día se publica sola.
    # `None` en las de antes de la regla, que ya estaban publicadas.
    window_closes_at: datetime | None = None

    @property
    def comment_hidden(self) -> bool:
        return self.comment_hidden_at is not None

    @property
    def published(self) -> bool:
        return self.published_at is not None

    def vista_por(self, user_id: UUID | None) -> "Review":
        """Como la ve esa persona (`None`: cualquiera). Un comentario oculto
        lo sigue leyendo sólo quien lo escribió, que además sabe que se
        ocultó; para el resto, en la app queda la nota, sin decir que había
        algo más."""
        if not self.comment_hidden or user_id == self.reviewer_user_id:
            return self
        return replace(self, comment=None, comment_hidden_at=None, comment_hidden_by=None)
