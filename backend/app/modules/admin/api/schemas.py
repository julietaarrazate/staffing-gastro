"""Esquemas HTTP (Pydantic) del módulo de administración."""

from datetime import date, datetime
from decimal import Decimal
from typing import Literal
from uuid import UUID

from pydantic import BaseModel, ConfigDict, EmailStr, Field, field_validator

from app.modules.identity.domain.value_objects import UserRole, UserStatus


class AdminUserResponse(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: UUID
    # `str` y no `EmailStr`: la dirección sale de la base, no hay nada que
    # validar, y la de una cuenta eliminada (`baja-<id>@eliminada.invalid`) no
    # pasa esa validación a propósito. Con `EmailStr`, una sola baja hacía
    # fallar la lista entera de Personas y la ficha de esa cuenta.
    email: str
    full_name: str
    role: UserRole
    status: UserStatus
    is_verified: bool
    created_at: datetime | None = None
    photo_url: str | None = None
    # Cuenta de prueba (ADR-0049).
    is_test_account: bool = False
    # La última actividad (postularse o tener un turno asignado; publicar):
    # `null` = nunca hizo nada. No es el último ingreso, que no se guarda.
    # Sólo en la lista y la ficha; las acciones no la calculan.
    last_activity_at: datetime | None = None


class AdminUserRowResponse(AdminUserResponse):
    """La fila de «Personas» (`GET /admin/users`) y la cuenta de la ficha: la
    cuenta más lo de su perfil. Las acciones sobre una cuenta (suspender,
    verificar…) contestan `AdminUserResponse`, sin estos datos: no los leen,
    y mandarlos vacíos sería decir algo que no es."""

    # Quien trabaja: el oficio principal (el primero) y todos sus oficios.
    main_skill: str | None = None
    skills: list[str] = []
    # Comercio: el nombre del local y el rubro (`null` si no lo cargó).
    company_name: str | None = None
    company_category: str | None = None
    # La ciudad o el barrio del perfil.
    zone: str | None = None
    # Hoy: le falta confirmar el email.
    needs_attention: bool = False


class TestAccountFlagRequest(BaseModel):
    """Marcar (o desmarcar) una cuenta como de prueba (ADR-0049)."""

    is_test_account: bool


class SuspensionPreviewResponse(BaseModel):
    """Cuántos turnos toca suspender una cuenta (ADR-0024): lo que se oculta
    (turnos abiertos del comercio), lo que se cancela con aviso (turnos del
    comercio con alguien asignado o confirmado) y lo que se reabre con aviso
    (turnos del trabajador)."""

    model_config = ConfigDict(from_attributes=True)

    hidden: int
    cancelled: int
    reopened: int


class AdminWorkerSummaryResponse(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    city: str | None = None
    skills: list[str] = []
    years_experience: int = 0
    is_available: bool = True
    rating: float = 0.0
    events_completed: int = 0
    punctuality_rate: float = 0.0
    punctuality_samples: int = 0
    cancellations: int = 0
    no_shows: int = 0
    arrival_reports: int = 0
    level: str


class AdminCompanySummaryResponse(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    name: str
    category: str | None = None
    address: str | None = None
    city: str | None = None
    rating: float = 0.0
    events_published: int = 0
    on_time_payment_rate: float = 0.0
    payments_recorded: int = 0
    late_cancellations: int = 0


class AdminCloseActionResponse(BaseModel):
    """Qué haría «Cerrar turno» (decisión 21): marcar la salida, cerrar el
    turno o las dos cosas, y a quién se avisa (`company`, `worker` o nadie)."""

    model_config = ConfigDict(from_attributes=True)

    check_out: bool
    finish: bool
    notifies: str | None = None


class AdminShiftRowResponse(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: UUID
    title: str | None = None
    position: str
    start_at: datetime
    status: str
    pay_amount: Decimal
    # Lo que se cobra (`Shift.amount_due`): en un turno reofrecido con la
    # llegada marcada, lo que restaba desde la llegada (U080).
    amount_due: Decimal
    absent: bool = False
    # Sólo en la ficha de una cuenta suspendida, en los turnos donde aplica.
    admin_close: AdminCloseActionResponse | None = None


class AdminShiftCloseRequest(BaseModel):
    """Lo que la admin vio y confirmó en el diálogo de «Cerrar turno» (el
    `admin_close` de la ficha). Si ahora se haría otra cosa, 409."""

    check_out: bool
    finish: bool


class AdminShiftClosureResponse(BaseModel):
    """Resultado de «Cerrar turno» (`POST /admin/shifts/{id}/close`)."""

    model_config = ConfigDict(from_attributes=True)

    shift_id: UUID
    status: str
    check_out: bool
    finish: bool
    notifies: str | None = None
    checked_out_at: datetime | None = None


class AdminTicketRowResponse(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: UUID
    subject: str
    status: str
    created_at: datetime | None = None


class AdminCommitmentResponse(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    at: datetime
    plan_code: str
    plan_name: str
    price_ars: Decimal


class AdminSubscriptionSummaryResponse(BaseModel):
    """Bloque «Plan» de la ficha de un comercio."""

    model_config = ConfigDict(from_attributes=True)

    plan_code: str
    plan_name: str
    chosen_plan_code: str | None = None
    chosen_plan_name: str | None = None
    chosen_plan_at: datetime | None = None
    commitment: AdminCommitmentResponse | None = None


class PaymentCommitmentRequest(BaseModel):
    """`PUT /admin/users/{id}/payment-commitment`: precio mensual acordado,
    en pesos enteros."""

    plan_code: str = Field(min_length=1, max_length=40)
    price_ars: int = Field(gt=0, le=100_000_000)


class DemoteAdminRequest(BaseModel):
    """`POST /admin/users/{id}/demote`: a qué rol vuelve y por qué."""

    role: Literal["worker", "employer"]
    reason: str = Field(min_length=5, max_length=500)

    @field_validator("reason")
    @classmethod
    def _not_blank(cls, value: str) -> str:
        stripped = value.strip()
        if len(stripped) < 5:
            raise ValueError("Contá el motivo en al menos 5 letras")
        return stripped


class RenameUserRequest(BaseModel):
    """`PUT /admin/users/{id}/name`: el nombre corregido y por qué."""

    full_name: str = Field(min_length=1, max_length=255)
    reason: str = Field(min_length=5, max_length=500)

    @field_validator("full_name", "reason")
    @classmethod
    def _not_blank(cls, value: str) -> str:
        stripped = value.strip()
        if not stripped:
            raise ValueError("No puede estar vacío")
        return stripped


class AdminUserDetailResponse(BaseModel):
    """Ficha de una persona (`GET /admin/users/{id}`)."""

    model_config = ConfigDict(from_attributes=True)

    user: AdminUserRowResponse
    worker: AdminWorkerSummaryResponse | None = None
    company: AdminCompanySummaryResponse | None = None
    recent_shifts: list[AdminShiftRowResponse] = []
    tickets: list[AdminTicketRowResponse] = []
    subscription: AdminSubscriptionSummaryResponse | None = None
    # La identidad (documento o constancia del negocio), aparte del email
    # (`user.is_verified`): `verificada`, `pendiente`, `rechazada`,
    # `expirada` o `no_presentada`. `null` en la ficha de una admin.
    identity_status: str | None = None
    # Sólo en la ficha de quien trabaja (ADR-0065): el último «Recordarle» y
    # desde cuándo se puede volver a tocar.
    identity_reminded_at: datetime | None = None
    identity_remind_after: datetime | None = None
    shared_account: bool = False


class ImpersonateResponse(BaseModel):
    """Token de "ver como" (sin refresh: sesión de vida corta, ver
    `AdminService.impersonate`) + el usuario impersonado."""

    access_token: str
    token_type: str = "bearer"
    user: AdminUserResponse
    # La sesión no puede cambiar nada (PRI-09). Falso sólo para las cuentas
    # de prueba del panel, que existen para probar los flujos.
    read_only: bool = True


class TestAccountResponse(BaseModel):
    """Cuenta de prueba (trabajador o comercio) para "Ver como", ver
    `AdminService.get_or_create_test_accounts`."""

    model_config = ConfigDict(from_attributes=True)

    id: UUID
    email: EmailStr
    full_name: str
    role: UserRole


class PlatformStatsResponse(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    total_users: int
    workers: int
    employers: int
    admins: int
    active: int
    suspended: int
    verified: int
    coverage_sample_size: int
    avg_time_to_fill_minutes: float | None
    pct_filled_under_10_min: float | None

    shift_assignment_rate_sample_size: int
    shift_assignment_rate_pct: float | None

    shift_completion_rate_sample_size: int
    shift_completion_rate_pct: float | None

    application_acceptance_sample_size: int
    application_to_acceptance_rate_pct: float | None

    no_show_sample_size: int
    no_show_rate_pct: float | None

    worker_completion_repeat_sample_size: int
    worker_completion_repeat_rate_pct: float | None

    employer_return_30d_sample_size: int
    employer_return_30d_rate_pct: float | None

    # Cabecera de «Personas»: quienes trabajan (cuentas activas y reales) por
    # oficio principal y cuántas no cargaron ninguno; cuántas cuentas
    # necesitan atención; comercios que publicaron en los últimos 7 días.
    workers_by_skill: dict[str, int] = {}
    workers_without_skill: int = 0
    needs_attention_count: int = 0
    companies_published_7d: int = 0


class SubscriptionStatsResponse(BaseModel):
    """Ver `AdminService.get_subscription_stats`."""

    model_config = ConfigDict(from_attributes=True)

    mrr_ars: Decimal
    total_companies: int
    companies_by_plan: dict[str, int]
    companies_at_plan_limit: int
    companies_with_chosen_plan: dict[str, int] = {}
    committed_companies: int = 0
    committed_mrr_ars: Decimal = Decimal("0")
    billing_enabled: bool


class AvailablePersonResponse(BaseModel):
    """Alguien con «Disponible ahora» prendido. Sin coordenadas, a propósito:
    ver `AvailablePerson`. No sumarle `latitude`/`longitude` ni
    `position_updated_at`."""

    model_config = ConfigDict(from_attributes=True)

    user_id: UUID
    full_name: str
    skills: list[str] = []
    zone: str | None = None
    available_until: datetime
    identity_verified: bool = False


class NearbyAvailableResponse(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    user_id: UUID
    distance_km: float
    same_position: bool


class LiveShiftResponse(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: UUID
    title: str | None = None
    position: str
    status: str
    start_at: datetime
    end_at: datetime
    city: str | None = None
    company_name: str | None = None
    urgent: bool
    notified_count: int | None = None
    published_at: datetime
    minutes_open: int
    applications: int
    no_show_at: datetime | None = None
    company_user_id: UUID | None = None
    # `null`: el turno no tiene punto contra el que medir.
    nearby_available: list[NearbyAvailableResponse] | None = None


class LiveShiftsResponse(BaseModel):
    """Ver `AdminService.list_live_shifts`."""

    model_config = ConfigDict(from_attributes=True)

    generated_at: datetime
    total: int
    urgent: int
    nobody_near: int = 0
    no_shows: int = 0
    shown_live: int = 0
    limit: int = 0
    shifts: list[LiveShiftResponse]
    available_now: list[AvailablePersonResponse] = []


class SkillReachResponse(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    skill: str
    people: int
    with_push: int


class ZoneReachResponse(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    zone: str | None
    people: int
    with_push: int
    skills: list[SkillReachResponse]


class PeopleByZoneResponse(BaseModel):
    """Ver `AdminService.get_people_by_zone`."""

    model_config = ConfigDict(from_attributes=True)

    people: int
    with_push: int
    zones: list[ZoneReachResponse]


class TodayCountsResponse(BaseModel):
    """Ver `AdminService.get_today_counts`."""

    model_config = ConfigDict(from_attributes=True)

    urgent_uncovered: int
    no_shows_today: int
    open_problems: int = 0
    arrival_reviews: int = 0


class TodayNumbersResponse(BaseModel):
    """Ver `AdminService.get_today_numbers`."""

    model_config = ConfigDict(from_attributes=True)

    signups_workers: int
    signups_companies: int
    shifts_published: int
    shifts_covered: int
    applications: int
    unconfirmed_accounts: int


class FunnelStepResponse(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    key: str
    count: int
    pct_of_previous: float | None = None
    pct_of_signups: float | None = None


class FunnelResponse(BaseModel):
    """Ver `AdminService.get_funnel`."""

    model_config = ConfigDict(from_attributes=True)

    days: int
    start: datetime
    end: datetime
    workers: list[FunnelStepResponse]
    employers: list[FunnelStepResponse]
    workers_verification: list[FunnelStepResponse]
    employers_verification: list[FunnelStepResponse]


class PeriodSummaryResponse(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    start: datetime
    end: datetime
    shifts_published: int
    shifts_covered: int
    covered_pct: float | None = None
    covered_under_10_min_pct: float | None = None
    avg_minutes_to_cover: float | None = None
    applications: int
    median_minutes_to_cover: float | None = None
    short_notice_covered: int = 0
    short_notice_under_10_min_pct: float | None = None
    urgent_published: int = 0
    urgent_covered_in_10: int = 0
    urgent_covered_in_30: int = 0
    urgent_covered_in_60: int = 0
    urgent_not_covered: int = 0
    urgent_withdrawn: int = 0
    urgent_covered_in_10_pct: float | None = None
    fulfilled: int = 0
    fulfilled_pct: float | None = None
    active_companies: int = 0
    companies_with_covered: int = 0


class SignupsByOriginResponse(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    # `None` = cuentas anteriores a que se guardara el origen.
    origin: str | None
    workers: int
    companies: int
    total: int


class PeriodMetricsResponse(BaseModel):
    """Ver `AdminService.get_period_metrics`."""

    model_config = ConfigDict(from_attributes=True)

    days: int
    current: PeriodSummaryResponse
    previous: PeriodSummaryResponse
    signups_by_origin: list[SignupsByOriginResponse] = []


class WeekSummaryResponse(BaseModel):
    """Una semana de la serie M7: ver `WeekSummary`."""

    model_config = ConfigDict(from_attributes=True)

    start: datetime
    end: datetime
    in_progress: bool
    shifts_published: int
    shifts_covered: int
    covered_pct: float | None = None
    fulfilled: int
    fulfilled_pct: float | None = None
    median_minutes_to_cover: float | None = None
    short_notice_covered: int
    short_notice_under_10_min_pct: float | None = None
    urgent_published: int = 0
    urgent_covered_in_10: int = 0
    urgent_covered_in_30: int = 0
    urgent_covered_in_60: int = 0
    urgent_not_covered: int = 0
    urgent_withdrawn: int = 0
    urgent_covered_in_10_pct: float | None = None
    active_companies: int
    companies_with_covered: int
    signups_workers: int
    signups_companies: int
    signups_by_origin: list[SignupsByOriginResponse] = []


class WeeklyMetricsResponse(BaseModel):
    """Ver `AdminService.get_weekly_metrics`."""

    model_config = ConfigDict(from_attributes=True)

    weeks: list[WeekSummaryResponse]


class AdminActionResponse(BaseModel):
    """Una fila del registro de acciones de admin. Los nombres se resuelven al
    leer: si la cuenta ya no existe, vienen en `null`."""

    id: UUID
    created_at: datetime
    admin_user_id: UUID
    admin_name: str | None
    action: str
    target_type: str
    target_id: UUID
    target_name: str | None
    reason: str | None


class MedicionResponse(BaseModel):
    nombre: str
    porcentaje: float
    detalle: str
    al_tope: str
    semaforo: str
    # Nombre corto para la ficha del teléfono; sin él la web usa `nombre`.
    rotulo: str | None = None


class ServicioResponse(BaseModel):
    """Un servicio externo en `/admin/servicios`. `semaforo`: `verde`,
    `amarillo`, `rojo`, `sin_dato` (se mide pero ahora no hay lectura) o
    `a_mano` (se mira en su panel)."""

    clave: str
    nombre: str
    para_que: str
    plan: str
    panel_url: str
    medido: bool
    que_mirar: str
    que_mirar_corto: str | None = None
    semaforo: str
    mediciones: list[MedicionResponse]


class VencimientoResponse(BaseModel):
    """`vence` es la primera fecha (la que se carga). `proximo` es la próxima
    vez que vence, de hoy en adelante: contra esa van `dias` y `semaforo`.
    `fechas` trae cada día en que cae dentro del almanaque."""

    id: UUID
    servicio: str
    concepto: str
    vence: date
    nota: str | None
    importe: Decimal | None
    moneda: str
    repite: str
    proximo: date
    dias: int
    semaforo: str
    fechas: list[date]


class ServiciosResponse(BaseModel):
    aviso_porcentaje: int
    critico_porcentaje: int
    servicios: list[ServicioResponse]
    vencimientos: list[VencimientoResponse]
    # El día de hoy en Argentina y entre qué días se puede mover el almanaque:
    # la pantalla no depende del reloj del teléfono.
    hoy: date
    almanaque_desde: date
    almanaque_hasta: date


class VencimientoRequest(BaseModel):
    servicio: str = Field(min_length=1, max_length=60)
    concepto: str = Field(min_length=1, max_length=120)
    vence: date
    nota: str | None = Field(default=None, max_length=300)
    # Sin importe es un recordatorio (el dominio, el fin de una prueba).
    importe: Decimal | None = Field(default=None, ge=0, max_digits=12, decimal_places=2)
    moneda: Literal["ARS", "USD"] = "USD"
    repite: Literal["no", "mensual", "anual"] = "no"

    @field_validator("servicio", "concepto", "nota", mode="before")
    @classmethod
    def _sin_espacios(cls, value: object) -> object:
        return value.strip() if isinstance(value, str) else value

    @field_validator("vence")
    @classmethod
    def _fecha_razonable(cls, value: date) -> date:
        # Un año mal tipeado (2206) dejaría la fila en verde para siempre.
        if not 2020 <= value.year <= 2100:
            raise ValueError("Revisá el año de la fecha")
        return value
