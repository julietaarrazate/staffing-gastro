"""reviews: una reseña se publica cuando calificaron los dos o al cerrar el plazo (2026-12-29)

Hasta acá una reseña se le mostraba a quien la recibía en el momento, y no
había plazo para calificar (auditoría antes de la beta, S5). Dos columnas:

- `published_at`: cuándo se le empezó a mostrar a quien la recibe y a contar
  en su promedio. Sin valor: todavía no.
- `window_closes_at`: cierre del plazo para calificar ese turno (14 días
  desde su fin); ese día la reseña se publica sola.

Las reseñas que ya existen quedan publicadas con su fecha de creación: ya se
veían, y esconderlas ahora cambiaría promedios que la gente ya vio.

La versión anterior de la app, que no conoce las columnas, sigue corriendo
con esta base (ADR-0052): las dos aceptan vacío. Una reseña que esa versión
guarde mientras se despliega la nueva queda sin publicar y sin cierre; el
chequeo de publicación la toma contando desde que se escribió.

Revision ID: 0091
Revises: 0090 (el email se puede corregir antes de confirmarlo)
"""

from collections.abc import Sequence

import sqlalchemy as sa

from alembic import op

revision: str = "0091"
down_revision: str | None = "0090"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


def upgrade() -> None:
    op.add_column(
        "reviews", sa.Column("published_at", sa.DateTime(timezone=True), nullable=True)
    )
    op.add_column(
        "reviews", sa.Column("window_closes_at", sa.DateTime(timezone=True), nullable=True)
    )
    op.execute("UPDATE reviews SET published_at = created_at WHERE published_at IS NULL")


def downgrade() -> None:
    op.drop_column("reviews", "window_closes_at")
    op.drop_column("reviews", "published_at")
