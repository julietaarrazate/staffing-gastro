"""mails: la cuenta diaria de envíos (ADR-0030, 2026-12-18)

`email_daily_usage`: una fila por día (UTC) con cuántos mails salieron y qué
aviso recibió la admin. Sostiene el tope propio debajo del cupo gratis del
proveedor. Tabla nueva y vacía: no toca filas existentes.

Revision ID: 0069
Revises: 0068 (generación de sesiones)
"""

from collections.abc import Sequence

import sqlalchemy as sa

from alembic import op

revision: str = "0069"
down_revision: str | None = "0068"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


def upgrade() -> None:
    op.create_table(
        "email_daily_usage",
        sa.Column("day", sa.Date(), primary_key=True),
        sa.Column("sent", sa.Integer(), nullable=False, server_default="0"),
        sa.Column("notified", sa.Integer(), nullable=False, server_default="0"),
    )


def downgrade() -> None:
    op.drop_table("email_daily_usage")
