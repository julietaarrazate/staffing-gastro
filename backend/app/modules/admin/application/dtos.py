"""DTOs del módulo de administración."""

from dataclasses import dataclass, field
from datetime import datetime
from decimal import Decimal
from uuid import UUID

from app.modules.identity.domain.value_objects import UserRole, UserStatus


@dataclass
class AdminUserRow:
    """Fila de la lista de usuarios del panel de administración.

    Espejo de `User` (identity) más `photo_url`, resuelta por puerto desde
    el módulo de trabajador o comercio según el rol (misma idea que
    `VerificationService.verified_user_ids`) — el dominio `User` no carga
    ese dato porque no le pertenece."""

    id: UUID
    email: str
    full_name: str
    role: UserRole
    status: UserStatus
    is_verified: bool
    created_at: datetime | None
    photo_url: str | None
    # Cuenta de prueba (ADR-0049): la marca la admin desde la ficha.
    is_test_account: bool = False
    # La última vez que hizo algo, con lo único que la base guarda (no hay un
    # «último ingreso»): postularse o tener un turno asignado quien trabaja
    # —por un turno asignado que todavía no empezó puede ser una fecha
    # futura—; publicar un turno el comercio. `None` = nunca hizo nada.
    last_activity_at: datetime | None = None
    # De quien trabaja, lo de su perfil: los oficios en el orden en que los
    # cargó y el primero, que es el principal. Vacíos sin perfil.
    main_skill: str | None = None
    skills: list[str] = field(default_factory=list)
    # Del comercio, lo de su perfil: el nombre del local y el rubro, que es
    # opcional (`None` si no lo cargó).
    company_name: str | None = None
    company_category: str | None = None
    # La ciudad o el barrio del perfil (de quien trabaja o del comercio).
    zone: str | None = None
    # Hay algo que mirar en esta cuenta. Hoy: le falta confirmar el email
    # (`AdminService.needs_attention`).
    needs_attention: bool = False


@dataclass
class TestAccount:
    """Cuenta de prueba (trabajador o comercio) para que la administradora
    testee la app en cada rol vía "Ver como" (`AdminService.impersonate`).
    Ver `AdminService.get_or_create_test_accounts`."""

    id: UUID
    email: str
    full_name: str
    role: UserRole


