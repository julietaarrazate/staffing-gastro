"""shifts y worker_profiles: llegada avisada sin ubicación (2026-12-28)

ADR-0061. La llegada se marca con la ubicación del teléfono. Adentro de un
local, en un subsuelo o con el permiso apagado el teléfono a veces no se
ubica, y la persona que ya estaba en la puerta no tenía cómo decirlo: a las
dos horas quedaba como ausente. Desde este cambio puede avisar que llegó, y el
comercio lo confirma con un toque.

- `shifts.arrival_reported_at`: cuándo avisó.
- `shifts.arrival_report_reminder_sent_at`: se le recordó al comercio.
- `shifts.arrival_review_at`: pasó a revisión de la administración, en vez de
  la ausencia automática.
- `shifts.arrival_declined_at`: el comercio dijo «Todavía no llegó» cuando ya
  no quedaba tiempo para borrar el aviso sin dejarla ausente.
- `worker_profiles.arrival_reports`: cuántas veces avisó sin ubicación; sólo
  lo ve la administración.

Las cuatro de `shifts` pueden quedar vacías y la de `worker_profiles` tiene valor
por defecto: la versión anterior de la app sigue corriendo con esta base
(ADR-0052).

Revision ID: 0088
Revises: 0087 (avisados que estaban «Disponible ahora»)
"""

from collections.abc import Sequence

import sqlalchemy as sa

from alembic import op

revision: str = "0088"
down_revision: str | None = "0087"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


def upgrade() -> None:
    op.add_column(
        "shifts", sa.Column("arrival_reported_at", sa.DateTime(timezone=True), nullable=True)
    )
    op.add_column(
        "shifts",
        sa.Column("arrival_report_reminder_sent_at", sa.DateTime(timezone=True), nullable=True),
    )
    op.add_column(
        "shifts", sa.Column("arrival_review_at", sa.DateTime(timezone=True), nullable=True)
    )
    op.add_column(
        "shifts", sa.Column("arrival_declined_at", sa.DateTime(timezone=True), nullable=True)
    )
    op.add_column(
        "worker_profiles",
        sa.Column("arrival_reports", sa.Integer(), nullable=False, server_default="0"),
    )


def downgrade() -> None:
    op.drop_column("worker_profiles", "arrival_reports")
    op.drop_column("shifts", "arrival_declined_at")
    op.drop_column("shifts", "arrival_review_at")
    op.drop_column("shifts", "arrival_report_reminder_sent_at")
    op.drop_column("shifts", "arrival_reported_at")
