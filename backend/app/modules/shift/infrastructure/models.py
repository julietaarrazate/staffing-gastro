"""Modelo ORM del turno (tabla `shifts`)."""

import uuid
from datetime import datetime
from decimal import Decimal

from sqlalchemy import (
    Boolean,
    CheckConstraint,
    DateTime,
    Float,
    ForeignKey,
    Index,
    Integer,
    Numeric,
    String,
    UniqueConstraint,
    and_,
    false,
    func,
)
from sqlalchemy.orm import Mapped, mapped_column

from app.core.database import Base
from app.core.types import GUID
from app.modules.shift.domain.value_objects import ShiftStatus


class ShiftModel(Base):
    __tablename__ = "shifts"

    # Red de seguridad a nivel DB (PRODUCTION_HARDENING.md, migración 0022):
    # el dominio (Shift._validate_schedule, schemas Pydantic) ya valida esto
    # antes de llegar acá; estos CHECK son para cuando algo escriba fuera
    # del dominio (script, migración de datos, acceso directo a la DB).
    __table_args__ = (
        CheckConstraint("quantity > 0", name="ck_shifts_quantity_positive"),
        CheckConstraint("pay_amount >= 0", name="ck_shifts_pay_amount_non_negative"),
        CheckConstraint("end_at > start_at", name="ck_shifts_end_after_start"),
    )

    id: Mapped[uuid.UUID] = mapped_column(GUID(), primary_key=True, default=uuid.uuid4)
    company_id: Mapped[uuid.UUID] = mapped_column(
        GUID(),
        ForeignKey("company_profiles.id", ondelete="CASCADE"),
        nullable=False,
        # Sin índice simple: lo cubre `(company_id, created_at DESC)` (0041).
    )

    position: Mapped[str] = mapped_column(String(40), nullable=False, index=True)
    quantity: Mapped[int] = mapped_column(Integer, nullable=False, default=1)
    start_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), nullable=False)
    end_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), nullable=False)
    pay_amount: Mapped[Decimal] = mapped_column(Numeric(12, 2), nullable=False)
    currency: Mapped[str] = mapped_column(String(3), nullable=False, default="ARS")
    tips: Mapped[bool] = mapped_column(Boolean, nullable=False, default=False)
    meal: Mapped[bool] = mapped_column(Boolean, nullable=False, default=False)
    dress_code: Mapped[str | None] = mapped_column(String(255), nullable=True)
    urgent: Mapped[bool] = mapped_column(Boolean, nullable=False, default=False, index=True)

    address: Mapped[str | None] = mapped_column(String(255), nullable=True)
    city: Mapped[str | None] = mapped_column(String(120), nullable=True, index=True)
    latitude: Mapped[float | None] = mapped_column(Float, nullable=True)
    longitude: Mapped[float | None] = mapped_column(Float, nullable=True)
    # El local del comercio (ADR-0063). Si el local se borra, el turno queda
    # con su dirección copiada y sin la referencia.
    location_id: Mapped[uuid.UUID | None] = mapped_column(
        GUID(), ForeignKey("company_locations.id", ondelete="SET NULL"), nullable=True
    )

    title: Mapped[str | None] = mapped_column(String(255), nullable=True)
    description: Mapped[str | None] = mapped_column(String(1000), nullable=True)

    # Sin índice simple: lo cubre `(status, start_at)` (0041).
    status: Mapped[str] = mapped_column(
        String(20), nullable=False, default=ShiftStatus.BORRADOR.value
    )
    worker_profile_id: Mapped[uuid.UUID | None] = mapped_column(
        GUID(),
        ForeignKey("worker_profiles.id", ondelete="SET NULL"),
        nullable=True,
        index=True,
    )

    # "Va en camino": última posición del trabajador yendo al turno. Se pisa en
    # cada reporte y se borra al llegar — nunca hay historial de recorrido
    # (ver `Shift.report_en_route_location` en el dominio).
    en_route_latitude: Mapped[float | None] = mapped_column(Float, nullable=True)
    en_route_longitude: Mapped[float | None] = mapped_column(Float, nullable=True)
    en_route_at: Mapped[datetime | None] = mapped_column(
        DateTime(timezone=True), nullable=True
    )
    # Cuándo se avisó al comercio «salió para tu local» en este viaje (U072).
    en_route_announced_at: Mapped[datetime | None] = mapped_column(
        DateTime(timezone=True), nullable=True
    )

    check_in_latitude: Mapped[float | None] = mapped_column(Float, nullable=True)
    check_in_longitude: Mapped[float | None] = mapped_column(Float, nullable=True)
    check_in_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)
    check_out_latitude: Mapped[float | None] = mapped_column(Float, nullable=True)
    check_out_longitude: Mapped[float | None] = mapped_column(Float, nullable=True)
    check_out_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)
    # ADR-0053: quién marcó la salida si no fue la persona, y cuándo se avisó
    # que faltaba marcarla.
    check_out_by: Mapped[str | None] = mapped_column(String(10), nullable=True)
    check_out_reminder_sent_at: Mapped[datetime | None] = mapped_column(
        DateTime(timezone=True), nullable=True
    )
    paid_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)
    # «¿Ya cobraste?» (2026-11-27): lo que dijo la persona asignada.
    worker_confirmed_paid_at: Mapped[datetime | None] = mapped_column(
        DateTime(timezone=True), nullable=True
    )
    worker_reported_unpaid_at: Mapped[datetime | None] = mapped_column(
        DateTime(timezone=True), nullable=True
    )
    unpaid_report_ticket_id: Mapped[uuid.UUID | None] = mapped_column(GUID(), nullable=True)
    # «Hubo un problema» (ADR-0057, migración 0084). Todas aceptan vacío. Sin
    # FK a `users` ni a la consulta: son un registro, y no tienen que impedir
    # borrar la cuenta de la admin ni la consulta.
    problem_reported_at: Mapped[datetime | None] = mapped_column(
        DateTime(timezone=True), nullable=True
    )
    problem_reported_by: Mapped[str | None] = mapped_column(String(10), nullable=True)
    problem_reason: Mapped[str | None] = mapped_column(String(30), nullable=True)
    problem_ticket_id: Mapped[uuid.UUID | None] = mapped_column(GUID(), nullable=True)
    problem_resolved_at: Mapped[datetime | None] = mapped_column(
        DateTime(timezone=True), nullable=True
    )
    problem_resolution: Mapped[str | None] = mapped_column(String(20), nullable=True)
    problem_resolved_by_user_id: Mapped[uuid.UUID | None] = mapped_column(
        GUID(), nullable=True
    )

    no_show_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)
    last_no_show_worker_profile_id: Mapped[uuid.UUID | None] = mapped_column(
        GUID(),
        ForeignKey("worker_profiles.id", ondelete="SET NULL"),
        nullable=True,
    )

    # «Cerrar turno» de la admin en nombre de una cuenta suspendida (decisión
    # 21, migración 0058). Sin FK a `users`: es un registro, y no tiene que
    # impedir borrar la cuenta de la admin.
    closed_by_admin_at: Mapped[datetime | None] = mapped_column(
        DateTime(timezone=True), nullable=True
    )
    closed_by_admin_user_id: Mapped[uuid.UUID | None] = mapped_column(GUID(), nullable=True)

    checkin_reminder_sent_at: Mapped[datetime | None] = mapped_column(
        DateTime(timezone=True), nullable=True
    )
    # Puntualidad real (ADR-0008 act. 2026-11-26).
    checkin_reminder_step: Mapped[int] = mapped_column(
        Integer, nullable=False, default=0, server_default="0"
    )
    arrival_marked_by_company_at: Mapped[datetime | None] = mapped_column(
        DateTime(timezone=True), nullable=True
    )
    arrival_on_time: Mapped[bool | None] = mapped_column(Boolean, nullable=True)
    # ADR-0047: «¿Llegó a horario?» respondido al cerrar sin llegada marcada.
    arrival_on_time_at_close: Mapped[bool | None] = mapped_column(Boolean, nullable=True)
    # ADR-0061: llegada avisada sin ubicación, su recordatorio al comercio y
    # cuándo pasó a revisión de la administración.
    arrival_reported_at: Mapped[datetime | None] = mapped_column(
        DateTime(timezone=True), nullable=True
    )
    arrival_report_reminder_sent_at: Mapped[datetime | None] = mapped_column(
        DateTime(timezone=True), nullable=True
    )
    arrival_review_at: Mapped[datetime | None] = mapped_column(
        DateTime(timezone=True), nullable=True
    )
    arrival_declined_at: Mapped[datetime | None] = mapped_column(
        DateTime(timezone=True), nullable=True
    )
    # ADR-0048: cuándo se sumó al uso del plan (turno completado con alguien).
    plan_usage_counted_at: Mapped[datetime | None] = mapped_column(
        DateTime(timezone=True), nullable=True
    )
    departure_reminder_sent_at: Mapped[datetime | None] = mapped_column(
        DateTime(timezone=True), nullable=True
    )
    finish_reminder_sent_at: Mapped[datetime | None] = mapped_column(
        DateTime(timezone=True), nullable=True
    )
    # Reconfirmación antes del turno (ADR-0031, P3), de quien lo tiene ahora.
    reconfirm_24h_sent_at: Mapped[datetime | None] = mapped_column(
        DateTime(timezone=True), nullable=True
    )
    reconfirm_3h_sent_at: Mapped[datetime | None] = mapped_column(
        DateTime(timezone=True), nullable=True
    )
    reconfirmed_at: Mapped[datetime | None] = mapped_column(
        DateTime(timezone=True), nullable=True
    )
    no_reconfirm_alert_sent_at: Mapped[datetime | None] = mapped_column(
        DateTime(timezone=True), nullable=True
    )
    auto_finished_at: Mapped[datetime | None] = mapped_column(
        DateTime(timezone=True), nullable=True
    )

    published_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)
    first_assigned_at: Mapped[datetime | None] = mapped_column(
        DateTime(timezone=True), nullable=True
    )
    # Plazo para confirmar de quien lo tiene ahora (ADR-0053).
    assigned_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)
    confirm_by: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)
    confirm_reminder_sent_at: Mapped[datetime | None] = mapped_column(
        DateTime(timezone=True), nullable=True
    )
    first_confirmed_at: Mapped[datetime | None] = mapped_column(
        DateTime(timezone=True), nullable=True
    )
    # Seguir buscando a alguien (ADR-0054, migración 0082).
    escalated_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)
    searching_since: Mapped[datetime | None] = mapped_column(
        DateTime(timezone=True), nullable=True
    )
    audience_changed_at: Mapped[datetime | None] = mapped_column(
        DateTime(timezone=True), nullable=True
    )
    urgent_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)
    notified_count: Mapped[int | None] = mapped_column(Integer, nullable=True)
    # ADR-0059: de los avisados, cuántos estaban «Disponible ahora».
    notified_live_count: Mapped[int | None] = mapped_column(Integer, nullable=True)
    # ADR-0059: a cuántas personas que no abren la app hace rato les llegó
    # también. No se cuentan ni se le dicen al comercio.
    notified_dormant_count: Mapped[int | None] = mapped_column(Integer, nullable=True)
    # Venció con la cuenta del comercio suspendida: fuera de las métricas de
    # cobertura (ADR-0024, actualización 2026-11-18).
    not_covered_while_suspended: Mapped[bool] = mapped_column(
        Boolean, nullable=False, default=False, server_default=false()
    )

    # Turno reofrecido (U080, migración 0053; ver domain/entities.py).
    reoffered_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)
    confirmed_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)
    prorated_pay_amount: Mapped[Decimal | None] = mapped_column(Numeric(12, 2), nullable=True)

    # Publicación masiva para un evento (sin tabla propia ni FK: sólo un UUID
    # compartido entre los turnos de una misma tanda, ver domain/entities.py).
    event_id: Mapped[uuid.UUID | None] = mapped_column(GUID(), nullable=True, index=True)
    event_name: Mapped[str | None] = mapped_column(String(200), nullable=True)

    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), server_default=func.now(), nullable=False
    )
    updated_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), server_default=func.now(), onupdate=func.now(), nullable=False
    )

    # Bloqueo optimista (ADR-0016, migración 0036): SQLAlchemy la incrementa
    # en cada UPDATE y lo condiciona a la versión cargada (`WHERE version = n`).
    version: Mapped[int] = mapped_column(Integer, nullable=False, server_default="1")

    __mapper_args__ = {"version_id_col": version}


