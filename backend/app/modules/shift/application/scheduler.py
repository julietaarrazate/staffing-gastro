"""Scheduler en proceso del ciclo de vida del turno.

Ocho chequeos independientes (más los que entran de afuera), un solo loop:

1. **Asistencia (ADR-0008):** turnos CONFIRMADO/EN_CAMINO sin check-in —
   antes del inicio, le recuerda al trabajador que avise al salir ("va en
   camino", `DEPARTURE_REMINDER_LEAD`); después, manda un recordatorio push
   de "¿ya llegaste?" una sola vez, o marca no-show automático si ya pasó el
   período de gracia.
2. **Escalada de urgencia:** turnos abiertos (PUBLICADO/BUSCANDO_PERSONAL)
   que no se cubren rápido — los marca `urgent` y avisa a un círculo más
   amplio de candidatos (`ShiftService.escalate_urgency`).
3. **Cobertura (ADR-0015):** turnos PUBLICADO/BUSCANDO_PERSONAL/ASIGNADO
   que nunca llegaron a CONFIRMADO y cuyo `start_at` + período de gracia ya
   pasó — se resuelven solos a NO_CUBIERTO. La ventana depende de `urgent`
   (30 min si el turno era urgente, 2 h si no) para que uno inmediato no
   quede colgado como si siguiera activo mucho después de su hora.
4. **Cierre (ADR-0008, decisión 24):** turnos CHECK_OUT que el comercio no
   cerró — a las 24 h de la salida se le recuerda una vez; a las 72 h Oído
   lo cierra solo (`run_finish_check`).
5. **"Disponible ahora" (ADR-0014):** perfiles de trabajador con esa posición
   prendida cuyo TTL ya venció — se apaga sola (`WorkerProfile.stop_available_now`).
   No es una regla de negocio, es minimización de datos: `is_available_now`
   ya la trata como vencida en cuanto pasa el TTL (el matching/mapa nunca la
   usan de más), este chequeo sólo borra la posición de la base en vez de
   dejarla ahí sin uso indefinidamente.
6. **Retención (2026-10-23):** borra las sesiones de refresh vencidas hace
   más de `REFRESH_SESSION_RETENTION` y las notificaciones **leídas** de más
   de `READ_NOTIFICATION_RETENTION`. Como mucho una vez cada
   `RETENTION_INTERVAL`; no agrega despertares propios (va colgada de las
   pasadas que ya ocurren, al menos cada `MAX_SLEEP`). En la misma pasada
   corren los pasos que entran de afuera (`retention_steps`); hoy uno: el
   barrido de dispositivos push de las cuentas con las sesiones revocadas
   (`notification/infrastructure/device_sweep_job.py`, 2026-11-18).
7. **Vencimiento del plan pago (ADR-0022):** sólo con el cobro de Mercado
   Pago prendido — avisa 3 días antes y el día que vence, y marca `vencida`
   después de los 3 días de gracia (`run_subscription_expiry_check`, vive en
   `subscription/infrastructure/expiry_job.py`).
8. **Invitaciones sin respuesta (ADR-0046):** cuando todas las invitaciones
   de una ronda vencieron o dijeron que no, un solo aviso al comercio
   (`run_invitation_round_check`). Despierta en el próximo vencimiento.
9. **Chequeos que entran de afuera (`extra_checks`):** `app/main.py` los
   pasa a `start_scheduler` para que este archivo no importe la
   infraestructura de otro módulo (candado de capas). Hoy uno: el borrado de
   los documentos de verificación que Cloudinary no pudo borrar al decidir
   (`verification/infrastructure/file_cleanup_job.py`, ADR-0021; con la
   cola vacía no agrega despertares). El refresco semanal de la copia de
   OpenStreetMap por barrio (`lead/infrastructure/place_snapshot_job.py`,
   ADR-0029) entraba por acá y está apagado desde el 2026-12-12.

Corre como un loop `asyncio` arrancado en el `lifespan` de FastAPI
(`app/main.py`) — no un servicio de Cron aparte: el plan free de Render sólo
tiene un web service (ver `render.yaml`), así que agregar infraestructura
nueva no es necesario ni gratis. Gateado a producción
(`settings.is_production`) para no correr durante los tests: el único test
que dispara el lifespan (`test_chat.py`, vía `TestClient`) no debe quedar
esperando un loop infinito ni tocando la base de datos de fondo.

**Despierta por deadline, no por reloj (incidente 2026-08-26, cuota de Neon).**
Antes el loop sondeaba la base cada 5 minutos las 24 horas, aunque no hubiera
nada que hacer — eso mantenía el cómputo de Neon despierto de noche y en horas
muertas y agotaba la cuota del plan free (detalle en `core/database.py`).
Ahora cada pasada calcula **cuándo** es la próxima acción real posible (el
recordatorio/no-show de un turno confirmado, la escalada de un turno recién
publicado) y **duerme hasta ese momento**, no un intervalo fijo. Si no hay
ningún turno pendiente, duerme hasta `MAX_SLEEP` (un latido de seguridad, no
un sondeo). Cuando aparece trabajo nuevo mientras duerme, `notify_scheduler()`
(`scheduler_signal.py`) lo despierta antes de tiempo. Efecto: la base sólo se
toca cuando de verdad hace falta, así que Neon puede suspenderse entre medio.

Un turno publicado para un día futuro ya no despierta nada cada 5 minutos: su
única deadline es la de su propia hora, y el loop duerme hasta ahí.

Al arrancar (y tras cada reinicio de Render, que borra el estado en memoria)
la primera pasada recorre la base y reconstruye la próxima deadline sola — no
hace falta persistir timers.
"""

