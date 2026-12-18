"""Modelos ORM del módulo notification (tablas `notifications`,
`push_subscriptions`)."""

import uuid
from datetime import date, datetime

from sqlalchemy import Boolean, Date, DateTime, ForeignKey, Index, Integer, String, Text, func
from sqlalchemy.orm import Mapped, mapped_column

from app.core.database import Base
from app.core.types import GUID
from app.modules.notification.domain.value_objects import NotificationType


class NotificationModel(Base):
    __tablename__ = "notifications"

    id: Mapped[uuid.UUID] = mapped_column(GUID(), primary_key=True, default=uuid.uuid4)
    user_id: Mapped[uuid.UUID] = mapped_column(
        GUID(),
        ForeignKey("users.id", ondelete="CASCADE"),
        nullable=False,
        # Sin índice simple: lo cubren los dos compuestos de abajo (0040).
    )

    type: Mapped[str] = mapped_column(
        String(30), nullable=False, default=NotificationType.SHIFT_ASSIGNED.value
    )
    title: Mapped[str] = mapped_column(String(255), nullable=False)
    message: Mapped[str] = mapped_column(String(500), nullable=False)
    # Sin índice simple (0041): ninguna consulta filtra por `read` solo.
    read: Mapped[bool] = mapped_column(Boolean, nullable=False, default=False)

    # Pantalla exacta que abre este aviso (p. ej. `/shifts/<id>/candidates`).
    # Nullable: las notificaciones creadas antes de esta columna caen al
    # destino genérico por tipo (`deep_link_for`).
    link: Mapped[str | None] = mapped_column(String(255), nullable=True)

    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), server_default=func.now(), nullable=False
    )


# Índices compuestos (0022 y 0040). `user_id, created_at DESC` es la forma
# exacta de la bandeja (`list_by_user`: WHERE user_id ORDER BY created_at DESC
# LIMIT); `user_id, read` es el conteo de no leídas.
Index("ix_notifications_user_id_read", NotificationModel.user_id, NotificationModel.read)
Index(
    "ix_notifications_user_id_created_at",
    NotificationModel.user_id,
    NotificationModel.created_at.desc(),
)


class PushSubscriptionModel(Base):
    """Tabla `push_subscriptions`: suscripciones Web Push por dispositivo/
    navegador de un usuario (ver `domain/entities.py::PushSubscription`)."""

    __tablename__ = "push_subscriptions"

    id: Mapped[uuid.UUID] = mapped_column(GUID(), primary_key=True, default=uuid.uuid4)
    user_id: Mapped[uuid.UUID] = mapped_column(
        GUID(), ForeignKey("users.id", ondelete="CASCADE"), nullable=False, index=True
    )
    endpoint: Mapped[str] = mapped_column(Text, unique=True, nullable=False)
    p256dh_key: Mapped[str] = mapped_column(Text, nullable=False)
    auth_key: Mapped[str] = mapped_column(Text, nullable=False)
    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), server_default=func.now(), nullable=False
    )


class EmailDailyUsageModel(Base):
    """Tabla `email_daily_usage`: cuántos mails salieron cada día (UTC, como
    cuenta el proveedor). Una fila por día. Vive en la base y no en la memoria
    del proceso porque el backend se reinicia varias veces por día y en cada
    deploy: en memoria la cuenta volvería a cero (`email_quota.py`)."""

    __tablename__ = "email_daily_usage"

    day: Mapped[date] = mapped_column(Date, primary_key=True)
    sent: Mapped[int] = mapped_column(Integer, nullable=False, default=0, server_default="0")
    # Hasta qué aviso ya se le mandó a la admin ese día: 0 ninguno, 1 «se
    # empezó a recortar», 2 «cupo agotado».
    notified: Mapped[int] = mapped_column(
        Integer, nullable=False, default=0, server_default="0"
    )


class DailyNoticeModel(Base):
    """Tabla `daily_notices`: qué aviso de una vez por día ya salió y qué día
    (de Argentina). La fila se inserta ANTES de mandarlo: la clave primaria
    hace que sólo un proceso lo mande, y el reinicio del backend no lo repite
    (`verification/infrastructure/queue_digest.py`)."""

    __tablename__ = "daily_notices"

    name: Mapped[str] = mapped_column(String(60), primary_key=True)
    day: Mapped[date] = mapped_column(Date, primary_key=True)
