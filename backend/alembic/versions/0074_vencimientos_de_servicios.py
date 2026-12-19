"""admin: vencimientos de servicios (2026-12-19)

`service_expirations`: lo que vence de cada servicio externo, cargado a mano
desde `/admin/servicios`. Tabla nueva y vacía.

Revision ID: 0074
Revises: 0073 (marca de confirmación enviada)
"""

from collections.abc import Sequence

import sqlalchemy as sa

from sqlalchemy.dialects import postgresql

from alembic import op

revision: str = "0074"
down_revision: str | None = "0073"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


def upgrade() -> None:
    op.create_table(
        "service_expirations",
        sa.Column("id", postgresql.UUID(as_uuid=True), primary_key=True),
        sa.Column("service", sa.String(60), nullable=False),
        sa.Column("concept", sa.String(120), nullable=False),
        sa.Column("expires_on", sa.Date(), nullable=False),
        sa.Column("note", sa.String(300), nullable=True),
        sa.Column(
            "created_at",
            sa.DateTime(timezone=True),
            nullable=False,
            server_default=sa.func.now(),
        ),
    )
    op.create_index("ix_service_expirations_expires_on", "service_expirations", ["expires_on"])


def downgrade() -> None:
    op.drop_index("ix_service_expirations_expires_on", table_name="service_expirations")
    op.drop_table("service_expirations")
