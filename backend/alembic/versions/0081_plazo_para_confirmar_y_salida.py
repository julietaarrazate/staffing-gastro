"""shift: plazo para confirmar y salida que nadie marcó (2026-12-23, ADR-0053)

Cinco datos de quien tiene el turno ahora, todos opcionales:

- `assigned_at` y `confirm_by`: cuándo la eligió el comercio y hasta cuándo
  puede confirmar; `confirm_reminder_sent_at`, cuándo se le recordó.
- `check_out_by`: quién marcó la salida si no fue la persona (`comercio` u
  `oido`); `check_out_reminder_sent_at`, cuándo se avisó que faltaba marcarla.

Los turnos que ya existen quedan sin plazo: quien ya estaba elegido al subir
esta versión no tuvo ningún aviso con una hora límite, así que lo sigue
resolviendo la cobertura, como hasta ahora.

Sólo agrega columnas que aceptan vacío: la versión anterior de la app puede
seguir corriendo con esta base (ADR-0052).

Revision ID: 0081
Revises: 0080 (cuentas de prueba)
"""

from collections.abc import Sequence

import sqlalchemy as sa

from alembic import op

revision: str = "0081"
down_revision: str | None = "0080"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None

_FECHAS = (
    "assigned_at",
    "confirm_by",
    "confirm_reminder_sent_at",
    "check_out_reminder_sent_at",
)


def upgrade() -> None:
    for columna in _FECHAS:
        op.add_column("shifts", sa.Column(columna, sa.DateTime(timezone=True), nullable=True))
    op.add_column("shifts", sa.Column("check_out_by", sa.String(length=10), nullable=True))


def downgrade() -> None:
    op.drop_column("shifts", "check_out_by")
    for columna in reversed(_FECHAS):
        op.drop_column("shifts", columna)
