"""shift: a cuántos se les avisó y desde cuándo es urgente (2026-12-24, ADR-0054)

Cuatro datos del turno, todos opcionales:

- `notified_count`: a cuántas personas les llegó el aviso, en la tanda que más
  alcanzó. Cero es que no hay nadie cerca con ese puesto.
- `urgent_at`: cuándo Oído lo marcó urgente porque faltaban menos de 6 horas.
  Vacío con `urgent` prendido quiere decir que lo marcó el comercio.
- `searching_since`: desde cuándo busca a alguien. Se renueva cuando quien lo
  tenía lo deja, o si el comercio lo cambia por otro puesto u otra zona.
- `audience_changed_at`: cuándo fue ese cambio, desde que está libre.

Los turnos que ya existen quedan con los cuatro vacíos: de los publicados antes no
se sabe a cuántos se les avisó, y los que ya estaban marcados como urgentes no
dicen quién los marcó, así que cuentan como del comercio.

Sólo agrega columnas que aceptan vacío: la versión anterior de la app puede
seguir corriendo con esta base (ADR-0052).

Revision ID: 0082
Revises: 0081 (plazo para confirmar y salida que nadie marcó)
"""

from collections.abc import Sequence

import sqlalchemy as sa

from alembic import op

revision: str = "0082"
down_revision: str | None = "0081"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


def upgrade() -> None:
    op.add_column("shifts", sa.Column("notified_count", sa.Integer(), nullable=True))
    op.add_column("shifts", sa.Column("urgent_at", sa.DateTime(timezone=True), nullable=True))
    op.add_column(
        "shifts", sa.Column("searching_since", sa.DateTime(timezone=True), nullable=True)
    )
    op.add_column(
        "shifts", sa.Column("audience_changed_at", sa.DateTime(timezone=True), nullable=True)
    )


def downgrade() -> None:
    op.drop_column("shifts", "audience_changed_at")
    op.drop_column("shifts", "searching_since")
    op.drop_column("shifts", "urgent_at")
    op.drop_column("shifts", "notified_count")
