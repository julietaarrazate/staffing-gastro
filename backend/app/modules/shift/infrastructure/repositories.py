"""Adaptador SQLAlchemy del ShiftRepository."""

import math
from collections.abc import Callable, Mapping, Sequence
from datetime import datetime, timedelta, timezone
from decimal import Decimal
from statistics import median
from uuid import UUID

from sqlalchemy import and_, case, extract, func, not_, or_, select, true, update
from sqlalchemy.exc import IntegrityError
from sqlalchemy.ext.asyncio import AsyncSession
from sqlalchemy.orm.exc import StaleDataError

from app.core.chunks import chunks
from app.modules.company.infrastructure.models import CompanyProfileModel
from app.modules.identity.domain.value_objects import UserStatus
from app.modules.identity.infrastructure.cuentas_de_prueba import (
    del_arenero,
    fuera_de_los_numeros,
)
from app.modules.identity.infrastructure.models import UserModel
from app.modules.shift.domain.entities import REOFFER_MIN_REMAINING, Shift
from app.modules.shift.domain.exceptions import ShiftConcurrentModificationError
from app.modules.shift.domain.invitacion import (
    EstadoInvitacion,
    InvitacionATurno,
    InvitacionDuplicadaError,
)
from app.modules.shift.domain.pay_benchmark import hourly_rate
from app.modules.shift.domain.repositories import (
    InvitacionRepository,
    ShiftDayActivity,
    ShiftPeriodStats,
    ShiftPublicationStats,
    ShiftRepository,
    ShiftLiveCounts,
    ShiftReturnStats,
    ShiftTodayCounts,
    TurnosTerminados,
    WorkerEarningsTotals,
)
from app.modules.shift.domain.problema import (
    MotivoDeProblema,
    QuienAviso,
    ResultadoDeProblema,
)
from app.modules.shift.domain.salida import SalidaMarcadaPor
from app.modules.shift.domain.schedule import TOLERANCIA_INICIO, mismo_instante
from app.modules.shift.domain.urgente import VENTANA_URGENTE
from app.modules.shift.domain.value_objects import (
    COMMITTED_STATUSES,
    COMPLETED_STATUSES,
    HISTORY_STATUSES,
    OPEN_STATUSES,
    TERMINAL_STATUSES,
    UNCOVERED_ELIGIBLE_STATUSES,
    ShiftStatus,
)
from app.modules.shift.infrastructure.models import ShiftInvitationModel, ShiftModel
from app.modules.worker.domain.value_objects import WorkerSkill
from app.modules.worker.infrastructure.models import WorkerProfileModel

# Campos editables que se copian de la entidad al modelo.
_EDITABLE_FIELDS = (
    "position",
    "quantity",
    "start_at",
    "end_at",
    "pay_amount",
    "currency",
    "tips",
    "meal",
    "dress_code",
    "urgent",
    "address",
    "city",
    "latitude",
    "longitude",
    "location_id",
    "title",
    "description",
    # Sólo los completa la publicación masiva de un evento (`create_event`):
    # en un alta/edición individual quedan en `None`, sin efecto.
    "event_id",
    "event_name",
)


def _minutes_between(dialect: str, start, end):
    """Minutos entre dos columnas de fecha, en SQL. Cada motor lo escribe
    distinto: Postgres (producción) resta y extrae los segundos; SQLite
    (tests) no tiene intervalos y usa `julianday` (días con decimales)."""
    if dialect == "postgresql":
        return extract("epoch", end - start) / 60.0
    return (func.julianday(end) - func.julianday(start)) * 1440.0


def _salida_marcada_por(guardado: str | None) -> SalidaMarcadaPor | None:
    """Quién marcó la salida. `None` también si lo guardó una versión más
    nueva que ésta (después de volver atrás): el turno se tiene que poder leer
    igual."""
    try:
        return SalidaMarcadaPor(guardado) if guardado else None
    except ValueError:
        return None


def _valor_conocido(tipo, guardado: str | None):
    """Un valor de una lista cerrada (`tipo`, un `Enum`). `None` también si lo
    guardó una versión más nueva que ésta: mismo criterio que
    `_salida_marcada_por`."""
    try:
        return tipo(guardado) if guardado else None
    except ValueError:
        return None


def _sin_problema_abierto():
    """El turno no está en pausa por un aviso de problema (ADR-0057)."""
    return or_(
        ShiftModel.problem_reported_at.is_(None),
        ShiftModel.problem_resolved_at.is_not(None),
    )


def _to_entity(model: ShiftModel) -> Shift:
    return Shift(
        id=model.id,
        company_id=model.company_id,
        position=WorkerSkill(model.position),
        quantity=model.quantity,
        start_at=model.start_at,
        end_at=model.end_at,
        pay_amount=model.pay_amount,
        currency=model.currency,
        tips=model.tips,
        meal=model.meal,
        dress_code=model.dress_code,
        urgent=model.urgent,
        address=model.address,
        city=model.city,
        latitude=model.latitude,
        longitude=model.longitude,
        location_id=model.location_id,
        title=model.title,
        description=model.description,
        status=ShiftStatus(model.status),
        worker_profile_id=model.worker_profile_id,
        en_route_latitude=model.en_route_latitude,
        en_route_longitude=model.en_route_longitude,
        en_route_at=model.en_route_at,
        en_route_announced_at=model.en_route_announced_at,
        check_in_latitude=model.check_in_latitude,
        check_in_longitude=model.check_in_longitude,
        check_in_at=model.check_in_at,
        check_out_latitude=model.check_out_latitude,
        check_out_longitude=model.check_out_longitude,
        check_out_at=model.check_out_at,
        check_out_by=_salida_marcada_por(model.check_out_by),
        check_out_reminder_sent_at=model.check_out_reminder_sent_at,
        paid_at=model.paid_at,
        worker_confirmed_paid_at=model.worker_confirmed_paid_at,
        worker_reported_unpaid_at=model.worker_reported_unpaid_at,
        unpaid_report_ticket_id=model.unpaid_report_ticket_id,
        problem_reported_at=model.problem_reported_at,
        problem_reported_by=_valor_conocido(QuienAviso, model.problem_reported_by),
        problem_reason=_valor_conocido(MotivoDeProblema, model.problem_reason),
        problem_ticket_id=model.problem_ticket_id,
        problem_resolved_at=model.problem_resolved_at,
        problem_resolution=_valor_conocido(ResultadoDeProblema, model.problem_resolution),
        problem_resolved_by_user_id=model.problem_resolved_by_user_id,
        no_show_at=model.no_show_at,
        last_no_show_worker_profile_id=model.last_no_show_worker_profile_id,
        closed_by_admin_at=model.closed_by_admin_at,
        closed_by_admin_user_id=model.closed_by_admin_user_id,
        checkin_reminder_sent_at=model.checkin_reminder_sent_at,
        checkin_reminder_step=model.checkin_reminder_step or 0,
        arrival_marked_by_company_at=model.arrival_marked_by_company_at,
        arrival_on_time=model.arrival_on_time,
        arrival_on_time_at_close=model.arrival_on_time_at_close,
        arrival_reported_at=model.arrival_reported_at,
        arrival_report_reminder_sent_at=model.arrival_report_reminder_sent_at,
        arrival_review_at=model.arrival_review_at,
        arrival_declined_at=model.arrival_declined_at,
        plan_usage_counted_at=model.plan_usage_counted_at,
        departure_reminder_sent_at=model.departure_reminder_sent_at,
        finish_reminder_sent_at=model.finish_reminder_sent_at,
        reconfirm_24h_sent_at=model.reconfirm_24h_sent_at,
        reconfirm_3h_sent_at=model.reconfirm_3h_sent_at,
        reconfirmed_at=model.reconfirmed_at,
        no_reconfirm_alert_sent_at=model.no_reconfirm_alert_sent_at,
        auto_finished_at=model.auto_finished_at,
        event_id=model.event_id,
        event_name=model.event_name,
        published_at=model.published_at,
        first_assigned_at=model.first_assigned_at,
        assigned_at=model.assigned_at,
        confirm_by=model.confirm_by,
        confirm_reminder_sent_at=model.confirm_reminder_sent_at,
        first_confirmed_at=model.first_confirmed_at,
        escalated_at=model.escalated_at,
        searching_since=model.searching_since,
        audience_changed_at=model.audience_changed_at,
        urgent_at=model.urgent_at,
        notified_count=model.notified_count,
        notified_live_count=model.notified_live_count,
        notified_dormant_count=model.notified_dormant_count,
        reoffered_at=model.reoffered_at,
        confirmed_at=model.confirmed_at,
        prorated_pay_amount=model.prorated_pay_amount,
        not_covered_while_suspended=model.not_covered_while_suspended,
        created_at=model.created_at,
        updated_at=model.updated_at,
        version=model.version,
    )