import asyncio
import logging
from collections.abc import Awaitable, Callable, Sequence
from datetime import UTC, datetime, timedelta, timezone
from uuid import UUID

from app.core.config import settings
from app.core.database import AsyncSessionLocal
from app.core.dt import naive as _naive
from app.modules.shift.application.scheduler_signal import wait_for_wakeup
from app.modules.application.infrastructure.repositories import (
    SqlAlchemyShiftApplicationRepository,
)
from app.modules.company.infrastructure.repositories import (
    SqlAlchemyCompanyProfileRepository,
)
from app.modules.identity.infrastructure.repositories import (
    SqlAlchemyRefreshSessionRepository,
    SqlAlchemyUserRepository,
)
from app.modules.favorite.infrastructure.repositories import SqlAlchemyFavoriteRepository
from app.modules.matching.infrastructure.repositories import (
    SqlAlchemyCandidateRepository,
)
from app.modules.notification.infrastructure.null_email_sender import NullEmailSender
from app.modules.notification.infrastructure.repositories import (
    SqlAlchemyNotificationRepository,
)
from app.modules.shift.application.services import (
    AUTO_FINISH_DELAY,
    DEPARTURE_REMINDER_LEAD,
    FINISH_REMINDER_DELAY,
    ESCALATION_DELAY,
    coverage_deadline,
    NO_SHOW_GRACE_PERIOD,
    ShiftService,
)
from app.modules.shift.domain.entities import Shift
from app.modules.shift.domain.punctuality import recordatorio_pendiente
from app.modules.shift.domain.reconfirmacion import PasoReconfirmacion, paso_pendiente
from app.modules.shift.domain.exceptions import (
    InvalidShiftTransitionError,
    ShiftConcurrentModificationError,
)
from app.modules.shift.infrastructure.identidad import verificados_con
from app.modules.shift.infrastructure.repositories import (
    SqlAlchemyInvitacionRepository,
    SqlAlchemyShiftRepository,
)
from app.modules.subscription.infrastructure.expiry_job import (
    run_subscription_expiry_check,
)
from app.modules.subscription.infrastructure.repositories import (
    SqlAlchemySubscriptionRepository,
)
from app.modules.worker.infrastructure.repositories import (
    SqlAlchemyWorkerProfileRepository,
)

logger = logging.getLogger(__name__)


