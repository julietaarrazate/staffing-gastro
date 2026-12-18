"""Modelos de base del módulo de administración."""

import uuid
from datetime import datetime

from sqlalchemy import DateTime, Index, String, Text, func
from sqlalchemy.orm import Mapped, mapped_column

from app.core.database import Base
from app.core.types import GUID


class AdminActionModel(Base):
    """Tabla `admin_actions`: qué hizo cada admin, sobre quién y cuándo.

    Antes esto quedaba sólo en los registros del servidor, que no se consultan
    desde la app ni se guardan mucho tiempo. Sin claves foráneas a propósito:
    la fila tiene que sobrevivir a la baja de cualquiera de las dos cuentas.
    No guarda nombres ni emails (se resuelven al leer, mientras existan)."""

    __tablename__ = "admin_actions"
    __table_args__ = (Index("ix_admin_actions_created_at", "created_at"),)

    id: Mapped[uuid.UUID] = mapped_column(GUID(), primary_key=True, default=uuid.uuid4)
    admin_user_id: Mapped[uuid.UUID] = mapped_column(GUID(), nullable=False)
    action: Mapped[str] = mapped_column(String(40), nullable=False)
    target_type: Mapped[str] = mapped_column(String(20), nullable=False)
    target_id: Mapped[uuid.UUID] = mapped_column(GUID(), nullable=False)
    reason: Mapped[str | None] = mapped_column(Text, nullable=True)
    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), nullable=False, server_default=func.now()
    )
