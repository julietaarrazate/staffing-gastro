"""identity: el dispositivo de cada sesión (2026-12-19)

`refresh_sessions.user_agent` y `started_at`: el navegador desde el que se
abrió la sesión y cuándo se entró en ese dispositivo, para «Sesiones
abiertas» en Ajustes y para el aviso de ingreso de admin desde un
dispositivo nuevo. Las dos aceptan vacío: las sesiones de antes no lo
tienen, y se completa cuando se renuevan.

Revision ID: 0075
Revises: 0074 (vencimientos de servicios)
"""

from collections.abc import Sequence

import sqlalchemy as sa

from alembic import op

revision: str = "0075"
down_revision: str | None = "0074"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


def upgrade() -> None:
    op.add_column("refresh_sessions", sa.Column("user_agent", sa.String(255), nullable=True))
    op.add_column(
        "refresh_sessions", sa.Column("started_at", sa.DateTime(timezone=True), nullable=True)
    )


def downgrade() -> None:
    op.drop_column("refresh_sessions", "started_at")
    op.drop_column("refresh_sessions", "user_agent")