# Índices compuestos (0040) para la forma real de las consultas calientes:
# - feed y scheduler: `status IN (...) AND start_at ...`;
# - turnos de un comercio, los últimos creados (`list_by_company`; el panel filtra por
#   `company_id` y ordena por inicio): `company_id = ? ORDER BY created_at DESC`;
# - referencia de pago (`hourly_pay_samples`) y filtro por ciudad del feed:
#   `position = ? AND lower(city) = ?` — `ix_shifts_city` es sobre `city` a
#   secas y no sirve para `lower(city)`.
Index("ix_shifts_status_start_at", ShiftModel.status, ShiftModel.start_at)
Index(
    "ix_shifts_company_id_created_at",
    ShiftModel.company_id,
    ShiftModel.created_at.desc(),
)
Index(
    "ix_shifts_position_lower_city_created_at",
    ShiftModel.position,
    func.lower(ShiftModel.city),
    ShiftModel.created_at,
)

# Índices parciales (0061): sólo las filas que tienen el dato (unos pocos turnos
# de miles), así que casi no cuestan en cada escritura.
# - `last_no_show_worker_profile_id`: la ficha de la persona en el admin
#   (`list_history_by_worker`, un `OR` con `worker_profile_id`) y el
#   `ON DELETE SET NULL` de la FK, que sin índice recorre todos los turnos.
# - `no_show_at`: «Ausencias de hoy» del admin (`list_no_shows`, rango de fechas).
Index(
    "ix_shifts_last_no_show_worker_profile_id",
    ShiftModel.last_no_show_worker_profile_id,
    postgresql_where=ShiftModel.last_no_show_worker_profile_id.is_not(None),
    sqlite_where=ShiftModel.last_no_show_worker_profile_id.is_not(None),
)
Index(
    "ix_shifts_no_show_at",
    ShiftModel.no_show_at,
    postgresql_where=ShiftModel.no_show_at.is_not(None),
    sqlite_where=ShiftModel.no_show_at.is_not(None),
)
# Avisos de problema abiertos (0084, ADR-0057): los busca la administración y
# cada pasada del scheduler; son un puñado.
Index(
    "ix_shifts_open_problem",
    ShiftModel.problem_reported_at,
    postgresql_where=and_(
        ShiftModel.problem_reported_at.is_not(None), ShiftModel.problem_resolved_at.is_(None)
    ),
    sqlite_where=and_(
        ShiftModel.problem_reported_at.is_not(None), ShiftModel.problem_resolved_at.is_(None)
    ),
)


