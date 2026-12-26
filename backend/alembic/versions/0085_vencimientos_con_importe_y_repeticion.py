"""admin: los vencimientos llevan importe, moneda y repetición (2026-12-26)

Julieta, 2026-12-26: «Servicios» pasa a ser un almanaque que dice cuánto hay
que pagar cada mes. Para eso cada vencimiento guarda cuánto es, en qué moneda
y cada cuánto se repite (una vez, todos los meses, todos los años).

Sólo agrega columnas, con vacío o con un valor por defecto: la versión
anterior de la app puede seguir corriendo con esta base (ADR-0052). Lo ya
cargado queda sin importe y sin repetirse, como estaba.

Revision ID: 0085
Revises: 0084 («hubo un problema»)
"""

from collections.abc import Sequence

import sqlalchemy as sa

from alembic import op

revision: str = "0085"
down_revision: str | None = "0084"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None

_TABLA = "service_expirations"
_CHECKS = (
    ("ck_service_expirations_amount", "amount IS NULL OR amount >= 0"),
    ("ck_service_expirations_currency", "currency IN ('ARS', 'USD')"),
    ("ck_service_expirations_repeats", "repeats IN ('no', 'mensual', 'anual')"),
)


def upgrade() -> None:
    op.add_column(_TABLA, sa.Column("amount", sa.Numeric(12, 2), nullable=True))
    op.add_column(
        _TABLA, sa.Column("currency", sa.String(length=3), nullable=False, server_default="USD")
    )
    op.add_column(
        _TABLA, sa.Column("repeats", sa.String(length=10), nullable=False, server_default="no")
    )
    for nombre, condicion in _CHECKS:
        op.create_check_constraint(nombre, _TABLA, condicion)


def downgrade() -> None:
    for nombre, _ in reversed(_CHECKS):
        op.drop_constraint(nombre, _TABLA, type_="check")
    for columna in ("repeats", "currency", "amount"):
        op.drop_column(_TABLA, columna)
