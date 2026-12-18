"""usuarios: índice sobre lower(email) (revisión previa a la beta, 2026-12-18)

El alta, el ingreso, el ingreso con Google y recuperar la contraseña buscan la
cuenta por `lower(email)`. El índice que existe es sobre `email`, así que cada
búsqueda recorría la tabla entera: no se nota con pocas cuentas y sí con
decenas de miles. No es único: la unicidad la sigue dando el de `email`.

Revision ID: 0070
Revises: 0069 (tope diario de mails)
"""

from collections.abc import Sequence

import sqlalchemy as sa

from alembic import op

revision: str = "0070"
down_revision: str | None = "0069"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


def upgrade() -> None:
    op.create_index("ix_users_email_lower", "users", [sa.text("lower(email)")])


def downgrade() -> None:
    op.drop_index("ix_users_email_lower", table_name="users")