class ShiftInvitationModel(Base):
    """Invitación de un comercio a una persona para un turno (ADR-0046).

    Sólo guarda lo que hizo la persona y hasta cuándo vale; «cubierto»,
    «cancelado» y «vencido» se calculan al leer con el estado del turno."""

    __tablename__ = "shift_invitations"
    __table_args__ = (
        # Una invitación por persona y por turno, garantizado en la base.
        UniqueConstraint("shift_id", "worker_profile_id", name="uq_shift_invitations_shift_worker"),
        CheckConstraint(
            "status IN ('pendiente', 'aceptada', 'rechazada')",
            name="ck_shift_invitations_status",
        ),
    )

    id: Mapped[uuid.UUID] = mapped_column(GUID(), primary_key=True, default=uuid.uuid4)
    shift_id: Mapped[uuid.UUID] = mapped_column(
        GUID(), ForeignKey("shifts.id", ondelete="CASCADE"), nullable=False
    )
    worker_profile_id: Mapped[uuid.UUID] = mapped_column(
        GUID(), ForeignKey("worker_profiles.id", ondelete="CASCADE"), nullable=False
    )
    company_id: Mapped[uuid.UUID] = mapped_column(
        GUID(), ForeignKey("company_profiles.id", ondelete="CASCADE"), nullable=False
    )
    status: Mapped[str] = mapped_column(String(12), nullable=False, default="pendiente")
    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), nullable=False, server_default=func.now()
    )
    expires_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), nullable=False)
    responded_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)
    ronda_cerrada_at: Mapped[datetime | None] = mapped_column(
        DateTime(timezone=True), nullable=True
    )


# Las invitaciones de una persona («Te invitaron», más nuevas primero) y las
# del comercio por día (tope anti-abuso, borrado de cuenta).
Index(
    "ix_shift_invitations_worker_created",
    ShiftInvitationModel.worker_profile_id,
    ShiftInvitationModel.created_at,
)
Index("ix_shift_invitations_company_id", ShiftInvitationModel.company_id)
# El scheduler busca las rondas abiertas con algo pendiente: pocas filas.
Index(
    "ix_shift_invitations_ronda_abierta",
    ShiftInvitationModel.shift_id,
    postgresql_where=ShiftInvitationModel.ronda_cerrada_at.is_(None),
    sqlite_where=ShiftInvitationModel.ronda_cerrada_at.is_(None),
)
