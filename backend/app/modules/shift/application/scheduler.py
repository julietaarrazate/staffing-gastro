"""Scheduler en proceso del ciclo de vida del turno.

Diez chequeos independientes (más los que entran de afuera), un solo loop:

1. **Asistencia (ADR-0008):** turnos CONFIRMADO/EN_CAMINO sin check-in —
   antes del inicio, le recuerda al trabajador que avise al salir ("va en
   camino", `DEPARTURE_REMINDER_LEAD`); después, manda un recordatorio push
   de "¿ya llegaste?" una sola vez, o marca no-show automático si ya pasó el
   período de gracia.
2. **Plazo para confirmar (ADR-0053):** turnos ASIGNADO — a mitad del plazo se
   le recuerda a la persona elegida que confirme; cumplido, el turno vuelve a
   buscar personal y se le avisa al comercio (`run_confirmation_check`). Va
   antes que los dos que siguen: lo que reabre lo miran ellos en la misma
   pasada.
3. **Seguir buscando (ADR-0054):** turnos abiertos (PUBLICADO/
   BUSCANDO_PERSONAL) que nadie tomó — a los 8 minutos y 6 horas antes de
   empezar se le avisa a más gente, y 6 horas antes pasan a `urgent`
   (`ShiftService.seguir_buscando`).
4. **Cobertura (ADR-0015):** turnos PUBLICADO/BUSCANDO_PERSONAL/ASIGNADO
   que nunca llegaron a CONFIRMADO y cuyo `start_at` + período de gracia ya
   pasó — se resuelven solos a NO_CUBIERTO. La ventana depende de si se pidió
   para ya (30 min si era así, 2 h si no) para que uno inmediato no quede
   colgado como si siguiera activo mucho después de su hora.
5. **Salida sin marcar (ADR-0053):** turnos con la llegada marcada y el
   horario cumplido — a los 15 minutos se les avisa a los dos; a las 12 horas
   la marca Oído (`run_check_out_check`).
6. **Cierre (ADR-0008, decisión 24):** turnos CHECK_OUT que el comercio no
   cerró — a las 24 h de la salida se le recuerda una vez; a las 72 h Oído
   lo cierra solo (`run_finish_check`).
7. **"Disponible ahora" (ADR-0014 y ADR-0062):** perfiles de trabajador con
   esa posición prendida. Quince minutos antes de que venza se le pregunta a
   la persona «¿Seguís disponible?», una sola vez; cuando el TTL venció, se
   apaga sola (`WorkerProfile.stop_available_now`). Apagarla no es una regla
   de negocio, es minimización de datos: `is_available_now` ya la trata como
   vencida en cuanto pasa el TTL (el matching/mapa nunca la usan de más),
   este chequeo sólo borra la posición de la base en vez de dejarla ahí sin
   uso indefinidamente.
8. **Retención (2026-10-23):** borra las sesiones de refresh vencidas hace
   más de `REFRESH_SESSION_RETENTION` y las notificaciones **leídas** de más
   de `READ_NOTIFICATION_RETENTION`. Como mucho una vez cada
   `RETENTION_INTERVAL`; no agrega despertares propios (va colgada de las
   pasadas que ya ocurren, al menos cada `MAX_SLEEP`). En la misma pasada
   corren los pasos que entran de afuera (`retention_steps`); hoy uno: el
   barrido de dispositivos push de las cuentas con las sesiones revocadas
   (`notification/infrastructure/device_sweep_job.py`, 2026-11-18).
9. **Vencimiento del plan pago (ADR-0022):** sólo con el cobro de Mercado
   Pago prendido — avisa 3 días antes y el día que vence, y marca `vencida`
   después de los 3 días de gracia (`run_subscription_expiry_check`, vive en
   `subscription/infrastructure/expiry_job.py`).
10. **Invitaciones sin respuesta (ADR-0046):** cuando todas las invitaciones
   de una ronda vencieron o dijeron que no, un solo aviso al comercio
   (`run_invitation_round_check`). Despierta en el próximo vencimiento.
11. **Chequeos que entran de afuera (`extra_checks`):** `app/main.py` los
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
recordatorio/no-show de un turno confirmado, otra tanda de avisos de uno que
sigue sin nadie) y **duerme hasta ese momento**, no un intervalo fijo. Si no hay
ningún turno pendiente, duerme hasta `MAX_SLEEP` (un latido de seguridad, no
un sondeo). Cuando aparece trabajo nuevo mientras duerme, `notify_scheduler()`
(`scheduler_signal.py`) lo despierta antes de tiempo. Efecto: la base sólo se
toca cuando de verdad hace falta, así que Neon puede suspenderse entre medio.

Un turno publicado para un día futuro ya no despierta nada cada 5 minutos: su
única deadline es la de su propia hora, y el loop duerme hasta ahí.

Al arrancar (y tras cada reinicio de Render, que borra el estado en memoria)
la primera pasada recorre la base y reconstruye la próxima deadline sola — no
hace falta persistir timers.

**Nada lo para (auditoría previa a la beta, 2026-12-23).** Tres defensas, de
adentro hacia afuera:

- Cada turno falla por separado (`_act`): el que da error se registra, se
  reintenta más tarde y no deja sin atender a los que vienen después.
- Cada chequeo falla por separado y tiene un tope de tiempo (`_correr`): uno
  roto o colgado no frena a los otros. Y si falla la cuenta de cuánto dormir,
  el loop sigue igual.
- Si a pesar de todo se para, se nota: deja de latir (`scheduler_signal.latir`)
  y `/health/db` contesta 503, que es lo que mira el monitor.

Los reintentos se espacian (5, 10, 20 minutos y de ahí cada media hora): un
error que no se arregla solo no puede tener a la base despierta todo el día.
"""