async def _act(action: Callable[[UUID], Awaitable[Shift]], shift_id: UUID) -> None:
    """Una acción automática sobre un turno, que puede perder contra un
    usuario: entre que la pasada listó el turno y actúa, el trabajador marcó
    llegada o el comercio lo canceló. Antes el scheduler decidía sobre su
    copia vieja y pisaba lo del usuario; ahora relee (`get_by_id`) y guarda
    con versión (ADR-0016). Si perdió, se saltea ESE turno —la próxima
    pasada decide con el estado nuevo— en vez de cortar la pasada entera."""
    try:
        await action(shift_id)
    except (ShiftConcurrentModificationError, InvalidShiftTransitionError) as exc:
        logger.info(
            "scheduler.skipped",
            extra={"shift_id": str(shift_id), "reason": type(exc).__name__},
        )

# Piso del sueño: aunque la próxima deadline sea "ya mismo", nunca se re-
# consulta la base más seguido que esto, para no girar en falso si un turno
# quedara al borde de su umbral. 30s de atraso sobre una escalada de 8
# minutos o un recordatorio de 20 es irrelevante (el sistema viejo llegaba
# hasta 5 minutos tarde).
MIN_SLEEP = timedelta(seconds=30)

# Techo del sueño: latido de seguridad. Aunque no haya ninguna deadline
# pendiente ni llegue ninguna señal, el loop se despierta al menos cada tanto
# para re-chequear — red de contención por si se perdiera una señal o el
# reloj diera un salto. Con la base dormida entre medio, despertarse ~cada 6h
# es intrascendente para la cuota (4 consultas/día, no 288).
MAX_SLEEP = timedelta(hours=6)

# Si un chequeo lanzó una excepción (ej. error transitorio de la base), no
# conviene dormir las 6h del techo: se reintenta pronto, como hacía el loop
# viejo cada 5 minutos.
ERROR_RETRY = timedelta(minutes=5)


def _earlier(a: datetime | None, b: datetime | None) -> datetime | None:
    """La más temprana de dos deadlines, ignorando las `None`."""
    if a is None:
        return b
    if b is None:
        return a
    return min(a, b)


def _seconds_until(next_deadline: datetime | None, *, had_error: bool) -> float:
    """Cuánto dormir hasta la próxima deadline, acotado a [MIN_SLEEP, MAX_SLEEP]
    (o a ERROR_RETRY si la pasada falló)."""
    if next_deadline is None:
        base = MAX_SLEEP.total_seconds()
    else:
        remaining = (next_deadline - _naive(datetime.now(timezone.utc))).total_seconds()
        base = min(max(remaining, MIN_SLEEP.total_seconds()), MAX_SLEEP.total_seconds())
    if had_error:
        base = min(base, ERROR_RETRY.total_seconds())
    return base


def _build_service(session) -> ShiftService:
    return ShiftService(
        shifts=SqlAlchemyShiftRepository(session),
        workers=SqlAlchemyWorkerProfileRepository(session),
        companies=SqlAlchemyCompanyProfileRepository(session),
        notifications=SqlAlchemyNotificationRepository(session),
        applications=SqlAlchemyShiftApplicationRepository(session),
        subscriptions=SqlAlchemySubscriptionRepository(session),
        users=SqlAlchemyUserRepository(session),
        email_sender=NullEmailSender(),
        # Sin esto `escalate_urgency` no podría avisar a nadie (mismo puerto
        # que habilita el aviso al publicar, ver `get_shift_service`).
        candidates=SqlAlchemyCandidateRepository(session),
        favorites=SqlAlchemyFavoriteRepository(session),
        reconfirmacion_activa=settings.reconfirmacion_enabled,
        # La escalada reserva una parte del cupo para gente nueva verificada
        # (`domain/cupo_de_avisos.py`): sin este puerto serían los 40 mejores
        # por ranking y nada más.
        identity_verified=verificados_con(session),
        invitaciones=SqlAlchemyInvitacionRepository(session),
    )


