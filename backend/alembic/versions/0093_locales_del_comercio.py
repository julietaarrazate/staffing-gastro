"""company_locations + shifts.location_id: locales del comercio (ADR-0063)

Un turno normal se hace en un local del comercio que la administración
validó. Hasta ahora el comercio tenía una sola dirección, que nadie revisaba,
y el turno aceptaba la dirección que le mandaran.

- `company_locations`: los locales, con su estado (`en_revision`, `validado`,
  `rechazado`).
- `shifts.location_id`: el local del que salió el turno. Sin valor en los
  turnos de antes, en los eventos y si el local se borra.
- Cada comercio que ya tiene la dirección completa en su perfil recibe su
  **local principal en revisión**: nadie miró nunca esa dirección. Los valida
  la administración antes de prender `LOCALES_VALIDADOS_OBLIGATORIO`.

La versión anterior de la app no conoce ni la tabla ni la columna y sigue
corriendo con esta base (ADR-0052): crea turnos sin `location_id`, como hasta
ahora. Lo que cambie en la dirección de un perfil mientras se despliega la
nueva lo alcanza el primer guardado del perfil con la versión nueva.

Revision ID: 0093
Revises: 0092 (subidas de documento sin enviar)
"""

from collections.abc import Sequence

import sqlalchemy as sa
from sqlalchemy.dialects import postgresql

from alembic import op

revision: str = "0093"
down_revision: str | None = "0092"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


def upgrade() -> None:
    op.create_table(
        "company_locations",
        sa.Column("id", postgresql.UUID(as_uuid=True), primary_key=True),
        sa.Column("company_id", postgresql.UUID(as_uuid=True), nullable=False),
        sa.Column("name", sa.String(length=60), nullable=False),
        sa.Column("address", sa.String(length=255), nullable=False),
        sa.Column("city", sa.String(length=120), nullable=False),
        sa.Column("latitude", sa.Float(), nullable=False),
        sa.Column("longitude", sa.Float(), nullable=False),
        sa.Column("is_main", sa.Boolean(), server_default=sa.text("false"), nullable=False),
        sa.Column("status", sa.String(length=20), nullable=False),
        sa.Column("rejection_reason", sa.String(length=300), nullable=True),
        sa.Column("reviewed_at", sa.DateTime(timezone=True), nullable=True),
        sa.Column("reviewed_by", postgresql.UUID(as_uuid=True), nullable=True),
        sa.Column(
            "created_at", sa.DateTime(timezone=True), server_default=sa.func.now(), nullable=False
        ),
        sa.Column(
            "updated_at", sa.DateTime(timezone=True), server_default=sa.func.now(), nullable=False
        ),
        # Bloqueo optimista, como en `shifts` (ADR-0016).
        sa.Column("version", sa.Integer(), server_default="1", nullable=False),
        sa.ForeignKeyConstraint(["company_id"], ["company_profiles.id"], ondelete="CASCADE"),
    )
    op.create_index("ix_company_locations_company_id", "company_locations", ["company_id"])
    op.create_index(
        "ix_company_locations_status_updated_at", "company_locations", ["status", "updated_at"]
    )
    op.create_index(
        "uq_company_locations_main",
        "company_locations",
        ["company_id"],
        unique=True,
        postgresql_where=sa.text("is_main"),
    )

    op.add_column("shifts", sa.Column("location_id", postgresql.UUID(as_uuid=True), nullable=True))
    op.create_foreign_key(
        "fk_shifts_location_id_company_locations",
        "shifts",
        "company_locations",
        ["location_id"],
        ["id"],
        ondelete="SET NULL",
    )

    # El local principal de cada comercio que ya cargó su dirección completa.
    # El nombre es el barrio, que es como el comercio ya lo conoce; lo puede
    # cambiar después. Entra en revisión. `~ '\S'` pide al menos una letra: un
    # perfil con la dirección o el barrio hechos sólo de espacios, tabulaciones
    # o saltos de línea no genera un local (no se podría leer después).
    op.execute(
        sa.text(
            r"""
            INSERT INTO company_locations
                (id, company_id, name, address, city, latitude, longitude, is_main, status)
            SELECT gen_random_uuid(), id,
                   left(btrim(city, E' \t\n\r'), 60),
                   btrim(address, E' \t\n\r'),
                   btrim(city, E' \t\n\r'),
                   latitude, longitude, true, 'en_revision'
            FROM company_profiles
            WHERE address ~ '\S' AND city ~ '\S'
              AND latitude IS NOT NULL AND longitude IS NOT NULL
            """
        )
    )


def downgrade() -> None:
    op.drop_constraint("fk_shifts_location_id_company_locations", "shifts", type_="foreignkey")
    op.drop_column("shifts", "location_id")
    op.drop_index("uq_company_locations_main", table_name="company_locations")
    op.drop_index("ix_company_locations_status_updated_at", table_name="company_locations")
    op.drop_index("ix_company_locations_company_id", table_name="company_locations")
    op.drop_table("company_locations")
