"""review: ocultar el comentario de una reseña (2026-12-24)

La administración puede ocultar un comentario que no cumple las reglas. La nota
no se toca. Se guarda cuándo y quién lo hizo, y se puede volver a mostrar.

Sólo agrega columnas que aceptan vacío: la versión anterior de la app puede
seguir corriendo con esta base (ADR-0052), aunque ahí el comentario se ve.

Revision ID: 0083
Revises: 0082 (avisos que dicen la verdad)
"""

from collections.abc import Sequence

import sqlalchemy as sa
from sqlalchemy.dialects import postgresql

from alembic import op

revision: str = "0083"
down_revision: str | None = "0082"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


def upgrade() -> None:
    op.add_column(
        "reviews", sa.Column("comment_hidden_at", sa.DateTime(timezone=True), nullable=True)
    )
    op.add_column(
        "reviews", sa.Column("comment_hidden_by", postgresql.UUID(as_uuid=True), nullable=True)
    )


def downgrade() -> None:
    op.drop_column("reviews", "comment_hidden_by")
    op.drop_column("reviews", "comment_hidden_at")