import asyncio
import logging
from collections.abc import Awaitable, Callable, Sequence
from datetime import UTC, datetime, timedelta, timezone
from uuid import UUID

from app.core.config import settings
from app.core.database import AsyncSessionLocal
from app.core.dt import naive as _naive
from app.core.tz import format_duracion, to_art
from app.modules.shift.application.scheduler_signal import (
    latir,
    notify_scheduler,
    wait_for_wakeup,
)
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
from app.modules.notification.domain.entities import Notification
from app.modules.notification.domain.value_objects import NotificationType
from app.modules.notification.infrastructure.admin_alerts import SqlAlchemyAdminAlerts
from app.modules.notification.infrastructure.null_email_sender import NullEmailSender
from app.modules.notification.infrastructure.repositories import (
    SqlAlchemyNotificationRepository,
)
from app.modules.notification.infrastructure.resend_email_sender import ResendEmailSender
from app.modules.shift.application.services import (
    AUTO_FINISH_DELAY,
    DEPARTURE_REMINDER_LEAD,
    FINISH_REMINDER_DELAY,
    coverage_deadline,
    NO_SHOW_GRACE_PERIOD,
    ShiftService,
)
from app.modules.shift.domain.plazo_de_respuesta import (
    PasoDeConfirmacion,
    paso_de_confirmacion,
)
from app.modules.shift.domain.problema import ESPERA_PARA_COMPLETAR, se_cierra_solo_el
from app.modules.shift.domain.punctuality import (
    ESPERA_MINIMA_ANTES_DE_REVISAR,
    RECORDATORIO_DE_LLEGADA_AVISADA,
    recordatorio_pendiente,
)
from app.modules.shift.domain.reconfirmacion import PasoReconfirmacion, paso_pendiente
from app.modules.shift.domain.salida import PasoDeSalida, paso_de_salida
from app.modules.shift.domain.exceptions import (
    InvalidShiftTransitionError,
    ShiftConcurrentModificationError,
)
from app.modules.shift.infrastructure.identidad import verificados_con
from app.modules.shift.infrastructure.support_gateway import SupportPaymentReportOpener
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
from app.modules.worker.domain.entities import (
    AVAILABLE_NOW_ASK_BEFORE,
    AVAILABLE_NOW_TTL,
    WorkerProfile,
)
from app.modules.worker.infrastructure.repositories import (
    SqlAlchemyWorkerProfileRepository,
)

logger = logging.getLogger(__name__)