@dataclass
class PlatformStats:
    """Métricas agregadas de la plataforma para el panel de administración."""

    total_users: int
    workers: int
    employers: int
    admins: int
    active: int
    suspended: int
    verified: int

    # Promesa central del negocio ("cubrir un puesto en menos de 10
    # minutos", PRODUCT.md): tiempo entre publicar un turno y la primera
    # CONFIRMACIÓN de la persona (`Shift.first_confirmed_at`, Julieta
    # 2026-11-17; antes se medía hasta que el comercio eligió). `None` si todavía no hay muestra (sin backfill,
    # sólo cuenta turnos publicados después de la migración 0020).
    coverage_sample_size: int
    avg_time_to_fill_minutes: float | None
    pct_filled_under_10_min: float | None

    # Métricas de producto (docs/audits/OBSERVABILITY_AND_PRODUCT_ANALYTICS.md
    # §6): todas derivadas de columnas ya existentes, `None` sin muestra (0
    # denominador) — nunca un `%` silencioso sobre cero casos.

    # `shift_assignment_rate` (antes `shift_fill_rate`, renombrada — ver
    # docs/audits/ETAPA1_QUALITY_REVIEW.md §1.1): turnos que alguna vez
    # tuvieron un candidato asignado (`first_assigned_at`), sin importar
    # qué pasó después. Un turno asignado→no-show→cancelado CUENTA acá —
    # mide "el matching encontró a alguien", no "terminó cubierto".
    shift_assignment_rate_sample_size: int
    shift_assignment_rate_pct: float | None

    # Complementaria a la de arriba: turnos cuyo estado ACTUAL es
    # `FINALIZADO`/`PAGADO` (Shift.finish()/mark_paid(), estados ya
    # existentes del dominio) — cobertura real de punta a punta. La brecha
    # entre esta tasa y `shift_assignment_rate_pct` es la señal útil:
    # cuánto de lo "encontrado" efectivamente se trabajó.
    shift_completion_rate_sample_size: int
    shift_completion_rate_pct: float | None

    application_acceptance_sample_size: int
    application_to_acceptance_rate_pct: float | None

    no_show_sample_size: int
    no_show_rate_pct: float | None

    # OJO al leer: NO es "% de trabajadores que vuelven a usar Oído"
    # (retención/login) — mide, entre los trabajadores que alguna vez
    # COMPLETARON un turno (ciclo entero: confirmar→check-in→check-out→
    # finalizar), qué % completó un segundo. Un trabajador que se postuló
    # 10 veces y nunca fue elegido NO entra en el denominador (no cuenta
    # como "no repite": queda directamente afuera de la muestra). Ver
    # docs/audits/ETAPA1_QUALITY_REVIEW.md §1.4 para la definición completa
    # y por qué se renombró desde `worker_repeat_rate`.
    worker_completion_repeat_sample_size: int
    worker_completion_repeat_rate_pct: float | None

    # «Comercios que vuelven a publicar»: de los comercios con al menos un
    # turno cubierto (la persona confirmó), cuántos publicaron otro dentro de
    # los 30 días de su primera confirmación. Reemplaza al viejo
    # `employer_repeat_*` (2+ turnos publicados, sin importar si se cubrió).
    employer_return_30d_sample_size: int
    employer_return_30d_rate_pct: float | None

    # Para la cabecera de «Personas» (2026-12-29). Cuántas cuentas de
    # trabajador activas y reales hay por oficio principal (el primero de su
    # perfil) y cuántas no cargaron ninguno.
    workers_by_skill: dict[str, int] = field(default_factory=dict)
    workers_without_skill: int = 0
    # Cuántas cuentas necesitan atención (las filas con `needs_attention`):
    # hoy, el email sin confirmar. El mismo número que «Hoy en números».
    needs_attention_count: int = 0
    # Comercios reales que publicaron al menos un turno en los últimos 7 días
    # argentinos: «Locales activos» de Métricas con el período de 7 días.
    companies_published_7d: int = 0


@dataclass
class SubscriptionStats:
    """Métricas de suscripción/mensualidad (ADR-0005) para el panel de
    administración: ingreso mensual recurrente y distribución de comercios
    por plan, incluidos los que todavía no tienen fila en `subscriptions`
    (implícitamente en el plan por defecto, ver `AdminService.get_subscription_stats`)."""

    mrr_ars: Decimal
    total_companies: int
    companies_by_plan: dict[str, int]
    companies_at_plan_limit: int
    # Medición de la beta (M6), sin cuentas de prueba ni invitadas.
    # Comercios por plan elegido al darse de alta (`chosen_plan_code`).
    companies_with_chosen_plan: dict[str, int]
    committed_companies: int
    # Suma de los precios mensuales comprometidos, en pesos.
    committed_mrr_ars: Decimal
    # False mientras no haya credenciales de Mercado Pago
    # (`BillingGateway.enabled`): `mrr_ars` es entonces un monto POTENCIAL
    # (lo que se cobraría si el cobro estuviera activo), nunca ingreso real
    # — el panel de admin lo tiene que mostrar distinguible (auditoría
    # 2026-08-15, F1: la tarjeta mostraba plata nunca cobrada como si fuera
    # ingreso real).
    billing_enabled: bool


@dataclass
class AdminWorkerSummary:
    """Lo que la admin necesita ver del perfil de un trabajador en su ficha:
    dónde está, qué hace y cómo le viene yendo (reputación)."""

    city: str | None
    skills: list[str]
    years_experience: int
    is_available: bool
    rating: float
    events_completed: int
    punctuality_rate: float
    punctuality_samples: int
    cancellations: int
    no_shows: int
    level: str
    # Cuántas veces avisó que llegó sin ubicación (ADR-0061). No pesa en nada:
    # es para ver si alguien lo usa seguido.
    arrival_reports: int = 0