async def run_attendance_check() -> datetime | None:
    """Una pasada del chequeo de asistencia. Público para poder testearlo
    sin el loop.

    Devuelve la próxima deadline FUTURA que este chequeo conoce (la más
    temprana entre los recordatorios y no-shows todavía pendientes), o `None`
    si no queda nada por vigilar. El loop la usa para saber hasta cuándo
    dormir. La lógica de acción (recordatorios de llegada de `punctuality.py`,
    no-show a `NO_SHOW_GRACE_PERIOD`) es idéntica a la de antes — sólo se
    agrega el cálculo de la próxima deadline."""
    async with AsyncSessionLocal() as session:
        service = _build_service(session)
        now = _naive(datetime.now(timezone.utc))
        shifts = await service.list_shifts_awaiting_checkin()
        next_deadline: datetime | None = None
        for shift in shifts:
            start = _naive(shift.start_at)
            # Desde cuándo se espera a la persona: el inicio o, si confirmó
            # con el turno ya empezado (el reemplazo de un turno reofrecido,
            # U080), el momento en que confirmó. A quien lo toma a las 21:10
            # no se le cuenta la ausencia desde las 20:00.
            expected = _naive(shift.expected_from)
            no_show_at = expected + NO_SHOW_GRACE_PERIOD
            elapsed = now - expected
            if elapsed >= NO_SHOW_GRACE_PERIOD:
                await _act(service.auto_mark_no_show, shift.id)
                # Se resolvió (salió de CONFIRMADO/EN_CAMINO): no aporta deadline.
                continue
            # Recordatorio de salida («va en camino»), sólo antes del inicio y
            # si no lo recibió ni salió ya. «Ya salió» es estar compartiendo
            # ahora o haberle avisado ya al comercio (`en_route_announced_at`):
            # quien salió y dejó de compartir (U072) borró su posición, pero
            # no hay que recordarle que avise.
            if (
                now < start
                and shift.departure_reminder_sent_at is None
                and shift.en_route_at is None
                and shift.en_route_announced_at is None
            ):
                departure_at = start - DEPARTURE_REMINDER_LEAD
                if now >= departure_at:
                    await _act(service.send_departure_reminder, shift.id)
                else:
                    next_deadline = _earlier(next_deadline, departure_at)
            # Recordatorios de llegada (puntualidad real): 10 minutos antes, a
            # la hora y 5 minutos después; con el segundo se entera el comercio.
            paso, proxima = recordatorio_pendiente(
                expected,
                shift.checkin_reminder_step,
                now,
                taken_after_start=shift.taken_after_start,
            )
            if paso is not None:
                await _act(
                    lambda shift_id, paso=paso: service.send_checkin_reminder(shift_id, paso),
                    shift.id,
                )
                # Si la acción perdió contra un usuario (`_act` la saltea), no
                # hay que esperar hasta el próximo recordatorio para reintentar:
                # se vuelve a mirar enseguida (el piso `MIN_SLEEP` evita girar).
                next_deadline = _earlier(next_deadline, now)
            # Lo próximo que le puede tocar: otro recordatorio o la ausencia.
            next_deadline = _earlier(next_deadline, proxima or no_show_at)
        return next_deadline


async def run_reconfirmation_check() -> datetime | None:
    """Una pasada de la reconfirmación antes del turno (ADR-0031, P3): a las
    24 y a las 3 horas le pregunta a quien confirmó si sigue yendo, y a las 2
    horas le avisa al comercio si no contestó nunca. Apagada
    (`settings.reconfirmacion_enabled`) no hace nada.

    Devuelve la próxima deadline futura que conoce, como los demás chequeos."""
    if not settings.reconfirmacion_enabled:
        return None
    async with AsyncSessionLocal() as session:
        service = _build_service(session)
        now = _naive(datetime.now(timezone.utc))
        next_deadline: datetime | None = None
        for shift in await service.list_shifts_awaiting_checkin():
            paso, proxima = paso_pendiente(shift, now)
            if paso is PasoReconfirmacion.ALERTA_AL_COMERCIO:
                await _act(service.alert_not_reconfirmed, shift.id)
            elif paso is not None:
                await _act(
                    lambda shift_id, paso=paso: service.send_reconfirmation_request(
                        shift_id, paso
                    ),
                    shift.id,
                )
            next_deadline = _earlier(next_deadline, proxima)
        return next_deadline


