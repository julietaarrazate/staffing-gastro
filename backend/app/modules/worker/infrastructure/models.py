"""Modelo ORM del perfil del trabajador (tabla `worker_profiles`)."""

import uuid
from datetime import date, datetime

from sqlalchemy import (
    JSON,
    Boolean,
    Date,
    DateTime,
    Float,
    ForeignKey,
    Integer,
    String,
    func,
)
from sqlalchemy.orm import Mapped, mapped_column

from app.core.database import Base
from app.core.types import GUID
from app.modules.worker.domain.value_objects import GamificationLevel


class WorkerProfileModel(Base):
    __tablename__ = "worker_profiles"

    id: Mapped[uuid.UUID] = mapped_column(GUID(), primary_key=True, default=uuid.uuid4)
    user_id: Mapped[uuid.UUID] = mapped_column(
        GUID(), ForeignKey("users.id", ondelete="CASCADE"), unique=True, nullable=False, index=True
    )

    # --- Datos del perfil ---
    photo_url: Mapped[str | None] = mapped_column(String(512), nullable=True)
    birth_date: Mapped[date | None] = mapped_column(Date, nullable=True)
    city: Mapped[str | None] = mapped_column(String(120), nullable=True)
    bio: Mapped[str | None] = mapped_column(String(1000), nullable=True)
    latitude: Mapped[float | None] = mapped_column(Float, nullable=True)
    longitude: Mapped[float | None] = mapped_column(Float, nullable=True)
    skills: Mapped[list] = mapped_column(JSON, nullable=False, default=list)
    years_experience: Mapped[int] = mapped_column(Integer, nullable=False, default=0)
    languages: Mapped[list] = mapped_column(JSON, nullable=False, default=list)
    certifications: Mapped[list] = mapped_column(JSON, nullable=False, default=list)
    # Link pegado a mano, o la URL pública de un CV de antes del 2026-11-19
    # (hasta correr `scripts/privatize_worker_cvs.py`).
    cv_url: Mapped[str | None] = mapped_column(String(512), nullable=True)
    cv_filename: Mapped[str | None] = mapped_column(String(255), nullable=True)
    # El CV subido, privado (ADR-0021, actualización 2026-11-19; migración
    # 0060): la referencia al archivo, no una URL. Se ve con un link que vence.
    cv_public_id: Mapped[str | None] = mapped_column(String(255), nullable=True)
    cv_resource_type: Mapped[str | None] = mapped_column(String(10), nullable=True)
    cv_format: Mapped[str | None] = mapped_column(String(10), nullable=True)
    cv_delivery_type: Mapped[str | None] = mapped_column(String(20), nullable=True)
    is_available: Mapped[bool] = mapped_column(Boolean, nullable=False, default=True)

    # --- "Disponible ahora" (ADR-0014) ---
    available_now_latitude: Mapped[float | None] = mapped_column(Float, nullable=True)
    available_now_longitude: Mapped[float | None] = mapped_column(Float, nullable=True)
    available_now_until: Mapped[datetime | None] = mapped_column(
        DateTime(timezone=True), nullable=True
    )
    # ADR-0062: cuándo se le preguntó «¿Seguís disponible?» en esta ventana.
    available_now_asked_at: Mapped[datetime | None] = mapped_column(
        DateTime(timezone=True), nullable=True
    )

    # --- Métricas ---
    rating: Mapped[float] = mapped_column(Float, nullable=False, default=0.0)
    events_completed: Mapped[int] = mapped_column(Integer, nullable=False, default=0)
    punctuality_rate: Mapped[float] = mapped_column(Float, nullable=False, default=0.0)
    # ADR-0047: cuántos turnos cuentan para la puntualidad (con llegada
    # marcada o respondida al cerrar) y cuántos de ésos fueron a horario.
    # `punctuality_rate` = a horario / que cuentan (0 si ninguno cuenta).
    punctuality_samples: Mapped[int] = mapped_column(
        Integer, nullable=False, default=0, server_default="0"
    )
    punctuality_on_time: Mapped[int] = mapped_column(
        Integer, nullable=False, default=0, server_default="0"
    )
    cancellations: Mapped[int] = mapped_column(Integer, nullable=False, default=0)
    notice_window_started_at: Mapped[datetime | None] = mapped_column(
        DateTime(timezone=True), nullable=True
    )
    notice_cancellations_used: Mapped[int] = mapped_column(
        Integer, nullable=False, default=0, server_default="0"
    )
    no_shows: Mapped[int] = mapped_column(Integer, nullable=False, default=0)
    # ADR-0061: avisos de llegada sin ubicación. Sólo lo ve la administración.
    arrival_reports: Mapped[int] = mapped_column(
        Integer, nullable=False, default=0, server_default="0"
    )
    badges: Mapped[list] = mapped_column(JSON, nullable=False, default=list)
    level: Mapped[str] = mapped_column(
        String(20), nullable=False, default=GamificationLevel.BRONCE.value
    )

    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), server_default=func.now(), nullable=False
    )
    updated_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), server_default=func.now(), onupdate=func.now(), nullable=False
    )