@dataclass
class AdminCompanySummary:
    """Lo que la admin necesita ver de un comercio en su ficha."""

    name: str
    category: str | None
    address: str | None
    city: str | None
    rating: float
    events_published: int
    on_time_payment_rate: float
    late_cancellations: int
    payments_recorded: int = 0


@dataclass
class AdminCloseAction:
    """Qué haría «Cerrar turno» de la admin en un turno empezado de una
    cuenta suspendida (decisión 21, ADR-0024): marcar la salida, cerrarlo o
    las dos cosas, y a quién se le avisa (`"company"`, `"worker"` o nadie)."""

    check_out: bool
    finish: bool
    notifies: str | None


@dataclass
class AdminShiftRow:
    """Turno reciente de la persona (como trabajador asignado o como comercio)."""

    id: UUID
    title: str | None
    position: str
    start_at: datetime
    status: str
    # El monto publicado y lo que se cobra (`Shift.amount_due`): difieren en
    # un turno reofrecido con la llegada del reemplazo marcada (U080).
    pay_amount: Decimal
    amount_due: Decimal
    # La persona de la ficha faltó a este turno (ya no figura como asignada).
    absent: bool = False
    # «Cerrar turno» (decisión 21): sólo en la ficha de una cuenta suspendida
    # y sólo en los turnos donde aplica; si no, `None`.
    admin_close: AdminCloseAction | None = None


@dataclass
class AdminShiftClosure:
    """Resultado de «Cerrar turno»: cómo quedó el turno y qué se hizo."""

    shift_id: UUID
    status: str
    check_out: bool
    finish: bool
    notifies: str | None
    checked_out_at: datetime | None


@dataclass
class AdminTicketRow:
    """Ticket de soporte de la persona."""

    id: UUID
    subject: str
    status: str
    created_at: datetime | None


@dataclass
class AdminCommitmentSummary:
    """Compromiso de pago («precio fundador») registrado por la admin."""

    at: datetime
    plan_code: str
    plan_name: str
    price_ars: Decimal


@dataclass
class AdminSubscriptionSummary:
    """Bloque «Plan» de la ficha de un comercio."""

    plan_code: str
    plan_name: str
    chosen_plan_code: str | None = None
    chosen_plan_name: str | None = None
    chosen_plan_at: datetime | None = None
    commitment: AdminCommitmentSummary | None = None


@dataclass
class AdminUserDetail:
    """Ficha de una persona en el panel de admin (`/admin/personas/{id}`):
    datos de la cuenta, su perfil según el rol, turnos y tickets recientes."""

    user: AdminUserRow
    worker: AdminWorkerSummary | None
    company: AdminCompanySummary | None
    recent_shifts: list[AdminShiftRow]
    tickets: list[AdminTicketRow]
    subscription: AdminSubscriptionSummary | None = None
    # La identidad de la persona (el documento) o del negocio (la constancia):
    # `verificada`, `pendiente` (espera revisión), `rechazada`, `expirada` o
    # `no_presentada`. Es otra cosa que `user.is_verified`, que es el email.
    # `None` en la ficha de una admin, que no verifica identidad.
    identity_status: str | None = None
    # Sólo en la ficha de quien trabaja (ADR-0065): cuándo se le recordó por
    # última vez que verifique su identidad, y desde cuándo se puede de nuevo.
    identity_reminded_at: datetime | None = None
    identity_remind_after: datetime | None = None
    # Invitado o de prueba del panel: no es de nadie, no se le recuerda nada.
    shared_account: bool = False


@dataclass
class AvailablePerson:
    """Alguien con «Disponible ahora» prendido y vigente, para el tablero
    "Turnos en vivo". A propósito sin coordenadas (ni exactas ni desplazadas):
    el tablero dice qué tan lejos está de cada turno, no dónde (ADR-0014 §3,
    nota del 2026-12-29 en el ADR-0062). De `available_until` se deduce cuándo
    lo prendió, lo mismo que el comercio ya ve como «hace X»."""

    user_id: UUID
    full_name: str
    skills: list[str]
    # La ciudad o el barrio que cargó en su perfil.
    zone: str | None
    # Hasta cuándo dura su «Disponible ahora».
    available_until: datetime
    identity_verified: bool = False