# Cuántas veces seguidas falló cada acción sobre cada turno (o perfil), para
# espaciar el reintento. Va por acción porque varios chequeos miran el mismo
# turno: el que anda no puede borrar la cuenta del que falla. En memoria a
# propósito: tras un reinicio se prueba de nuevo ya.
_fallos_seguidos: dict[tuple[str, UUID], int] = {}


async def _act(
    session, action: Callable[[UUID], Awaitable[object]], id_: UUID
) -> datetime | None:
    """Una acción automática sobre un turno, que puede perder contra un
    usuario: entre que la pasada listó el turno y actúa, el trabajador marcó
    llegada o el comercio lo canceló. Antes el scheduler decidía sobre su
    copia vieja y pisaba lo del usuario; ahora relee (`get_by_id`) y guarda
    con versión (ADR-0016). Si perdió, se saltea ESE turno —la próxima
    pasada decide con el estado nuevo— en vez de cortar la pasada entera.

    Con cualquier otro error pasa lo mismo: se registra, se limpia la sesión
    (la comparte toda la pasada, y una transacción rota haría fallar también a
    los que siguen) y se va al próximo. Devuelve cuándo volver a intentarlo, o
    `None` si no hace falta."""
    clave = (getattr(action, "__qualname__", ""), id_)
    try:
        await action(id_)
    except (ShiftConcurrentModificationError, InvalidShiftTransitionError) as exc:
        logger.info(
            "scheduler.skipped",
            extra={"shift_id": str(id_), "reason": type(exc).__name__},
        )
    except Exception:
        fallos = _fallos_seguidos[clave] = _fallos_seguidos.get(clave, 0) + 1
        logger.exception(
            "scheduler.item_failed",
            extra={"item_id": str(id_), "action": clave[0], "failures": fallos},
        )
        await session.rollback()
        return _naive(datetime.now(UTC)) + _espera_de_reintento(fallos)
    _fallos_seguidos.pop(clave, None)
    return None


# Piso del sueño: aunque la próxima deadline sea "ya mismo", nunca se re-
# consulta la base más seguido que esto, para no girar en falso si un turno
# quedara al borde de su umbral. 30s de atraso sobre una espera de 8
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

# Si sigue fallando, el reintento se espacia hasta este techo. Cada pasada
# despierta a la base: reintentar cada 5 minutos algo que no se arregla solo
# la deja prendida día y noche (así se agotó el cupo de Neon el 2026-08-26).
# Media hora es lo que ya la despierta el monitor de `/health/db`.
MAX_ERROR_RETRY = timedelta(minutes=30)

# Ningún chequeo necesita tanto: es para cortar uno que quedó esperando algo
# que no va a llegar (una conexión, un servicio de afuera), que si no frena al
# loop entero sin dar ningún error.
CHECK_TIMEOUT = timedelta(minutes=10)


# Una pasada más, a los pocos minutos de arrancar. Al publicar una versión,
# el servidor anterior sigue atendiendo unos segundos: lo que se publica o se
# asigna ahí despierta a SU reloj, que está por apagarse, y no al de este
# proceso, que ya miró la base. Sin este repaso, la segunda tanda de avisos,
# el recordatorio de confirmar o el cierre de ese turno esperaban hasta el
# próximo despertar (hasta `MAX_SLEEP`). Es una pasada por arranque.
REPASO_TRAS_ARRANCAR = timedelta(minutes=3)


def _espera_de_reintento(fallos: int) -> timedelta:
    """5, 10 y 20 minutos; después, cada media hora."""
    return min(ERROR_RETRY * 2 ** min(fallos - 1, 6), MAX_ERROR_RETRY)


def _earlier(a: datetime | None, b: datetime | None) -> datetime | None:
    """La más temprana de dos deadlines, ignorando las `None`. Las lleva a la
    misma forma: comparar una con zona (como las devuelve Postgres) con otra
    sin zona es un `TypeError`, y los tests en SQLite no lo ven."""
    momentos = [_naive(m) for m in (a, b) if m is not None]
    return min(momentos) if momentos else None


