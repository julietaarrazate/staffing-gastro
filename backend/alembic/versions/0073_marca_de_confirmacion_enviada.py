"""identidad: cuándo salió el mail de confirmación y cuántos recordatorios (2026-12-19)

Desde este cambio una cuenta con el email sin confirmar no puede publicar ni
postularse, pero sólo si el mail de confirmación le salió alguna vez: nadie
queda trabado porque el cupo de mails estaba agotado o el proveedor falló.

- `users.confirmation_sent_at`: primera vez que el proveedor aceptó ese mail.
- `users.confirmation_reminders`: recordatorios enviados (0, 1 o 2).
- `users.confirmation_failed_attempts` y `users.confirmation_last_attempt_at`:
  cuántas veces la pasada diaria intentó mandarlo habiendo cupo y el proveedor
  no lo aceptó, y cuándo fue la última. Con eso la pasada pone al final de la
  fila a la dirección que falla y deja de insistir al tercer fallo.

Las cuentas que ya existen quedan con la marca NULA a propósito: de ellas no
se sabe si el mail llegó a salir (antes no se anotaba), así que no se las
frena de golpe. La pasada diaria les manda una confirmación nueva, de a pocas
por día, y recién ahí quedan con la marca puesta.

Revision ID: 0073
Revises: 0072 (registro de acciones de admin)
"""

from collections.abc import Sequence

import sqlalchemy as sa

from alembic import op

revision: str = "0073"
down_revision: str | None = "0072"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


def upgrade() -> None:
    op.add_column(
        "users",
        sa.Column("confirmation_sent_at", sa.DateTime(timezone=True), nullable=True),
    )
    op.add_column(
        "users",
        sa.Column(
            "confirmation_reminders", sa.Integer(), nullable=False, server_default="0"
        ),
    )
    op.add_column(
        "users",
        sa.Column(
            "confirmation_failed_attempts", sa.Integer(), nullable=False, server_default="0"
        ),
    )
    op.add_column(
        "users",
        sa.Column("confirmation_last_attempt_at", sa.DateTime(timezone=True), nullable=True),
    )


def downgrade() -> None:
    op.drop_column("users", "confirmation_last_attempt_at")
    op.drop_column("users", "confirmation_failed_attempts")
    op.drop_column("users", "confirmation_reminders")
    op.drop_column("users", "confirmation_sent_at")