@dataclass
class NearbyAvailable:
    """Una persona de `LiveShiftsBoard.available_now` que está cerca de un
    turno. `distance_km` es la distancia pública (`core/geo.py`), la misma
    que ve el comercio en «Buscar personas»."""

    user_id: UUID
    distance_km: float
    # El puesto del turno está entre sus oficios.
    same_position: bool


@dataclass
class LiveShiftRow:
    """Un turno de "Turnos en vivo": publicado y todavía sin nadie
    confirmado. `minutes_open` cuenta desde `published_at`."""

    id: UUID
    title: str | None
    position: str
    status: str
    start_at: datetime
    end_at: datetime
    city: str | None
    company_name: str | None
    urgent: bool
    # A cuántas personas les llegó el aviso: cero, no hay nadie cerca.
    notified_count: int | None
    published_at: datetime
    minutes_open: int
    applications: int
    no_show_at: datetime | None = None
    # Cuenta (usuario) del comercio: la tarjeta lleva a su ficha en Personas.
    company_user_id: UUID | None = None
    # Quién de `LiveShiftsBoard.available_now` está cerca, la más cercana
    # primero. `None`: el turno no tiene punto, no hay contra qué medir (o el
    # servicio se armó sin a quién preguntarle).
    nearby_available: list[NearbyAvailable] | None = None


@dataclass
class LiveShiftsBoard:
    """"Turnos en vivo": los turnos (ya filtrados) y los totales de la
    lista completa, para que los filtros muestren cuántos hay de cada uno."""

    generated_at: datetime
    total: int
    urgent: int
    nobody_near: int
    shifts: list[LiveShiftRow]
    no_shows: int = 0
    # Cuántos turnos en vivo hay en total (sin filtros) y cuántos entran en
    # la lista: si `total_live > shown_live`, la pantalla avisa que faltan.
    shown_live: int = 0
    limit: int = 0
    # Quién tiene «Disponible ahora» prendido, primero a quien más tiempo le
    # queda. No depende del filtro de turnos pedido.
    available_now: list[AvailablePerson] = field(default_factory=list)


@dataclass
class TodayCounts:
    """Contadores extra de la portada "Hoy" del panel de admin."""

    urgent_uncovered: int
    no_shows_today: int
    open_problems: int = 0
    # Llegadas avisadas sin ubicación que esperan a la administración (ADR-0061).
    arrival_reviews: int = 0


@dataclass
class TodayNumbers:
    """«Hoy en números» de la portada del panel: lo que pasó en el día
    argentino en curso (y, de las cuentas sin confirmar, el total vigente).
    Sin cuentas de prueba ni invitadas."""

    signups_workers: int
    signups_companies: int
    shifts_published: int
    shifts_covered: int
    applications: int
    unconfirmed_accounts: int


@dataclass
class FunnelStep:
    """Un paso del embudo: cuántas cuentas de la cohorte llegaron hasta acá
    (habiendo pasado los anteriores), y qué parte son del paso anterior y de
    las altas. Los `%` son `None` sin muestra."""

    key: str
    count: int
    pct_of_previous: float | None
    pct_of_signups: float | None


@dataclass
class FunnelMetrics:
    """Embudo de las cuentas dadas de alta en `[start, end)`, por rol."""

    days: int
    start: datetime
    end: datetime
    workers: list[FunnelStep]
    employers: list[FunnelStep]
    # La verificación de identidad, aparte: no es un paso del embudo.
    workers_verification: list[FunnelStep]
    employers_verification: list[FunnelStep]


