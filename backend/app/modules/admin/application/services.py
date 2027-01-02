"""Casos de uso del módulo de administración.

Reutiliza los puertos `UserRepository` (identity) y `ShiftRepository`
(shift): no introduce persistencia propia, sólo orquesta operaciones de
moderación de usuarios y el cálculo de métricas agregadas.
"""

import logging
import secrets
from collections.abc import Awaitable, Callable
from datetime import UTC, datetime, timedelta, timezone
from decimal import Decimal
from uuid import UUID

from app.core.config import settings
from app.core.dt import naive as _naive
from app.core.geo import normalize_city, public_distance_from
from app.core.security import create_access_token, hash_password_async
from app.core.tz import now_art, to_art
from app.modules.admin.application.dtos import (
    AdminCloseAction,
    AdminCommitmentSummary,
    AdminCompanySummary,
    AdminShiftClosure,
    AdminShiftRow,
    AdminSubscriptionSummary,
    AdminTicketRow,
    AdminUserDetail,
    AdminUserRow,
    AdminWorkerSummary,
    AvailablePerson,
    FunnelMetrics,
    FunnelStep,
    LiveShiftRow,
    LiveShiftsBoard,
    NearbyAvailable,
    PeopleByZone,
    PeriodMetrics,
    PeriodSummary,
    PlatformStats,
    SignupsByOrigin,
    SkillReach,
    SubscriptionStats,
    TestAccount,
    TodayCounts,
    TodayNumbers,
    WeeklyMetrics,
    WeekSummary,
    ZoneReach,
)
from app.modules.admin.application.exceptions import (
    CannotPromoteError,
    CannotImpersonateAdminError,
    CannotModifySelfError,
    ConfiguredAdminError,
    AlreadyVerifiedIdentityError,
    LastAdminError,
    NotATestAccountError,
    TargetCompanyNotFoundError,
    TestAccountRoleError,
    TargetNotAdminError,
    TargetUserNotFoundError,
)
from app.modules.admin.application.periods import day_bounds, period_bounds, week_bounds
from app.modules.application.domain.repositories import ShiftApplicationRepository
from app.modules.company.domain.repositories import CompanyProfileRepository
from app.modules.identity.application.services import (
    SHARED_ACCOUNT_EMAILS,
    GUEST_ACCOUNT_EMAILS,
    IMPERSONATED_BY_CLAIM,
    IMPERSONATOR_GENERATION_CLAIM,
    SESSION_GENERATION_CLAIM,
    TEST_ACCOUNT_EMAILS,
    TEST_ACCOUNTS,
)
from app.modules.identity.domain.entities import User
from app.modules.identity.domain.exceptions import EmailAlreadyExistsError
from app.modules.identity.domain.repositories import (
    RefreshSessionRepository,
    SignupOriginCount,
    UserRepository,
)
from app.modules.identity.domain.value_objects import AdminDemotion, UserRole, UserStatus
from app.modules.matching.domain.entities import CandidateProfile
from app.modules.matching.domain.repositories import CandidateRepository, PeopleGroup
from app.modules.shift.domain.value_objects import (
    ADMIN_CHECK_OUT_STATUSES,
    ShiftStatus,
)
from app.modules.shift.domain.repositories import ShiftPeriodStats, ShiftRepository
from app.modules.admin.application.ports import AccountDeviceRemover, LiveConnectionCloser
from app.modules.shift.domain.suspension import (
    AccountSuspensionEffects,
    SuspendedAccountShiftCloser,
    SuspensionImpact,
)
from app.modules.subscription.domain.billing_gateway import BillingGateway
from app.modules.subscription.domain.plans import DEFAULT_PLAN_CODE, get_plan, list_plans
from app.modules.subscription.domain.repositories import SubscriptionRepository
from app.modules.subscription.domain.value_objects import SubscriptionStatus
from app.modules.support.domain.repositories import SupportTicketRepository
from app.modules.verification.domain.entities import Claim
from app.modules.verification.domain.repositories import ClaimRepository
from app.modules.verification.domain.value_objects import ClaimType
from app.modules.verification.domain.reminders import (
    MANUAL_REMINDER_COOLDOWN,
    como_utc,
)
from app.modules.worker.domain.entities import AVAILABLE_NOW_TTL
from app.modules.worker.domain.repositories import WorkerProfileRepository


# Cuentas de prueba para que la administradora entre como cada rol vía
# "Ver como" sin usar datos de usuarios reales (mismo patrón que
# `GUEST_ACCOUNTS` en identity, pero acá el acceso es por impersonación
# admin en vez de un PIN público).
#
# Exportada sin `_` (antes privada) para que `scripts/seed_demo_data.py` pueda
# resolver email+nombre por rol sin duplicar estos datos a mano.
#
# Los datos viven en identity (`TEST_ACCOUNTS`, `TEST_ACCOUNT_EMAILS`) desde
# el ADR-0035: identity también tiene que reconocerlas, porque no son de
# nadie y no tienen términos que aceptar. Se excluyen de las métricas del
# panel por el mismo motivo que `GUEST_ACCOUNT_EMAILS` (auditoría 2026-08-15,
# F2: se creaban solas al abrir el panel y se contaban como usuarios reales).

# «Comercios que vuelven a publicar»: días desde la primera confirmación en
# los que otro turno publicado cuenta como «volvió».
EMPLOYER_RETURN_WINDOW_DAYS = 30


async def _local_password() -> str:
    """Contraseña local irrecuperable: nadie puede iniciar sesión en la
    cuenta de prueba con email+contraseña, sólo vía "Ver como" (admin)."""
    return await hash_password_async(secrets.token_urlsafe(32))


def _signups_by_origin(rows: list[SignupOriginCount]) -> list[SignupsByOrigin]:
    """Una fila por origen con las altas de cada rol: las que más traen
    primero (a igual cantidad, por nombre) y «sin dato» al final."""
    by_origin: dict[str | None, dict[UserRole, int]] = {}
    for row in rows:
        counts = by_origin.setdefault(row.origin, {})
        counts[row.role] = counts.get(row.role, 0) + row.count
    result = [
        SignupsByOrigin(
            origin=origin,
            workers=counts.get(UserRole.WORKER, 0),
            companies=counts.get(UserRole.EMPLOYER, 0),
        )
        for origin, counts in by_origin.items()
    ]
    return sorted(result, key=lambda s: (s.origin is None, -s.total, s.origin or ""))


def _people_by_zone(groups: list[PeopleGroup]) -> PeopleByZone:
    """Una fila por zona, la de más gente primero y la de quien no cargó
    ninguna al final. La zona es texto libre en los perfiles de antes:
    «Córdoba» y «cordoba » son la misma, con el nombre que más se repite."""
    zones: dict[str | None, ZoneReach] = {}
    skills: dict[tuple[str | None, str], SkillReach] = {}
    names: dict[str | None, dict[str, int]] = {}
    for group in groups:
        key = normalize_city(group.city)
        zone = zones.setdefault(key, ZoneReach(zone=None))
        zone.people += group.people
        zone.with_push += group.with_push
        if key is not None and group.city is not None:
            written = names.setdefault(key, {})
            name = group.city.strip()
            written[name] = written.get(name, 0) + group.people
        for name in dict.fromkeys(group.skills):
            if (key, name) not in skills:
                skills[key, name] = SkillReach(skill=name)
                zone.skills.append(skills[key, name])
            skills[key, name].people += group.people
            skills[key, name].with_push += group.with_push
    for key, zone in zones.items():
        if key is not None:
            zone.zone = min(names[key], key=lambda n: (-names[key][n], n))
        zone.skills.sort(key=lambda s: (-s.people, s.skill))
    return PeopleByZone(
        people=sum(g.people for g in groups),
        with_push=sum(g.with_push for g in groups),
        zones=sorted(
            zones.values(), key=lambda z: (z.zone is None, -z.people, z.zone or "")
        ),
    )


# Cuánto hace sin actividad una cuenta para entrar a «Inactivos» (días que
# ofrece el filtro de «Personas», pedido de Julieta 2026-12-19).
INACTIVE_DAYS_OPTIONS: tuple[int, ...] = (14, 30)
# Candidatos que se leen por vuelta al armar «Inactivos» (ver `_list_inactive`).
_INACTIVE_PAGE = 200

# Los pasos del embudo de «Métricas», en orden (las claves las traduce la
# pantalla, `frontend/lib/embudo.ts`).
# La verificación de identidad no es un paso: postularse y publicar son libres
# (`verificacion_obligatoria` en `core/config.py`), así que va aparte, como una
# rama contada sobre quienes llegaron a «perfil completo/creado».
WORKER_FUNNEL_KEYS = (
    "signups",
    "email_confirmed",
    "profile_complete",
    "first_application",
    "first_shift_confirmed",
)
WORKER_VERIFICATION_KEYS = ("identity_submitted", "identity_verified")
EMPLOYER_FUNNEL_KEYS = (
    "signups",
    "email_confirmed",
    "profile_created",
    "first_shift_published",
    "first_shift_covered",
)
EMPLOYER_VERIFICATION_KEYS = ("verification_submitted", "verified")
# En ambos roles, el paso (por posición) sobre el que se cuenta la verificación.
_PROFILE_STEP = 2