def _apply_fields(model: ShiftModel, shift: Shift) -> None:
    same_worker = model.worker_profile_id == shift.worker_profile_id
    for name in _EDITABLE_FIELDS:
        value = getattr(shift, name)
        if name == "position":
            value = value.value
        setattr(model, name, value)
    model.status = shift.status.value
    model.worker_profile_id = shift.worker_profile_id
    model.en_route_latitude = shift.en_route_latitude
    model.en_route_longitude = shift.en_route_longitude
    model.en_route_at = shift.en_route_at
    model.en_route_announced_at = shift.en_route_announced_at
    model.check_in_latitude = shift.check_in_latitude
    model.check_in_longitude = shift.check_in_longitude
    model.check_in_at = shift.check_in_at
    model.check_out_latitude = shift.check_out_latitude
    model.check_out_longitude = shift.check_out_longitude
    model.check_out_at = shift.check_out_at
    model.check_out_by = shift.check_out_by.value if shift.check_out_by else None
    model.paid_at = shift.paid_at
    model.worker_confirmed_paid_at = shift.worker_confirmed_paid_at
    model.worker_reported_unpaid_at = shift.worker_reported_unpaid_at
    model.unpaid_report_ticket_id = shift.unpaid_report_ticket_id
    model.problem_reported_at = shift.problem_reported_at
    model.problem_reported_by = (
        shift.problem_reported_by.value if shift.problem_reported_by else None
    )
    model.problem_reason = shift.problem_reason.value if shift.problem_reason else None
    model.problem_ticket_id = shift.problem_ticket_id
    model.problem_resolved_at = shift.problem_resolved_at
    model.problem_resolution = (
        shift.problem_resolution.value if shift.problem_resolution else None
    )
    model.problem_resolved_by_user_id = shift.problem_resolved_by_user_id
    model.no_show_at = shift.no_show_at
    model.last_no_show_worker_profile_id = shift.last_no_show_worker_profile_id
    model.closed_by_admin_at = shift.closed_by_admin_at
    model.closed_by_admin_user_id = shift.closed_by_admin_user_id
    model.checkin_reminder_sent_at = shift.checkin_reminder_sent_at
    model.checkin_reminder_step = shift.checkin_reminder_step
    model.arrival_marked_by_company_at = shift.arrival_marked_by_company_at
    model.arrival_on_time = shift.arrival_on_time
    model.arrival_on_time_at_close = shift.arrival_on_time_at_close
    model.arrival_reported_at = shift.arrival_reported_at
    model.arrival_report_reminder_sent_at = shift.arrival_report_reminder_sent_at
    model.arrival_review_at = shift.arrival_review_at
    model.arrival_declined_at = shift.arrival_declined_at
    # `plan_usage_counted_at` es marca de sistema (`mark_plan_usage_counted`):
    # la entidad no la escribe, así que no se pisa acá.
    # La marca del recordatorio de salida la escribe el scheduler sin subir la
    # versión (`mark_departure_reminder_sent`, U103), así que una entidad leída
    # antes llega con None: no la pisamos mientras siga asignada la misma
    # persona. Si cambió o se desasignó, el reseteo del dominio sí va. Tras
    # un check-in o una cancelación (misma persona) la marca queda: el turno
    # ya no es CONFIRMADO y el scheduler no lo vuelve a mirar.
    if not (
        shift.departure_reminder_sent_at is None
        and model.departure_reminder_sent_at is not None
        and same_worker
    ):
        model.departure_reminder_sent_at = shift.departure_reminder_sent_at
    # El recordatorio de cierre también es marca de sistema sin versión
    # (`mark_finish_reminder_sent`) y el dominio nunca la borra: una entidad
    # leída antes de marcarla llega con None y no la pisa.
    if shift.finish_reminder_sent_at is not None:
        model.finish_reminder_sent_at = shift.finish_reminder_sent_at
    # La reconfirmación (ADR-0031) y los recordatorios de confirmar y de marcar
    # la salida (ADR-0053) son marcas de sistema de quien tiene el
    # turno: la entidad nunca las escribe. Mientras siga la misma persona se
    # conserva lo que hay en la base; si cambió o se desasignó, se borran.
    if not same_worker:
        for campo in (*RECONFIRMATION_FIELDS, *REMINDER_FIELDS):
            setattr(model, campo, None)
    model.auto_finished_at = shift.auto_finished_at
    model.published_at = shift.published_at
    model.first_assigned_at = shift.first_assigned_at
    model.assigned_at = shift.assigned_at
    model.confirm_by = shift.confirm_by
    model.first_confirmed_at = shift.first_confirmed_at
    # `escalated_at` y `notified_count` son marcas de sistema
    # (`mark_wide_notice`, `record_notified`): la entidad no las escribe, así
    # que no se pisan acá. Lo único: con otra búsqueda, a cuántas personas se
    # les avisó se cuenta de nuevo, la haya empezado quien la haya empezado.
    if not mismo_instante(model.searching_since, shift.searching_since):
        model.notified_count = None
        model.notified_live_count = None
        model.notified_dormant_count = None
    model.searching_since = shift.searching_since
    model.audience_changed_at = shift.audience_changed_at
    model.urgent_at = shift.urgent_at
    model.reoffered_at = shift.reoffered_at
    model.confirmed_at = shift.confirmed_at
    model.prorated_pay_amount = shift.prorated_pay_amount
    model.not_covered_while_suspended = shift.not_covered_while_suspended


def _from_active_company():
    """Condición «el comercio del turno tiene la cuenta activa» (ADR-0024):
    los turnos abiertos de un comercio suspendido no se ofrecen ni se escalan.

    Lectura que cruza con perfiles de comercio y usuarios, el mismo patrón que
    los candidatos de `matching` (sólo cuentas activas). Va como subconsulta
    en la misma sentencia: no suma un viaje a la base y la página paginada
    sale entera. Los comercios suspendidos son pocos."""
    inactive = (
        select(CompanyProfileModel.id)
        .join(UserModel, UserModel.id == CompanyProfileModel.user_id)
        .where(UserModel.status != UserStatus.ACTIVE.value)
    )
    return ShiftModel.company_id.not_in(inactive)


def _worker_shifts_order():
    """Orden de «Asignados» (U066): arriba lo que la persona tiene que hacer
    (los estados no terminales, por hora de inicio ascendente: el próximo
    primero) y abajo lo terminado (pagado, cancelado, no cubierto…, el más
    reciente primero). Va en la consulta, no en Python, para que el límite de
    la página no corte lo próximo. `CASE` anda igual en Postgres y SQLite."""
    terminal = [s.value for s in TERMINAL_STATUSES]
    is_terminal = ShiftModel.status.in_(terminal)
    return (
        case((is_terminal, 1), else_=0),
        # Activos: inicio ascendente. En los terminados queda NULL (empatan)
        # y desempata la tercera clave.
        case((is_terminal, None), else_=ShiftModel.start_at).asc(),
        ShiftModel.start_at.desc(),
        ShiftModel.id,
    )


def _not_from_companies_of(emails: frozenset[str] = frozenset()):
    """Condición «el comercio del turno cuenta en los números del panel»: no
    es una cuenta de prueba (ADR-0049) ni una de estas (las invitadas y las de
    «Ver como», por su email). Mismo patrón de subconsulta que
    `_from_active_company`. El repo no conoce las constantes de
    identity/admin: la lista se la pasa quien llama. Sólo la usan las
    métricas: las de prueba se sacan siempre."""
    excluded = (
        select(CompanyProfileModel.id)
        .join(UserModel, UserModel.id == CompanyProfileModel.user_id)
        .where(fuera_de_los_numeros(emails))
    )
    return ShiftModel.company_id.not_in(excluded)


def _not_worked_by_test_account():
    """Condición «el trabajador del turno no es una cuenta de prueba»
    (ADR-0049). Un turno sin trabajador la cumple."""
    of_test = (
        select(WorkerProfileModel.id)
        .join(UserModel, UserModel.id == WorkerProfileModel.user_id)
        .where(fuera_de_los_numeros())
    )
    return or_(
        ShiftModel.worker_profile_id.is_(None),
        ShiftModel.worker_profile_id.not_in(of_test),
    )


def _from_sandbox(arenero: bool | None):
    """Condición «el comercio del turno está en este arenero» (ADR-0049): un
    trabajador de prueba sólo ve turnos de comercios de prueba, y uno real
    sólo de reales. `None` (la admin): todos."""
    condicion = del_arenero(arenero)
    if condicion is None:
        return true()
    of_sandbox = (
        select(CompanyProfileModel.id)
        .join(UserModel, UserModel.id == CompanyProfileModel.user_id)
        .where(condicion)
    )
    return ShiftModel.company_id.in_(of_sandbox)


def _counts_for_coverage():
    """Condición «el turno entra en las métricas de cobertura»: quedan fuera,
    del numerador y del denominador, los que vencieron con la cuenta del
    comercio suspendida (ADR-0024, actualización 2026-11-18). Estaban ocultos:
    nadie pudo postularse, así que no dicen nada de la promesa de cubrir en
    10 minutos. Se mira la marca del turno y no el estado de la cuenta, para
    que una cuenta reactivada después no los devuelva a la cuenta."""
    return ShiftModel.not_covered_while_suspended.is_(False)


def _en_utc(value: datetime) -> datetime:
    """El mismo instante, en UTC y con zona, para comparar con una columna:
    SQLite guarda la hora de pared que recibe y Postgres necesita la zona."""
    return value.replace(tzinfo=timezone.utc) if value.tzinfo is None else value.astimezone(timezone.utc)


def _utc_naive(value: datetime) -> datetime:
    """SQLite (tests) devuelve fechas sin zona y Postgres con zona: se
    comparan siempre en UTC sin zona."""
    if value.tzinfo is not None:
        value = value.astimezone(timezone.utc).replace(tzinfo=None)
    return value


# Aviso corto: el turno empieza dentro de las 24 h de haberse publicado.
SHORT_NOTICE_MINUTES = 24 * 60
# «Pedido para ya»: publicado a 6 horas o menos de su inicio, o sea, urgente
# desde que nació (la misma ventana del carril urgente). No entra el que se
# publicó con días y quedó urgente después por no cubrirse: su reloj «desde
# que se publicó» mediría otra cosa.
URGENT_NOTICE_MINUTES = VENTANA_URGENTE.total_seconds() / 60


# Marcas de la reconfirmación (ADR-0031, P3): las únicas columnas que
# `mark_reconfirmation` acepta escribir.
RECONFIRMATION_FIELDS = (
    "reconfirm_24h_sent_at",
    "reconfirm_3h_sent_at",
    "reconfirmed_at",
    "no_reconfirm_alert_sent_at",
)

# Los otros dos avisos de quien tiene el turno (ADR-0053). Cada uno, con los
# estados en los que todavía tiene sentido mandarlo.
REMINDER_FIELDS = {
    "confirm_reminder_sent_at": (ShiftStatus.ASIGNADO,),
    "check_out_reminder_sent_at": (ShiftStatus.CHECK_IN, ShiftStatus.TRABAJANDO),
}