async def run_escalation_check() -> datetime | None:
    """Una pasada del chequeo de escalada de urgencia. Público para poder
    testearlo sin el loop.

    Devuelve la próxima deadline de escalada FUTURA (el `published_at +
    ESCALATION_DELAY` más temprano entre los turnos abiertos sin escalar), o
    `None`. La lógica de acción es idéntica a la de antes."""
    async with AsyncSessionLocal() as session:
        service = _build_service(session)
        now = _naive(datetime.now(timezone.utc))
        shifts = await service.list_shifts_awaiting_escalation()
        next_deadline: datetime | None = None
        event_shifts: list[Shift] = []
        for shift in shifts:
            if shift.published_at is None:
                continue
            escalate_at = _naive(shift.published_at) + ESCALATION_DELAY
            if now >= escalate_at:
                if shift.event_id is None:
                    await _act(service.escalate_urgency, shift.id)
                else:
                    # Cada puesto sube a urgente, pero el aviso sale una sola
                    # vez por evento y por persona (U086), al terminar la pasada.
                    try:
                        event_shifts.append(
                            await service.escalate_urgency(shift.id, notify=False)
                        )
                    except (ShiftConcurrentModificationError, InvalidShiftTransitionError) as exc:
                        logger.info(
                            "scheduler.skipped",
                            extra={"shift_id": str(shift.id), "reason": type(exc).__name__},
                        )
            else:
                next_deadline = _earlier(next_deadline, escalate_at)
        await service.notify_event_escalation(event_shifts)
        return next_deadline


async def run_coverage_check() -> datetime | None:
    """Una pasada del chequeo de cobertura (ADR-0015). Público para poder
    testearlo sin el loop.

    Devuelve la próxima deadline de cobertura FUTURA (el `start_at` + su
    período de gracia más temprano entre los turnos todavía sin resolver), o
    `None`. La ventana de gracia depende de `shift.urgent`: corta
    (`NOT_COVERED_GRACE_URGENT`) si el turno era urgente —el comercio
    necesita saber rápido si quedó sin cubrir—, normal
    (`NOT_COVERED_GRACE_NORMAL`, mismo valor que `NO_SHOW_GRACE_PERIOD`) si
    no. Un turno reofrecido (U080) se espera mientras le queden 2 horas de
    horario (`offered_until`, ver `coverage_deadline`)."""
    async with AsyncSessionLocal() as session:
        service = _build_service(session)
        now = _naive(datetime.now(timezone.utc))
        shifts = await service.list_shifts_awaiting_coverage_check()
        next_deadline: datetime | None = None
        for shift in shifts:
            deadline = coverage_deadline(shift)
            if now >= deadline:
                await _act(service.mark_not_covered, shift.id)
            else:
                next_deadline = _earlier(next_deadline, deadline)
        return next_deadline


async def run_invitation_round_check() -> datetime | None:
    """Invitaciones a un turno (ADR-0046): cuando todas las de una ronda
    vencieron o dijeron que no sin que nadie acepte, UN aviso al comercio.
    Devuelve el próximo vencimiento de una invitación que sigue esperando."""
    async with AsyncSessionLocal() as session:
        return await _build_service(session).avisar_rondas_sin_respuesta()


async def run_finish_check() -> datetime | None:
    """Una pasada del chequeo de cierre (ADR-0008, decisión 24). Público para
    poder testearlo sin el loop.

    Turnos CHECK_OUT que el comercio no cerró: a `FINISH_REMINDER_DELAY` de
    `check_out_at` se le recuerda una sola vez; a `AUTO_FINISH_DELAY` Oído lo
    cierra solo. Devuelve la próxima deadline FUTURA (el recordatorio o el
    cierre pendiente más temprano), o `None`.

    No hace falta despertar el loop al marcar la salida: el primer umbral
    está a un día y el loop nunca duerme más de `MAX_SLEEP` (6 h), así que la
    pasada siguiente ya lo ve a tiempo."""
    async with AsyncSessionLocal() as session:
        service = _build_service(session)
        now = _naive(datetime.now(timezone.utc))
        shifts = await service.list_shifts_awaiting_finish()
        next_deadline: datetime | None = None
        for shift in shifts:
            if shift.check_out_at is None:
                continue
            checked_out = _naive(shift.check_out_at)
            reminder_at = checked_out + FINISH_REMINDER_DELAY
            finish_at = checked_out + AUTO_FINISH_DELAY
            if now >= finish_at:
                await _act(service.auto_finish, shift.id)
                # Se cerró (o lo cerró el comercio): no aporta deadline.
                continue
            if shift.finish_reminder_sent_at is None:
                if now < reminder_at:
                    next_deadline = _earlier(next_deadline, reminder_at)
                    continue
                await _act(service.send_finish_reminder, shift.id)
            # Ya recordado: su próxima (y última) deadline es el cierre.
            next_deadline = _earlier(next_deadline, finish_at)
        return next_deadline


