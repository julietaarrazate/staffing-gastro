"""users.verification_reminders + users.verification_reminded_at (ADR-0065)

Cuántos recordatorios de verificación se le mandaron a la cuenta y cuándo fue
el último: los dos automáticos al comercio sin constancia, y el botón
«Recordarle» de la ficha de quien trabaja sin identidad verificada.

Sólo agrega (ADR-0052): la versión anterior de la app no conoce las columnas y
sigue dando altas con esta base (una tiene valor por defecto y la otra admite
nulo).

Revision ID: 0094
Revises: 0093 (locales del comercio)
"""

from collections.abc import Sequence

import sqlalchemy as sa

from alembic import op

revision: str = "0094"
down_revision: str | None = "0093"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


def upgrade() -> None:
    op.add_column(
        "users",
        sa.Column("verification_reminders", sa.Integer(), server_default="0", nullable=False),
    )
    op.add_column(
        "users",
        sa.Column("verification_reminded_at", sa.DateTime(timezone=True), nullable=True),
    )


def downgrade() -> None:
    op.drop_column("users", "verification_reminded_at")
    op.drop_column("users", "verification_reminders")