class SqlAlchemyShiftRepository(ShiftRepository):
    def __init__(self, session: AsyncSession) -> None:
        self._session = session

    async def add(self, shift: Shift) -> Shift:
        model = ShiftModel(id=shift.id, company_id=shift.company_id)
        _apply_fields(model, shift)
        self._session.add(model)
        await self._session.commit()
        await self._session.refresh(model)
        return _to_entity(model)

    async def add_many(
        self, shifts: list[Shift], *, al_guardar: Callable[[], None] | None = None
    ) -> list[Shift]:
        if not shifts:
            return []
        # Cada uno con su hora de alta, un instante después del anterior: los
        # listados ordenan por esa hora, y con una sola para todos el orden de
        # los puestos de un evento quedaba librado a la base.
        ahora = datetime.now(timezone.utc)
        for i, shift in enumerate(shifts):
            model = ShiftModel(id=shift.id, company_id=shift.company_id)
            _apply_fields(model, shift)
            model.created_at = ahora + timedelta(microseconds=i)
            self._session.add(model)
        try:
            await self._session.commit()
        except BaseException:
            await self._session.rollback()
            raise
        # Ya quedaron guardados: se avisa acá, antes de releerlos. Si la
        # relectura falla, quien llama igual sabe que no debe repetirlos.
        if al_guardar is not None:
            al_guardar()
        # Se releen de la base, como hace `add` con `refresh`: lo que devuelve
        # trae las fechas y los valores por defecto tal como quedaron guardados
        # (sin esto las fechas volvían como llegaron, unas con zona y otras no).
        result = await self._session.execute(
            select(ShiftModel)
            .where(ShiftModel.id.in_([s.id for s in shifts]))
            .execution_options(populate_existing=True)
        )
        guardados = {m.id: _to_entity(m) for m in result.scalars().all()}
        return [guardados[s.id] for s in shifts]

    async def update(self, shift: Shift) -> Shift:
        """Guarda el turno sólo si nadie lo cambió desde que se leyó
        (ADR-0016). Dos chequeos, porque cubren ventanas distintas:

        1. Antes de escribir: la versión leída ahora de la base contra la que
           trae la entidad. Atrapa lo que pasó entre la lectura del caso de
           uso y este guardado (la ventana grande, la de las carreras reales).
        2. Al escribir: `version_id_col` agrega `WHERE version = ...` al
           UPDATE; si afecta 0 filas, `StaleDataError`. Atrapa la ventana
           chica entre el chequeo 1 y el commit."""
        model = await self._session.get(ShiftModel, shift.id, populate_existing=True)
        if model is None:
            raise ValueError("El turno no existe")
        if model.version != shift.version:
            raise ShiftConcurrentModificationError(str(shift.id))
        _apply_fields(model, shift)
        try:
            await self._session.commit()
        except StaleDataError as exc:
            await self._session.rollback()
            raise ShiftConcurrentModificationError(str(shift.id)) from exc
        await self._session.refresh(model)
        # Quien reuse la misma entidad para otro guardado en el mismo caso de
        # uso parte de la versión nueva, no de la que ya se consumió.
        shift.version = model.version
        return _to_entity(model)

    async def mark_departure_reminder_sent(
        self, shift_id: UUID, worker_profile_id: UUID, sent_at: datetime
    ) -> bool:
        # UPDATE masivo (Core): no pasa por `version_id_col`, así que no sube
        # la versión (ADR-0016: no genera conflictos falsos). Como la versión
        # ya no corta la carrera con el scheduler, el WHERE la corta: sólo se
        # marca si el turno sigue asignado/confirmado a la misma persona, sin marca
        # previa y sin «Va en camino». Dos pasadas a la vez: una sola gana.
        result = await self._session.execute(
            update(ShiftModel)
            .where(
                ShiftModel.id == shift_id,
                ShiftModel.worker_profile_id == worker_profile_id,
                ShiftModel.status.in_(
                    [ShiftStatus.ASIGNADO.value, ShiftStatus.CONFIRMADO.value]
                ),
                ShiftModel.departure_reminder_sent_at.is_(None),
                # «Ya salió» = está compartiendo ahora, o ya se le avisó al
                # comercio aunque después haya apagado (U072: la posición se
                # borra al apagar; el aviso, no).
                ShiftModel.en_route_at.is_(None),
                ShiftModel.en_route_announced_at.is_(None),
            )
            .values(departure_reminder_sent_at=sent_at)
            .execution_options(synchronize_session=False)
        )
        await self._session.commit()
        return result.rowcount == 1

    async def mark_plan_usage_counted(self, company_id: UUID, counted_at: datetime) -> int:
        # Mismo patrón que `mark_departure_reminder_sent`: UPDATE masivo sin
        # versión, y el WHERE hace que se marque una sola vez (ADR-0048). No
        # confirma: la suma del plan que viene después confirma las dos juntas.
        result = await self._session.execute(
            update(ShiftModel)
            .where(
                ShiftModel.company_id == company_id,
                ShiftModel.status.in_([s.value for s in COMPLETED_STATUSES]),
                ShiftModel.worker_profile_id.is_not(None),
                ShiftModel.plan_usage_counted_at.is_(None),
                # Un turno con una cuenta de prueba (comercio o trabajador) no
                # gasta el plan (ADR-0049): sin esto, el cierre siguiente de
                # un turno real lo levantaba y lo sumaba.
                _not_from_companies_of(),
                _not_worked_by_test_account(),
            )
            .values(plan_usage_counted_at=counted_at)
            .execution_options(synchronize_session=False)
        )
        return result.rowcount or 0

    async def mark_finish_reminder_sent(self, shift_id: UUID, sent_at: datetime) -> bool:
        # Mismo patrón que `mark_departure_reminder_sent`: UPDATE masivo sin
        # versión, y el WHERE corta la carrera. Sólo marca si el turno sigue
        # con la salida marcada (sin cerrar) y sin marca previa.
        result = await self._session.execute(
            update(ShiftModel)
            .where(
                ShiftModel.id == shift_id,
                ShiftModel.status == ShiftStatus.CHECK_OUT.value,
                ShiftModel.finish_reminder_sent_at.is_(None),
            )
            .values(finish_reminder_sent_at=sent_at)
            .execution_options(synchronize_session=False)
        )
        await self._session.commit()
        return result.rowcount == 1

    async def _mark_reminder(
        self, field: str, shift_id: UUID, worker_profile_id: UUID, sent_at: datetime
    ) -> bool:
        """Toma la marca de uno de los avisos de `REMINDER_FIELDS`. Mismo
        patrón que `mark_departure_reminder_sent`: UPDATE masivo sin versión, y
        el WHERE corta la carrera. Sólo marca si el turno sigue con esa persona,
        en el estado que corresponde y sin marca previa."""
        column = getattr(ShiftModel, field)
        result = await self._session.execute(
            update(ShiftModel)
            .where(
                ShiftModel.id == shift_id,
                ShiftModel.worker_profile_id == worker_profile_id,
                ShiftModel.status.in_([s.value for s in REMINDER_FIELDS[field]]),
                column.is_(None),
            )
            .values({field: sent_at})
            .execution_options(synchronize_session=False)
        )
        await self._session.commit()
        return result.rowcount == 1

    async def mark_confirm_reminder_sent(
        self, shift_id: UUID, worker_profile_id: UUID, sent_at: datetime
    ) -> bool:
        return await self._mark_reminder(
            "confirm_reminder_sent_at", shift_id, worker_profile_id, sent_at
        )

    async def mark_check_out_reminder_sent(
        self, shift_id: UUID, worker_profile_id: UUID, sent_at: datetime
    ) -> bool:
        return await self._mark_reminder(
            "check_out_reminder_sent_at", shift_id, worker_profile_id, sent_at
        )

    async def get_by_id(self, shift_id: UUID) -> Shift | None:
        # `populate_existing`: siempre lo que hay en la base, no la copia del
        # identity map de la sesión. El scheduler usa una sesión por pasada y,
        # sin esto, decidía sobre un turno que un usuario ya había cambiado.
        model = await self._session.get(ShiftModel, shift_id, populate_existing=True)
        return _to_entity(model) if model else None

    async def companies_with_inactive_account(
        self, company_ids: Sequence[UUID]
    ) -> set[UUID]:
        if not company_ids:
            return set()
        stmt = (
            select(CompanyProfileModel.id)
            .join(UserModel, UserModel.id == CompanyProfileModel.user_id)
            .where(
                CompanyProfileModel.id.in_(list(company_ids)),
                UserModel.status != UserStatus.ACTIVE.value,
            )
        )
        result = await self._session.execute(stmt)
        return set(result.scalars().all())

    async def list_by_ids(self, shift_ids: Sequence[UUID]) -> list[Shift]:
        # Sin ids no hay query: `IN ()` es SQL inválido y además evita un
        # round-trip inútil a la base remota.
        if not shift_ids:
            return []
        stmt = select(ShiftModel).where(ShiftModel.id.in_(shift_ids))
        result = await self._session.execute(stmt)
        return [_to_entity(m) for m in result.scalars().all()]

    async def list_by_company(
        self, company_id: UUID, *, limit: int = 50, offset: int = 0
    ) -> list[Shift]:
        stmt = (
            select(ShiftModel)
            .where(ShiftModel.company_id == company_id)
            .order_by(ShiftModel.created_at.desc())
            .limit(limit)
            .offset(offset)
        )
        result = await self._session.execute(stmt)
        return [_to_entity(m) for m in result.scalars().all()]

    async def list_company_panel(
        self, company_id: UUID, *, limit: int = 50, offset: int = 0
    ) -> list[Shift]:
        es_historial = and_(
            ShiftModel.status.in_([s.value for s in HISTORY_STATUSES]),
            not_(
                and_(
                    ShiftModel.status == ShiftStatus.CANCELADO.value,
                    ShiftModel.check_in_at.is_not(None),
                    ShiftModel.paid_at.is_(None),
                    ShiftModel.worker_confirmed_paid_at.is_(None),
                )
            ),
        )
        suyos = select(ShiftModel).where(ShiftModel.company_id == company_id)
        eventos_con_algo = select(ShiftModel.event_id).where(
            ShiftModel.company_id == company_id,
            ShiftModel.event_id.is_not(None),
            not_(es_historial),
        )
        del_historial = and_(
            es_historial,
            or_(ShiftModel.event_id.is_(None), ShiftModel.event_id.not_in(eventos_con_algo)),
        )
        historial = (
            suyos.where(del_historial)
            .order_by(ShiftModel.start_at.desc(), ShiftModel.id)
            .limit(limit)
            .offset(offset)
        )
        consultas = [historial]
        if offset == 0:
            activos = suyos.where(
                or_(not_(es_historial), ShiftModel.event_id.in_(eventos_con_algo))
            )
            consultas.insert(0, activos.order_by(ShiftModel.start_at, ShiftModel.id))
        return [
            _to_entity(m)
            for consulta in consultas
            for m in (await self._session.execute(consulta)).scalars().all()
        ]

    async def list_by_worker(
        self, worker_profile_id: UUID, *, limit: int = 50, offset: int = 0
    ) -> list[Shift]:
        stmt = (
            select(ShiftModel)
            .where(ShiftModel.worker_profile_id == worker_profile_id)
            .order_by(*_worker_shifts_order())
            .limit(limit)
            .offset(offset)
        )
        result = await self._session.execute(stmt)
        return [_to_entity(m) for m in result.scalars().all()]

    async def list_history_by_worker(
        self, worker_profile_id: UUID, *, limit: int = 50
    ) -> list[Shift]:
        stmt = (
            select(ShiftModel)
            .where(
                or_(
                    ShiftModel.worker_profile_id == worker_profile_id,
                    ShiftModel.last_no_show_worker_profile_id == worker_profile_id,
                )
            )
            .order_by(ShiftModel.created_at.desc())
            .limit(limit)
        )
        result = await self._session.execute(stmt)
        return [_to_entity(m) for m in result.scalars().all()]

    async def sum_worker_earnings(
        self,
        worker_profile_id: UUID,
        statuses: frozenset[ShiftStatus],
        *,
        window_start: datetime,
        window_end: datetime,
    ) -> WorkerEarningsTotals:
        # Los límites se pasan en UTC: así comparan igual en Postgres y en
        # SQLite (que guarda los instantes sin zona, en UTC).
        window_start = window_start.astimezone(timezone.utc)
        window_end = window_end.astimezone(timezone.utc)
        in_window = (ShiftModel.start_at >= window_start) & (ShiftModel.start_at < window_end)
        # Lo que se paga por el turno: el monto prorrateado si es un turno
        # reofrecido (U080), si no el publicado. Es el espejo en SQL de
        # `Shift.amount_due` (la referencia): si cambia esa regla, cambia acá.
        due = func.coalesce(ShiftModel.prorated_pay_amount, ShiftModel.pay_amount)
        stmt = select(
            func.sum(due),
            func.count(ShiftModel.id),
            func.sum(case((in_window, due))),
        ).where(
            ShiftModel.worker_profile_id == worker_profile_id,
            ShiftModel.status.in_([s.value for s in statuses]),
        )
        total, count, month = (await self._session.execute(stmt)).one()
        # SUM sobre cero filas es NULL: se informa como 0 sin decimales, igual
        # que antes de pasar la suma a la base.
        return WorkerEarningsTotals(
            total=Decimal(0) if total is None else Decimal(str(total)),
            count=int(count),
            in_window=Decimal(0) if month is None else Decimal(str(month)),
        )

    async def list_by_worker_and_statuses(
        self, worker_profile_id: UUID, statuses: frozenset[ShiftStatus]
    ) -> list[Shift]:
        stmt = select(ShiftModel).where(
            ShiftModel.worker_profile_id == worker_profile_id,
            ShiftModel.status.in_([s.value for s in statuses]),
        )
        result = await self._session.execute(stmt)
        return [_to_entity(m) for m in result.scalars().all()]

    async def list_by_event(self, company_id: UUID, event_id: UUID) -> list[Shift]:
        stmt = (
            select(ShiftModel)
            .where(ShiftModel.company_id == company_id, ShiftModel.event_id == event_id)
            .order_by(ShiftModel.start_at, ShiftModel.created_at)
        )
        result = await self._session.execute(stmt)
        return [_to_entity(m) for m in result.scalars().all()]

    async def list_open_by_events(self, event_ids: Sequence[UUID]) -> list[Shift]:
        stmt = select(ShiftModel).where(
            ShiftModel.event_id.in_(event_ids),
            ShiftModel.status.in_([s.value for s in OPEN_STATUSES]),
        )
        result = await self._session.execute(stmt)
        return [_to_entity(m) for m in result.scalars().all()]

    async def list_by_company_and_statuses(
        self, company_id: UUID, statuses: frozenset[ShiftStatus]
    ) -> list[Shift]:
        stmt = select(ShiftModel).where(
            ShiftModel.company_id == company_id,
            ShiftModel.status.in_([s.value for s in statuses]),
        )
        result = await self._session.execute(stmt)
        return [_to_entity(m) for m in result.scalars().all()]

    async def mark_reconfirmation(
        self,
        shift_id: UUID,
        worker_profile_id: UUID,
        field: str,
        at: datetime,
        *,
        only_once: bool = True,
    ) -> bool:
        if field not in RECONFIRMATION_FIELDS:
            raise ValueError(f"Marca de reconfirmación desconocida: {field}")
        column = getattr(ShiftModel, field)
        # UPDATE masivo (Core), como `mark_departure_reminder_sent`: no sube
        # la versión y el WHERE corta la carrera. Sólo se marca si el turno
        # sigue CONFIRMADO con la misma persona.
        conditions = [
            ShiftModel.id == shift_id,
            ShiftModel.worker_profile_id == worker_profile_id,
            ShiftModel.status == ShiftStatus.CONFIRMADO.value,
        ]
        if only_once:
            conditions.append(column.is_(None))
        if field == "no_reconfirm_alert_sent_at":
            # Si contestó «Sí, sigo disponible» entre que el scheduler listó el turno y
            # este UPDATE, no se alarma al comercio.
            conditions.append(ShiftModel.reconfirmed_at.is_(None))
        result = await self._session.execute(
            update(ShiftModel)
            .where(*conditions)
            .values({field: at})
            .execution_options(synchronize_session=False)
        )
        await self._session.commit()
        return result.rowcount == 1

    async def list_awaiting_checkin(self) -> list[Shift]:
        stmt = select(ShiftModel).where(
            ShiftModel.status.in_(
                [ShiftStatus.CONFIRMADO.value, ShiftStatus.EN_CAMINO.value]
            )
        )
        result = await self._session.execute(stmt)
        return [_to_entity(m) for m in result.scalars().all()]

    async def list_awaiting_confirmation(self) -> list[Shift]:
        stmt = select(ShiftModel).where(
            ShiftModel.status == ShiftStatus.ASIGNADO.value,
            ShiftModel.confirm_by.is_not(None),
        )
        result = await self._session.execute(stmt)
        return [_to_entity(m) for m in result.scalars().all()]

    async def list_awaiting_check_out(self) -> list[Shift]:
        stmt = select(ShiftModel).where(
            ShiftModel.status.in_([ShiftStatus.CHECK_IN.value, ShiftStatus.TRABAJANDO.value])
        )
        result = await self._session.execute(stmt)
        return [_to_entity(m) for m in result.scalars().all()]

    async def busy_worker_ids(
        self, worker_profile_ids: Sequence[UUID], shift: Shift
    ) -> set[UUID]:
        if not worker_profile_ids:
            return set()
        found: set[UUID] = set()
        for chunk in chunks(worker_profile_ids):
            # Los mismos intervalos semiabiertos que `Shift.overlaps`.
            stmt = (
                select(ShiftModel.worker_profile_id)
                .where(
                    ShiftModel.worker_profile_id.in_(chunk),
                    ShiftModel.id != shift.id,
                    ShiftModel.status.in_([s.value for s in COMMITTED_STATUSES]),
                    ShiftModel.start_at < _en_utc(shift.end_at),
                    ShiftModel.end_at > _en_utc(shift.start_at),
                )
                .distinct()
            )
            found |= {row for row in (await self._session.execute(stmt)).scalars().all() if row}
        return found

    async def list_awaiting_finish(self) -> list[Shift]:
        # Con un aviso de problema abierto el turno está en pausa (ADR-0057):
        # ni se le recuerda al comercio que lo cierre ni lo cierra el reloj.
        stmt = select(ShiftModel).where(
            ShiftModel.status == ShiftStatus.CHECK_OUT.value, _sin_problema_abierto()
        )
        result = await self._session.execute(stmt)
        return [_to_entity(m) for m in result.scalars().all()]

    async def list_with_arrival_in_review(self) -> list[Shift]:
        stmt = (
            select(ShiftModel)
            .where(
                ShiftModel.arrival_review_at.is_not(None),
                ShiftModel.arrival_reported_at.is_not(None),
                ShiftModel.status.in_(
                    [ShiftStatus.CONFIRMADO.value, ShiftStatus.EN_CAMINO.value]
                ),
            )
            .order_by(ShiftModel.arrival_review_at)
        )
        result = await self._session.execute(stmt)
        return [_to_entity(m) for m in result.scalars().all()]

    async def list_with_open_problem(self) -> list[Shift]:
        stmt = (
            select(ShiftModel)
            .where(
                ShiftModel.problem_reported_at.is_not(None),
                ShiftModel.problem_resolved_at.is_(None),
            )
            .order_by(ShiftModel.problem_reported_at)
        )
        result = await self._session.execute(stmt)
        return [_to_entity(m) for m in result.scalars().all()]

    async def list_recently_filled(
        self, *, exclude_company_emails: frozenset[str] = frozenset(), limit: int = 500
    ) -> list[Shift]:
        stmt = (
            select(ShiftModel)
            .where(
                ShiftModel.published_at.is_not(None),
                ShiftModel.first_confirmed_at.is_not(None),
                _not_from_companies_of(exclude_company_emails),
                _counts_for_coverage(),
            )
            .order_by(ShiftModel.published_at.desc())
            .limit(limit)
        )
        result = await self._session.execute(stmt)
        return [_to_entity(m) for m in result.scalars().all()]

    async def list_still_searching(self, now: datetime) -> list[Shift]:
        stmt = select(ShiftModel).where(
            ShiftModel.status.in_([s.value for s in OPEN_STATUSES]),
            ShiftModel.published_at.is_not(None),
            ShiftModel.start_at > _en_utc(now),
            # Oculto mientras el comercio está suspendido (ADR-0024): avisar
            # sería ofrecer un turno que nadie puede ver. Si se reactiva, entra.
            _from_active_company(),
        )
        result = await self._session.execute(stmt)
        return [_to_entity(m) for m in result.scalars().all()]

    async def mark_wide_notice(
        self, shift_id: UUID, at: datetime, *, previous: datetime | None
    ) -> bool:
        # UPDATE masivo (Core), como `mark_reconfirmation`: no sube la versión y
        # el WHERE corta la carrera con quien lo tomó o con otra pasada.
        result = await self._session.execute(
            update(ShiftModel)
            .where(
                ShiftModel.id == shift_id,
                ShiftModel.status.in_([s.value for s in OPEN_STATUSES]),
                ShiftModel.escalated_at.is_(None)
                if previous is None
                else ShiftModel.escalated_at == _en_utc(previous),
            )
            .values(escalated_at=at)
            .execution_options(synchronize_session=False)
        )
        await self._session.commit()
        return result.rowcount == 1

    async def forget_notices(self, shift_id: UUID, *, wide_too: bool) -> None:
        olvidar = {
            "notified_count": None,
            "notified_live_count": None,
            "notified_dormant_count": None,
        } | ({"escalated_at": None} if wide_too else {})
        await self._session.execute(
            update(ShiftModel)
            .where(ShiftModel.id == shift_id)
            .values(**olvidar)
            .execution_options(synchronize_session=False)
        )
        await self._session.commit()

    async def record_notified(
        self,
        reach: Mapping[UUID, int],
        live: Mapping[UUID, int] | None = None,
        dormant: Mapping[UUID, int] | None = None,
    ) -> None:
        por_alcance: dict[tuple[int, int | None], list[UUID]] = {}
        for shift_id, personas in reach.items():
            en_vivo = live.get(shift_id) if live is not None else None
            por_alcance.setdefault((personas, en_vivo), []).append(shift_id)
        for (personas, en_vivo), shift_ids in por_alcance.items():
            for tanda in chunks(shift_ids):
                await self._session.execute(
                    update(ShiftModel)
                    .where(
                        ShiftModel.id.in_(tanda),
                        or_(
                            ShiftModel.notified_count.is_(None),
                            ShiftModel.notified_count < personas,
                        ),
                    )
                    # Los dos números son de la misma tanda: la que más alcanzó.
                    .values(notified_count=personas, notified_live_count=en_vivo)
                    .execution_options(synchronize_session=False)
                )
        # A quien no abre la app hace rato no se la cuenta, pero el aviso le
        # salió: queda el mayor, suba o no el total de arriba.
        por_dormidas: dict[int, list[UUID]] = {}
        for shift_id, dormidas in (dormant or {}).items():
            if dormidas > 0:
                por_dormidas.setdefault(dormidas, []).append(shift_id)
        for dormidas, shift_ids in por_dormidas.items():
            for tanda in chunks(shift_ids):
                await self._session.execute(
                    update(ShiftModel)
                    .where(
                        ShiftModel.id.in_(tanda),
                        or_(
                            ShiftModel.notified_dormant_count.is_(None),
                            ShiftModel.notified_dormant_count < dormidas,
                        ),
                    )
                    .values(notified_dormant_count=dormidas)
                    .execution_options(synchronize_session=False)
                )
        await self._session.commit()

    async def list_awaiting_coverage_check(self) -> list[Shift]:
        stmt = select(ShiftModel).where(
            ShiftModel.status.in_([s.value for s in UNCOVERED_ELIGIBLE_STATUSES])
        )
        result = await self._session.execute(stmt)
        return [_to_entity(m) for m in result.scalars().all()]

    async def hourly_pay_samples(
        self, pairs: Sequence[tuple[WorkerSkill, str]], *, since: datetime
    ) -> dict[tuple[WorkerSkill, str], list[Decimal]]:
        if not pairs:
            return {}
        # UNA consulta para todas las combinaciones de la página, con un OR de
        # ANDs en vez de una consulta por par. Se usa esta forma y no un
        # `tuple_(...).in_(...)` porque los row values no se comportan igual en
        # todos los dialectos, y acá conviven SQLite (tests) y Postgres (prod).
        conditions = [
            (ShiftModel.position == position) & (func.lower(ShiftModel.city) == city)
            for position, city in pairs
        ]
        stmt = (
            select(
                ShiftModel.position,
                func.lower(ShiftModel.city),
                ShiftModel.pay_amount,
                ShiftModel.start_at,
                ShiftModel.end_at,
            )
            .where(
                or_(*conditions),
                ShiftModel.status != ShiftStatus.BORRADOR,
                ShiftModel.created_at >= since,
                # La referencia de pago es de turnos reales (ADR-0049).
                _not_from_companies_of(),
            )
            .order_by(ShiftModel.created_at.desc())
            # Tope global, mismo criterio que `list_recently_filled`: una
            # referencia de mercado no mejora por leer decenas de miles de
            # filas. Con la ventana de 60 días y el filtro por puesto/ciudad
            # esto sobra; si algún día una combinación sola superara el tope,
            # habría que pasar a una consulta por grupo con ventana.
            .limit(2000)
        )
        result = await self._session.execute(stmt)

        samples: dict[tuple[WorkerSkill, str], list[Decimal]] = {}
        for position, city, pay, start, end in result.all():
            # La normalización a pago por hora vive en el dominio y se llama
            # desde acá en vez de reescribirla en SQL: la resta de fechas es
            # dialecto-específica y duplicarla dejaría la misma regla en dos
            # lugares que pueden divergir.
            rate = hourly_rate(pay, start, end)
            if rate is None:
                continue
            samples.setdefault((position, city), []).append(rate)
        return samples

    async def count_publication_stats(
        self, *, exclude_company_emails: frozenset[str] = frozenset()
    ) -> ShiftPublicationStats:
        # Una sola query con SUM/CASE (mismo patrón que
        # `UserRepository.count_stats`), no traer filas y contar en Python.
        # `completed` usa dos estados YA existentes del dominio
        # (`FINALIZADO`/`PAGADO`, `shift/domain/entities.py::finish`/
        # `mark_paid`) — no se inventa ningún estado nuevo.
        stmt = select(
            func.sum(case((ShiftModel.published_at.is_not(None), 1), else_=0)).label(
                "published"
            ),
            func.sum(
                case(
                    (
                        (ShiftModel.published_at.is_not(None))
                        & (ShiftModel.first_assigned_at.is_not(None)),
                        1,
                    ),
                    else_=0,
                )
            ).label("assigned"),
            func.sum(
                case(
                    (
                        (ShiftModel.published_at.is_not(None))
                        & (
                            ShiftModel.status.in_(
                                [ShiftStatus.FINALIZADO.value, ShiftStatus.PAGADO.value]
                            )
                        ),
                        1,
                    ),
                    else_=0,
                )
            ).label("completed"),
        ).where(_not_from_companies_of(exclude_company_emails), _counts_for_coverage())
        row = (await self._session.execute(stmt)).one()
        return ShiftPublicationStats(
            published=row.published or 0,
            assigned=row.assigned or 0,
            completed=row.completed or 0,
        )

    @staticmethod
    def _open_stmt(
        *,
        city: str | None,
        position: WorkerSkill | None,
        positions: list[WorkerSkill] | None,
        urgent: bool | None,
        arenero: bool | None = None,
    ):
        """Los turnos abiertos que todavía no empezaron, con los filtros del
        feed. Lo comparten `list_open` (paginado) y `list_open_unpaged`.
        `arenero`: sólo los de comercios de prueba o sólo los de reales
        (ADR-0049); `None`, todos."""
        stmt = select(ShiftModel).where(
            ShiftModel.status.in_([s.value for s in OPEN_STATUSES]),
            # Un turno cuya hora ya pasó no tiene sentido ofrecerlo para
            # postularse (2026-09-16, Julieta probando la app real: "veo que
            # quedan puestos abiertos cuando ya pasó la fecha"). El scheduler
            # de "no cubierto" (ADR-0015) lo va a resolver a NO_CUBIERTO en
            # algún momento, pero hasta entonces —está en su período de
            # gracia— tampoco debería aparecer como disponible: nadie puede
            # llegar a tiempo a algo que ya empezó.
            #
            # El filtro va en el WHERE a propósito: el resto del repo compara
            # en Python (`_naive`, ver `domain/repositories.py`) porque esos
            # chequeos del scheduler traen TODAS las filas sin paginar y
            # deciden después. Acá no se puede: `list_open` pagina con
            # LIMIT/OFFSET, así que el filtro tiene que estar en la consulta
            # para que la página sea correcta. (`list_public_index` compara
            # contra `func.now()`: cada motor calcula su propio «ahora» y no
            # hay cruce naive/aware entre SQLite, en las pruebas, y Postgres.)
            #
            # La excepción es el turno reofrecido (U080): se reabrió con el
            # horario ya empezado y se ofrece mientras le queden al menos
            # `REOFFER_MIN_REMAINING` de horario. Es la misma regla que
            # `Shift.is_open_for_applications` (`offered_until`). El límite va
            # como parámetro en UTC (la suma de un intervalo a `now()` es
            # distinta en cada motor), igual que los de `sum_worker_earnings`.
            #
            # Desde el hallazgo A1 de la auditoría se ofrece hasta
            # `TOLERANCIA_INICIO` después del inicio: es el margen con el que
            # se deja publicar un turno que acaba de empezar, y un turno que
            # se puede publicar se tiene que poder ver. El límite va como
            # parámetro en UTC, igual que el de los reofrecidos.
            or_(
                ShiftModel.start_at > datetime.now(timezone.utc) - TOLERANCIA_INICIO,
                ShiftModel.reoffered_at.is_not(None)
                & (ShiftModel.end_at > datetime.now(timezone.utc) + REOFFER_MIN_REMAINING),
            ),
        )
        if city is not None:
            stmt = stmt.where(func.lower(ShiftModel.city) == city.lower())
        if position is not None:
            stmt = stmt.where(ShiftModel.position == position.value)
        elif positions is not None:
            stmt = stmt.where(ShiftModel.position.in_([p.value for p in positions]))
        if urgent is not None:
            stmt = stmt.where(ShiftModel.urgent.is_(urgent))
        return stmt.where(_from_active_company(), _from_sandbox(arenero))

    async def list_open(
        self,
        *,
        city: str | None = None,
        position: WorkerSkill | None = None,
        positions: list[WorkerSkill] | None = None,
        urgent: bool | None = None,
        limit: int = 50,
        offset: int = 0,
        nearest_to: tuple[float, float] | None = None,
        arenero: bool | None = None,
    ) -> list[Shift]:
        stmt = self._open_stmt(
            city=city, position=position, positions=positions, urgent=urgent, arenero=arenero
        )
        if nearest_to is not None:
            # Del más cercano al más lejano, en SQL y con aritmética que
            # entienden Postgres y SQLite (sin PostGIS ni funciones propias
            # de un motor): distancia en grados al cuadrado, con la longitud
            # achicada por el coseno de la latitud del origen. No es la
            # distancia exacta, pero ordena bien cerca del origen, que es
            # donde se decide qué entra en la página; quien llama la mide
            # exacta después. `IS NULL` da falso para los que tienen
            # coordenadas: van antes que los que no se pueden ubicar.
            lat, lng = nearest_to
            lng_scale = math.cos(math.radians(lat)) ** 2
            d_lat = ShiftModel.latitude - lat
            d_lng = ShiftModel.longitude - lng
            stmt = stmt.order_by(
                or_(ShiftModel.latitude.is_(None), ShiftModel.longitude.is_(None)),
                (d_lat * d_lat + d_lng * d_lng * lng_scale).asc(),
                ShiftModel.created_at.desc(),
                ShiftModel.id,
            )
        else:
            # Urgentes primero, luego los más recientes.
            stmt = stmt.order_by(
                ShiftModel.urgent.desc(), ShiftModel.created_at.desc(), ShiftModel.id
            )
        # El `id` desempata en los dos órdenes: los puestos de un evento
        # comparten lugar, urgencia y hora de creación, y sin desempate la
        # base los devuelve en cualquier orden. Con `offset`, la página
        # siguiente repetía unos y salteaba otros.
        result = await self._session.execute(stmt.limit(limit).offset(offset))
        return [_to_entity(m) for m in result.scalars().all()]

    async def list_open_unpaged(
        self,
        *,
        city: str | None = None,
        position: WorkerSkill | None = None,
        positions: list[WorkerSkill] | None = None,
        urgent: bool | None = None,
        box: tuple[float, float, float, float] | None = None,
        arenero: bool | None = None,
    ) -> list[Shift]:
        stmt = self._open_stmt(
            city=city, position=position, positions=positions, urgent=urgent, arenero=arenero
        )
        if box is not None:
            lat_min, lat_max, lng_min, lng_max = box
            stmt = stmt.where(
                or_(
                    ShiftModel.latitude.between(lat_min, lat_max)
                    & ShiftModel.longitude.between(lng_min, lng_max),
                    ShiftModel.latitude.is_(None),
                    ShiftModel.longitude.is_(None),
                )
            )
        # Sin LIMIT a propósito (ver el puerto). Orden estable para que el
        # resultado no dependa del motor: quien llama corta la página después
        # de medir, y los puestos de un evento comparten hora de creación.
        stmt = stmt.order_by(ShiftModel.created_at.desc(), ShiftModel.id)
        result = await self._session.execute(stmt)
        return [_to_entity(m) for m in result.scalars().all()]

    async def list_public_index(self, *, limit: int) -> list[Shift]:
        stmt = (
            select(ShiftModel)
            .where(
                ShiftModel.status.in_([s.value for s in OPEN_STATUSES]),
                ShiftModel.published_at.is_not(None),
                # `func.now()` por el mismo motivo que en `_open_stmt`.
                ShiftModel.start_at > func.now(),
                _from_active_company(),
                # Un turno de prueba no va al mapa del sitio (ADR-0049).
                _from_sandbox(False),
            )
            .order_by(ShiftModel.published_at.desc(), ShiftModel.id)
            .limit(limit)
        )
        result = await self._session.execute(stmt)
        return [_to_entity(m) for m in result.scalars().all()]

    async def list_live(
        self, *, limit: int = 200, urgent_only: bool = False, nobody_near_only: bool = False
    ) -> list[Shift]:
        stmt = (
            select(ShiftModel)
            .where(
                ShiftModel.status.in_([s.value for s in UNCOVERED_ELIGIBLE_STATUSES]),
                ShiftModel.published_at.is_not(None),
                # Los tableros del panel son de lo real (ADR-0049).
                _not_from_companies_of(),
            )
            .order_by(
                ShiftModel.urgent.desc(),
                case((ShiftModel.notified_count == 0, 0), else_=1),
                # Más reciente primero: con tope, lo que se corta es lo viejo
                # y no los turnos recién publicados.
                ShiftModel.published_at.desc(),
            )
            .limit(limit)
        )
        if urgent_only:
            stmt = stmt.where(ShiftModel.urgent.is_(True))
        if nobody_near_only:
            stmt = stmt.where(ShiftModel.notified_count == 0)
        result = await self._session.execute(stmt)
        return [_to_entity(m) for m in result.scalars().all()]

    async def count_live(self, *, day_start: datetime, day_end: datetime) -> ShiftLiveCounts:
        live = ShiftModel.status.in_(
            [s.value for s in UNCOVERED_ELIGIBLE_STATUSES]
        ) & ShiftModel.published_at.is_not(None)
        no_show_today = (ShiftModel.no_show_at >= day_start) & (ShiftModel.no_show_at < day_end)
        stmt = select(
            func.sum(case((live, 1), else_=0)).label("total"),
            func.sum(case((live & ShiftModel.urgent.is_(True), 1), else_=0)).label("urgent"),
            func.sum(case((live & (ShiftModel.notified_count == 0), 1), else_=0)).label(
                "nobody_near"
            ),
            func.sum(case((no_show_today & ShiftModel.published_at.is_not(None), 1), else_=0)).label(
                "no_shows"
            ),
        )
        stmt = stmt.where(_not_from_companies_of())
        row = (await self._session.execute(stmt)).one()
        return ShiftLiveCounts(
            total=row.total or 0,
            urgent=row.urgent or 0,
            nobody_near=row.nobody_near or 0,
            no_shows=row.no_shows or 0,
        )

    async def list_no_shows(
        self, *, day_start: datetime, day_end: datetime, limit: int = 200
    ) -> list[Shift]:
        stmt = (
            select(ShiftModel)
            .where(
                ShiftModel.no_show_at >= day_start,
                ShiftModel.no_show_at < day_end,
                _not_from_companies_of(),
            )
            .order_by(ShiftModel.no_show_at.desc())
            .limit(limit)
        )
        result = await self._session.execute(stmt)
        return [_to_entity(m) for m in result.scalars().all()]

    async def count_today(self, *, day_start: datetime, day_end: datetime) -> ShiftTodayCounts:
        # "De hoy" = el turno EMPIEZA en el día argentino [day_start, day_end):
        # un urgente de ayer o de mañana no es de la portada de hoy. Un turno
        # que cruza la medianoche cuenta en el día en que empieza.
        urgent_open = (
            ShiftModel.status.in_([s.value for s in OPEN_STATUSES])
            & ShiftModel.urgent.is_(True)
            & ShiftModel.published_at.is_not(None)
            & (ShiftModel.start_at >= day_start)
            & (ShiftModel.start_at < day_end)
        )
        no_show_today = (ShiftModel.no_show_at >= day_start) & (ShiftModel.no_show_at < day_end)
        stmt = select(
            func.sum(case((urgent_open, 1), else_=0)).label("urgent_uncovered"),
            func.sum(case((no_show_today, 1), else_=0)).label("no_shows_today"),
        )
        stmt = stmt.where(_not_from_companies_of())
        row = (await self._session.execute(stmt)).one()
        # Aparte: no es del día ni deja afuera a nadie. Son los mismos que
        # lista `list_with_open_problem`, para que el número coincida.
        abiertos = await self._session.scalar(
            select(func.count())
            .select_from(ShiftModel)
            .where(
                ShiftModel.problem_reported_at.is_not(None),
                ShiftModel.problem_resolved_at.is_(None),
            )
        )
        # Los mismos que lista `list_with_arrival_in_review` (ADR-0061).
        llegadas = await self._session.scalar(
            select(func.count())
            .select_from(ShiftModel)
            .where(
                ShiftModel.arrival_review_at.is_not(None),
                ShiftModel.arrival_reported_at.is_not(None),
                ShiftModel.status.in_(
                    [ShiftStatus.CONFIRMADO.value, ShiftStatus.EN_CAMINO.value]
                ),
            )
        )
        return ShiftTodayCounts(
            urgent_uncovered=row.urgent_uncovered or 0,
            no_shows_today=row.no_shows_today or 0,
            open_problems=abiertos or 0,
            arrival_reviews=llegadas or 0,
        )

    async def count_day_activity(
        self,
        *,
        day_start: datetime,
        day_end: datetime,
        exclude_company_emails: frozenset[str] = frozenset(),
    ) -> ShiftDayActivity:
        published = (
            ShiftModel.published_at.is_not(None)
            & (ShiftModel.published_at >= day_start)
            & (ShiftModel.published_at < day_end)
        )
        covered = (
            ShiftModel.first_confirmed_at.is_not(None)
            & (ShiftModel.first_confirmed_at >= day_start)
            & (ShiftModel.first_confirmed_at < day_end)
        )
        stmt = select(
            func.sum(case((published, 1), else_=0)),
            func.sum(case((covered, 1), else_=0)),
        ).where(
            published | covered,
            _counts_for_coverage(),
            _not_from_companies_of(exclude_company_emails),
        )
        n_published, n_covered = (await self._session.execute(stmt)).one()
        return ShiftDayActivity(published=n_published or 0, covered=n_covered or 0)

    async def _company_user_ids(self, user_ids: Sequence[UUID], *conditions) -> set[UUID]:
        found: set[UUID] = set()
        for chunk in chunks(user_ids):
            stmt = (
                select(CompanyProfileModel.user_id)
                .join(ShiftModel, ShiftModel.company_id == CompanyProfileModel.id)
                .where(CompanyProfileModel.user_id.in_(chunk), *conditions)
                .distinct()
            )
            found |= {row[0] for row in (await self._session.execute(stmt)).all()}
        return found

    async def company_user_ids_who_published(self, user_ids: Sequence[UUID]) -> set[UUID]:
        return await self._company_user_ids(
            user_ids, ShiftModel.published_at.is_not(None), _counts_for_coverage()
        )

    async def company_user_ids_with_covered_shift(self, user_ids: Sequence[UUID]) -> set[UUID]:
        return await self._company_user_ids(
            user_ids,
            ShiftModel.published_at.is_not(None),
            ShiftModel.first_confirmed_at.is_not(None),
            _counts_for_coverage(),
        )

    async def worker_user_ids_with_confirmed_shift(self, user_ids: Sequence[UUID]) -> set[UUID]:
        found: set[UUID] = set()
        for chunk in chunks(user_ids):
            stmt = (
                select(WorkerProfileModel.user_id)
                .join(ShiftModel, ShiftModel.worker_profile_id == WorkerProfileModel.id)
                .where(
                    WorkerProfileModel.user_id.in_(chunk),
                    ShiftModel.confirmed_at.is_not(None),
                )
                .distinct()
            )
            found |= {row[0] for row in (await self._session.execute(stmt)).all()}
        return found

    async def company_user_ids_published_since(self, since: datetime) -> set[UUID]:
        stmt = (
            select(CompanyProfileModel.user_id)
            .join(ShiftModel, ShiftModel.company_id == CompanyProfileModel.id)
            .where(ShiftModel.published_at >= since)
            .distinct()
        )
        return {row[0] for row in (await self._session.execute(stmt)).all()}

    async def worker_user_ids_active_since(self, since: datetime) -> set[UUID]:
        stmt = (
            select(WorkerProfileModel.user_id)
            .join(ShiftModel, ShiftModel.worker_profile_id == WorkerProfileModel.id)
            .where(
                or_(
                    ShiftModel.confirmed_at >= since,
                    ShiftModel.first_assigned_at >= since,
                    ShiftModel.start_at >= since,
                )
            )
            .distinct()
        )
        return {row[0] for row in (await self._session.execute(stmt)).all()}

    async def last_published_at(self, user_ids: Sequence[UUID]) -> dict[UUID, datetime]:
        last: dict[UUID, datetime] = {}
        for chunk in chunks(user_ids):
            stmt = (
                select(CompanyProfileModel.user_id, func.max(ShiftModel.published_at))
                .join(ShiftModel, ShiftModel.company_id == CompanyProfileModel.id)
                .where(
                    CompanyProfileModel.user_id.in_(chunk),
                    ShiftModel.published_at.is_not(None),
                )
                .group_by(CompanyProfileModel.user_id)
            )
            last.update({uid: at for uid, at in (await self._session.execute(stmt)).all()})
        return last

    async def last_assigned_at(self, user_ids: Sequence[UUID]) -> dict[UUID, datetime]:
        last: dict[UUID, datetime] = {}
        # La marca más reciente de cada turno asignado: cuando lo confirmó, si
        # no cuando se lo asignaron, y si no cuando empieza.
        moment = func.coalesce(
            ShiftModel.confirmed_at, ShiftModel.first_assigned_at, ShiftModel.start_at
        )
        for chunk in chunks(user_ids):
            stmt = (
                select(WorkerProfileModel.user_id, func.max(moment))
                .join(ShiftModel, ShiftModel.worker_profile_id == WorkerProfileModel.id)
                .where(WorkerProfileModel.user_id.in_(chunk))
                .group_by(WorkerProfileModel.user_id)
            )
            last.update({uid: at for uid, at in (await self._session.execute(stmt)).all()})
        return last

    async def count_window_stats(
        self,
        *,
        windows: Sequence[tuple[datetime, datetime]],
        exclude_company_emails: frozenset[str] = frozenset(),
    ) -> list[ShiftPeriodStats]:
        if not windows:
            return []
        published = ShiftModel.published_at
        confirmed = ShiftModel.first_confirmed_at
        dialect = self._session.get_bind().dialect.name
        minutes = _minutes_between(dialect, published, confirmed)
        notice_minutes = _minutes_between(dialect, published, ShiftModel.start_at)
        ahora = _en_utc(datetime.now(timezone.utc))
        in_windows = [(published >= start) & (published < end) for start, end in windows]
        columns = []
        for i, in_window in enumerate(in_windows):
            key = f"w{i}"
            # Publicados y cubiertos, sin los que vencieron con la cuenta
            # suspendida. «Locales activos» (más abajo) sí los mira: es
            # actividad (el comercio publicó), no cobertura.
            counted = in_window & _counts_for_coverage()
            covered = counted & confirmed.is_not(None)
            short_notice = covered & (notice_minutes <= SHORT_NOTICE_MINUTES)
            # Pedidos para ya: todos los que siguieron en pie, cubiertos o no.
            # Si el porcentaje se saca sólo sobre los cubiertos, un turno que
            # nadie tomó no lo baja.
            a_seis_horas = counted & (notice_minutes <= URGENT_NOTICE_MINUTES)
            # El que el comercio canceló antes de que nadie confirmara no es ni
            # cubierto ni sin cubrir: va aparte y no entra al porcentaje. No se
            # guarda cuándo se canceló, así que no se distingue una corrección
            # al minuto de un «nadie venía»: por eso se muestra y no se esconde.
            retirado = and_(
                a_seis_horas,
                confirmed.is_(None),
                ShiftModel.status == ShiftStatus.CANCELADO.value,
            )
            para_ya = a_seis_horas & not_(retirado)
            para_ya_cubierto = para_ya & confirmed.is_not(None)
            columns += [
                func.sum(case((retirado, 1), else_=0)).label(f"{key}_ya_retirados"),
                func.sum(case((para_ya, 1), else_=0)).label(f"{key}_ya"),
                func.sum(case((para_ya_cubierto & (minutes <= 10), 1), else_=0)).label(f"{key}_ya_10"),
                func.sum(case((para_ya_cubierto & (minutes <= 30), 1), else_=0)).label(f"{key}_ya_30"),
                func.sum(case((para_ya_cubierto & (minutes <= 60), 1), else_=0)).label(f"{key}_ya_60"),
                func.sum(
                    case((para_ya & confirmed.is_(None) & (ShiftModel.start_at <= ahora), 1), else_=0)
                ).label(f"{key}_ya_sin"),
            ]
            columns += [
                func.sum(case((counted, 1), else_=0)).label(f"{key}_published"),
                func.sum(case((covered, 1), else_=0)).label(f"{key}_covered"),
                func.sum(case((covered & (minutes <= 10), 1), else_=0)).label(f"{key}_fast"),
                # AVG ignora los NULL: sólo promedia los cubiertos de la ventana.
                func.avg(case((covered, minutes), else_=None)).label(f"{key}_avg"),
                func.sum(case((short_notice, 1), else_=0)).label(f"{key}_short"),
                func.sum(case((short_notice & (minutes <= 10), 1), else_=0)).label(
                    f"{key}_short_fast"
                ),
                func.sum(
                    case((covered & ShiftModel.check_in_at.is_not(None), 1), else_=0)
                ).label(f"{key}_fulfilled"),
                # COUNT(DISTINCT ...) ignora los NULL: cuenta comercios, no turnos.
                func.count(func.distinct(case((in_window, ShiftModel.company_id), else_=None))).label(
                    f"{key}_companies"
                ),
                func.count(func.distinct(case((covered, ShiftModel.company_id), else_=None))).label(
                    f"{key}_companies_covered"
                ),
            ]
        excluded = _not_from_companies_of(exclude_company_emails)
        first = min(start for start, _ in windows)
        last = max(end for _, end in windows)
        in_range = (published >= first) & (published < last)
        stmt = select(*columns).where(in_range, excluded)
        row = (await self._session.execute(stmt)).one()

        # La mediana no se puede sacar con SUM/CASE (en Postgres sería
        # `percentile_cont`, que SQLite no tiene): se traen sólo los minutos de
        # los cubiertos de las ventanas, con el número de ventana, y se calcula
        # en Python. Con el volumen de la beta (cientos de turnos por período)
        # alcanza; si creciera a decenas de miles, pasar a `percentile_cont`.
        window_index = case(*[(w, i) for i, w in enumerate(in_windows)], else_=None)
        median_rows = (
            await self._session.execute(
                select(window_index, minutes).where(
                    in_range,
                    confirmed.is_not(None),
                    excluded,
                    _counts_for_coverage(),
                )
            )
        ).all()
        sample: list[list[float]] = [[] for _ in windows]
        for index, mins in median_rows:
            if index is not None:
                sample[index].append(float(mins))

        def _stats(i: int) -> ShiftPeriodStats:
            key = f"w{i}"
            avg = getattr(row, f"{key}_avg")
            mins = sample[i]
            return ShiftPeriodStats(
                published=getattr(row, f"{key}_published") or 0,
                covered=getattr(row, f"{key}_covered") or 0,
                covered_under_10_min=getattr(row, f"{key}_fast") or 0,
                avg_minutes_to_cover=float(avg) if avg is not None else None,
                median_minutes_to_cover=median(mins) if mins else None,
                short_notice_covered=getattr(row, f"{key}_short") or 0,
                short_notice_under_10_min=getattr(row, f"{key}_short_fast") or 0,
                fulfilled=getattr(row, f"{key}_fulfilled") or 0,
                active_companies=getattr(row, f"{key}_companies") or 0,
                companies_with_covered=getattr(row, f"{key}_companies_covered") or 0,
                urgent_published=getattr(row, f"{key}_ya") or 0,
                urgent_covered_in_10=getattr(row, f"{key}_ya_10") or 0,
                urgent_covered_in_30=getattr(row, f"{key}_ya_30") or 0,
                urgent_covered_in_60=getattr(row, f"{key}_ya_60") or 0,
                urgent_not_covered=getattr(row, f"{key}_ya_sin") or 0,
                urgent_withdrawn=getattr(row, f"{key}_ya_retirados") or 0,
            )

        return [_stats(i) for i in range(len(windows))]

    async def count_return_stats(
        self,
        *,
        exclude_company_emails: frozenset[str] = frozenset(),
        window_days: int = 30,
        now: datetime | None = None,
    ) -> ShiftReturnStats:
        # Una fila por turno publicado (comercio, publicado, primera
        # confirmación) y el cálculo en Python: «publicó otro después de que
        # le funcionó» es una comparación entre filas del mismo comercio que
        # en SQL pide una autounión por ventana. Para el volumen de la beta
        # (miles de turnos) alcanza; si creciera, pasar a una consulta con
        # `MIN(first_confirmed_at)` por comercio y un EXISTS.
        stmt = select(
            ShiftModel.company_id, ShiftModel.published_at, ShiftModel.first_confirmed_at
        ).where(
            ShiftModel.published_at.is_not(None),
            _not_from_companies_of(exclude_company_emails),
        )
        rows = (await self._session.execute(stmt)).all()

        first_covered: dict[UUID, datetime] = {}
        publications: dict[UUID, list[datetime]] = {}
        for company_id, published_at, confirmed_at in rows:
            publications.setdefault(company_id, []).append(_utc_naive(published_at))
            if confirmed_at is not None:
                confirmed = _utc_naive(confirmed_at)
                if company_id not in first_covered or confirmed < first_covered[company_id]:
                    first_covered[company_id] = confirmed

        horizon = timedelta(days=window_days)
        # Sólo la cohorte madura: un comercio cuya primera confirmación fue
        # hace menos de `window_days` todavía no tuvo la ventana entera para
        # volver, y contarlo como «no volvió» bajaría el % por lo nuevo de la
        # muestra, no por falta de vuelta.
        cutoff = _utc_naive(now or datetime.now(timezone.utc)) - horizon
        mature = {cid: t0 for cid, t0 in first_covered.items() if t0 <= cutoff}
        returned = sum(
            1
            for company_id, t0 in mature.items()
            if any(t0 < p <= t0 + horizon for p in publications[company_id])
        )
        return ShiftReturnStats(sample_size=len(mature), returned=returned)

    async def count_finished_by_workers(
        self,
        worker_profile_ids: Sequence[UUID],
        *,
        position: WorkerSkill,
        company_id: UUID,
    ) -> dict[UUID, TurnosTerminados]:
        if not worker_profile_ids:
            return {}
        stmt = (
            select(
                ShiftModel.worker_profile_id,
                func.sum(case((ShiftModel.position == position.value, 1), else_=0)),
                func.sum(case((ShiftModel.company_id == company_id, 1), else_=0)),
            )
            .where(
                ShiftModel.worker_profile_id.in_(worker_profile_ids),
                ShiftModel.status.in_(
                    [ShiftStatus.FINALIZADO.value, ShiftStatus.PAGADO.value]
                ),
                or_(
                    ShiftModel.position == position.value,
                    ShiftModel.company_id == company_id,
                ),
            )
            .group_by(ShiftModel.worker_profile_id)
        )
        result = await self._session.execute(stmt)
        return {
            worker_id: TurnosTerminados(
                en_el_puesto=en_el_puesto or 0, en_el_comercio=en_el_comercio or 0
            )
            for worker_id, en_el_puesto, en_el_comercio in result.all()
        }