async def run_available_now_cleanup() -> datetime | None:
    """Una pasada de limpieza de "Disponible ahora" (ADR-0014). Público para
    poder testearlo sin el loop.

    Devuelve la próxima deadline de vencimiento FUTURA (el `available_now_until`
    más temprano entre los perfiles todavía vigentes), o `None`. Minimización
    de datos, no una regla de negocio: `WorkerProfile.is_available_now` ya
    trata como apagado a quien venció, esto sólo borra la posición vieja de
    la base en vez de dejarla ahí sin uso."""
    async with AsyncSessionLocal() as session:
        workers = SqlAlchemyWorkerProfileRepository(session)
        now = _naive(datetime.now(timezone.utc))
        profiles = await workers.list_with_available_now_set()
        next_deadline: datetime | None = None
        for profile in profiles:
            deadline = _naive(profile.available_now_until)
            if now >= deadline:
                profile.stop_available_now()
                await workers.update(profile)
            else:
                next_deadline = _earlier(next_deadline, deadline)
        return next_deadline


# Retención (2026-10-23). Reglas conservadoras a propósito:
# - Sesión de refresh: se borra 7 días DESPUÉS de vencer. Vencida ya no sirve
#   (el JWT del refresh vence a la vez que la fila, así que presentarlo falla
#   antes de buscar la sesión); el margen deja una semana para mirar un
#   incidente. Las revocadas que todavía no vencieron NO se tocan: son las que
#   detectan el reuso de un token robado (ADR-0002).
# - Notificación: sólo las LEÍDAS y de más de 90 días. Una no leída nunca se
#   borra, por vieja que sea.
REFRESH_SESSION_RETENTION = timedelta(days=7)
READ_NOTIFICATION_RETENTION = timedelta(days=90)
# Borrar es barato pero no hace falta en cada pasada: una vez por día alcanza.
RETENTION_INTERVAL = timedelta(hours=24)
_last_retention_run: datetime | None = None


# Un paso de retención que entra de afuera (`retention_steps`): borra lo suyo
# y devuelve cuánto borró.
RetentionStep = Callable[[], Awaitable[int]]


async def run_retention_cleanup(
    *, force: bool = False, extra_steps: Sequence[RetentionStep] = ()
) -> datetime | None:
    """Una pasada de retención. Público para poder testearlo sin el loop.

    Corre como mucho una vez cada `RETENTION_INTERVAL` (`force` lo saltea, para
    tests). Devuelve siempre `None`: no es una deadline que justifique
    despertar la base, se aprovecha la próxima pasada del loop.

    `extra_steps` son los borrados de otros módulos (los pasa `app/main.py`).
    Si uno falla se registra y la pasada se da por hecha igual: lo reintenta
    la de mañana, no cada pocos minutos (cuota de Neon)."""
    global _last_retention_run
    now = datetime.now(UTC)
    if (
        not force
        and _last_retention_run is not None
        and now - _last_retention_run < RETENTION_INTERVAL
    ):
        return None
    # Los pasos de afuera van ANTES de borrar las sesiones vencidas: el
    # barrido de dispositivos decide mirando esas filas, y una sesión revocada
    # que esta misma pasada va a borrar tiene que alcanzar a verla.
    extra_deleted: dict[str, int] = {}
    for step in extra_steps:
        name = getattr(step, "__name__", "paso")
        try:
            extra_deleted[name] = await step()
        except Exception:
            logger.exception("Error en el paso de retención %s", name)
    async with AsyncSessionLocal() as session:
        sessions_deleted = await SqlAlchemyRefreshSessionRepository(
            session
        ).delete_expired_before(now - REFRESH_SESSION_RETENTION)
        notifications_deleted = await SqlAlchemyNotificationRepository(
            session
        ).delete_read_before(now - READ_NOTIFICATION_RETENTION)
    _last_retention_run = now
    logger.info(
        "scheduler.retention",
        extra={
            "refresh_sessions_deleted": sessions_deleted,
            "notifications_deleted": notifications_deleted,
            "extra_steps_deleted": extra_deleted,
        },
    )
    return None