def _seconds_until(
    next_deadline: datetime | None, *, had_error: bool, failures: int = 1
) -> float:
    """Cuánto dormir hasta la próxima deadline, acotado a [MIN_SLEEP, MAX_SLEEP]
    (o a la espera del reintento si la pasada falló; `failures` es cuántas
    seguidas van)."""
    if next_deadline is None:
        base = MAX_SLEEP.total_seconds()
    else:
        remaining = (_naive(next_deadline) - _naive(datetime.now(UTC))).total_seconds()
        base = min(max(remaining, MIN_SLEEP.total_seconds()), MAX_SLEEP.total_seconds())
    if had_error:
        base = min(base, _espera_de_reintento(failures).total_seconds())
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
        # Sin esto `seguir_buscando` no podría avisar a nadie (mismo puerto
        # que habilita el aviso al publicar, ver `get_shift_service`).
        candidates=SqlAlchemyCandidateRepository(session),
        favorites=SqlAlchemyFavoriteRepository(session),
        reconfirmacion_activa=settings.reconfirmacion_enabled,
        # Cada tanda reserva una parte del cupo para gente nueva verificada
        # (`domain/cupo_de_avisos.py`): sin este puerto serían los 40 mejores
        # por ranking y nada más.
        identity_verified=verificados_con(session),
        invitaciones=SqlAlchemyInvitacionRepository(session),
        # Para terminar un aviso de problema que quedó a medias
        # (`complete_problem_report`, ADR-0057): abre la consulta de Soporte.
        payment_reports=SupportPaymentReportOpener(session),
        # Una tanda que no encuentra a nadie se le avisa a la administración,
        # con el mail de verdad: el de arriba es mudo a propósito.
        admin_alerts=SqlAlchemyAdminAlerts(
            session,
            ResendEmailSender(settings) if settings.resend_api_key else NullEmailSender(),
        ),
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
            if shift.arrival_report_pending:
                # Avisó que llegó sin ubicación (ADR-0061): no le tocan los
                # recordatorios de llegada ni la ausencia automática.
                next_deadline = _earlier(
                    next_deadline,
                    await _llegada_avisada(session, service, shift, now, expected),
                )
                continue
            no_show_at = expected + NO_SHOW_GRACE_PERIOD
            elapsed = now - expected
            espera = shift.no_show_blocked_until
            if espera is not None and now < _naive(espera) and elapsed >= NO_SHOW_GRACE_PERIOD:
                # El comercio acaba de decir «Todavía no llegó» a un aviso
                # (ADR-0061) y a la persona se le dio un rato para marcar o
                # avisar de nuevo: la ausencia espera a que ese rato termine.
                # No debería darse (el aviso sólo se borra con ese margen por
                # delante), pero el reloj no es quien lo rompe.
                next_deadline = _earlier(next_deadline, _naive(espera))
                continue
            if elapsed >= NO_SHOW_GRACE_PERIOD:
                # Se resolvió (salió de CONFIRMADO/EN_CAMINO): no aporta deadline,
                # salvo que haya fallado y toque reintentar.
                next_deadline = _earlier(
                    next_deadline, await _act(session, service.auto_mark_no_show, shift.id)
                )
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
                    next_deadline = _earlier(
                        next_deadline,
                        await _act(session, service.send_departure_reminder, shift.id),
                    )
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
                reintento = await _act(
                    session,
                    lambda shift_id, paso=paso: service.send_checkin_reminder(shift_id, paso),
                    shift.id,
                )
                # Si la acción perdió contra un usuario (`_act` la saltea), no
                # hay que esperar hasta el próximo recordatorio para reintentar:
                # se vuelve a mirar enseguida (el piso `MIN_SLEEP` evita girar).
                # Si falló por otra cosa, cuando diga `_act`.
                next_deadline = _earlier(next_deadline, reintento or now)
            # Lo próximo que le puede tocar: otro recordatorio o la ausencia.
            next_deadline = _earlier(next_deadline, proxima or no_show_at)
        return next_deadline