@dataclass
class PeriodSummary:
    """Métricas de un período (`[start, end)`, cortes a la medianoche
    argentina). Los `%` y el promedio son `None` sin muestra."""

    start: datetime
    end: datetime
    shifts_published: int
    shifts_covered: int
    covered_pct: float | None
    covered_under_10_min_pct: float | None
    avg_minutes_to_cover: float | None
    applications: int
    # Medición de la beta (M2-M4): ver `ShiftPeriodStats`. «Cubierto» = la
    # persona confirmó; «cumplido» = cubierto y con check-in; «aviso corto» =
    # el turno empieza dentro de las 24 h de publicado.
    median_minutes_to_cover: float | None = None
    short_notice_covered: int = 0
    short_notice_under_10_min_pct: float | None = None
    fulfilled: int = 0
    fulfilled_pct: float | None = None
    active_companies: int = 0
    companies_with_covered: int = 0
    # Pedidos para ya (publicados con menos de 6 h): ver `ShiftPeriodStats`.
    # El porcentaje es sobre todos los pedidos, no sólo sobre los cubiertos.
    urgent_published: int = 0
    urgent_covered_in_10: int = 0
    urgent_covered_in_30: int = 0
    urgent_covered_in_60: int = 0
    urgent_not_covered: int = 0
    urgent_withdrawn: int = 0
    urgent_covered_in_10_pct: float | None = None


@dataclass(frozen=True)
class SignupsByOrigin:
    """Altas de un origen en el período, por rol. `origin` es `None` para
    las cuentas creadas antes de que se guardara (migración 0057)."""

    origin: str | None
    workers: int
    companies: int

    @property
    def total(self) -> int:
        return self.workers + self.companies


@dataclass
class SkillReach:
    """Gente disponible de un puesto en una zona, y cuántos se enteran en el
    momento (tienen los avisos prendidos en el teléfono)."""

    skill: str
    people: int = 0
    with_push: int = 0


@dataclass
class ZoneReach:
    """Una zona. `zone` es `None` para quien no cargó la suya: a esas personas
    no les llega ningún aviso de turno cerca. Una persona con dos puestos
    cuenta en los dos, así que `people` no es la suma de `skills`."""

    zone: str | None
    people: int = 0
    with_push: int = 0
    skills: list[SkillReach] = field(default_factory=list)


@dataclass
class PeopleByZone:
    """«Gente por zona»: a cuántas personas les puede llegar un turno."""

    people: int
    with_push: int
    zones: list[ZoneReach] = field(default_factory=list)


@dataclass
class PeriodMetrics:
    """"Métricas" con período: el actual y el anterior del mismo largo."""

    days: int
    current: PeriodSummary
    previous: PeriodSummary
    # Altas del período actual por origen y rol (fase 0 del plan de
    # crecimiento): las que más traen primero, «sin dato» al final.
    signups_by_origin: list[SignupsByOrigin] = field(default_factory=list)


@dataclass
class WeekSummary:
    """Una semana de la serie M7 (`[start, end)`, de lunes a lunes en hora
    argentina). Mismas definiciones que `PeriodSummary` (cubierto = la
    persona confirmó; cumplido = cubierto y con llegada al local), contando
    los turnos por la semana en que se publicaron. `in_progress`: es la
    semana de hoy, todavía no terminó."""

    start: datetime
    end: datetime
    in_progress: bool
    shifts_published: int
    shifts_covered: int
    covered_pct: float | None
    fulfilled: int
    fulfilled_pct: float | None
    median_minutes_to_cover: float | None
    short_notice_covered: int
    short_notice_under_10_min_pct: float | None
    active_companies: int
    companies_with_covered: int
    # Altas de la semana por origen y rol, como en «Métricas».
    signups_by_origin: list[SignupsByOrigin] = field(default_factory=list)
    # Pedidos para ya de la semana: ver `PeriodSummary`.
    urgent_published: int = 0
    urgent_covered_in_10: int = 0
    urgent_covered_in_30: int = 0
    urgent_covered_in_60: int = 0
    urgent_not_covered: int = 0
    urgent_withdrawn: int = 0
    urgent_covered_in_10_pct: float | None = None

    @property
    def signups_workers(self) -> int:
        return sum(s.workers for s in self.signups_by_origin)

    @property
    def signups_companies(self) -> int:
        return sum(s.companies for s in self.signups_by_origin)


@dataclass
class WeeklyMetrics:
    """Serie semanal M7: de la semana más vieja a la de hoy."""

    weeks: list[WeekSummary]