def _rate_pct(numerator: int, denominator: int) -> float | None:
    """`%` de dos conteos, o `None` sin muestra — nunca un `%` sobre cero
    casos (mismo criterio que `pct_filled_under_10_min`, ya existente)."""
    return (numerator / denominator) * 100 if denominator else None


def _pedidos_para_ya(s: ShiftPeriodStats) -> dict:
    """Los pedidos para ya de un período (publicados con menos de 6 horas):
    cuántos quedaron confirmados en 10, 30 y 60 minutos y cuántos no se
    cubrieron. El porcentaje es sobre TODOS los pedidos que siguieron en pie:
    uno que nadie tomó lo baja. Los que el comercio canceló antes de que nadie
    confirmara van aparte (`urgent_withdrawn`) y no entran al porcentaje. Antes
    «cubierto en menos de 10 min» se sacaba sólo sobre los cubiertos y mezclaba
    los urgentes con los de la semana siguiente."""
    return {
        "urgent_published": s.urgent_published,
        "urgent_covered_in_10": s.urgent_covered_in_10,
        "urgent_covered_in_30": s.urgent_covered_in_30,
        "urgent_covered_in_60": s.urgent_covered_in_60,
        "urgent_not_covered": s.urgent_not_covered,
        "urgent_withdrawn": s.urgent_withdrawn,
        "urgent_covered_in_10_pct": _rate_pct(s.urgent_covered_in_10, s.urgent_published),
    }


logger = logging.getLogger(__name__)


