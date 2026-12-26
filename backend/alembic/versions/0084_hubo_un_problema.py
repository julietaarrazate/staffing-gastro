"""shift: «hubo un problema» (2026-12-26)

Cualquiera de las dos partes puede avisar que un turno empezado salió mal
(ADR-0057). Es una marca en el turno: quién avisó, cuándo, por qué, la consulta
de Soporte que abrió, y cómo y quién lo resolvió.

Sólo agrega columnas que aceptan vacío: la versión anterior de la app puede
seguir corriendo con esta base (ADR-0052). Ahí la marca no se lee: un turno en
pausa por un aviso se cerraría solo, como antes de este cambio.

Revision ID: 0084
Revises: 0083 (ocultar el comentario de una reseña)
"""

from collections.abc import Sequence

import sqlalchemy as sa
from sqlalchemy.dialects import postgresql

from alembic import op

revision: str = "0084"
down_revision: str | None = "0083"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None

_COLUMNAS = (
    ("problem_reported_at", sa.DateTime(timezone=True)),
    ("problem_reported_by", sa.String(length=10)),
    ("problem_reason", sa.String(length=30)),
    ("problem_ticket_id", postgresql.UUID(as_uuid=True)),
    ("problem_resolved_at", sa.DateTime(timezone=True)),
    ("problem_resolution", sa.String(length=20)),
    ("problem_resolved_by_user_id", postgresql.UUID(as_uuid=True)),
)


def upgrade() -> None:
    for nombre, tipo in _COLUMNAS:
        op.add_column("shifts", sa.Column(nombre, tipo, nullable=True))
    # Parcial: los abiertos son pocos y es lo único que se busca.
    op.create_index(
        "ix_shifts_open_problem",
        "shifts",
        ["problem_reported_at"],
        postgresql_where=sa.text(
            "problem_reported_at IS NOT NULL AND problem_resolved_at IS NULL"
        ),
    )


def downgrade() -> None:
    op.drop_index("ix_shifts_open_problem", table_name="shifts")
    for nombre, _ in reversed(_COLUMNAS):
        op.drop_column("shifts", nombre)
