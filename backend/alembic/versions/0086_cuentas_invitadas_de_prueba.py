"""identity: las cuentas invitadas quedan marcadas de prueba (2026-12-27)

Julieta, 2026-12-27: entró con «Explorar sin cuenta», publicó un evento de
prueba y quedó a la vista de todos: los cinco turnos estaban en el mapa del
sitio y les llegaron a personas reales. La 0080 sólo había marcado las dos
cuentas de «Ver como»; las invitadas se sacaban de los números por su email,
pero no vivían en el arenero (ADR-0049).

Desde este cambio nacen marcadas (`guest_login`); esta migración marca las que
ya existen. Sólo cambia un dato en dos filas: la versión anterior de la app
puede seguir corriendo con esta base (ADR-0052).

Volver atrás no las desmarca: no se sabe cuáles había marcado la
administradora a mano, y dejarlas de prueba es el lado seguro.

Revision ID: 0086
Revises: 0085 (vencimientos con importe y repetición)
"""

from collections.abc import Sequence

import sqlalchemy as sa

from alembic import op

revision: str = "0086"
down_revision: str | None = "0085"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None

# Copia fija de `GUEST_ACCOUNTS` (identity): una migración no importa código
# de la app, que puede cambiar después.
_CUENTAS_INVITADAS = ("invitado.trabajador@oido.beta", "invitado.comercio@oido.beta")


def marcar_las_invitadas() -> sa.Update:
    """La sentencia que corre `upgrade()` (el test corre esta misma)."""
    users = sa.table(
        "users", sa.column("email", sa.String), sa.column("is_test_account", sa.Boolean)
    )
    return (
        users.update()
        .where(users.c.email.in_(_CUENTAS_INVITADAS))
        .values(is_test_account=True)
    )


def upgrade() -> None:
    op.execute(marcar_las_invitadas())


def downgrade() -> None:
    pass
