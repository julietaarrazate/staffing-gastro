"""identity_pending_uploads: lo que se subió y nadie envió se borra solo (2026-12-29)

Las fotos del DNI, la selfie y la constancia del comercio suben al elegir el
archivo. Si la persona no llega a «Enviar a revisión», el archivo quedaba
guardado para siempre (auditoría antes de la beta, A6 y N2).

La tabla anota cada subida de documento que firma el servidor. Al enviarse,
la fila sale; si pasa un día sin enviarse, el archivo va a la cola de borrado
que ya existe (`identity_evidence_file_deletions`) y la fila también sale.
Sin dueño: alcanza con el nombre del archivo, que eligió el servidor.

La versión anterior de la app no conoce la tabla y sigue corriendo con esta
base (ADR-0052): lo que firme mientras se despliega la nueva queda sin anotar,
como hasta ahora.

Revision ID: 0092
Revises: 0091 (reseñas que se publican juntas)
"""

from collections.abc import Sequence

import sqlalchemy as sa

from alembic import op

revision: str = "0092"
down_revision: str | None = "0091"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


def upgrade() -> None:
    op.create_table(
        "identity_pending_uploads",
        sa.Column("name", sa.String(length=32), nullable=False),
        sa.Column("folder", sa.String(length=64), nullable=False),
        sa.Column("resource_type", sa.String(length=10), nullable=False),
        sa.Column("delivery_type", sa.String(length=20), nullable=False),
        sa.Column("signed_at", sa.DateTime(timezone=True), nullable=False),
        sa.Column("delete_at", sa.DateTime(timezone=True), nullable=False),
        sa.PrimaryKeyConstraint("name"),
    )
    op.create_index(
        "ix_identity_pending_uploads_delete_at",
        "identity_pending_uploads",
        ["delete_at"],
    )


def downgrade() -> None:
    op.drop_index(
        "ix_identity_pending_uploads_delete_at", table_name="identity_pending_uploads"
    )
    op.drop_table("identity_pending_uploads")
