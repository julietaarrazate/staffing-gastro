"""worker_profiles: «¿Seguís disponible?» antes de apagar «Disponible ahora» (2026-12-28)

ADR-0062. «Disponible ahora» pasa de cuatro horas a dos y, quince minutos antes
de apagarse, le pregunta a la persona si sigue. Para preguntar una sola vez por
ventana hace falta anotar que ya se preguntó:

- `worker_profiles.available_now_asked_at`: cuándo se le preguntó. Se vacía al
  prender, al seguir y al apagar.

Puede quedar vacía: la versión anterior de la app sigue corriendo con esta base
(ADR-0052). Quien lo tenía prendido desde antes conserva su hora de apagado.

Revision ID: 0089
Revises: 0088 (llegada avisada sin ubicación)
"""

from collections.abc import Sequence

import sqlalchemy as sa

from alembic import op

revision: str = "0089"
down_revision: str | None = "0088"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


def upgrade() -> None:
    op.add_column(
        "worker_profiles",
        sa.Column("available_now_asked_at", sa.DateTime(timezone=True), nullable=True),
    )


def downgrade() -> None:
    op.drop_column("worker_profiles", "available_now_asked_at")