async def _llegada_avisada(
    session, service: ShiftService, shift, now: datetime, expected: datetime
) -> datetime | None:
    """Lo que le toca a un turno cuya persona avisó que llegó sin ubicación
    (ADR-0061), y cuándo volver a mirarlo: un recordatorio al comercio que no
    contestó; el pase a revisión de la administración a la hora en que hubiera
    caído la ausencia automática (nunca antes de `ESPERA_MINIMA_ANTES_DE_REVISAR`
    desde el aviso); y, si nadie lo resuelve, el cierre solo."""
    assert shift.arrival_reported_at is not None
    cierra = shift.arrival_review_closes_at
    if cierra is not None:
        cierra = _naive(cierra)
        if now < cierra:
            return cierra
        return await _act(session, service.close_unresolved_arrival, shift.id)
    avisado = _naive(shift.arrival_reported_at)
    proxima: datetime | None = None
    if shift.arrival_report_reminder_sent_at is None:
        recordar = avisado + RECORDATORIO_DE_LLEGADA_AVISADA
        if now < recordar:
            proxima = recordar
        else:
            proxima = await _act(session, service.send_arrival_report_reminder, shift.id)
    revisar = max(expected + NO_SHOW_GRACE_PERIOD, avisado + ESPERA_MINIMA_ANTES_DE_REVISAR)
    if now < revisar:
        return _earlier(proxima, revisar)
    return _earlier(proxima, await _act(session, service.send_arrival_to_review, shift.id))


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
            reintento = None
            if paso is PasoReconfirmacion.ALERTA_AL_COMERCIO:
                reintento = await _act(session, service.alert_not_reconfirmed, shift.id)
            elif paso is not None:
                reintento = await _act(
                    session,
                    lambda shift_id, paso=paso: service.send_reconfirmation_request(
                        shift_id, paso
                    ),
                    shift.id,
                )
            next_deadline = _earlier(_earlier(next_deadline, reintento), proxima)
        return next_deadline


async def run_confirmation_check() -> datetime | None:
    """Una pasada del plazo para confirmar (ADR-0053). Público para poder
    testearlo sin el loop.

    Turnos ASIGNADO con plazo: a mitad de camino se le recuerda a la persona
    elegida, una sola vez; cumplido, el turno vuelve a buscar personal. Devuelve
    la próxima deadline FUTURA, o `None`. Qué toca en cada momento lo dice
    `paso_de_confirmacion`; el loop se despierta al asignar
    (`notify_scheduler`), porque el plazo más corto es de 15 minutos."""
    async with AsyncSessionLocal() as session:
        service = _build_service(session)
        now = _naive(datetime.now(timezone.utc))
        next_deadline: datetime | None = None
        for shift in await service.list_shifts_awaiting_confirmation():
            paso, deadline = paso_de_confirmacion(
                shift.assigned_at, shift.confirm_by, shift.confirm_reminder_sent_at, now
            )
            reintento: datetime | None = None
            if paso is PasoDeConfirmacion.RECORDATORIO:
                reintento = await _act(session, service.send_confirm_reminder, shift.id)
            elif paso is PasoDeConfirmacion.VENCIO:
                reintento = await _act(session, service.expire_assignment, shift.id)
            next_deadline = _earlier(next_deadline, _earlier(deadline, reintento))
        return next_deadline


async def run_escalation_check() -> datetime | None:
    """Turnos que siguen sin nadie (ADR-0054): les pone la marca de urgente
    cuando falta poco y manda la tanda de avisos que toque. Público para poder
    testearlo sin el loop.

    Devuelve cuándo vuelve a haber algo que hacer, o `None`."""
    async with AsyncSessionLocal() as session:
        service = _build_service(session)
        next_deadline: datetime | None = None
        publicaciones = {
            turnos[0].id: turnos for turnos in await service.publicaciones_buscando()
        }

        async def seguir_buscando(id_: UUID) -> None:
            nonlocal next_deadline
            next_deadline = _earlier(
                next_deadline, await service.seguir_buscando(publicaciones[id_])
            )

        for id_ in publicaciones:
            reintento = await _act(session, seguir_buscando, id_)
            next_deadline = _earlier(next_deadline, reintento)
        return next_deadline


