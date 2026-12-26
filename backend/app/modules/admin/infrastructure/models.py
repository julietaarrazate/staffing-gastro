"""Modelos de base del módulo de administración."""

import uuid
from datetime import date, datetime
from decimal import Decimal

from sqlalchemy import CheckConstraint, Date, DateTime, Index, Numeric, String, Text, func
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


class ServiceExpirationModel(Base):
    """Tabla `service_expirations`: lo que vence de cada servicio externo (un
    dominio, una renovación, el fin de una prueba), cargado a mano por la
    admin. El mail de 30 y de 7 días antes lo manda
    `infrastructure/expiration_notice.py`."""

    __tablename__ = "service_expirations"
    __table_args__ = (
        Index("ix_service_expirations_expires_on", "expires_on"),
        CheckConstraint("amount IS NULL OR amount >= 0", name="ck_service_expirations_amount"),
        CheckConstraint("currency IN ('ARS', 'USD')", name="ck_service_expirations_currency"),
        CheckConstraint(
            "repeats IN ('no', 'mensual', 'anual')", name="ck_service_expirations_repeats"
        ),
    )

    id: Mapped[uuid.UUID] = mapped_column(GUID(), primary_key=True, default=uuid.uuid4)
    service: Mapped[str] = mapped_column(String(60), nullable=False)
    concept: Mapped[str] = mapped_column(String(120), nullable=False)
    # La primera vez que vence; si `repeats` no es `no`, las siguientes salen
    # de esta fecha (`domain/servicios.py`).
    expires_on: Mapped[date] = mapped_column(Date, nullable=False)
    note: Mapped[str | None] = mapped_column(String(300), nullable=True)
    amount: Mapped[Decimal | None] = mapped_column(Numeric(12, 2), nullable=True)
    currency: Mapped[str] = mapped_column(String(3), nullable=False, server_default="USD")
    repeats: Mapped[str] = mapped_column(String(10), nullable=False, server_default="no")
    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), nullable=False, server_default=func.now()
    )
