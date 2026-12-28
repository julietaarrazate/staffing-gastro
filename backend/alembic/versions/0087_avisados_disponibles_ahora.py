"""shifts: de los avisados, cuántos estaban «Disponible ahora» (2026-12-28)

ADR-0059. Al comercio se le decía «Le avisamos a 5 personas cerca», y de la
mayoría no se sabe dónde está: eligieron esa zona al registrarse. Desde este
cambio la línea dice «1 disponible ahora y 4 de la zona». El total ya se
guardaba (`notified_count`, 0082); `notified_live_count` guarda la otra mitad.

`notified_dormant_count`: a cuántas personas que no abren la app hace rato les
llegó también el aviso. No se le dice al comercio ni se cuentan, pero hay que
saberlo: si no, un turno que sólo le llegó a ellas parece que no le llegó a
nadie y cada edición les repite el aviso.

Dos columnas que pueden quedar vacías: la versión anterior de la app sigue
corriendo con esta base (ADR-0052). Los turnos de antes quedan en `NULL`, que
es «no se sabe», y la app les sigue diciendo sólo el total.

Revision ID: 0087
Revises: 0086 (cuentas invitadas de prueba)
"""

from collections.abc import Sequence

import sqlalchemy as sa

from alembic import op

revision: str = "0087"
down_revision: str | None = "0086"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


def upgrade() -> None:
    op.add_column("shifts", sa.Column("notified_live_count", sa.Integer(), nullable=True))
    op.add_column("shifts", sa.Column("notified_dormant_count", sa.Integer(), nullable=True))


def downgrade() -> None:
    op.drop_column("shifts", "notified_dormant_count")
    op.drop_column("shifts", "notified_live_count")
