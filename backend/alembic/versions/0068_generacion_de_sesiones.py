"""usuarios: la generación de sesiones (ADR-0041, 2026-12-17)

- `users.session_generation`: sube cada vez que se cierran todas las sesiones
  de la cuenta (contraseña nueva, reclamo con Google, suspensión, reuso de un
  token). Una sesión se guarda, y un token vale, sólo en la generación en la
  que se validó su credencial.
- `two_factor_challenges.session_generation`: la generación que vio el
  ingreso al validar la contraseña (o Google), para el paso del código.

Las filas que ya existen quedan en 0, que es también lo que vale un token
emitido antes de este cambio: nadie pierde su sesión al desplegar.

Revision ID: 0068
Revises: 0067 (postulación «Puedo ir ya»)
"""

from collections.abc import Sequence

import sqlalchemy as sa

from alembic import op

revision: str = "0068"
down_revision: str | None = "0067"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


def upgrade() -> None:
    for table in ("users", "two_factor_challenges"):
        op.add_column(
            table,
            sa.Column(
                "session_generation", sa.Integer(), nullable=False, server_default="0"
            ),
        )


def downgrade() -> None:
    for table in ("two_factor_challenges", "users"):
        op.drop_column(table, "session_generation")
