"""shift: invitaciones a un turno (2026-12-20, ADR-0046)

`shift_invitations`: el comercio invita a mano a una persona a un turno
abierto y ella decide si va. Se guarda sólo lo que hizo la persona
(pendiente, aceptada, rechazada), hasta cuándo vale la invitación
(`expires_at`, por urgencia del turno) y cuándo se cerró la ronda para
avisarle al comercio una sola vez que nadie contestó. Una por persona y por
turno (UNIQUE).

Revision ID: 0077
Revises: 0076 (dispositivo de cada sesión)
"""

from collections.abc import Sequence

import sqlalchemy as sa
from sqlalchemy.dialects import postgresql

from alembic import op

revision: str = "0077"
down_revision: str | None = "0076"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


def upgrade() -> None:
    op.create_table(
        "shift_invitations",
        sa.Column("id", postgresql.UUID(as_uuid=True), primary_key=True),
        sa.Column(
            "shift_id", postgresql.UUID(as_uuid=True), sa.ForeignKey("shifts.id", ondelete="CASCADE"), nullable=False
        ),
        sa.Column(
            "worker_profile_id",
            postgresql.UUID(as_uuid=True),
            sa.ForeignKey("worker_profiles.id", ondelete="CASCADE"),
            nullable=False,
        ),
        sa.Column(
            "company_id",
            postgresql.UUID(as_uuid=True),
            sa.ForeignKey("company_profiles.id", ondelete="CASCADE"),
            nullable=False,
        ),
        sa.Column("status", sa.String(12), nullable=False, server_default="pendiente"),
        sa.Column(
            "created_at", sa.DateTime(timezone=True), nullable=False, server_default=sa.func.now()
        ),
        sa.Column("expires_at", sa.DateTime(timezone=True), nullable=False),
        sa.Column("responded_at", sa.DateTime(timezone=True), nullable=True),
        sa.Column("ronda_cerrada_at", sa.DateTime(timezone=True), nullable=True),
        sa.UniqueConstraint(
            "shift_id", "worker_profile_id", name="uq_shift_invitations_shift_worker"
        ),
        sa.CheckConstraint(
            "status IN ('pendiente', 'aceptada', 'rechazada')",
            name="ck_shift_invitations_status",
        ),
    )
    op.create_index(
        "ix_shift_invitations_worker_created",
        "shift_invitations",
        ["worker_profile_id", "created_at"],
    )
    op.create_index("ix_shift_invitations_company_id", "shift_invitations", ["company_id"])
    op.create_index(
        "ix_shift_invitations_ronda_abierta",
        "shift_invitations",
        ["shift_id"],
        postgresql_where=sa.text("ronda_cerrada_at IS NULL"),
    )


def downgrade() -> None:
    op.drop_index("ix_shift_invitations_ronda_abierta", table_name="shift_invitations")
    op.drop_index("ix_shift_invitations_company_id", table_name="shift_invitations")
    op.drop_index("ix_shift_invitations_worker_created", table_name="shift_invitations")
    op.drop_table("shift_invitations")