def _invitacion_to_entity(model: ShiftInvitationModel) -> InvitacionATurno:
    return InvitacionATurno(
        id=model.id,
        shift_id=model.shift_id,
        worker_profile_id=model.worker_profile_id,
        company_id=model.company_id,
        status=EstadoInvitacion(model.status),
        created_at=model.created_at,
        expires_at=model.expires_at,
        responded_at=model.responded_at,
        ronda_cerrada_at=model.ronda_cerrada_at,
    )


class SqlAlchemyInvitacionRepository(InvitacionRepository):
    """Adaptador de las invitaciones a turnos (ADR-0046)."""

    def __init__(self, session: AsyncSession) -> None:
        self._session = session

    async def add(self, invitacion: InvitacionATurno) -> InvitacionATurno:
        model = ShiftInvitationModel(
            id=invitacion.id,
            shift_id=invitacion.shift_id,
            worker_profile_id=invitacion.worker_profile_id,
            company_id=invitacion.company_id,
            status=invitacion.status.value,
            expires_at=invitacion.expires_at,
        )
        self._session.add(model)
        try:
            await self._session.commit()
        except IntegrityError as exc:
            await self._session.rollback()
            raise InvitacionDuplicadaError(str(invitacion.shift_id)) from exc
        await self._session.refresh(model)
        return _invitacion_to_entity(model)

    async def update(self, invitacion: InvitacionATurno) -> InvitacionATurno:
        model = await self._session.get(
            ShiftInvitationModel, invitacion.id, populate_existing=True
        )
        if model is None:
            raise ValueError("La invitación no existe")
        model.status = invitacion.status.value
        model.responded_at = invitacion.responded_at
        model.ronda_cerrada_at = invitacion.ronda_cerrada_at
        await self._session.commit()
        await self._session.refresh(model)
        return _invitacion_to_entity(model)

    async def get_by_id(self, invitacion_id: UUID) -> InvitacionATurno | None:
        model = await self._session.get(
            ShiftInvitationModel, invitacion_id, populate_existing=True
        )
        return _invitacion_to_entity(model) if model is not None else None

    async def get_by_shift_and_worker(
        self, shift_id: UUID, worker_profile_id: UUID
    ) -> InvitacionATurno | None:
        result = await self._session.execute(
            select(ShiftInvitationModel)
            .where(
                ShiftInvitationModel.shift_id == shift_id,
                ShiftInvitationModel.worker_profile_id == worker_profile_id,
            )
            .execution_options(populate_existing=True)
        )
        model = result.scalar_one_or_none()
        return _invitacion_to_entity(model) if model is not None else None

    async def list_by_shift(self, shift_id: UUID) -> list[InvitacionATurno]:
        result = await self._session.execute(
            select(ShiftInvitationModel)
            .where(ShiftInvitationModel.shift_id == shift_id)
            .order_by(ShiftInvitationModel.created_at)
            .execution_options(populate_existing=True)
        )
        return [_invitacion_to_entity(m) for m in result.scalars().all()]

    async def list_by_shift_ids(
        self, shift_ids: Sequence[UUID]
    ) -> dict[UUID, list[InvitacionATurno]]:
        grouped: dict[UUID, list[InvitacionATurno]] = {}
        for chunk in chunks(list(shift_ids)):
            result = await self._session.execute(
                select(ShiftInvitationModel).where(ShiftInvitationModel.shift_id.in_(chunk))
            )
            for model in result.scalars().all():
                grouped.setdefault(model.shift_id, []).append(_invitacion_to_entity(model))
        return grouped

    async def list_by_worker(
        self, worker_profile_id: UUID, *, since: datetime, limit: int = 50
    ) -> list[InvitacionATurno]:
        result = await self._session.execute(
            select(ShiftInvitationModel)
            .where(
                ShiftInvitationModel.worker_profile_id == worker_profile_id,
                ShiftInvitationModel.created_at >= since,
            )
            .order_by(ShiftInvitationModel.created_at.desc())
            .limit(limit)
        )
        return [_invitacion_to_entity(m) for m in result.scalars().all()]

    async def count_received_since(self, worker_profile_id: UUID, since: datetime) -> int:
        result = await self._session.execute(
            select(func.count())
            .select_from(ShiftInvitationModel)
            .where(
                ShiftInvitationModel.worker_profile_id == worker_profile_id,
                ShiftInvitationModel.created_at >= since,
            )
        )
        return int(result.scalar_one())

    async def shift_ids_con_ronda_abierta(self) -> list[UUID]:
        result = await self._session.execute(
            select(ShiftInvitationModel.shift_id)
            .where(
                ShiftInvitationModel.ronda_cerrada_at.is_(None),
                ShiftInvitationModel.status == EstadoInvitacion.PENDIENTE.value,
            )
            .distinct()
        )
        return list(result.scalars().all())

    async def bloquear_turno(self, shift_id: UUID) -> None:
        # En SQLite no emite nada (la base escribe de a uno).
        await self._session.execute(
            select(ShiftModel.id).where(ShiftModel.id == shift_id).with_for_update()
        )

    async def renovar_sin_contestar(
        self, shift_id: UUID, *, hasta: datetime, ahora: datetime
    ) -> list[InvitacionATurno]:
        result = await self._session.execute(
            update(ShiftInvitationModel)
            .where(
                ShiftInvitationModel.shift_id == shift_id,
                ShiftInvitationModel.status == EstadoInvitacion.PENDIENTE.value,
                ShiftInvitationModel.expires_at > ahora,
            )
            .values(expires_at=hasta)
            .returning(ShiftInvitationModel)
            .execution_options(synchronize_session=False, populate_existing=True)
        )
        renovadas = [_invitacion_to_entity(m) for m in result.scalars().all()]
        await self._session.commit()
        return renovadas

    async def cerrar_ronda(self, shift_id: UUID, cuando: datetime) -> bool:
        result = await self._session.execute(
            update(ShiftInvitationModel)
            .where(
                ShiftInvitationModel.shift_id == shift_id,
                ShiftInvitationModel.ronda_cerrada_at.is_(None),
            )
            .values(ronda_cerrada_at=cuando)
            .execution_options(synchronize_session=False)
        )
        await self._session.commit()
        return (result.rowcount or 0) > 0