class AdminService:
    """Servicio de aplicación con los casos de uso del panel de administración."""

    def __init__(
        self,
        users: UserRepository,
        shifts: ShiftRepository,
        workers: WorkerProfileRepository,
        companies: CompanyProfileRepository,
        applications: ShiftApplicationRepository,
        subscriptions: SubscriptionRepository,
        billing: BillingGateway,
        sessions: RefreshSessionRepository,
        tickets: SupportTicketRepository,
        # Efectos de una suspensión sobre los turnos (ADR-0024), por puerto
        # del módulo de turnos. Sin él (tests que no lo necesitan), suspender
        # sólo cambia el estado de la cuenta, como antes.
        suspension_effects: AccountSuspensionEffects | None = None,
        connection_closer: LiveConnectionCloser | None = None,
        device_remover: AccountDeviceRemover | None = None,
        # «Cerrar turno» de una cuenta suspendida (decisión 21), por puerto
        # del módulo de turnos. Sin él, la ficha no ofrece la acción.
        shift_closer: SuspendedAccountShiftCloser | None = None,
        # El estado de la identidad de una persona, para su ficha. Una función
        # sobre el módulo de verificación (como `identity_verified` en
        # turnos); sin ella, la ficha no lo informa.
        identity_status: Callable[[UUID, UserRole], Awaitable[str]] | None = None,
        # Deja asentado el nombre nuevo en la identidad ya verificada de la
        # persona (módulo de verificación). Sin ella sólo cambia la cuenta.
        verified_name_setter: Callable[[UUID, str], Awaitable[None]] | None = None,
        # Los envíos de identidad, para el embudo de «Métricas». Sin él, el
        # embudo no se puede armar.
        claims: ClaimRepository | None = None,
        # Recalcula la reputación que dependía de una cuenta que cambió de
        # marca de prueba (ADR-0049): el promedio de reseñas de quien recibió
        # las suyas y el de ella misma. Por puerto del módulo de reseñas; sin
        # él, la marca cambia igual y el promedio se corrige en la próxima
        # reseña.
        reputation_refresher: Callable[[UUID], Awaitable[None]] | None = None,
        # A quién se le puede avisar de un turno, por puerto del módulo que
        # busca gente: el tablero cuenta a los mismos.
        candidates: CandidateRepository | None = None,
        # Quiénes tienen la identidad verificada, de a muchos: la misma
        # función sobre el módulo de verificación que recibe el de turnos
        # (`identity_verified`). Sin ella, «quién está activo ahora» no lo
        # informa.
        identity_verified: Callable[[list[UUID]], Awaitable[set[UUID]]] | None = None,
        # A menos de cuántos km una persona está «cerca» de un turno. Es el
        # corte que el producto ya usa (`CERCA_TUYO_KM`, módulo de turnos): lo
        # pasa quien arma el servicio, acá no se escribe otro número. Sin él,
        # el tablero no dice quién está cerca de cada turno.
        near_km: float | None = None,
    ) -> None:
        self._candidates = candidates
        self._identity_verified = identity_verified
        self._near_km = near_km
        self._claims = claims
        self._reputation_refresher = reputation_refresher
        self._identity_status = identity_status
        self._verified_name_setter = verified_name_setter
        self._suspension_effects = suspension_effects
        self._shift_closer = shift_closer
        self._connection_closer = connection_closer
        self._device_remover = device_remover
        self._users = users
        self._shifts = shifts
        self._workers = workers
        self._companies = companies
        self._applications = applications
        self._subscriptions = subscriptions
        self._billing = billing
        self._sessions = sessions
        self._tickets = tickets

    # Turnos y tickets que muestra la ficha de una persona: los más recientes.
    DETAIL_RECENT_LIMIT = 5

    async def list_users(
        self,
        *,
        limit: int = 50,
        offset: int = 0,
        search: str | None = None,
        role: UserRole | None = None,
        status: UserStatus | None = None,
        verified: bool | None = None,
        inactive_days: int | None = None,
        test_account: bool | None = None,
        now: datetime | None = None,
    ) -> list[AdminUserRow]:
        """Lista usuarios paginados, con los filtros del buscador de
        "Personas". Primero las cuentas que necesitan atención
        (`needs_attention`) y, adentro de cada grupo, las más recientes
        primero: lo ordena la base, que es donde se pagina. Lo que cada fila
        muestra del perfil y de la actividad sale en consultas por lote
        (`_rows`), no en una por fila.

        `inactive_days` (14 o 30) es el filtro «Inactivos»: ver
        `_list_inactive`. Se combina con el resto de los filtros, salvo con
        `test_account` (filtro «De prueba», ADR-0049): las de prueba no
        entran nunca en «Inactivos»."""
        if inactive_days is not None:
            return await self._list_inactive(
                inactive_days,
                limit=limit,
                offset=offset,
                search=search,
                role=role,
                status=status,
                verified=verified,
                now=now,
            )
        term = search.strip() if search else None
        # También por nombre del local: el dueño suele figurar con su nombre.
        by_company = await self._companies.user_ids_by_name_search(term) if term else []
        users = await self._users.list_all(
            limit=limit,
            offset=offset,
            search=term,
            role=role,
            status=status,
            verified=verified,
            also_user_ids=by_company,
            test_account=test_account,
            attention_first=True,
            attention_exclude_emails=GUEST_ACCOUNT_EMAILS | TEST_ACCOUNT_EMAILS,
        )
        return await self._rows(users)

    async def _list_inactive(
        self,
        days: int,
        *,
        limit: int,
        offset: int,
        search: str | None,
        role: UserRole | None,
        status: UserStatus | None,
        verified: bool | None,
        now: datetime | None,
    ) -> list[AdminUserRow]:
        """Cuentas activas de trabajador o comercio, de más de `days` días de
        antigüedad, sin actividad en los últimos `days` días.

        Actividad = lo único que la base guarda, sin seguimiento nuevo:
        - trabajador: se postuló (`shift_applications.created_at`) o tiene un
          turno asignado con movimiento (`confirmed_at`, `first_assigned_at`
          o `start_at`) en el lapso;
        - comercio: publicó un turno (`shifts.published_at`) en el lapso.
        Quien nunca hizo nada también entra. Las cuentas de prueba e
        invitadas y las admin quedan afuera."""
        roles = [r for r in (UserRole.WORKER, UserRole.EMPLOYER) if role in (None, r)]
        if not roles or status not in (None, UserStatus.ACTIVE):
            return []
        since = (now or now_art()).astimezone(UTC) - timedelta(days=days)
        active: set[UUID] = set()
        if UserRole.WORKER in roles:
            active |= await self._applications.applicant_user_ids_since(since)
            active |= await self._shifts.worker_user_ids_active_since(since)
        if UserRole.EMPLOYER in roles:
            active |= await self._shifts.company_user_ids_published_since(since)

        term = search.strip() if search else None
        by_company = await self._companies.user_ids_by_name_search(term) if term else []
        # La actividad vive en otros módulos (postulaciones, turnos) y la base
        # de identidad no los consulta: en vez de un `NOT IN` con todos los
        # ids activos (que pasaría los 32767 parámetros de asyncpg), se pagina
        # a los candidatos y se descartan en memoria los que tuvieron actividad.
        users: list[User] = []
        skipped = 0
        page_offset = 0
        while len(users) < limit:
            page = await self._users.list_all(
                limit=_INACTIVE_PAGE,
                offset=page_offset,
                search=term,
                role=role,
                status=UserStatus.ACTIVE,
                verified=verified,
                also_user_ids=by_company,
                roles=roles,
                created_before=since,
                exclude_emails=GUEST_ACCOUNT_EMAILS | TEST_ACCOUNT_EMAILS,
                attention_first=True,
                attention_exclude_emails=GUEST_ACCOUNT_EMAILS | TEST_ACCOUNT_EMAILS,
            )
            for candidate in page:
                if candidate.id in active:
                    continue
                if skipped < offset:
                    skipped += 1
                elif len(users) < limit:
                    users.append(candidate)
            if len(page) < _INACTIVE_PAGE:
                break
            page_offset += _INACTIVE_PAGE
        return await self._rows(users)

    @staticmethod
    def needs_attention(user: User) -> bool:
        """Si hay algo que mirar en la cuenta. Hoy, una sola cosa: le falta
        confirmar el email. Son las cuentas que cuenta «Hoy en números»
        (`count_unconfirmed`): de una persona, activas y reales —ni marcadas
        de prueba, ni las invitadas, ni las de «Ver como»—. La base ordena con
        la misma regla (`list_all(attention_first=True)`)."""
        return user.awaits_email_confirmation and not (
            user.is_test_account
            or user.email in GUEST_ACCOUNT_EMAILS | TEST_ACCOUNT_EMAILS
        )

    async def _rows(self, users: list[User]) -> list[AdminUserRow]:
        """Las filas de esas cuentas, con lo de su perfil (foto, oficios o
        rubro, zona) y su última actividad. Cinco consultas por lote como
        mucho, sin importar cuántas cuentas sean: los perfiles de quienes
        trabajan y los de los comercios, y la última postulación, el último
        turno asignado y el último turno publicado.

        La última actividad es lo único que la base guarda de «cuándo hizo
        algo» (no hay un último ingreso): la misma cuenta que usa el filtro
        «Inactivos»."""
        worker_ids = [u.id for u in users if u.role == UserRole.WORKER]
        employer_ids = [u.id for u in users if u.role == UserRole.EMPLOYER]
        workers = await self._workers.briefs_by_user_ids(worker_ids)
        companies = await self._companies.briefs_by_user_ids(employer_ids)
        applied = await self._applications.last_application_at(worker_ids) if worker_ids else {}
        assigned = await self._shifts.last_assigned_at(worker_ids) if worker_ids else {}
        published = await self._shifts.last_published_at(employer_ids) if employer_ids else {}

        def _row(u: User) -> AdminUserRow:
            worker = workers.get(u.id)
            company = companies.get(u.id)
            profile = worker or company
            moments = [
                m
                for m in (applied.get(u.id), assigned.get(u.id), published.get(u.id))
                if m is not None
            ]
            return AdminUserRow(
                id=u.id,
                email=u.email,
                full_name=u.full_name,
                role=u.role,
                status=u.status,
                is_verified=u.is_verified,
                created_at=u.created_at,
                photo_url=profile.photo_url if profile else None,
                is_test_account=u.is_test_account,
                last_activity_at=max(moments, key=_naive) if moments else None,
                main_skill=worker.main_skill if worker else None,
                skills=list(worker.skills) if worker else [],
                company_name=company.name if company else None,
                company_category=(
                    company.category.value if company and company.category else None
                ),
                zone=profile.city if profile else None,
                needs_attention=self.needs_attention(u),
            )

        return [_row(u) for u in users]

    async def get_user_detail(self, user_id: UUID) -> AdminUserDetail:
        """Ficha de una persona: cuenta, perfil según el rol (reputación del
        trabajador o datos del comercio), turnos y tickets recientes."""
        user = await self._get(user_id)
        [row] = await self._rows([user])
        limit = self.DETAIL_RECENT_LIMIT

        worker_summary = None
        company_summary = None
        shifts = []
        worker_profile_id = None
        company_id = None
        if user.role == UserRole.WORKER:
            profile = await self._workers.get_by_user_id(user.id)
            if profile is not None:
                worker_summary = AdminWorkerSummary(
                    city=profile.city,
                    skills=[s.value for s in profile.skills],
                    years_experience=profile.years_experience,
                    is_available=profile.is_available,
                    rating=profile.rating,
                    events_completed=profile.events_completed,
                    punctuality_rate=profile.punctuality_rate,
                    punctuality_samples=profile.punctuality_samples,
                    cancellations=profile.cancellations,
                    no_shows=profile.no_shows,
                    arrival_reports=profile.arrival_reports,
                    level=profile.level.value,
                )
                worker_profile_id = profile.id
                # Incluye los turnos donde faltó: `no_show()` lo desasigna, así
                # que buscar sólo por asignado dejaba "No se presentó 1" junto
                # a "Todavía no tiene turnos".
                shifts = await self._shifts.list_history_by_worker(profile.id, limit=limit)
        elif user.role == UserRole.EMPLOYER:
            company = await self._companies.get_by_user_id(user.id)
            if company is not None:
                company_summary = AdminCompanySummary(
                    name=company.name,
                    category=company.category.value if company.category else None,
                    address=company.address,
                    city=company.city,
                    rating=company.rating,
                    events_published=company.events_published,
                    on_time_payment_rate=company.on_time_payment_rate,
                    payments_recorded=company.payments_recorded,
                    late_cancellations=company.late_cancellations,
                )
                company_id = company.id
                shifts = await self._shifts.list_by_company(company.id, limit=limit)

        subscription_summary = None
        if user.role == UserRole.EMPLOYER and company is not None:
            subscription_summary = await self._subscription_summary(company.id)

        tickets = await self._tickets.list_by_user(user.id, limit=limit)
        # «Cerrar turno» (decisión 21): sólo en la ficha de una cuenta que no
        # está activa; la regla la decide el módulo de turnos. Los turnos
        # empezados se traen aparte y sin límite (los únicos donde la acción
        # puede aplicar): uno empezado puede no estar entre los 5 recientes.
        close_plans = {}
        if not user.is_active and self._shift_closer is not None:
            started_statuses = ADMIN_CHECK_OUT_STATUSES | {ShiftStatus.CHECK_OUT}
            if worker_profile_id is not None:
                started = await self._shifts.list_by_worker_and_statuses(
                    worker_profile_id, started_statuses
                )
            elif company_id is not None:
                started = await self._shifts.list_by_company_and_statuses(
                    company_id, started_statuses
                )
            else:
                started = []
            shown = {s.id for s in shifts}
            # Los empezados que no entraron entre los recientes van primero:
            # son los que esperan una acción.
            shifts = [s for s in started if s.id not in shown] + shifts
            # Sólo donde la persona de la ficha es parte: el trabajador
            # asignado ahora o el comercio dueño. En el historial del
            # trabajador hay turnos que ya tiene otra persona (faltó, se lo
            # reasignaron): ahí no actúa en su nombre.
            own = [
                s
                for s in shifts
                if (worker_profile_id is not None and s.worker_profile_id == worker_profile_id)
                or (company_id is not None and s.company_id == company_id)
            ]
            if own:
                close_plans = await self._shift_closer.admin_close_plans(own)
        identity_status = None
        if self._identity_status is not None and user.role != UserRole.ADMIN:
            identity_status = await self._identity_status(user.id, user.role)
        reminded_at = None
        if user.role == UserRole.WORKER and user.verification_reminded_at is not None:
            reminded_at = como_utc(user.verification_reminded_at)

        return AdminUserDetail(
            identity_status=identity_status,
            shared_account=user.email in SHARED_ACCOUNT_EMAILS,
            identity_reminded_at=reminded_at,
            identity_remind_after=(
                reminded_at + MANUAL_REMINDER_COOLDOWN if reminded_at else None
            ),
            user=row,
            worker=worker_summary,
            company=company_summary,
            recent_shifts=[
                AdminShiftRow(
                    id=s.id,
                    title=s.title,
                    position=s.position.value,
                    start_at=s.start_at,
                    status=s.status.value,
                    pay_amount=s.pay_amount,
                    amount_due=s.amount_due,
                    # `mark_not_covered()` también guarda quién estaba asignado
                    # sin confirmar (no faltó): en NO_CUBIERTO el campo es
                    # ambiguo, así que ahí no se acusa y la ficha muestra el
                    # estado ("No cubierto"). Sólo `no_show()` deja el turno
                    # en otro estado con ese campo cargado.
                    absent=(
                        worker_profile_id is not None
                        and s.worker_profile_id != worker_profile_id
                        and s.last_no_show_worker_profile_id == worker_profile_id
                        and s.status != ShiftStatus.NO_CUBIERTO
                    ),
                    admin_close=(
                        AdminCloseAction(
                            check_out=plan.check_out,
                            finish=plan.finish,
                            notifies=plan.notifies,
                        )
                        if (plan := close_plans.get(s.id)) is not None
                        else None
                    ),
                )
                for s in shifts
            ],
            tickets=[
                AdminTicketRow(
                    id=t.id,
                    subject=t.subject,
                    status=t.status.value,
                    created_at=t.created_at,
                )
                for t in tickets
            ],
            subscription=subscription_summary,
        )

    async def _subscription_summary(self, company_id: UUID) -> AdminSubscriptionSummary:
        """Plan vigente, plan elegido al darse de alta y compromiso de pago
        de un comercio. Sin fila en `subscriptions` está en el plan por
        defecto. Sólo lee: no crea la fila."""
        sub = await self._subscriptions.get_by_company_id(company_id)
        if sub is None:
            return AdminSubscriptionSummary(
                plan_code=DEFAULT_PLAN_CODE, plan_name=get_plan(DEFAULT_PLAN_CODE).name
            )
        commitment = None
        if (
            sub.payment_commitment_at is not None
            and sub.payment_commitment_plan_code is not None
            and sub.payment_commitment_price_ars is not None
        ):
            commitment = AdminCommitmentSummary(
                at=sub.payment_commitment_at,
                plan_code=sub.payment_commitment_plan_code,
                plan_name=get_plan(sub.payment_commitment_plan_code).name,
                price_ars=sub.payment_commitment_price_ars,
            )
        return AdminSubscriptionSummary(
            plan_code=sub.plan_code,
            plan_name=get_plan(sub.plan_code).name,
            chosen_plan_code=sub.chosen_plan_code,
            chosen_plan_name=get_plan(sub.chosen_plan_code).name if sub.chosen_plan_code else None,
            chosen_plan_at=sub.chosen_plan_at,
            commitment=commitment,
        )

    async def _company_subscription(self, user_id: UUID):
        """Suscripción del comercio de `user_id` (la crea si falta). Un
        usuario inexistente, que no es comercio o sin perfil es 404. También
        una cuenta que su dueña eliminó: ya no es de nadie, y crearle de nuevo
        la suscripción que la baja borró la metería en los números del panel."""
        user = await self._users.get_by_id(user_id)
        if user is None or user.is_deleted or user.role != UserRole.EMPLOYER:
            raise TargetCompanyNotFoundError()
        company = await self._companies.get_by_user_id(user.id)
        if company is None:
            raise TargetCompanyNotFoundError()
        return await self._subscriptions.get_or_create(company.id)

    async def set_payment_commitment(
        self, user_id: UUID, plan_code: str, price_ars: int
    ) -> AdminSubscriptionSummary:
        """La admin registra (o corrige) el compromiso de pago de un comercio.
        `UnknownPlanError` si el plan no existe; precio inválido,
        `InvalidPaymentCommitmentError`."""
        get_plan(plan_code)
        sub = await self._company_subscription(user_id)
        # La entidad valida el precio; se escribe sólo el compromiso (un
        # `update()` entero pisaría cambios concurrentes de otro pedido).
        sub.register_payment_commitment(plan_code, price_ars, datetime.now(timezone.utc))
        await self._subscriptions.set_payment_commitment(
            sub.company_id, plan_code, sub.payment_commitment_price_ars, sub.payment_commitment_at
        )
        return await self._subscription_summary(sub.company_id)

    async def clear_payment_commitment(self, user_id: UUID) -> AdminSubscriptionSummary:
        sub = await self._company_subscription(user_id)
        await self._subscriptions.clear_payment_commitment(sub.company_id)
        return await self._subscription_summary(sub.company_id)

    async def get_stats(self, *, now: datetime | None = None) -> PlatformStats:
        """Calcula métricas agregadas de la plataforma, incluida la promesa
        central del negocio ("cubrir un puesto en <10 minutos", ver
        `Shift.published_at`/`first_confirmed_at`: «cubierto» es que la
        persona confirmó).

        Los conteos de usuarios se calculan en SQL (`UserRepository.count_stats`,
        PRODUCTION_HARDENING.md P5) — antes traía toda la tabla `users` y
        contaba en Python en cada carga del panel de admin.

        Para la cabecera de «Personas» (2026-12-29) trae además quiénes
        trabajan por oficio principal, cuántas cuentas necesitan atención y
        cuántos comercios publicaron en los últimos 7 días: una consulta de
        conteo cada uno de los dos primeros, y el tercero es el «Locales
        activos» de Métricas (`count_window_stats`), para que los dos
        números no puedan diferir."""
        # Cuentas de prueba e invitadas: fuera de usuarios, turnos y comercios.
        excluded = GUEST_ACCOUNT_EMAILS | TEST_ACCOUNT_EMAILS
        counts = await self._users.count_stats(exclude_emails=excluded)
        filled_shifts = await self._shifts.list_recently_filled(
            exclude_company_emails=excluded
        )
        minutes = [
            (_naive(s.first_confirmed_at) - _naive(s.published_at)).total_seconds() / 60
            for s in filled_shifts
            if s.published_at is not None and s.first_confirmed_at is not None
        ]

        publication_stats = await self._shifts.count_publication_stats(
            exclude_company_emails=excluded
        )
        application_stats = await self._applications.count_application_stats()
        worker_stats = await self._workers.count_engagement_stats()
        return_stats = await self._shifts.count_return_stats(
            exclude_company_emails=excluded, window_days=EMPLOYER_RETURN_WINDOW_DAYS
        )

        no_show_sample_size = (
            worker_stats.completed_total
            + worker_stats.cancellations_total
            + worker_stats.no_shows_total
        )

        by_skill = await self._workers.count_by_main_skill(exclude_emails=excluded)
        week = period_bounds(7, now or now_art())
        [published_7d] = await self._shifts.count_window_stats(
            windows=[(week.current_start, week.end)], exclude_company_emails=excluded
        )

        return PlatformStats(
            total_users=counts.total,
            workers=counts.workers,
            employers=counts.employers,
            admins=counts.admins,
            active=counts.active,
            suspended=counts.suspended,
            verified=counts.verified,
            coverage_sample_size=len(minutes),
            avg_time_to_fill_minutes=(sum(minutes) / len(minutes)) if minutes else None,
            pct_filled_under_10_min=(
                (sum(1 for m in minutes if m <= 10) / len(minutes)) * 100 if minutes else None
            ),
            shift_assignment_rate_sample_size=publication_stats.published,
            shift_assignment_rate_pct=_rate_pct(
                publication_stats.assigned, publication_stats.published
            ),
            shift_completion_rate_sample_size=publication_stats.published,
            shift_completion_rate_pct=_rate_pct(
                publication_stats.completed, publication_stats.published
            ),
            application_acceptance_sample_size=application_stats.total,
            application_to_acceptance_rate_pct=_rate_pct(
                application_stats.accepted, application_stats.total
            ),
            no_show_sample_size=no_show_sample_size,
            no_show_rate_pct=_rate_pct(worker_stats.no_shows_total, no_show_sample_size),
            worker_completion_repeat_sample_size=worker_stats.workers_with_1plus_events,
            worker_completion_repeat_rate_pct=_rate_pct(
                worker_stats.workers_with_2plus_events, worker_stats.workers_with_1plus_events
            ),
            employer_return_30d_sample_size=return_stats.sample_size,
            employer_return_30d_rate_pct=_rate_pct(return_stats.returned, return_stats.sample_size),
            # Los oficios, el de más gente primero.
            workers_by_skill=dict(
                sorted(
                    ((skill, n) for skill, n in by_skill.items() if skill is not None),
                    key=lambda par: (-par[1], par[0]),
                )
            ),
            workers_without_skill=by_skill.get(None, 0),
            needs_attention_count=await self._users.count_unconfirmed(exclude_emails=excluded),
            companies_published_7d=published_7d.active_companies,
        )

    # Tope de "Turnos en vivo": más que esto no se mira en una pantalla, y
    # sin tope un día raro traería la tabla entera cada 30 segundos.
    LIVE_SHIFTS_LIMIT = 200
    # Topes de «quién está activo ahora»: cuántas personas con «Disponible
    # ahora» entran en la lista y cuántas de ellas se nombran por turno.
    AVAILABLE_NOW_LIMIT = 200
    NEARBY_AVAILABLE_LIMIT = 20

    async def _live_people(self) -> list[CandidateProfile]:
        """Quiénes tienen «Disponible ahora» prendido y vigente, primero a
        quien más tiempo le queda, hasta `AVAILABLE_NOW_LIMIT`.

        Son las mismas personas que un comercio real encuentra en «Buscar
        personas» (`list_available`): cuentas de trabajador activas y reales
        —ni suspendidas, ni de prueba, ni la invitada— que no apagaron su
        disponibilidad. Una consulta; sin el puerto, nadie."""
        if self._candidates is None:
            return []
        candidates = await self._candidates.list_available(arenero=False, solo_en_vivo=True)
        live = [
            c for c in candidates if c.is_live_position and c.position_updated_at is not None
        ]
        # `position_updated_at` es cuándo lo prendió: quien lo prendió último
        # es a quien más le queda. A igual momento, por nombre.
        live.sort(key=lambda c: (c.full_name, str(c.user_id)))
        live.sort(key=lambda c: _naive(c.position_updated_at), reverse=True)
        return live[: self.AVAILABLE_NOW_LIMIT]

    async def list_live_shifts(
        self,
        *,
        urgent_only: bool = False,
        nobody_near_only: bool = False,
        no_shows_only: bool = False,
        now: datetime | None = None,
    ) -> LiveShiftsBoard:
        """"Turnos en vivo": publicados y sin nadie confirmado, con los
        minutos que llevan sin cubrir, el comercio y cuántas postulaciones
        tienen. Cinco consultas fijas (turnos en vivo, totales, ausencias de hoy,
        comercios, postulaciones), sin importar cuántos turnos haya.

        Con `no_shows_only` la lista son las ausencias del día argentino de
        hoy (las mismas que cuenta la portada), estén o no cubiertas de
        nuevo; los totales son siempre los de la lista en vivo.

        «Quién está activo ahora» (pedido de Abril, 2026-12-29): la respuesta
        trae además a quienes tienen «Disponible ahora» prendido
        (`available_now`) y, en cada turno con punto, cuáles de esas personas
        están cerca (`nearby_available`). Dos consultas más como mucho (las
        personas y su identidad), tampoco por turno ni por persona.

        Privacidad (ADR-0014 §3, nota del 2026-12-29 en el ADR-0062): de cada
        persona sale qué tan lejos está del turno, nunca dónde. La distancia
        es la pública (`core/geo.py`, desde el punto desplazado y redondeada a
        0,1 km), la misma que ve el comercio en «Buscar personas»; con ella se
        decide también quién está cerca y en qué orden. De acá no salen
        coordenadas, ni exactas ni desplazadas. Sí sale hasta cuándo dura
        (`available_until`), y de ahí se deduce cuándo lo prendió: es el mismo
        momento que el comercio ya ve como «hace X» en «Buscar personas»."""
        now = now or now_art()
        live = await self._shifts.list_live(
            limit=self.LIVE_SHIFTS_LIMIT,
            urgent_only=urgent_only,
            nobody_near_only=nobody_near_only,
        )
        day_start, day_end = day_bounds(now)
        absent = await self._shifts.list_no_shows(
            day_start=day_start, day_end=day_end, limit=self.LIVE_SHIFTS_LIMIT
        )
        shifts = list({s.id: s for s in [*live, *absent]}.values())
        companies = await self._companies.list_by_ids(list({s.company_id for s in shifts}))
        applications = await self._applications.count_active_by_shift_ids([s.id for s in shifts])

        people = await self._live_people()
        verified: set[UUID] = set()
        if people and self._identity_verified is not None:
            verified = await self._identity_verified([c.user_id for c in people])
        # La distancia pública de cada persona, lista para medirla contra cada
        # turno: su punto desplazado se calcula una vez y no pasa de acá.
        distances = [
            (c, public_distance_from(c.latitude, c.longitude, str(c.profile_id)))
            for c in people
        ]

        def _nearby(s) -> list[NearbyAvailable] | None:
            if (
                self._candidates is None
                or self._near_km is None
                or s.latitude is None
                or s.longitude is None
            ):
                return None
            near = []
            for candidate, distance_to in distances:
                distance_km = distance_to(s.latitude, s.longitude)
                # «Cerca» como en el aviso («cerca tuyo»): a menos del corte,
                # sin el borde.
                if distance_km is not None and distance_km < self._near_km:
                    near.append(
                        NearbyAvailable(
                            user_id=candidate.user_id,
                            distance_km=distance_km,
                            same_position=s.position in candidate.skills,
                        )
                    )
            # La más cercana primero; a igual distancia, quien hace el puesto.
            near.sort(key=lambda n: (n.distance_km, not n.same_position, str(n.user_id)))
            return near[: self.NEARBY_AVAILABLE_LIMIT]

        def _row(s) -> LiveShiftRow:
            return LiveShiftRow(
                id=s.id,
                title=s.title,
                position=s.position.value,
                status=s.status.value,
                start_at=s.start_at,
                end_at=s.end_at,
                city=s.city,
                company_name=companies[s.company_id].name if s.company_id in companies else None,
                urgent=s.urgent,
                notified_count=s.notified_count,
                published_at=s.published_at,
                minutes_open=max(
                    int((now - to_art(s.published_at)).total_seconds() // 60), 0
                ),
                applications=applications.get(s.id, 0),
                no_show_at=s.no_show_at,
                company_user_id=(
                    companies[s.company_id].user_id if s.company_id in companies else None
                ),
                nearby_available=_nearby(s),
            )

        # Sólo se arman las filas que se devuelven: medir quién está cerca de
        # los turnos de la otra lista sería trabajo tirado.
        shown = absent if no_shows_only else live
        rows = [_row(s) for s in shown if s.published_at is not None]
        # Totales sobre TODO (consulta de conteo aparte), no sobre las filas
        # cortadas por el tope.
        counts = await self._shifts.count_live(day_start=day_start, day_end=day_end)
        return LiveShiftsBoard(
            generated_at=now,
            total=counts.total,
            urgent=counts.urgent,
            nobody_near=counts.nobody_near,
            no_shows=counts.no_shows,
            shown_live=sum(1 for s in live if s.published_at is not None),
            limit=self.LIVE_SHIFTS_LIMIT,
            shifts=rows,
            available_now=[
                AvailablePerson(
                    user_id=c.user_id,
                    full_name=c.full_name,
                    skills=[skill.value for skill in c.skills],
                    zone=c.city,
                    # El repositorio deriva cuándo se prendió de
                    # `available_now_until - AVAILABLE_NOW_TTL`: se deshace
                    # esa cuenta para decir hasta cuándo dura.
                    available_until=c.position_updated_at + AVAILABLE_NOW_TTL,
                    identity_verified=c.user_id in verified,
                )
                for c in people
            ],
        )

    async def get_people_by_zone(self) -> PeopleByZone:
        """A cuánta gente le puede llegar un turno, por zona y puesto, y
        cuántos se enteran en el momento: de eso depende cubrir en 10 minutos.
        Sólo cuentas reales."""
        assert self._candidates is not None
        return _people_by_zone(await self._candidates.count_people(arenero=False))

    async def get_today_counts(self, *, now: datetime | None = None) -> TodayCounts:
        """Urgentes sin cubrir y ausencias del día argentino de hoy, para
        la portada "Hoy". Y los turnos en pausa por un aviso de problema
        (ADR-0057), de cualquier día: esperan a la administración."""
        day_start, day_end = day_bounds(now or now_art())
        counts = await self._shifts.count_today(day_start=day_start, day_end=day_end)
        return TodayCounts(
            urgent_uncovered=counts.urgent_uncovered,
            no_shows_today=counts.no_shows_today,
            open_problems=counts.open_problems,
            arrival_reviews=counts.arrival_reviews,
        )

    async def get_today_numbers(self, *, now: datetime | None = None) -> TodayNumbers:
        """«Hoy en números» de la portada: altas, turnos publicados y
        cubiertos (la persona confirmó), postulaciones del día argentino en
        curso, y el total vigente de cuentas con el email sin confirmar. Sin
        cuentas de prueba ni invitadas. Cinco consultas fijas."""
        day_start, day_end = day_bounds(now or now_art())
        excluded = GUEST_ACCOUNT_EMAILS | TEST_ACCOUNT_EMAILS
        signup_rows = await self._users.count_signups_by_origin(
            start=day_start, end=day_end, exclude_emails=excluded
        )
        activity = await self._shifts.count_day_activity(
            day_start=day_start, day_end=day_end, exclude_company_emails=excluded
        )
        return TodayNumbers(
            signups_workers=sum(r.count for r in signup_rows if r.role == UserRole.WORKER),
            signups_companies=sum(r.count for r in signup_rows if r.role == UserRole.EMPLOYER),
            shifts_published=activity.published,
            shifts_covered=activity.covered,
            applications=await self._applications.count_created_between(
                start=day_start, end=day_end, exclude_worker_emails=excluded
            ),
            unconfirmed_accounts=await self._users.count_unconfirmed(exclude_emails=excluded),
        )

    async def get_funnel(self, days: int, *, now: datetime | None = None) -> FunnelMetrics:
        """Embudo de «Métricas»: de las cuentas dadas de alta en los últimos
        `days` días argentinos (hoy incluido), cuántas llegaron a cada paso.
        Cada paso cuenta sólo a quien pasó también todos los anteriores, así
        que nunca crece y los `%` sobre el paso anterior no pasan de 100.
        La verificación de identidad no es un paso (no es requisito para
        postularse ni publicar): se cuenta aparte, sobre quienes llegaron a
        «perfil completo/creado», con `%` sobre ese paso y sobre las altas.
        Sin cuentas de prueba, invitadas ni admins. Una consulta de la
        cohorte por rol y una por paso, no una por persona."""
        if self._claims is None:
            raise RuntimeError("El embudo necesita el repositorio de verificaciones")
        claims = self._claims
        bounds = period_bounds(days, now or now_art())
        excluded = GUEST_ACCOUNT_EMAILS | TEST_ACCOUNT_EMAILS

        async def run(
            role: UserRole,
            keys: tuple[str, ...],
            narrowers: list[Callable[[list[UUID]], Awaitable[set[UUID]]]],
            verification_keys: tuple[str, ...],
            claim_type: ClaimType,
        ) -> tuple[list[FunnelStep], list[FunnelStep]]:
            cohort = await self._users.list_signup_cohort(
                role=role, start=bounds.current_start, end=bounds.end, exclude_emails=excluded
            )
            confirmed = {m.user_id for m in cohort if m.email_confirmed}

            async def email_confirmed(ids: list[UUID]) -> set[UUID]:
                return confirmed.intersection(ids)

            alive = {m.user_id for m in cohort}
            counts = [len(alive)]
            at_profile: set[UUID] = set()
            for narrow in [email_confirmed, *narrowers]:
                alive = await narrow(list(alive)) if alive else set()
                counts.append(len(alive))
                if len(counts) - 1 == _PROFILE_STEP:
                    at_profile = alive
            steps = [
                FunnelStep(
                    key=key,
                    count=count,
                    pct_of_previous=_rate_pct(count, counts[i - 1]) if i else None,
                    pct_of_signups=_rate_pct(count, counts[0]),
                )
                for i, (key, count) in enumerate(zip(keys, counts, strict=True))
            ]
            # Rama de verificación: enviada, y de las enviadas, verificada.
            ids = list(at_profile)
            submitted = await claims.submitted_user_ids(ids, claim_type) if ids else set()
            verified = (
                (await claims.verified_user_ids(list(submitted), claim_type)) if submitted else set()
            )
            base = counts[_PROFILE_STEP]
            verification = [
                FunnelStep(
                    key=key,
                    count=len(found),
                    pct_of_previous=_rate_pct(len(found), base),
                    pct_of_signups=_rate_pct(len(found), counts[0]),
                )
                for key, found in zip(verification_keys, (submitted, verified), strict=True)
            ]
            return steps, verification

        async def first_shift_confirmed(ids: list[UUID]) -> set[UUID]:
            # Quien tiene hoy un turno confirmado, o lo tuvo y lo dejó (la
            # postulación quedó desasignada por cancelación o ausencia).
            held = await self._shifts.worker_user_ids_with_confirmed_shift(ids)
            left = await self._applications.user_ids_unassigned_after_confirming(ids)
            return held | left

        workers, workers_verification = await run(
            UserRole.WORKER,
            WORKER_FUNNEL_KEYS,
            [
                self._workers.user_ids_with_complete_profile,
                self._applications.applicant_user_ids,
                first_shift_confirmed,
            ],
            WORKER_VERIFICATION_KEYS,
            ClaimType.DOCUMENTO_VERIFICADO,
        )
        employers, employers_verification = await run(
            UserRole.EMPLOYER,
            EMPLOYER_FUNNEL_KEYS,
            [
                self._companies.user_ids_with_profile,
                self._shifts.company_user_ids_who_published,
                self._shifts.company_user_ids_with_covered_shift,
            ],
            EMPLOYER_VERIFICATION_KEYS,
            ClaimType.NEGOCIO_VERIFICADO,
        )
        return FunnelMetrics(
            days=days,
            start=bounds.current_start,
            end=bounds.end,
            workers=workers,
            employers=employers,
            workers_verification=workers_verification,
            employers_verification=employers_verification,
        )

    async def get_period_metrics(
        self, days: int, *, now: datetime | None = None
    ) -> PeriodMetrics:
        """"Métricas" de los últimos `days` días argentinos contra los
        `days` anteriores. Dos consultas fijas (turnos y postulaciones),
        cada una con los dos períodos adentro."""
        bounds = period_bounds(days, now or now_art())
        window = {
            "previous_start": bounds.previous_start,
            "current_start": bounds.current_start,
            "end": bounds.end,
        }
        current, previous = await self._shifts.count_window_stats(
            windows=[
                (bounds.current_start, bounds.end),
                (bounds.previous_start, bounds.current_start),
            ],
            exclude_company_emails=GUEST_ACCOUNT_EMAILS | TEST_ACCOUNT_EMAILS,
        )
        apps_current, apps_previous = await self._applications.count_created_by_period(**window)
        signup_rows = await self._users.count_signups_by_origin(
            start=bounds.current_start,
            end=bounds.end,
            exclude_emails=GUEST_ACCOUNT_EMAILS | TEST_ACCOUNT_EMAILS,
        )

        def _summary(
            start: datetime, end: datetime, s: ShiftPeriodStats, apps: int
        ) -> PeriodSummary:
            return PeriodSummary(
                start=start,
                end=end,
                shifts_published=s.published,
                shifts_covered=s.covered,
                covered_pct=_rate_pct(s.covered, s.published),
                covered_under_10_min_pct=_rate_pct(s.covered_under_10_min, s.covered),
                avg_minutes_to_cover=s.avg_minutes_to_cover,
                applications=apps,
                median_minutes_to_cover=s.median_minutes_to_cover,
                short_notice_covered=s.short_notice_covered,
                short_notice_under_10_min_pct=_rate_pct(
                    s.short_notice_under_10_min, s.short_notice_covered
                ),
                fulfilled=s.fulfilled,
                fulfilled_pct=_rate_pct(s.fulfilled, s.covered),
                active_companies=s.active_companies,
                companies_with_covered=s.companies_with_covered,
                **_pedidos_para_ya(s),
            )

        return PeriodMetrics(
            days=days,
            current=_summary(bounds.current_start, bounds.end, current, apps_current),
            previous=_summary(bounds.previous_start, bounds.current_start, previous, apps_previous),
            signups_by_origin=_signups_by_origin(signup_rows),
        )

    async def get_weekly_metrics(
        self, weeks: int, *, now: datetime | None = None
    ) -> WeeklyMetrics:
        """Serie semanal M7 (docs/planning/BETA_TABLERO.md): las últimas
        `weeks` semanas de lunes a domingo en hora argentina, la de hoy
        incluida, con las mismas definiciones que `get_period_metrics` y las
        altas de cada semana por origen y rol. Sin las cuentas de prueba ni
        las invitadas. Los turnos salen de una consulta para todas las
        semanas; las altas, de una por semana (pocas filas cada una)."""
        now = now or now_art()
        windows = week_bounds(weeks, now)
        excluded = GUEST_ACCOUNT_EMAILS | TEST_ACCOUNT_EMAILS
        stats = await self._shifts.count_window_stats(
            windows=windows, exclude_company_emails=excluded
        )
        result = []
        for (start, end), s in zip(windows, stats, strict=True):
            signup_rows = await self._users.count_signups_by_origin(
                start=start, end=end, exclude_emails=excluded
            )
            result.append(
                WeekSummary(
                    start=start,
                    end=end,
                    in_progress=start <= now < end,
                    shifts_published=s.published,
                    shifts_covered=s.covered,
                    covered_pct=_rate_pct(s.covered, s.published),
                    fulfilled=s.fulfilled,
                    fulfilled_pct=_rate_pct(s.fulfilled, s.covered),
                    median_minutes_to_cover=s.median_minutes_to_cover,
                    short_notice_covered=s.short_notice_covered,
                    short_notice_under_10_min_pct=_rate_pct(
                        s.short_notice_under_10_min, s.short_notice_covered
                    ),
                    active_companies=s.active_companies,
                    companies_with_covered=s.companies_with_covered,
                    signups_by_origin=_signups_by_origin(signup_rows),
                    **_pedidos_para_ya(s),
                )
            )
        return WeeklyMetrics(weeks=result)

    async def get_or_create_test_accounts(self) -> list[TestAccount]:
        """Devuelve las cuentas de prueba (trabajador y comercio) para que la
        administradora testee cada rol vía "Ver como", creándolas la primera
        vez que se piden (get-or-create, mismo patrón que
        `IdentityService.guest_login`)."""
        accounts = []
        for role, (email, name) in TEST_ACCOUNTS.items():
            user = await self._users.get_by_email(email)
            if user is None:
                try:
                    user = await self._users.add(
                        User(
                            email=email,
                            hashed_password=await _local_password(),
                            full_name=name,
                            role=role,
                            is_verified=True,
                            # Viven en el arenero de prueba (ADR-0049).
                            is_test_account=True,
                        )
                    )
                except EmailAlreadyExistsError:
                    # Dos pedidos de «Ver como» a la vez: el otro la creó.
                    user = await self._users.get_by_email(email)
                    if user is None:
                        raise
            accounts.append(
                TestAccount(id=user.id, email=user.email, full_name=user.full_name, role=user.role)
            )
        return accounts

    async def get_subscription_stats(self) -> SubscriptionStats:
        """Ingreso mensual recurrente (MRR) y distribución de comercios por
        plan (ADR-0005), para el panel de administración.

        Un comercio sin fila en `subscriptions` (nunca llamó `get_or_create`,
        ver `SubscriptionRepository`) está implícitamente en el plan por defecto — se
        suma ahí usando el total real de comercios como denominador, en vez
        de sólo contar filas existentes (subestimaría ese plan)."""
        # Un solo universo: toda la sección excluye las cuentas de prueba e
        # invitadas, igual que las métricas de turnos (M1).
        excluded = GUEST_ACCOUNT_EMAILS | TEST_ACCOUNT_EMAILS
        plan_status_counts = await self._subscriptions.count_by_plan_and_status(
            exclude_company_emails=excluded
        )
        total_companies = await self._companies.count_total(exclude_user_emails=excluded)

        companies_by_plan: dict[str, int] = {}
        subscribed_total = 0
        mrr = Decimal("0")
        for plan_code, status, count in plan_status_counts:
            companies_by_plan[plan_code] = companies_by_plan.get(plan_code, 0) + count
            subscribed_total += count
            if status == SubscriptionStatus.ACTIVA.value:
                mrr += get_plan(plan_code).price_ars * count

        # Medición de la beta (M6): sin cuentas de prueba ni invitadas.
        rows = await self._subscriptions.list_for_metrics(exclude_company_emails=excluded)
        now = datetime.now(timezone.utc)
        chosen_by_plan: dict[str, int] = {}
        committed = 0
        committed_mrr = Decimal("0")
        paid_mrr = Decimal("0")
        for sub in rows:
            if sub.chosen_plan_code is not None:
                chosen_by_plan[sub.chosen_plan_code] = (
                    chosen_by_plan.get(sub.chosen_plan_code, 0) + 1
                )
            if sub.payment_commitment_price_ars is not None:
                committed += 1
                committed_mrr += sub.payment_commitment_price_ars
            if (
                sub.status == SubscriptionStatus.ACTIVA
                and sub.paid_until is not None
                and _naive(sub.paid_until) > _naive(now)
            ):
                paid_mrr += get_plan(sub.plan_code).price_ars
        if self._billing.enabled:
            # Con el cobro prendido sólo cuenta quien tiene un mes pago
            # vigente: una suscripción `activa` sin pago no es ingreso.
            mrr = paid_mrr

        companies_by_plan[DEFAULT_PLAN_CODE] = companies_by_plan.get(
            DEFAULT_PLAN_CODE, 0
        ) + max(total_companies - subscribed_total, 0)

        limits = {plan.code: plan.max_turnos_mes for plan in list_plans() if plan.max_turnos_mes is not None}
        companies_at_plan_limit = await self._subscriptions.count_at_plan_limit(
            limits, now=datetime.now(timezone.utc), exclude_company_emails=excluded
        )

        return SubscriptionStats(
            mrr_ars=mrr,
            total_companies=total_companies,
            companies_by_plan=companies_by_plan,
            companies_at_plan_limit=companies_at_plan_limit,
            companies_with_chosen_plan=chosen_by_plan,
            committed_companies=committed,
            committed_mrr_ars=committed_mrr,
            billing_enabled=self._billing.enabled,
        )

    async def rename_user(
        self, actor: User, user_id: UUID, full_name: str, reason: str
    ) -> User:
        """Corrige el nombre de una persona. Es la única vía cuando su
        identidad ya está verificada: ella no puede cambiarlo sola
        (`identity/api/routes.py::update_me`), porque el sello quedaría sobre
        un nombre que nadie comparó con un documento. Queda registrado quién
        lo hizo y por qué; el nombre no va al registro (dato personal)."""
        user = await self._get_existing(user_id)
        user.full_name = full_name.strip()
        updated = await self._users.update(user)
        if self._verified_name_setter is not None:
            await self._verified_name_setter(user_id, updated.full_name)
        logger.info(
            "admin.rename_user",
            # El motivo es texto libre (puede traer un dato personal): queda en
            # el registro de acciones de admin, no en los logs.
            extra={"admin_id": str(actor.id), "user_id": str(user_id)},
        )
        return updated

    async def suspend_user(self, actor: User, user_id: UUID) -> User:
        """Suspende a un usuario. No permite que un admin se suspenda a sí mismo.

        Revoca TODAS sus sesiones de refresh activas en la misma operación
        (auditoría de seguridad, `domains/security/trees/authn-strategy.md`
        leaf L5: suspensión = revocar en todos lados, sin excepción). Sin
        esto, `is_active=False` bloquea el próximo request/refresh (ambos lo
        chequean en vivo contra la DB), pero las filas de sesión seguían sin
        marcarse revocadas — si el usuario se reactivaba después, sus
        sesiones viejas (posiblemente el dispositivo que motivó la
        suspensión) volvían a funcionar solas, sin pedir un login nuevo.

        Antes de marcarla, los efectos sobre sus turnos (ADR-0024): se cancelan
        los tomados de un comercio y se reabren los de un trabajador, con sus
        avisos. Van primero a propósito: los repositorios guardan cada cambio
        por separado (no hay una transacción que los abarque), así que si un
        efecto falla la cuenta queda sin suspender, la admin ve el error y al
        repetir siguen los turnos que faltaban. Después de marcarla corre una
        segunda pasada: mientras corría la primera la cuenta seguía activa y
        alguien pudo asignar un turno. Nunca queda una cuenta suspendida con
        turnos colgados."""
        if actor.id == user_id:
            raise CannotModifySelfError()
        user = await self._get_existing(user_id)
        if self._suspension_effects is not None:
            await self._suspension_effects.apply_account_suspension(user.id)
        user.suspend()
        updated = await self._users.update(user)
        await self._sessions.revoke_all_for_user(user_id)
        if self._connection_closer is not None:
            # El socket de avisos abierto no depende de la sesión de refresh:
            # sin cortarlo seguiría recibiendo avisos. Best-effort.
            try:
                await self._connection_closer.close_for_user(user_id)
            except Exception:
                logger.exception(
                    "Cortar conexiones en vivo al suspender: fallo inesperado "
                    "(user_id=%s)",
                    user_id,
                )
        if self._suspension_effects is not None:
            # Segunda pasada, ya con la cuenta suspendida: levanta lo que se
            # haya tomado en el intervalo (un comercio que asignó, o alguien
            # que asignó a este trabajador, mientras corría la primera). Es
            # idempotente; si falla, la cuenta ya quedó suspendida y lo que
            # quede lo resuelve el flujo normal del turno, así que no se
            # propaga.
            try:
                await self._suspension_effects.apply_account_suspension(user.id)
            except Exception:
                logger.exception(
                    "Segunda pasada de efectos de suspensión: fallo inesperado "
                    "(user_id=%s)",
                    user_id,
                )
        if self._device_remover is not None:
            # Sus dispositivos dejan de estar registrados para los avisos: sin
            # sesión no reciben nada, y una cuenta suspendida no tiene sesión.
            # Va después de marcarla (ya no puede volver a registrar ninguno) y
            # después de la segunda pasada: comparten la sesión de la base, y
            # si este borrado fallara dejaría la sesión sin poder seguir.
            # Best-effort, como el corte de sockets: si falla, la suspensión
            # queda hecha (a una cuenta suspendida igual no se le manda push).
            try:
                await self._device_remover.remove_for_user(user_id)
            except Exception:
                logger.exception(
                    "Borrar los dispositivos al suspender: fallo inesperado "
                    "(user_id=%s)",
                    user_id,
                )
        return updated

    async def suspension_preview(self, user_id: UUID) -> SuspensionImpact:
        """Cuántos turnos tocaría suspender esta cuenta (ADR-0024, punto 4):
        lo ve la admin en el diálogo, antes de confirmar. No cambia nada."""
        user = await self._get(user_id)
        if self._suspension_effects is None:
            return SuspensionImpact()
        return await self._suspension_effects.preview_account_suspension(user.id)

    async def close_shift_for_suspended_account(
        self, actor: User, shift_id: UUID, *, check_out: bool, finish: bool
    ) -> AdminShiftClosure:
        """«Cerrar turno» (decisión 21, ADR-0024): marca la salida y/o cierra
        un turno empezado en nombre de la parte suspendida, con registro en
        el turno. `check_out`/`finish` son lo que la admin vio y confirmó: si
        ahora se haría otra cosa, no se hace nada. La regla y los avisos son
        del módulo de turnos; deja pasar `ShiftNotFoundError` (404) y
        `AdminCloseNotAllowedError` (409)."""
        if self._shift_closer is None:
            raise RuntimeError("«Cerrar turno» necesita el puerto de turnos")
        result = await self._shift_closer.close_for_suspended_account(
            actor.id, shift_id, expected=(check_out, finish)
        )
        return AdminShiftClosure(
            shift_id=result.shift.id,
            status=result.shift.status.value,
            check_out=result.plan.check_out,
            finish=result.plan.finish,
            notifies=result.plan.notifies,
            checked_out_at=result.shift.check_out_at,
        )

    async def activate_user(self, user_id: UUID) -> User:
        """Reactiva a un usuario suspendido. No toca turnos (ADR-0024, punto
        9): lo que estaba oculto vuelve a verse solo si sigue vigente, y lo
        cancelado o reabierto no se deshace."""
        user = await self._get_existing(user_id)
        user.activate()
        return await self._users.update(user)

    async def verify_user(self, user_id: UUID) -> User:
        """Marca a un usuario como verificado."""
        user = await self._get_existing(user_id)
        user.verify()
        return await self._users.update(user)

    async def set_test_account(self, user_id: UUID, value: bool) -> tuple[User, bool]:
        """Marca o desmarca una cuenta como de prueba (ADR-0049). Sólo
        trabajadores y comercios: la admin no vive en ningún arenero. Si
        cambia, recalcula los promedios de reseñas que dependían de ella.

        Al desmarcarla, una identidad dada por verificada sin documentos
        («cuenta de prueba») se revoca en la misma llamada, antes de guardar la
        marca (si eso falla, queda de prueba y sin esa identidad: seguro): una
        cuenta real nunca queda verificada sin DNI. Devuelve la cuenta y si se revocó esa
        identidad (la ruta lo deja en la auditoría)."""
        user = await self._get_existing(user_id)
        if user.role not in (UserRole.WORKER, UserRole.EMPLOYER):
            raise TestAccountRoleError()
        if user.is_test_account == value:
            return user, False
        revoked = False
        if not value and self._claims is not None:
            claim = await self._claims.get_for_user(user_id, ClaimType.DOCUMENTO_VERIFICADO)
            if claim is not None and claim.revoke_test_account_approval():
                await self._claims.update(claim)
                revoked = True
        user.set_test_account(value)
        updated = await self._users.update(user)
        if self._reputation_refresher is not None:
            await self._reputation_refresher(user_id)
        return updated, revoked

    async def verify_test_identity(self, admin: User, user_id: UUID) -> None:
        """«Identidad verificada (cuenta de prueba)»: la admin deja verificada,
        sin documentos, la identidad de un trabajador DE PRUEBA, para probar
        «Elegir» y «Voy» de punta a punta (ADR-0049). Nunca en una cuenta
        real. Queda con el método `cuenta_de_prueba`, quién y cuándo."""
        user = await self._get_existing(user_id)
        if not user.is_test_account:
            raise NotATestAccountError()
        if user.role != UserRole.WORKER or self._claims is None:
            raise TestAccountRoleError()
        claim = await self._claims.get_for_user(user_id, ClaimType.DOCUMENTO_VERIFICADO)
        if claim is not None and claim.is_verified:
            raise AlreadyVerifiedIdentityError()
        now = datetime.now(timezone.utc)
        if claim is None:
            claim = Claim(user_id=user_id, claim_type=ClaimType.DOCUMENTO_VERIFICADO)
            claim.approve_for_test_account(admin.id, now, verified_name=user.full_name)
            await self._claims.add(claim)
        else:
            claim.approve_for_test_account(admin.id, now, verified_name=user.full_name)
            await self._claims.update(claim)

    async def promote_to_admin(self, user_id: UUID) -> User:
        """Promueve a un usuario al rol de administrador.

        A tres cuentas no: una **suspendida** (al reactivarla entraría como
        administradora sin que nadie lo decida ese día), una **compartida**
        (la invitada o la de «Ver como»: no es de nadie, y a la invitada entra
        cualquiera con el PIN) y una **de prueba** (la administradora no vive
        en ningún arenero, ADR-0049: `set_test_account` tampoco deja marcar a
        una admin). La regla va acá y no en la entidad: el arranque asciende
        por `ADMIN_EMAILS` con sus propias condiciones."""
        user = await self._get_existing(user_id)
        if user.role == UserRole.ADMIN:
            return user
        if not user.is_active:
            raise CannotPromoteError(
                "Esa cuenta está suspendida. Reactivala antes de hacerla administradora."
            )
        if user.email.strip().lower() in GUEST_ACCOUNT_EMAILS | TEST_ACCOUNT_EMAILS:
            raise CannotPromoteError(
                "Esa cuenta es compartida (la de invitados o la de «Ver como»): "
                "no puede ser administradora."
            )
        if user.is_test_account:
            raise CannotPromoteError(
                "Esa cuenta es de prueba. Desmarcala antes de hacerla administradora."
            )
        user.promote_to_admin()
        return await self._users.update(user)

    async def demote_from_admin(self, actor: User, user_id: UUID, role: UserRole) -> User:
        """Quita el rol de administrador y deja la cuenta como `role`.

        No se puede quitarse el rol a una misma, ni a una cuenta de
        `ADMIN_EMAILS` (el arranque la volvería a promover), ni dejar el
        sistema sin otra administradora activa. Revoca sus sesiones: la que
        tenía abierta ya no sirve y vuelve a entrar con su rol nuevo."""
        if actor.id == user_id:
            raise CannotModifySelfError()
        user = await self._get(user_id)
        if user.role != UserRole.ADMIN:
            raise TargetNotAdminError()
        if user.email.strip().lower() in settings.admin_emails_list:
            raise ConfiguredAdminError()
        # La comprobación de que queda otra admin activa y el cambio de rol
        # van juntos en el repositorio (con las filas bloqueadas): dos admins
        # que se degradan entre sí a la vez no dejan el sistema sin ninguna.
        result = await self._users.demote_admin(user_id, role)
        if result == AdminDemotion.NOT_ADMIN:
            raise TargetNotAdminError()
        if result == AdminDemotion.LAST_ADMIN:
            raise LastAdminError()
        updated = await self._get(user_id)
        await self._sessions.revoke_all_for_user(user_id)
        return updated

    async def impersonate(self, user_id: UUID, admin: User) -> tuple[User, str]:
        """"Ver como": emite un access token del usuario destino para que la
        administradora pueda probar la app tal cual la ve un comercio o un
        trabajador real, sin conocer su contraseña.

        A propósito **no** emite refresh token ni crea `RefreshSession`: la
        sesión de impersonación es de vida corta (el TTL normal del access
        token, hoy 15 min) y no dejar rastro persistente de sesión "real" del
        usuario impersonado. No se puede impersonar a otro admin (evita
        escalada/confusión de sesiones). El llamador (capa API) registra el
        evento en el log de auditoría — este método no lo hace porque no
        conoce quién es la administradora que lo pidió."""
        user = await self._get_existing(user_id)
        if user.role == UserRole.ADMIN:
            raise CannotImpersonateAdminError()
        # La marca hace que la sesión sea de sólo lectura (PRI-09) y deja en
        # cada pedido rechazado quién era la admin. Las cuentas de prueba del
        # panel van sin la marca: existen para probar los flujos completos
        # (publicar, postularse, cancelar) y no son de ninguna persona
        # (decisión de Julieta, 2026-11-27).
        # Con la generación de sesiones de la cuenta mirada (ADR-0041): si se
        # cierran todas sus sesiones, este token deja de servir con ellas. Y
        # con la de la admin que mira: si se cierran las suyas, el token deja
        # de servir en el próximo pedido (un socket ya abierto con él sigue
        # hasta vencer, ver ADR-0041). Las cuentas de prueba no la llevan.
        claims: dict[str, object] = {
            "role": user.role.value,
            SESSION_GENERATION_CLAIM: user.session_generation,
        }
        if not self.is_test_account(user):
            claims[IMPERSONATED_BY_CLAIM] = str(admin.id)
            claims[IMPERSONATOR_GENERATION_CLAIM] = admin.session_generation
        return user, create_access_token(str(user.id), extra_claims=claims)

    @staticmethod
    def is_test_account(user: User) -> bool:
        return user.email in TEST_ACCOUNT_EMAILS

    async def _get(self, user_id: UUID) -> User:
        user = await self._users.get_by_id(user_id)
        if user is None:
            raise TargetUserNotFoundError()
        return user

    async def _get_existing(self, user_id: UUID) -> User:
        """Como `_get`, para las acciones que CAMBIAN la cuenta o entran a
        ella: una cuenta que su dueña eliminó ya no es de nadie. No se
        reactiva, no se le cambia el nombre ni se la mira con «Ver como»
        (reactivarla dejaría una cuenta viva sin dueña ni forma de entrar)."""
        user = await self._get(user_id)
        if user.is_deleted:
            raise TargetUserNotFoundError()
        return user
