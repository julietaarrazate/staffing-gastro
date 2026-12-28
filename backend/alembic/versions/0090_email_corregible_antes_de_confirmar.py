"""users y los enlaces por mail: el email se puede corregir antes de confirmarlo (2026-12-28)

Quien escribía mal su mail al registrarse no tenía cómo corregirlo (auditoría
antes de la beta, X1). Ahora una cuenta sin confirmar puede cambiar la
dirección, con su contraseña. Para que el enlace que salió a la dirección
equivocada no confirme la nueva:

- `users.email_version`: sube en uno cada vez que se corrige la dirección.
- `email_verification_tokens.email_version`: la versión de la dirección a la
  que se mandó ese enlace. Un enlace sólo confirma si coincide con la de la
  cuenta.
- `password_reset_tokens.email_version`: lo mismo para los enlaces de
  «recuperar contraseña», que además confirman el email al usarse. Sin esto,
  quien recibiera en la casilla equivocada un enlace de recuperación se
  quedaba con la cuenta después de la corrección.

Las dos arrancan en 0: las cuentas y los enlaces que ya existen siguen
valiendo, y la versión anterior de la app, que no conoce las columnas, sigue
corriendo con esta base (ADR-0052).

Revision ID: 0090
Revises: 0089 («Disponible ahora» pregunta antes de apagarse)
"""

from collections.abc import Sequence

import sqlalchemy as sa

from alembic import op

revision: str = "0090"
down_revision: str | None = "0089"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


def upgrade() -> None:
    op.add_column(
        "users",
        sa.Column("email_version", sa.Integer(), nullable=False, server_default="0"),
    )
    op.add_column(
        "email_verification_tokens",
        sa.Column("email_version", sa.Integer(), nullable=False, server_default="0"),
    )
    op.add_column(
        "password_reset_tokens",
        sa.Column("email_version", sa.Integer(), nullable=False, server_default="0"),
    )


def downgrade() -> None:
    op.drop_column("password_reset_tokens", "email_version")
    op.drop_column("email_verification_tokens", "email_version")
    op.drop_column("users", "email_version")
