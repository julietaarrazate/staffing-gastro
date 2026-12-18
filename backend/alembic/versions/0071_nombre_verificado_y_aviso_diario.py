"""identidad: nombre verificado fijo y aviso diario de la cola (2026-12-18)

- `identity_claims.verified_name`: con qué nombre se aprobó la identidad. Los
  documentos se borran al decidir (ADR-0021), así que es el único rastro. Para
  las identidades ya aprobadas se toma el nombre que la cuenta tiene hoy.
- `daily_notices`: qué aviso de una vez por día ya salió (el mail a la admin
  con el tamaño de la cola de identidad). Tabla nueva y vacía.

Revision ID: 0071
Revises: 0070 (índice del email en minúsculas)
"""

from collections.abc import Sequence

import sqlalchemy as sa

from alembic import op

revision: str = "0071"
down_revision: str | None = "0070"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


def upgrade() -> None:
    op.add_column(
        "identity_claims", sa.Column("verified_name", sa.String(255), nullable=True)
    )
    op.execute(
        """
        UPDATE identity_claims
        SET verified_name = (
            SELECT users.full_name FROM users WHERE users.id = identity_claims.user_id
        )
        WHERE status = 'verificada' AND claim_type <> 'negocio_verificado'
        """
    )
    op.create_table(
        "daily_notices",
        sa.Column("name", sa.String(60), primary_key=True),
        sa.Column("day", sa.Date(), primary_key=True),
    )


def downgrade() -> None:
    op.drop_table("daily_notices")
    op.drop_column("identity_claims", "verified_name")