# Un chequeo que entra de afuera (`extra_checks`): devuelve su próxima
# deadline (naive UTC) o `None`, como los de acá.
Check = Callable[[], Awaitable[datetime | None]]


async def scheduler_loop(
    extra_checks: Sequence[Check] = (), retention_steps: Sequence[RetentionStep] = ()
) -> None:
    """Loop infinito: corre los chequeos y duerme hasta la próxima deadline.

    En vez de un intervalo fijo, cada pasada calcula la deadline más temprana
    entre los chequeos y duerme hasta ahí (acotado a [MIN_SLEEP,
    MAX_SLEEP]), despertable antes por `notify_scheduler()` cuando entra
    trabajo nuevo.

    Los errores de una pasada no matan el loop (best-effort, mismo criterio
    que el resto de las tareas de fondo del repo, ej. el push best-effort de
    `SqlAlchemyNotificationRepository`) — se logean, se reintenta pronto
    (`ERROR_RETRY`) y un chequeo que falla no bloquea a los otros."""
    while True:
        next_deadline: datetime | None = None
        had_error = False
        try:
            next_deadline = _earlier(next_deadline, await run_attendance_check())
        except Exception:
            had_error = True
            logger.exception("Error en el chequeo de asistencia")
        try:
            next_deadline = _earlier(next_deadline, await run_reconfirmation_check())
        except Exception:
            had_error = True
            logger.exception("Error en el chequeo de reconfirmación")
        try:
            next_deadline = _earlier(next_deadline, await run_escalation_check())
        except Exception:
            had_error = True
            logger.exception("Error en el chequeo de escalada de urgencia")
        try:
            next_deadline = _earlier(next_deadline, await run_coverage_check())
        except Exception:
            had_error = True
            logger.exception("Error en el chequeo de cobertura")
        try:
            next_deadline = _earlier(next_deadline, await run_invitation_round_check())
        except Exception:
            had_error = True
            logger.exception("Error en el chequeo de invitaciones sin respuesta")
        try:
            next_deadline = _earlier(next_deadline, await run_finish_check())
        except Exception:
            had_error = True
            logger.exception("Error en el chequeo de cierre de turnos")
        try:
            next_deadline = _earlier(next_deadline, await run_available_now_cleanup())
        except Exception:
            had_error = True
            logger.exception('Error en la limpieza de "Disponible ahora"')
        try:
            next_deadline = _earlier(next_deadline, await run_subscription_expiry_check())
        except Exception:
            had_error = True
            logger.exception("Error en el chequeo de vencimiento de planes")
        try:
            await run_retention_cleanup(extra_steps=retention_steps)
        except Exception:
            had_error = True
            logger.exception("Error en la limpieza de retención")
        for check in extra_checks:
            try:
                next_deadline = _earlier(next_deadline, await check())
            except Exception:
                had_error = True
                logger.exception("Error en el chequeo %s", getattr(check, "__name__", check))
        await wait_for_wakeup(_seconds_until(next_deadline, had_error=had_error))


def start_scheduler(
    extra_checks: Sequence[Check] = (), retention_steps: Sequence[RetentionStep] = ()
) -> asyncio.Task | None:
    """Arranca el loop como task de fondo, sólo en producción.

    En desarrollo/tests (`settings.is_production` False) es un no-op, mismo
    patrón "flag por ausencia" que el resto del repo (Sentry, VAPID, Google,
    Resend) — nunca corre en `pytest` ni en un entorno local sin querer."""
    if not settings.is_production:
        return None
    return asyncio.create_task(scheduler_loop(extra_checks, retention_steps))
