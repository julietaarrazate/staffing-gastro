"""identity: marca de cuenta de prueba (2026-12-20, ADR-0049)

`users.is_test_account`: la admin marca una cuenta como de prueba desde su
ficha. Una cuenta de prueba sólo se cruza con otras de prueba (feed,
búsquedas, avisos, postulaciones, invitaciones) y queda fuera de los números
del panel, del uso del plan y de la reputación de las cuentas reales.

Las dos cuentas de «Ver como» del panel (`prueba.trabajador@oido.beta` y
`prueba.comercio@oido.beta`) nacen marcadas: no son de nadie y ya se
excluían de las métricas por su email. Las de prueba de personas (las de
Julieta y Abril) las marca la admin a mano en producción.

Revision ID: 0080
Revises: 0079 (invitaciones a turnos)
"""

from collections.abc import Sequence

import sqlalchemy as sa

from alembic import op

revision: str = "0080"
down_revision: str | None = "0079"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None

# Copia fija de `TEST_ACCOUNT_EMAILS` (identity): una migración no importa
# código de la app, que puede cambiar después.
_CUENTAS_DE_VER_COMO = ("prueba.trabajador@oido.beta", "prueba.comercio@oido.beta")


def upgrade() -> None:
    op.add_column(
        "users",
        sa.Column(
            "is_test_account",
            sa.Boolean(),
            nullable=False,
            server_default=sa.false(),
        ),
    )
    users = sa.table("users", sa.column("email", sa.String), sa.column("is_test_account", sa.Boolean))
    op.execute(
        users.update()
        .where(users.c.email.in_(_CUENTAS_DE_VER_COMO))
        .values(is_test_account=True)
    )


def downgrade() -> None:
    op.drop_column("users", "is_test_account")
