"""admin: vencimientos que ya se conocen, precargados (2026-12-19)

Julieta, 2026-12-19: quien administra tiene que poder resolver sin tipear lo
que el equipo ya sabe. Se precarga el único vencimiento con fecha conocida, el
paso de Render a Starter el 31/12/2026, para que el mail de 30 y de 7 días
antes salga solo. Si la admin ya lo cargó a mano, no se duplica. Los demás
(dominio, cobros) se cargan desde `/admin/servicios` cuando se sepa la fecha.

Revision ID: 0075
Revises: 0074 (vencimientos de servicios)
"""

import uuid
from collections.abc import Sequence
from datetime import date

import sqlalchemy as sa

from alembic import op

revision: str = "0075"
down_revision: str | None = "0074"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None

_CONOCIDOS = [
    (
        "render",
        "Paso a Starter (USD 7 por mes)",
        date(2026, 12, 31),
        "Precargado. El backend deja de dormirse y se termina el riesgo de las 750 horas gratis.",
    ),
]


def upgrade() -> None:
    bind = op.get_bind()
    for service, concept, expires_on, note in _CONOCIDOS:
        ya_esta = bind.execute(
            sa.text(
                "SELECT 1 FROM service_expirations "
                "WHERE service = :service AND expires_on = :expires_on"
            ),
            {"service": service, "expires_on": expires_on},
        ).first()
        if ya_esta:
            continue
        bind.execute(
            sa.text(
                "INSERT INTO service_expirations (id, service, concept, expires_on, note) "
                "VALUES (CAST(:id AS UUID), :service, :concept, :expires_on, :note)"
            ),
            {
                "id": str(uuid.uuid4()),
                "service": service,
                "concept": concept,
                "expires_on": expires_on,
                "note": note,
            },
        )


def downgrade() -> None:
    # No se borra: la admin pudo haber editado la fila, y es un dato suyo.
    pass