async def run_coverage_check() -> datetime | None:
    """Una pasada del chequeo de cobertura (ADR-0015). Público para poder
    testearlo sin el loop.

    Devuelve la próxima deadline de cobertura FUTURA (el `start_at` + su
    período de gracia más temprano entre los turnos todavía sin resolver), o
    `None`. La ventana de gracia depende de si se pidió para ya
    (`Shift.pedido_para_ya`, ADR-0054): corta (`NOT_COVERED_GRACE_URGENT`) si
    es así —el comercio necesita saber rápido si quedó sin cubrir—, normal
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
                deadline = await _act(session, service.mark_not_covered, shift.id)
            next_deadline = _earlier(next_deadline, deadline)
        return next_deadline


async def run_invitation_round_check() -> datetime | None:
    """Invitaciones a un turno (ADR-0046): cuando todas las de una ronda
    vencieron o dijeron que no sin que nadie acepte, UN aviso al comercio.
    Devuelve el próximo vencimiento de una invitación que sigue esperando."""
    async with AsyncSessionLocal() as session:
        service = _build_service(session)
        next_deadline: datetime | None = None

        async def cerrar_si_termino(shift_id: UUID) -> None:
            nonlocal next_deadline
            next_deadline = _earlier(
                next_deadline, await service.cerrar_ronda_si_termino(shift_id)
            )

        for shift_id in await service.turnos_con_ronda_abierta():
            reintento = await _act(session, cerrar_si_termino, shift_id)
            next_deadline = _earlier(next_deadline, reintento)
        return next_deadline


async def run_check_out_check() -> datetime | None:
    """Una pasada de la salida sin marcar (ADR-0053). Público para poder
    testearlo sin el loop.

    Turnos con la llegada marcada: a `AVISO_DE_SALIDA` del fin se les avisa a
    los dos, una sola vez; a `SALIDA_SOLA` la marca Oído, y desde ahí los toma
    `run_finish_check`. Devuelve la próxima deadline FUTURA, o `None`."""
    async with AsyncSessionLocal() as session:
        service = _build_service(session)
        now = _naive(datetime.now(timezone.utc))
        next_deadline: datetime | None = None
        for shift in await service.list_shifts_awaiting_check_out():
            paso, deadline = paso_de_salida(
                shift.end_at, shift.check_out_reminder_sent_at, now
            )
            reintento: datetime | None = None
            if paso is PasoDeSalida.AVISO:
                reintento = await _act(session, service.send_check_out_reminder, shift.id)
            elif paso is PasoDeSalida.MARCARLA:
                reintento = await _act(session, service.auto_check_out, shift.id)
            next_deadline = _earlier(next_deadline, _earlier(deadline, reintento))
        return next_deadline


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
                # Se cerró (o lo cerró el comercio): no aporta deadline, salvo
                # que haya fallado y toque reintentar.
                next_deadline = _earlier(
                    next_deadline, await _act(session, service.auto_finish, shift.id)
                )
                continue
            if shift.finish_reminder_sent_at is None:
                if now < reminder_at:
                    next_deadline = _earlier(next_deadline, reminder_at)
                    continue
                next_deadline = _earlier(
                    next_deadline, await _act(session, service.send_finish_reminder, shift.id)
                )
            # Ya recordado: su próxima (y última) deadline es el cierre.
            next_deadline = _earlier(next_deadline, finish_at)
        return next_deadline


async def run_problem_check() -> datetime | None:
    """Una pasada de «hubo un problema» (ADR-0057). Público para poder
    testearlo sin el loop.

    Avisos abiertos que la administración no resolvió: a `PLAZO_PARA_RESOLVER`
    del aviso se cierran solos, sin efectos para ninguna de las dos partes
    (ADR-0053: nada queda esperando para siempre). Devuelve la próxima
    deadline FUTURA, o `None`.

    Antes, los que quedaron a medias (la marca guardada y la consulta sin
    abrir): a `ESPERA_PARA_COMPLETAR` del aviso los termina
    `complete_problem_report`. Si vuelve a fallar, `_act` dice cuándo
    reintentar."""
    async with AsyncSessionLocal() as session:
        service = _build_service(session)
        now = _naive(datetime.now(timezone.utc))
        next_deadline: datetime | None = None
        for shift in await service.list_shifts_with_open_problem():
            if shift.problem_reported_at is None:
                continue
            if shift.problem_ticket_id is None:
                completar = _naive(shift.problem_reported_at + ESPERA_PARA_COMPLETAR)
                if now < completar:
                    next_deadline = _earlier(next_deadline, completar)
                else:
                    next_deadline = _earlier(
                        next_deadline,
                        await _act(session, service.complete_problem_report, shift.id),
                    )
            vence = _naive(se_cierra_solo_el(shift.problem_reported_at))
            if now < vence:
                next_deadline = _earlier(next_deadline, vence)
                continue
            next_deadline = _earlier(
                next_deadline, await _act(session, service.auto_resolve_problem, shift.id)
            )
        return next_deadline


async def _preguntar_si_sigue_disponible(
    session, workers: SqlAlchemyWorkerProfileRepository, profile: WorkerProfile
) -> None:
    """«¿Seguís disponible?» (ADR-0062), una sola vez por ventana. Primero se
    anota que se preguntó, con un UPDATE que sólo pasa si la persona no lo
    apagó ni lo renovó mientras tanto; recién después sale el aviso. Si el
    aviso falla no se repite: se apaga sola, como antes de este cambio."""
    hasta = profile.available_now_until
    if hasta is None:
        return
    if not await workers.claim_available_now_ask(
        profile.id, hasta, datetime.now(timezone.utc)
    ):
        return
    await SqlAlchemyNotificationRepository(session).add(
        Notification(
            user_id=profile.user_id,
            type=NotificationType.AVAILABLE_NOW_EXPIRING,
            title="¿Seguís disponible?",
            message=(
                f"«Disponible ahora» se apaga a las {to_art(hasta):%H:%M}. "
                f"Tocá para seguir {format_duracion(AVAILABLE_NOW_TTL)} más."
            ),
        )
    )


async def _apagar_lo_vencido(
    workers: SqlAlchemyWorkerProfileRepository, profile: WorkerProfile
) -> None:
    """Borra la posición de quien venció. Con condición: la pasada decide
    sobre una copia, y si la persona tocó «Sí, 2 horas más» después de que la
    listaran, apagar con esa copia le borraba la ventana recién prendida
    mientras su pantalla decía «disponible hasta las X». Si ya no vence a esa
    hora no se toca nada: prender despierta al reloj, y la pasada siguiente
    decide con lo nuevo."""
    hasta = profile.available_now_until
    if hasta is not None:
        await workers.expire_available_now(profile.id, hasta)


async def run_available_now_cleanup() -> datetime | None:
    """Una pasada de "Disponible ahora" (ADR-0014 y ADR-0062). Público para
    poder testearlo sin el loop. Hace dos cosas:

    - **Apaga lo vencido.** Minimización de datos, no una regla de negocio:
      `WorkerProfile.is_available_now` ya trata como apagado a quien venció,
      esto sólo borra la posición vieja de la base en vez de dejarla ahí.
    - **Pregunta antes de apagar.** En los últimos `AVAILABLE_NOW_ASK_BEFORE`
      le manda «¿Seguís disponible?» a la persona, una sola vez por ventana.

    Devuelve la próxima fecha FUTURA en la que hay algo para hacer (la
    pregunta de quien todavía no la recibió, o el vencimiento), o `None`."""
    async with AsyncSessionLocal() as session:
        workers = SqlAlchemyWorkerProfileRepository(session)
        now = _naive(datetime.now(timezone.utc))
        profiles = await workers.list_with_available_now_set()
        next_deadline: datetime | None = None
        for profile in profiles:
            deadline: datetime | None = _naive(profile.available_now_until)
            if now >= deadline:
                deadline = await _act(
                    session,
                    lambda _id, profile=profile: _apagar_lo_vencido(workers, profile),
                    profile.id,
                )
            elif profile.available_now_ask_is_due(now):
                reintento = await _act(
                    session,
                    lambda _id, profile=profile: _preguntar_si_sigue_disponible(
                        session, workers, profile
                    ),
                    profile.id,
                )
                deadline = _earlier(deadline, reintento)
            elif profile.available_now_asked_at is None:
                # Todavía no toca preguntar: despertarse para eso.
                deadline = deadline - AVAILABLE_NOW_ASK_BEFORE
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


async def _correr(nombre: str, check: Check) -> tuple[datetime | None, bool]:
    """Un chequeo de la pasada: su próxima deadline y si falló. Uno que falla o
    se pasa de `CHECK_TIMEOUT` no bloquea a los otros (best-effort, mismo
    criterio que el resto de las tareas de fondo del repo)."""
    latir(CHECK_TIMEOUT.total_seconds())
    try:
        async with asyncio.timeout(CHECK_TIMEOUT.total_seconds()):
            return await check(), False
    except Exception:
        logger.exception("Error en %s", nombre)
        return None, True


async def _una_pasada(
    extra_checks: Sequence[Check], retention_steps: Sequence[RetentionStep]
) -> tuple[datetime | None, bool]:
    """Corre todos los chequeos, uno atrás del otro. Devuelve la deadline más
    temprana entre todos y si alguno falló."""
    chequeos: list[tuple[str, Check]] = [
        ("el chequeo de asistencia", run_attendance_check),
        ("el chequeo de reconfirmación", run_reconfirmation_check),
        ("el chequeo del plazo para confirmar", run_confirmation_check),
        ("el chequeo de turnos que siguen sin nadie", run_escalation_check),
        ("el chequeo de cobertura", run_coverage_check),
        ("el chequeo de invitaciones sin respuesta", run_invitation_round_check),
        ("el chequeo de la salida sin marcar", run_check_out_check),
        ("el chequeo de cierre de turnos", run_finish_check),
        ("el chequeo de avisos de problema sin resolver", run_problem_check),
        ('la limpieza de "Disponible ahora"', run_available_now_cleanup),
        ("el chequeo de vencimiento de planes", run_subscription_expiry_check),
        ("la limpieza de retención", lambda: run_retention_cleanup(extra_steps=retention_steps)),
        *((f"el chequeo {getattr(c, '__name__', c)}", c) for c in extra_checks),
    ]
    next_deadline: datetime | None = None
    had_error = False
    for nombre, check in chequeos:
        deadline, fallo = await _correr(nombre, check)
        next_deadline = _earlier(next_deadline, deadline)
        had_error = had_error or fallo
    return next_deadline, had_error


async def scheduler_loop(
    extra_checks: Sequence[Check] = (), retention_steps: Sequence[RetentionStep] = ()
) -> None:
    """Loop infinito: corre los chequeos y duerme hasta la próxima deadline.

    En vez de un intervalo fijo, cada pasada calcula la deadline más temprana
    entre los chequeos y duerme hasta ahí (acotado a [MIN_SLEEP,
    MAX_SLEEP]), despertable antes por `notify_scheduler()` cuando entra
    trabajo nuevo.

    Los errores de una pasada no matan el loop: cada chequeo atrapa los suyos
    (`_correr`) y lo que quede afuera se atrapa acá. Hasta el 2026-12-23 la
    cuenta de cuánto dormir quedaba fuera de todo `try`: si fallaba, la tarea
    moría en silencio y no había más recordatorios ni cierres hasta el próximo
    deploy."""
    failures = 0
    while True:
        try:
            next_deadline, had_error = await _una_pasada(extra_checks, retention_steps)
            failures = failures + 1 if had_error else 0
            seconds = _seconds_until(next_deadline, had_error=had_error, failures=failures)
        except Exception:
            failures += 1
            logger.exception("Error inesperado en la pasada del scheduler")
            seconds = _espera_de_reintento(failures).total_seconds()
        latir(seconds)
        await wait_for_wakeup(seconds)


def start_scheduler(
    extra_checks: Sequence[Check] = (), retention_steps: Sequence[RetentionStep] = ()
) -> asyncio.Task | None:
    """Arranca el loop como task de fondo, sólo en producción.

    En desarrollo/tests (`settings.is_production` False) es un no-op, mismo
    patrón "flag por ausencia" que el resto del repo (Sentry, VAPID, Google,
    Resend) — nunca corre en `pytest` ni en un entorno local sin querer."""
    if not settings.is_production:
        return None
    # Desde acá se espera que dé señales: si la tarea no llega ni a la primera
    # pasada, también se nota.
    latir(0)
    # Ver `REPASO_TRAS_ARRANCAR`. Es la misma señal que manda quien crea una
    # deadline nueva: el loop se despierta, mira todo y vuelve a dormir.
    asyncio.get_running_loop().call_later(
        REPASO_TRAS_ARRANCAR.total_seconds(), notify_scheduler
    )
    return asyncio.create_task(scheduler_loop(extra_checks, retention_steps))
