"""Casos de uso del módulo shift (publicación y ciclo de vida del turno)."""

import logging
from collections import Counter
from collections.abc import Awaitable, Callable
from dataclasses import replace
from datetime import datetime, timedelta, timezone
from uuid import UUID, uuid4

from app.core.dinero import pesos
from app.core.dt import naive as _naive
from app.core.geo import bounding_box, haversine_km, normalize_city
from app.core.tz import (
    ARG_TZ,
    format_dia_y_hora_art,
    format_duracion,
    format_hasta_art,
    format_inicio_art,
    format_turno_art,
    to_art,
)
from app.modules.application.domain.exceptions import AlreadyAppliedError
from app.modules.application.domain.repositories import ShiftApplicationRepository
from app.modules.application.domain.entities import ASSIGNABLE_FROM, ShiftApplication
from app.modules.application.domain.value_objects import (
    ApplicationStatus,
    MotivoDesasignacion,
)
from app.modules.company.domain.repositories import CompanyProfileRepository
from app.modules.favorite.domain.repositories import FavoriteRepository
from app.modules.identity.domain.cuentas_de_prueba import (
    cuenta_en_la_reputacion,
    se_cruzan,
)
from app.modules.identity.domain.repositories import UserRepository
from app.modules.matching.domain.repositories import CandidateRepository
from app.modules.matching.domain.value_objects import ESCALATION_RADIUS_KM
from app.modules.notification.domain.admin_alerts import AdminAlert, AdminAlertKind, AdminAlerts
from app.modules.notification.domain.email_sender import EmailPriority, EmailSender
from app.modules.notification.domain.email_templates import render_shift_accepted_email_html
from app.modules.notification.domain.entities import Notification
from app.modules.notification.domain.repositories import NotificationRepository
from app.modules.notification.domain.value_objects import NotificationType
from app.modules.shift.application.dtos import EventData, EventResult, ShiftData
from app.modules.shift.application.invitaciones import InvitacionesMixin
from app.modules.shift.application.llegada_avisada import LlegadaAvisadaMixin
from app.modules.shift.application.plazos import PlazosMixin
from app.modules.shift.application.problemas import ProblemasMixin
from app.modules.shift.application.scheduler_signal import notify_scheduler
from app.modules.shift.application.tandas import TandasMixin
from app.modules.shift.application.zones import locals_of_unplaced
from app.modules.shift.domain.lugares_iguales import clave_de_lugar, lugares_iguales
from app.modules.shift.domain.cobro import PLAZO_DE_PAGO_A_TIEMPO
from app.modules.shift.domain.entities import (
    REOFFER_MIN_OFFER_WINDOW,
    REOFFER_MIN_REMAINING,
    Reapertura,
    Shift,
)
from app.modules.shift.domain.pay_benchmark import (
    BENCHMARK_WINDOW_DAYS,
    PayBand,
    build_benchmark,
    classify,
    hourly_rate,
)
from app.modules.shift.domain.exceptions import (
    AdminCloseNotAllowedError,
    AssigneeNotFoundError,
    AssigneeBusyError,
    AssigneeNotVerifiedError,
    AssigneeUnavailableError,
    InvalidShiftTransitionError,
    ShiftConcurrentModificationError,
    ShiftNotAssignedToWorkerError,
    ShiftNotFoundError,
    ShiftNotEditableError,
)
from app.modules.shift.domain.lo_acordado import LoQueVio, con_gente_no_se_cambia
from app.modules.shift.domain.lugar import (
    LocalDelComercio,
    LocalesDelComercio,
    Lugar,
    exigir_un_local_validado,
    resolver_lugar,
)
from app.modules.shift.domain.nearby import FeedOrigin, closest_first, is_nearby, urgent_first
from app.modules.shift.domain.mensajes import no_se_puede
from app.modules.shift.domain.problema import SIGUE_EN_PAUSA_AL_COMERCIO
from app.modules.shift.domain.punctuality import NO_SHOW_GRACE_PERIOD, PASO_AVISO_AL_COMERCIO
from app.modules.shift.domain.texto_publico import verificar_textos_del_turno
from app.modules.shift.domain.reconfirmacion import (
    PasoReconfirmacion,
    cancelacion_sin_peso,
)
from app.modules.shift.domain.schedule import (
    mismo_instante,
    validar_horario_nuevo,
    validar_inicio_al_publicar,
)
from app.modules.shift.domain.repositories import (
    InvitacionRepository,
    PaymentReportOpener,
    ShiftRepository,
)
from app.modules.shift.domain.suspension import (
    AccountSuspensionEffects,
    AdminCloseResult,
    SuspendedAccountShiftCloser,
    SuspensionImpact,
    shifts_hidden_by_company_suspension,
    shifts_taken_not_started,
)
from app.modules.shift.domain.value_objects import (
    COMPLETED_STATUSES,
    COMMITTED_STATUSES,
    OPEN_STATUSES,
    AdminClosePlan,
    ShiftStatus,
    TAKEN_NOT_STARTED_STATUSES,
)
from app.core.config import settings
from app.modules.subscription.domain.entities import Subscription
from app.modules.subscription.domain.plans import get_plan
from app.modules.subscription.domain.repositories import SubscriptionRepository
from app.modules.subscription.domain.value_objects import SubscriptionStatus
from app.modules.worker.domain.avisos import queda_aviso_sin_peso
from app.modules.worker.domain.repositories import WorkerProfileRepository
from app.modules.worker.domain.value_objects import WorkerSkill

logger = logging.getLogger(__name__)

# Cuántos turnos nombra el aviso de postulaciones retiradas (U123).
_MAX_NAMED_SHIFTS = 3
# Intentos de apagar «va en camino» si choca con otra escritura (U072).
_STOP_EN_ROUTE_ATTEMPTS = 3


# Reputación del comercio: tolerancia para considerar "a tiempo" un pago. La
# regla y su porqué, en `domain/cobro.py`.
PAYMENT_TOLERANCE = PLAZO_DE_PAGO_A_TIEMPO

# `NO_SHOW_GRACE_PERIOD` (cuánto después del horario de inicio se marca la
# ausencia sola) vive en `shift/domain/punctuality.py`: la usa también la
# entidad (ADR-0061). Se importa arriba porque el reloj y las pruebas la
# toman de este módulo.

# "Va en camino": cuánto antes del inicio se le recuerda al trabajador que
# avise al salir. Una hora y media cubre el viaje típico en AMBA (colectivo +
# subte) sin llegar tan temprano que el aviso se olvide. Tiene que ser menor
# que `EN_ROUTE_WINDOW` (2h): si no, el botón al que lleva el push todavía
# estaría rechazando el reporte.
DEPARTURE_REMINDER_LEAD = timedelta(minutes=90)

# "No cubierto" (ADR-0015): cuánto esperar después de `start_at` antes de
# resolver solo un turno que nunca llegó a CONFIRMADO. Depende de si se pidió
# para ya (`Shift.pedido_para_ya`), a pedido explícito de Julieta: uno así no
# debe seguir figurando como activo mucho después de su hora, uno que se publicó
# con tiempo puede esperar un poco más por si hay una confirmación tardía real.
# No es la marca «urgente», que Oído le pone a todo lo que se acerca sin cubrirse
# (ADR-0054). NORMAL reutiliza el mismo valor que NO_SHOW_GRACE_PERIOD, no es una
# coincidencia: es el mismo margen que el resto del sistema ya considera
# razonable para un check-in/confirmación demorados.
NOT_COVERED_GRACE_URGENT = timedelta(minutes=30)
NOT_COVERED_GRACE_NORMAL = NO_SHOW_GRACE_PERIOD

# Turno con la salida marcada que el comercio no cierra (ADR-0008, decisión
# 24 de Julieta): sin cerrar queda «en marcha» para siempre y la persona no
# puede calificar ni verlo en sus ganancias. Medidos desde `check_out_at`: al
# día se le recuerda al comercio que lo cierre; a los tres días Oído lo
# cierra solo, con la puntualidad que ya quedó registrada en la llegada.
FINISH_REMINDER_DELAY = timedelta(hours=24)
AUTO_FINISH_DELAY = timedelta(hours=72)

# Hasta dónde llega «cerca» en el feed del trabajador (Inicio y Mapa): el
# mismo círculo máximo al que puede llegar un aviso de ese turno, el de las
# tandas amplias. Midiendo desde la zona del perfil, la lista y el aviso no se
# contradicen: lo que te pueden avisar lo ves, y lo que ves te lo podrían
# avisar. La excepción es «Disponible ahora»: mientras está prendido el
# aviso mide desde esa posición (ADR-0014) y el feed sigue midiendo desde la
# zona del perfil, así que puede llegar un aviso de un turno que el Inicio no
# lista (se abre igual: el aviso lleva al turno). Ver `get_feed_origin`.
FEED_RADIUS_KM = ESCALATION_RADIUS_KM


def coverage_deadline(shift: Shift) -> datetime:
    """Hasta cuándo se espera que un turno sin nadie confirmado se cubra
    antes de resolverlo como «no cubierto» (ADR-0015), sin zona («naive», como
    compara el scheduler).

    Lo normal es `start_at` más una gracia que depende de si se pidió para ya. El turno
    reofrecido (U080) ya empezó y se ofrece mientras le queden al menos
    `REOFFER_MIN_REMAINING` de horario: su plazo es `offered_until`.

    Con alguien elegido se espera, como mínimo, hasta la hora que se le dijo
    que tenía para confirmar (`confirm_by`, ADR-0053): vencérselo antes sería
    faltar a esa promesa."""
    if shift.is_reoffered:
        deadline = _naive(shift.offered_until)
    else:
        grace = NOT_COVERED_GRACE_URGENT if shift.pedido_para_ya else NOT_COVERED_GRACE_NORMAL
        deadline = _naive(shift.start_at) + grace
    if shift.status == ShiftStatus.ASIGNADO and shift.confirm_by is not None:
        return max(deadline, _naive(shift.confirm_by))
    return deadline


# Corregir la dirección no es mudar el turno: recién a esta distancia quienes
# están cerca son otros.
_OTRA_ZONA_KM = 5


def _cambia_de_zona(shift: Shift, data: ShiftData) -> bool:
    distancia = haversine_km(shift.latitude, shift.longitude, data.latitude, data.longitude)
    if distancia is None:
        return normalize_city(shift.city) != normalize_city(data.city)
    return distancia > _OTRA_ZONA_KM


def _hora(moment: datetime) -> str:
    """Hora argentina para una frase: «23:00»."""
    return f"{to_art(moment):%H:%M}"


class ShiftService(
    InvitacionesMixin,
    LlegadaAvisadaMixin,
    PlazosMixin,
    ProblemasMixin,
    TandasMixin,
    AccountSuspensionEffects,
    SuspendedAccountShiftCloser,
):
    """Servicio de aplicación para gestionar turnos.

    También implementa los puertos `AccountSuspensionEffects` (ADR-0024): la
    administración le pide por ahí qué pasa con los turnos de una cuenta que
    va a suspender, sin importar este caso de uso; y
    `SuspendedAccountShiftCloser` (decisión 21): «Cerrar turno» de un turno
    empezado de una cuenta suspendida."""

    def __init__(
        self,
        shifts: ShiftRepository,
        workers: WorkerProfileRepository,
        companies: CompanyProfileRepository,
        notifications: NotificationRepository,
        applications: ShiftApplicationRepository,
        subscriptions: SubscriptionRepository,
        users: UserRepository,
        email_sender: EmailSender,
        # Puerto del motor de matching (no se importa su servicio: se depende
        # del puerto de lectura + la función pura de ranking, ver PRINCIPLES).
        # Opcional para no romper a quien construya el servicio sin él: sin
        # este puerto, publicar sigue funcionando y simplemente no se avisa.
        candidates: CandidateRepository | None = None,
        # Favoritos del comercio: siempre entran en el aviso de turno nuevo
        # (ver `TandasMixin._rank_nearby`). Opcional por el mismo motivo que
        # `candidates`: sin él, el aviso sigue saliendo, sólo que sin ellos.
        favorites: FavoriteRepository | None = None,
        # Cómo correr trabajo DESPUÉS de responder (en la API, el
        # `BackgroundTasks.add_task` del request). Lo usa el email de
        # aceptación para no hacer esperar al comercio al proveedor de email
        # (hasta 10 s de timeout). Sin él (scheduler, tests de servicio) se
        # corre en el momento, como antes.
        run_after_response: Callable[..., None] | None = None,
        # Reconfirmación antes del turno (ADR-0031, P3). Apagada por defecto
        # (`settings.reconfirmacion_enabled`): sin ella no se pregunta nada
        # y «Sí, sigo disponible» no existe. Que avisar con 24 horas no sume una
        # cancelación no depende de esto: vale siempre.
        reconfirmacion_activa: bool = False,
        # Verificación de identidad obligatoria para ser asignado
        # (`settings.verificacion_obligatoria`). `identity_verified` es el
        # puerto de lectura del dominio Identity: de estos usuarios, cuáles
        # tienen el documento verificado. Sin el puerto, la regla no aplica.
        verificacion_obligatoria: bool = False,
        urgente_directo: bool = False,
        identity_verified: Callable[[list[UUID]], Awaitable[set[UUID]]] | None = None,
        # «No cobré» abre un ticket de pagos en nombre de la persona (puerto
        # hacia `support`). Sin él (scheduler, tests de servicio) el aviso al
        # comercio sale igual y simplemente no se abre el ticket.
        payment_reports: PaymentReportOpener | None = None,
        # Invitaciones a un turno (ADR-0046). Sin el repositorio (scheduler
        # viejo, tests de servicio) no se puede invitar.
        invitaciones: InvitacionRepository | None = None,
        # Le avisa a la administración lo que no puede esperar: alguien no
        # cobró, o se publicó donde no hay gente (ADR-0054).
        admin_alerts: AdminAlerts | None = None,
        # Los locales del comercio (ADR-0063), por puerto. Sin él (scheduler,
        # tests de servicio) el comercio no tiene locales a la vista. Con
        # `locales_obligatorios` (`settings.locales_validados_obligatorio`) un
        # turno normal sólo se hace en un local validado; apagado, se guarda
        # el local si viene y no se rechaza nada.
        locales: LocalesDelComercio | None = None,
        locales_obligatorios: bool = False,
    ) -> None:
        self._locales_del_comercio = locales
        self._locales_obligatorios = locales_obligatorios
        self._admin_alerts = admin_alerts
        self._payment_reports = payment_reports
        self._invitaciones = invitaciones
        self._shifts = shifts
        self._workers = workers
        self._companies = companies
        self._notifications = notifications
        self._applications = applications
        self._subscriptions = subscriptions
        self._users = users
        self._email_sender = email_sender
        self._candidates = candidates
        self._favorites = favorites
        self._run_after_response = run_after_response
        self._reconfirmacion_activa = reconfirmacion_activa
        self._verificacion_obligatoria = verificacion_obligatoria
        self._urgente_directo = urgente_directo
        self._identity_verified = identity_verified

    async def _locales(self, company_id: UUID) -> list[LocalDelComercio]:
        if self._locales_del_comercio is None:
            return []
        return await self._locales_del_comercio.del_comercio(company_id)

    async def _en_su_lugar(
        self, company_id: UUID, data: ShiftData, actual: Shift | None = None
    ) -> ShiftData:
        """Los datos del turno con el lugar ya resuelto (ADR-0063): si el
        pedido trae un local, la dirección sale de ahí; con la regla prendida,
        el local tiene que estar validado.

        Al editar (`actual`), si el lugar no cambia no se vuelve a discutir:
        corregir el horario o el pago de un turno publicado no depende de que
        su local siga validado hoy. Los puestos de un evento no llevan local."""
        if data.event_id is not None or (actual is not None and actual.event_id is not None):
            return replace(data, location_id=None)
        pedido = Lugar(data.location_id, data.address, data.city, data.latitude, data.longitude)
        if actual is not None:
            guardado = Lugar(
                actual.location_id,
                actual.address,
                actual.city,
                actual.latitude,
                actual.longitude,
            )
            mismo_local = data.location_id is not None and data.location_id == actual.location_id
            misma_direccion = data.location_id is None and pedido.mismo_sitio(guardado)
            if mismo_local or misma_direccion:
                return replace(
                    data,
                    location_id=guardado.location_id,
                    address=guardado.address,
                    city=guardado.city,
                    latitude=guardado.latitude,
                    longitude=guardado.longitude,
                )
        lugar = resolver_lugar(
            await self._locales(company_id), pedido, obligatorio=self._locales_obligatorios
        )
        return replace(
            data,
            location_id=lugar.location_id,
            address=lugar.address,
            city=lugar.city,
            latitude=lugar.latitude,
            longitude=lugar.longitude,
        )

    async def _fijar_lugar_al_publicar(self, company_id: UUID, shift: Shift) -> None:
        """Un borrador sale con el lugar de su local **como está ahora**: si
        el local se mudó desde que se armó el borrador, sale con la dirección
        nueva (y, con la regla prendida, sólo si ya está validada). Un puesto
        de evento no lleva local; con la regla prendida lo publica un comercio
        con algún local validado."""
        if shift.event_id is not None:
            if self._locales_obligatorios:
                exigir_un_local_validado(await self._locales(company_id))
            return
        if shift.location_id is None and not self._locales_obligatorios:
            return
        locales = await self._locales(company_id)
        if not self._locales_obligatorios and not any(x.id == shift.location_id for x in locales):
            # El local se borró: el borrador sale con la dirección que tenía.
            shift.location_id = None
            return
        lugar = resolver_lugar(
            locales,
            Lugar(shift.location_id, shift.address, shift.city, shift.latitude, shift.longitude),
            obligatorio=self._locales_obligatorios,
        )
        shift.location_id = lugar.location_id
        shift.address = lugar.address
        shift.city = lugar.city
        shift.latitude = lugar.latitude
        shift.longitude = lugar.longitude

    async def create_shift(self, company_id: UUID, data: ShiftData) -> Shift:
        """Crea un turno en estado BORRADOR para el comercio dado."""
        validar_horario_nuevo(data.start_at, data.end_at)
        verificar_textos_del_turno(
            vestimenta=data.dress_code, nombre=data.title, descripcion=data.description
        )
        data = await self._en_su_lugar(company_id, data)
        shift = Shift(
            company_id=company_id,
            position=data.position,
            quantity=data.quantity,
            start_at=data.start_at,
            end_at=data.end_at,
            pay_amount=data.pay_amount,
            currency=data.currency,
            tips=data.tips,
            meal=data.meal,
            dress_code=data.dress_code,
            urgent=data.urgent,
            address=data.address,
            city=data.city,
            latitude=data.latitude,
            longitude=data.longitude,
            location_id=data.location_id,
            title=data.title,
            description=data.description,
            event_id=data.event_id,
            event_name=data.event_name,
        )
        return await self._shifts.add(shift)

    async def create_event(
        self,
        company_id: UUID,
        data: EventData,
        *,
        al_guardar: Callable[[], None] | None = None,
    ) -> EventResult:
        """Publica de una sola vez todos los turnos de un evento (catering,
        boda, etc. que necesita varios roles a la vez: "3 mozos + 2
        bartenders + 1 cocinero").

        Cada rol se crea y publica como un turno individual normal
        (quantity=1, ADR-0003 intacto), todos comparten un `event_id` nuevo
        para poder verse agrupados/con su progreso de cobertura después.

        **Todo o nada.** Los puestos se arman en memoria, ya publicados, y se
        guardan en una sola escritura (`ShiftRepository.add_many`). Antes cada
        puesto se creaba y se publicaba por separado: si algo fallaba a mitad
        quedaban los primeros, y al reintentar se repetían en otro evento (de
        5 puestos quedaban 8). El plan se consulta una vez: publicar no gasta
        (ADR-0048), así que o frena desde el primer puesto o no frena.

        `al_guardar` se llama apenas los puestos quedaron guardados: lo que
        sigue (la reputación, los avisos) puede fallar o tardar, y quien llama
        tiene que saber que el evento ya existe para no publicarlo otra vez."""
        # Todos los horarios se validan ANTES de crear nada, con las mismas
        # reglas que un turno suelto (también el horario propio de un rol,
        # 2026-12-19).
        for role in data.roles:
            validar_horario_nuevo(role.start_at or data.start_at, role.end_at or data.end_at)
        verificar_textos_del_turno(
            vestimenta=data.dress_code, nombre=data.name, descripcion=data.description
        )
        # Sin plan pago vigente (ADR-0022) o con el tope ya alcanzado: el 402
        # con su mensaje, sin crear nada.
        await self._ensure_publication_allowed(company_id)
        # Un evento puede ser en otro lugar, pero lo pide un comercio al que
        # ya se le validó un local (ADR-0063, punto 6).
        if self._locales_obligatorios:
            exigir_un_local_validado(await self._locales(company_id))
        event_id = uuid4()
        puestos: list[Shift] = []
        for role in data.roles:
            for _ in range(role.count):
                shift = Shift(
                    company_id=company_id,
                    position=role.position,
                    quantity=1,
                    start_at=role.start_at or data.start_at,
                    end_at=role.end_at or data.end_at,
                    pay_amount=role.pay_amount,
                    currency=data.currency,
                    tips=data.tips,
                    meal=data.meal,
                    dress_code=data.dress_code,
                    urgent=data.urgent,
                    address=data.address,
                    city=data.city,
                    latitude=data.latitude,
                    longitude=data.longitude,
                    title=data.name,
                    description=data.description,
                    event_id=event_id,
                    event_name=data.name,
                )
                shift.publish()
                puestos.append(shift)
        created = await self._shifts.add_many(puestos, al_guardar=al_guardar)
        # Reputación del comercio (`events_published`), como en `publish_shift`.
        await self._companies.record_published_shift(company_id, len(created))
        logger.info(
            "shift.event_published",
            extra={
                "event_id": str(event_id),
                "company_id": str(company_id),
                "shifts": len(created),
            },
        )
        # Un solo aviso por evento y por persona, no uno por puesto (U086).
        avisados = await self._avisar_publicacion(created)
        # Nueva deadline para el scheduler: ver `publish_shift`.
        notify_scheduler()
        return EventResult(
            event_id=event_id,
            requested=len(created),
            shifts=created,
            notified_count=avisados.personas if avisados is not None else None,
            notified_live_count=avisados.en_vivo if avisados is not None else None,
        )

    async def update_shift(
        self, company_id: UUID, shift_id: UUID, data: ShiftData
    ) -> Shift:
        """Actualiza un turno editable propiedad del comercio. Lo ya publicado
        sólo puede mejorar (`domain/lo_acordado.py`)."""
        shift = await self._get_owned(company_id, shift_id)
        shift.ensure_editable()
        shift.ensure_offer_kept(pay_amount=data.pay_amount, tips=data.tips, meal=data.meal)
        # El lugar, resuelto contra los locales del comercio (ADR-0063). Todo
        # lo que sigue (si cambió el lugar, a quién avisar) mira el resuelto.
        data = await self._en_su_lugar(company_id, data, shift)
        # La vestimenta se mira siempre: está en la pantalla de editar y se
        # puede corregir. El nombre y la descripción no tienen campo ahí (la
        # pantalla los reenvía como vinieron), así que sólo se miran si
        # cambian: un evento de antes de la regla tiene que poder subir el
        # pago o correr el horario.
        verificar_textos_del_turno(
            vestimenta=data.dress_code,
            nombre=data.title if data.title != shift.title else None,
            descripcion=data.description if data.description != shift.description else None,
        )
        cambia_horario = shift.cambia_el_horario(start_at=data.start_at, end_at=data.end_at)
        cambia_lugar = (shift.address, shift.city, shift.latitude, shift.longitude) != (
            data.address,
            data.city,
            data.latitude,
            data.longitude,
        )
        # Con gente postulada o invitada, el turno sigue siendo el mismo turno:
        # se puede corregir el horario (se les avisa), no el puesto ni el lugar,
        # que son otro trabajo.
        postulados = await self._active_applicants(shift)
        cambia_puesto = data.position != shift.position
        if cambia_puesto or cambia_lugar:
            if postulados or await self._invitaciones_sin_contestar(shift):
                raise ShiftNotEditableError(
                    con_gente_no_se_cambia(
                        "el puesto" if cambia_puesto else "el lugar",
                        postulados=bool(postulados),
                    )
                )
        # Con otro puesto u otra zona, los avisos que salieron fueron para otra
        # gente (ADR-0054): hay que volver a salir a buscar.
        otro_publico = shift.status in OPEN_STATUSES and (
            data.position != shift.position or _cambia_de_zona(shift, data)
        )

        # La regla de horario de un turno nuevo (inicio no pasado, 1 a 16 h)
        # sólo corre si se cambia el horario: reenviar el mismo de un borrador
        # cuyo inicio ya pasó no puede fallar por eso.
        inicio_igual = mismo_instante(shift.start_at, data.start_at)
        if not (inicio_igual and mismo_instante(shift.end_at, data.end_at)):
            validar_horario_nuevo(data.start_at, data.end_at, validar_inicio=not inicio_igual)
        shift.position = data.position
        shift.quantity = data.quantity
        shift.start_at = data.start_at
        shift.end_at = data.end_at
        shift._validate_schedule()
        shift.pay_amount = data.pay_amount
        shift.currency = data.currency
        shift.tips = data.tips
        shift.meal = data.meal
        shift.dress_code = data.dress_code
        ahora = datetime.now(timezone.utc)
        shift.corregir_urgencia(data.urgent, ahora)
        avisar_ya = otro_publico and shift.cambio_de_publico(ahora)
        shift.address = data.address
        shift.city = data.city
        shift.latitude = data.latitude
        shift.longitude = data.longitude
        shift.location_id = data.location_id
        shift.title = data.title
        shift.description = data.description

        updated = await self._shifts.update(shift)
        if cambia_horario:
            # Quien dijo «Puedo ir ya» (ADR-0034) lo dijo para el horario de
            # antes: si el comercio la acepta ahora, vuelve a pedirse que confirme.
            await self._borrar_reconocimientos_urgentes(shift.id)
            invitados = await self._avisar_cambio_a_invitados(updated)
            # Quien se postuló y además tiene una invitación recibe un aviso, no
            # dos. Se releen: alguien pudo postularse mientras se guardaba.
            await self._notify_applicants_of_change(
                updated,
                [w for w in await self._active_applicants(updated) if w not in invitados],
            )
        if avisar_ya:
            # La última tanda fue para otra gente: no separa a la que sigue. Si no
            # sale ahora se conserva, para que dos no caigan juntas.
            await self._shifts.forget_notices(updated.id, wide_too=True)
            updated.escalated_at = None
            await self._avisar_publicacion([updated])
        # Con otro horario, las próximas tandas y la marca de urgente caen en
        # otro momento.
        notify_scheduler()
        return updated

    async def _borrar_reconocimientos_urgentes(self, shift_id: UUID) -> None:
        for application in await self._applications.list_by_shift(shift_id):
            if application.se_ofrecio_para_ya:
                application.se_ofrecio_para_ya = False
                await self._applications.update(application)

    async def _active_applicants(self, shift: Shift) -> list[UUID]:
        """Perfiles con una postulación en carrera a un turno ya publicado."""
        if shift.status == ShiftStatus.BORRADOR:
            return []
        return [
            a.worker_profile_id
            for a in await self._applications.list_by_shift(shift.id)
            if a.status == ApplicationStatus.PENDIENTE
        ]

    async def _notify_applicants_of_change(
        self, shift: Shift, worker_profile_ids: list[UUID]
    ) -> None:
        """El comercio corrigió el horario: quien se había postulado se entera
        y decide si sigue (retirarse no cuesta nada)."""
        nombre = await self._shift_name_with_company(shift)
        cuando = format_turno_art(shift.start_at, shift.end_at)
        for worker_profile_id in worker_profile_ids:
            await self._notify_worker(
                worker_profile_id,
                NotificationType.APPLIED_SHIFT_CHANGED,
                "Cambió un turno al que te postulaste",
                (
                    f"{nombre} ahora es el {cuando} y paga {pesos(shift.pay_amount)}. "
                    "Mirá si te sigue sirviendo; si no, podés retirar tu postulación."
                ),
                link=f"/my-shifts?turno={shift.id}",
            )

    async def publish_shift(
        self, company_id: UUID, shift_id: UUID, *, avisar: bool = True
    ) -> Shift:
        """Publica el turno. `avisar=False` lo usa la publicación de un evento:
        el aviso sale al final, uno por persona y no uno por puesto."""
        shift = await self._get_owned(company_id, shift_id)
        if shift.status == ShiftStatus.BORRADOR:
            validar_inicio_al_publicar(shift.start_at)
            # Un borrador guardado antes de que existiera el filtro.
            verificar_textos_del_turno(
                vestimenta=shift.dress_code, nombre=shift.title, descripcion=shift.description
            )
            await self._fijar_lugar_al_publicar(company_id, shift)
        # El plan sólo se consulta: publicar no gasta un turno del plan. El
        # uso se suma cuando el turno se cierra con alguien que lo trabajó
        # (`_register_plan_usage`, ADR-0048).
        await self._ensure_publication_allowed(company_id)
        shift.publish()
        published = await self._shifts.update(shift)
        # Reputación del comercio (`events_published`, docs/reference/REPUTATION.md):
        # antes quedaba en 0 para siempre, sin cálculo automático.
        await self._companies.record_published_shift(company_id)
        logger.info(
            "shift.published",
            extra={"shift_id": str(published.id), "company_id": str(company_id)},
        )
        if avisar:
            await self._avisar_publicacion([published])
        # Nueva deadline: la segunda tanda de avisos, a los 8 minutos (ADR-0054).
        # Despierta al scheduler, que duerme hasta la próxima que conoce. Ver
        # `scheduler_signal.py`.
        notify_scheduler()
        return published

    async def _worker_name(self, worker_profile_id: UUID | None) -> str | None:
        """Nombre de la persona para un aviso al comercio dueño del turno
        (que ya lo ve en su panel). `None` si no se puede resolver."""
        if worker_profile_id is None:
            return None
        worker = await self._workers.get_by_id(worker_profile_id)
        if worker is None:
            return None
        user = await self._users.get_by_id(worker.user_id)
        return user.full_name if user is not None and user.full_name else None

    async def _record_reopen(
        self,
        updated: Shift,
        outcome: Reapertura,
        *,
        left_worker_profile_id: UUID | None,
        motivo: MotivoDesasignacion,
    ) -> None:
        """Primera mitad de la cola de toda reapertura decidida por alguien
        del turno (rechazo, cancelación, ausencia, no contestar a tiempo o que
        el comercio elija a otra persona), con el turno ya guardado:
        devuelve a la carrera a los postulantes que habían quedado rechazados
        (salvo que el turno haya quedado sin cubrir: ya no hay carrera) y deja
        la marca de quien lo dejó (ADR-0026). Los avisos van después, en
        `_announce_reopen`: entre las dos el caso de uso registra lo que le
        toca a la reputación, para que un aviso que falle no se lo saltee."""
        if outcome is not Reapertura.SIN_CUBRIR:
            await self._restore_rejected_applicants(updated.id)
        if left_worker_profile_id is not None:
            await self._mark_unassigned(updated.id, left_worker_profile_id, motivo)
            # Quien rechaza o cancela no puede ir a ese horario: tampoco queda
            # en los lugares iguales (ADR-0064).
            if motivo in (MotivoDesasignacion.RECHAZO, MotivoDesasignacion.CANCELACION):
                await self._leave_equal_places(left_worker_profile_id, updated)
        if outcome is not Reapertura.SIN_CUBRIR:
            await self._join_reopened_place(updated)
        if outcome is Reapertura.REOFRECIDO:
            logger.info(
                "shift.reoffered",
                extra={"shift_id": str(updated.id), "company_id": str(updated.company_id)},
            )
        elif outcome is Reapertura.SIN_CUBRIR:
            logger.info(
                "shift.not_covered",
                extra={
                    "shift_id": str(updated.id),
                    "company_id": str(updated.company_id),
                    "reason": "sin_horario_para_reofrecer",
                },
            )

    async def _announce_reopen(
        self,
        updated: Shift,
        outcome: Reapertura,
        *,
        left_worker_profile_id: UUID | None,
        motivo: MotivoDesasignacion | None,
        automatic: bool = False,
        por_revision: bool = False,
    ) -> None:
        """Segunda mitad: **un** aviso al comercio que dice qué pasó y qué
        sigue y, a quienes están cerca, que el turno está libre: si se reofreció,
        el aviso urgente (U080); si no empezó, `_avisar_que_se_libero`. `motivo=None` es la suspensión de la cuenta de la
        persona (ADR-0024): no fue una decisión suya y no deja marca.

        Con la cuenta del comercio suspendida no sale ninguno (decisión 22):
        su turno está oculto, así que el aviso urgente ofrecería algo que
        nadie puede ver ni tomar, y a la cuenta suspendida no se le avisa."""
        if not await self.company_account_active(updated.company_id):
            logger.info(
                "shift.reopen_not_announced",
                extra={"shift_id": str(updated.id), "reason": "company_suspended"},
            )
            return
        await self._notify_company_reopened(
            updated,
            outcome,
            left_worker_profile_id=left_worker_profile_id,
            motivo=motivo,
            automatic=automatic,
            por_revision=por_revision,
        )
        if outcome is Reapertura.REOFRECIDO:
            await self._notify_reoffer(updated)
        elif outcome is Reapertura.ABIERTO:
            await self._avisar_que_se_libero(updated)

    async def _notify_company_reopened(
        self,
        shift: Shift,
        outcome: Reapertura,
        *,
        left_worker_profile_id: UUID | None,
        motivo: MotivoDesasignacion | None,
        automatic: bool,
        por_revision: bool = False,
    ) -> None:
        """El aviso al comercio cuando quien tenía su turno lo dejó. Uno
        solo por reapertura, con qué pasó y qué sigue.

        Antes de U080 la ausencia no le avisaba nada al comercio: se enteraba
        por el panel o por el «no cubierto» de más tarde. Una ausencia siempre
        cae con el turno empezado, así que siempre llega acá como reoferta o
        como cierre."""
        turno = shift.title or shift.position.label
        candidatos = f"/shifts/{shift.id}/candidates"

        if motivo is MotivoDesasignacion.AUSENCIA:
            quien = await self._worker_name(left_worker_profile_id) or "la persona confirmada"
            if por_revision:
                # Avisó que llegó sin ubicación, el comercio no contestó y lo
                # resolvió la administración (ADR-0061).
                paso = (
                    f"Revisamos el aviso de llegada de {quien} a \"{turno}\": "
                    "no se presentó."
                )
                titulo = "Revisamos una llegada sin confirmar"
            elif automatic:
                paso = f"No registramos la llegada de {quien} a \"{turno}\"."
                titulo = "No registramos la llegada a tu turno"
            else:
                paso = f"Marcaste que {quien} no se presentó a \"{turno}\"."
                titulo = "Reofrecimos tu turno como urgente"
            motivo_cierre = f"{quien} no se presentó"
            tipo = NotificationType.SHIFT_REOPENED
        elif motivo is MotivoDesasignacion.CANCELACION:
            paso = (
                f"El trabajador canceló su asignación al turno \"{turno}\" "
                "luego de confirmarla."
            )
            titulo = "El trabajador canceló su asignación"
            motivo_cierre = "la persona confirmada canceló"
            tipo = NotificationType.SHIFT_REOPENED
        elif motivo is MotivoDesasignacion.SIN_RESPUESTA:
            nombre = await self._worker_name(left_worker_profile_id)
            quien = nombre or "La persona elegida"
            paso = f"{quien} no contestó si va a \"{turno}\"."
            titulo = f"{quien} no confirmó a tiempo"
            motivo_cierre = f"{nombre or 'la persona elegida'} no confirmó a tiempo"
            tipo = NotificationType.SHIFT_REOPENED
        elif motivo is None:
            # Suspensión de la cuenta (ADR-0024): no se dice por qué.
            paso = f"La persona asignada a \"{turno}\" ya no puede tomarlo."
            titulo = "Tu turno volvió a buscar personal"
            motivo_cierre = "la persona asignada ya no puede tomarlo"
            tipo = NotificationType.SHIFT_REOPENED
        else:
            paso = f"El trabajador asignado rechazó el turno \"{turno}\"."
            titulo = "Rechazaron un turno"
            motivo_cierre = "la persona asignada lo rechazó"
            tipo = NotificationType.SHIFT_REJECTED

        if outcome is Reapertura.SIN_CUBRIR:
            await self._notify_company(
                shift.company_id,
                NotificationType.SHIFT_NOT_COVERED,
                "Un turno quedó sin cubrir",
                (
                    f"\"{turno}\" quedó sin cubrir: {motivo_cierre} y queda muy "
                    f"poco horario (menos de {format_duracion(REOFFER_MIN_REMAINING + REOFFER_MIN_OFFER_WINDOW)}), "
                    "así que no lo reofrecimos. Podés publicarlo de nuevo."
                ),
                link=f"/shifts?turno={shift.id}",
            )
        elif outcome is Reapertura.REOFRECIDO:
            await self._notify_company(
                shift.company_id,
                tipo,
                titulo,
                (
                    f"{paso} Como ya había empezado, lo reofrecimos como urgente "
                    f"hasta las {_hora(shift.offered_until)}, dos horas antes de que "
                    f"termine (a las {_hora(shift.end_at)}); se paga lo que reste "
                    "desde que llegue el reemplazo."
                ),
                # Lo que el comercio necesita es elegir a otro: el aviso abre
                # los candidatos de ESE turno.
                link=candidatos,
            )
        else:
            # Todavía no había empezado: el aviso de siempre.
            if motivo is None:
                sigue = (
                    "El turno volvió a buscar personal: elegí a otra persona entre "
                    "los postulantes."
                )
            elif motivo is MotivoDesasignacion.SIN_RESPUESTA:
                # Puede no haber nadie más en la lista: no se promete.
                sigue = (
                    "El turno volvió a buscar personal: elegí a otra persona o "
                    "esperá a que se postule alguien más."
                )
            else:
                sigue = "Volvió a buscar personal."
            await self._notify_company(
                shift.company_id,
                tipo,
                titulo,
                f"{paso} {sigue}",
                link=candidatos,
            )

    async def _publication_subscription(self, company_id: UUID, now: datetime) -> Subscription:
        """La suscripción del comercio con la ventana de uso al día. No guarda
        nada: si la ventana venció, la nueva queda en la entidad, y en la base
        la abre recién el turno completado que se cuenta
        (`SubscriptionRepository.register_completed_shift`, ADR-0048)."""
        # ADR-0022: con el cobro real exigido (`billing_enforced` = tope
        # prendido + credenciales de Mercado Pago) un comercio nuevo arranca
        # `pendiente`. Con el cobro apagado arranca `activa` (la beta).
        subscription = await self._subscriptions.get_or_create(
            company_id,
            initial_status=(
                SubscriptionStatus.PENDIENTE
                if settings.billing_enforced
                else SubscriptionStatus.ACTIVA
            ),
        )
        subscription.roll_period_if_expired(now)
        return subscription

    async def _ensure_publication_allowed(self, company_id: UUID) -> None:
        """Gating de capacidad por plan (ADR-0005 Fase 1): antes de publicar
        se consulta el plan del comercio vía el puerto de dominio de
        `subscription` (`SubscriptionRepository` + config de planes —
        cero import de la capa de aplicación ajena, mismo patrón cross-módulo
        que `CompanyProfileRepository`/`WorkerProfileRepository`).

        Si el plan tiene tope de turnos y en el período actual ya se
        completaron tantos turnos como el tope (`turnos_usados_mes`, que desde
        el ADR-0048 cuenta turnos completados con alguien, no publicados),
        levanta `PlanLimitExceededError` (la API la mapea a 402) sin tocar el
        turno ni el contador. No bloquea turnos ya en curso: sólo se llama
        acá, en la transición a `publicado`.

        El TOPE sólo se hace cumplir si `subscriptions_enforced` está activo
        (default OFF): durante la beta temprana se quiere que los comercios
        publiquen libremente para generar liquidez; la mensualidad se enciende
        cuando la operadora decide monetizar (ADR-0005: "beta cerrada = primeros
        comercios en un escalón pago").

        Sólo consulta: el uso lo suma `_register_plan_usage`, al cerrarse el
        turno con alguien que lo trabajó."""
        now = datetime.now(timezone.utc)
        subscription = await self._publication_subscription(company_id, now)
        plan = get_plan(subscription.plan_code)
        # ADR-0022: con el cobro real exigido publicar pide además un mes
        # pago vigente. Con el cobro apagado esto no cambia nada.
        if settings.billing_enforced:
            subscription.ensure_paid(now)
        if settings.subscriptions_enforced:
            subscription.ensure_can_publish(plan)

    async def _register_plan_usage(self, shift: Shift) -> None:
        """Suma al uso del plan un turno que se completó: se cerró
        (finalizado, y después pagado) con alguien que lo trabajó (ADR-0048, reemplaza el
        «se cuenta al publicar» del ADR-0005). Una sola vez por turno: la
        marca `plan_usage_counted_at` se toma con un UPDATE condicional antes
        de sumar, así un cierre repetido o dos a la vez no lo cuentan dos
        veces. Se registra también con el tope y el cobro apagados, para
        tener el dato el día que se cobre.

        Cuenta en la ventana de uso vigente en el momento del cierre (los 30
        días del plan, `Subscription.period_start/period_end`): si ya venció,
        abre una nueva, igual que antes al publicar."""
        if shift.worker_profile_id is None or shift.status not in COMPLETED_STATUSES:
            return
        # Un turno de prueba no gasta el plan de nadie (ADR-0049).
        if await self._involves_test_account(shift):
            return
        now = datetime.now(timezone.utc)
        # Primero que la suscripción exista (puede confirmar su alta).
        await self._publication_subscription(shift.company_id, now)
        # La marca no se confirma sola: la confirma la suma, en el mismo
        # commit, así que si algo falla en el medio no queda un turno marcado
        # sin sumar. Se marcan todos los completados del comercio sin marca
        # (normalmente, éste): si un cierre anterior falló antes de sumar, el
        # siguiente lo levanta. La suma va en la base (`turnos_usados_mes +
        # n`), sin leer y reescribir: dos cierres a la vez del mismo comercio
        # cuentan los dos (CON-08).
        marcados = await self._shifts.mark_plan_usage_counted(shift.company_id, now)
        if marcados:
            await self._subscriptions.register_completed_shift(
                shift.company_id, now, marcados
            )

    async def cancel_shift(self, company_id: UUID, shift_id: UUID) -> Shift:
        """El comercio cancela el turno (terminal, cualquier estado no
        terminal salvo que ya se haya trabajado: con la salida marcada, U081,
        o con la llegada marcada y el horario cumplido, ADR-0053. Ése se
        finaliza y se paga).

        ADR-0007 (Parte C): si el trabajador ya estaba **comprometido**
        (`COMMITTED_STATUSES` — confirmó su asistencia o está en pleno ciclo
        de trabajo) al momento de cancelar, es una **cancelación tardía**: le
        avisamos al trabajador (in-app + push best-effort, mismo mecanismo
        que cualquier otra `Notification`) y le cuesta reputación al
        comercio (`CompanyProfileRepository.record_late_cancellation`,
        simétrico a `record_cancellation`/`record_no_show` del trabajador).
        Cancelar un turno que todavía no tiene a nadie comprometido (p. ej.
        BORRADOR, PUBLICADO, BUSCANDO_PERSONAL o incluso ASIGNADO sin
        confirmar todavía) no tiene este efecto: el trabajador no llegó a
        comprometerse.

        A quién se avisa (T3e, ver `_notify_shift_cancelled`): al asignado,
        haya confirmado o no, y a cada persona con la postulación pendiente.
        Primero queda guardado todo lo que cambia (turno, postulaciones,
        contador del comercio) y recién después salen los avisos, que no
        pueden hacer fallar una cancelación que ya está hecha."""
        shift = await self._get_owned(company_id, shift_id)
        return await self._cancel_owned(company_id, shift)

    async def cancel_event(self, company_id: UUID, event_id: UUID) -> list[Shift]:
        """El comercio cancela un evento entero de una vez (U084, decisión de
        Julieta del 2026-11-17): **las mismas reglas que cancelar cada
        puesto**, porque es eso, puesto por puesto. A cada asignado y a cada
        postulación pendiente le llega su aviso, y cada puesto con alguien ya
        comprometido suma su propia cancelación tardía al comercio.

        Los puestos que ya terminaron, se pagaron, quedaron sin cubrir o ya
        estaban cancelados no se tocan; tampoco los que ya se trabajaron
        (`Shift.can_be_cancelled`: se finalizan y se pagan). Devuelve los que
        se cancelaron ahora.
        Un evento inexistente o de otro comercio es `ShiftNotFoundError` (no
        se revela cuál de los dos); uno sin nada para cancelar,
        `InvalidShiftTransitionError`.

        Cada puesto se guarda por separado: si algo falla a mitad de camino,
        reintentar cancela los que quedaron (los ya cancelados se saltean)."""
        puestos = await self._shifts.list_by_event(company_id, event_id)
        if not puestos:
            raise ShiftNotFoundError(str(event_id))
        pendientes = [p for p in puestos if p.can_be_cancelled()]
        if not pendientes:
            raise InvalidShiftTransitionError(
                "Este evento ya no tiene puestos para cancelar."
            )
        # Una persona, un aviso por el evento entero, no uno por lugar
        # (ADR-0064). Quien tiene un puesto recibe el suyo, no el de postulante.
        avisados = {p.worker_profile_id for p in pendientes if p.worker_profile_id}
        return [
            await self._cancel_owned(company_id, puesto, avisados=avisados)
            for puesto in pendientes
        ]

    async def _cancel_owned(
        self, company_id: UUID, shift: Shift, *, avisados: set[UUID] | None = None
    ) -> Shift:
        """Cancela un turno que ya se sabe del comercio: guarda, rechaza las
        postulaciones pendientes, suma la tardía si correspondía y avisa. Lo
        comparten cancelar un turno y cancelar un evento entero. `avisados`:
        al cancelar el evento, quienes ya recibieron (o van a recibir) su
        aviso."""
        shift_id = shift.id
        was_committed = shift.status in COMMITTED_STATUSES
        affected_worker_profile_id = shift.worker_profile_id
        shift.cancel()
        updated = await self._shifts.update(shift)
        logger.info(
            "shift.cancelled",
            extra={
                "shift_id": str(updated.id),
                "company_id": str(company_id),
                "was_committed": was_committed,
            },
        )
        applicant_profile_ids = await self._reject_pending_applicants(shift_id)
        if (
            was_committed
            and affected_worker_profile_id is not None
            and await self._counts_for_company(updated, affected_worker_profile_id)
        ):
            await self._companies.record_late_cancellation(company_id)
        if avisados is not None:
            applicant_profile_ids = [w for w in applicant_profile_ids if w not in avisados]
            avisados.update(applicant_profile_ids)
        else:
            # Quien sigue pendiente en un lugar igual abierto no perdió nada
            # (ADR-0064): no se le avisa.
            applicant_profile_ids = await self._without_open_equal_place(
                updated, applicant_profile_ids
            )
        await self._notify_shift_cancelled(
            updated,
            assigned_worker_profile_id=affected_worker_profile_id,
            was_committed=was_committed,
            applicant_profile_ids=applicant_profile_ids,
        )
        return updated

    async def _notify_shift_cancelled(
        self,
        shift: Shift,
        *,
        assigned_worker_profile_id: UUID | None,
        was_committed: bool,
        applicant_profile_ids: list[UUID],
    ) -> None:
        """Avisos de un turno que el comercio acaba de cancelar: una persona,
        un aviso.

        - Asignado que ya había confirmado (cancelación tardía, ADR-0007):
          `SHIFT_CANCELLED_LATE`, como hasta ahora. Si además ya había marcado
          la llegada, el mismo aviso con qué pasa con lo que trabajó.
        - Asignado que todavía no había confirmado: `SHIFT_CANCELLED`. Antes
          no le llegaba nada y el panel del comercio decía «se le avisa».
        - Cada postulación que estaba pendiente: `APPLIED_SHIFT_CANCELLED`.
          El texto sólo nombra el turno: ni el motivo ni los demás postulantes.

        Quien había quedado afuera al asignarse el turno (postulación ya
        rechazada) no recibe nada: su postulación no estaba viva.

        Nunca propaga: el turno ya quedó cancelado y un error acá (la base
        rechaza el aviso, cae el push) no puede devolverle un 500 al comercio.
        Los dos avisos fallan por separado, y eso descansa en que el adaptador
        de avisos deja la sesión usable cuando su escritura falla
        (`SqlAlchemyNotificationRepository._commit_or_reset`)."""
        name = shift.title or shift.position.label
        try:
            if assigned_worker_profile_id is not None and shift.cancelled_after_arrival:
                # Trabajó una parte: además de enterarse, tiene que saber que
                # el cobro no se pierde con la cancelación (ADR-0053).
                await self._notify_worker(
                    assigned_worker_profile_id,
                    NotificationType.SHIFT_CANCELLED_LATE,
                    "El comercio canceló tu turno",
                    (
                        f"\"{name}\" se canceló después de tu llegada. Coordiná con "
                        "el comercio el pago de lo que trabajaste: si no te paga, "
                        "vas a poder avisarlo desde «Mis turnos»."
                    ),
                    link=f"/my-shifts?turno={shift.id}",
                )
            elif assigned_worker_profile_id is not None and was_committed:
                await self._notify_worker(
                    assigned_worker_profile_id,
                    NotificationType.SHIFT_CANCELLED_LATE,
                    "El comercio canceló tu turno",
                    (
                        f"\"{name}\" fue cancelado por "
                        "el comercio después de que confirmaste tu asistencia."
                    ),
                    link=f"/my-shifts?turno={shift.id}",
                )
            elif assigned_worker_profile_id is not None:
                await self._notify_worker(
                    assigned_worker_profile_id,
                    NotificationType.SHIFT_CANCELLED,
                    "El comercio canceló el turno",
                    (
                        f"\"{name}\" se canceló antes de que confirmaras. "
                        "Ya no tenés que responder."
                    ),
                    link=f"/my-shifts?turno={shift.id}",
                )
        except Exception:
            logger.exception(
                "Aviso de cancelación al asignado: fallo inesperado, no se "
                "propaga (shift_id=%s)",
                shift.id,
            )
        try:
            notices: list[Notification] = []
            already_notified = {assigned_worker_profile_id}
            for profile_id in applicant_profile_ids:
                if profile_id in already_notified:
                    continue
                already_notified.add(profile_id)
                profile = await self._workers.get_by_id(profile_id)
                if profile is None:
                    continue
                notices.append(
                    Notification(
                        user_id=profile.user_id,
                        type=NotificationType.APPLIED_SHIFT_CANCELLED,
                        title="Se canceló un turno al que te postulaste",
                        message=(
                            f"El comercio canceló \"{name}\". Tu postulación "
                            "quedó sin efecto: mirá otros turnos cerca."
                        ),
                    )
                )
            await self._notifications.add_many(notices)
        except Exception:
            logger.exception(
                "Aviso de cancelación a postulantes: fallo inesperado, no se "
                "propaga (shift_id=%s)",
                shift.id,
            )

    async def mark_no_show(
        self, company_id: UUID, shift_id: UUID, *, _trigger: str = "manual"
    ) -> Shift:
        """El comercio marca que el trabajador asignado no se presentó
        (ADR-0007, Parte C): sólo alcanzable desde `CONFIRMADO`/`EN_CAMINO`
        (antes del check-in — si ya hizo check-in, se presentó).

        Efectos: (a) libera el turno (vuelve a `BUSCANDO_PERSONAL`, mismo
        patrón que `worker_cancel`) para re-buscar o, si el comercio lo
        prefiere, cancelarlo con `cancel_shift` a continuación; (b) impacta
        la reputación del trabajador de forma trazable
        (`WorkerProfileRepository.record_no_show`, mismo patrón que
        `record_cancellation` — nunca un UPDATE a mano); (c) queda
        registrado en el propio turno (`Shift.no_show_at`/
        `last_no_show_worker_profile_id`) y notifica al trabajador para que
        pueda ver/disputar el evento.

        `_trigger` distingue quién lo marcó: el comercio (default, endpoint
        real), el scheduler (`"automatic"`, `auto_mark_no_show`) o la
        administración al revisar una llegada avisada que el comercio no
        contestó (`"review"`, ADR-0061). No es parte del contrato público:
        etiqueta el evento y elige el texto de los avisos. La del reloj no
        corre para quien avisó que llegó (`Shift.auto_no_show`)."""
        shift = await self._get_owned(company_id, shift_id)
        absent_worker_profile_id = shift.worker_profile_id
        if _trigger == "automatic":
            outcome = shift.auto_no_show()
        elif _trigger == "review":
            # La decide la administración sobre una llegada avisada (ADR-0061).
            outcome = shift.review_no_show()
        else:
            outcome = shift.no_show()
        updated = await self._shifts.update(shift)
        logger.info(
            "worker.no_show",
            extra={
                "shift_id": str(updated.id),
                "worker_profile_id": (
                    str(absent_worker_profile_id) if absent_worker_profile_id else None
                ),
                "trigger": _trigger,
            },
        )
        # Una ausencia siempre cae con el turno empezado: se reofrece como
        # urgente o, si quedan menos de 2 horas, pasa a «no cubierto» (U080).
        await self._record_reopen(
            updated,
            outcome,
            left_worker_profile_id=absent_worker_profile_id,
            motivo=MotivoDesasignacion.AUSENCIA,
        )
        if absent_worker_profile_id is not None:
            if await self._counts_for_worker(updated, absent_worker_profile_id):
                await self._workers.record_no_show(absent_worker_profile_id)
            nombre = updated.title or updated.position.label
            if _trigger == "automatic":
                # Nadie lo marcó: el sistema no vio su llegada. Se le cuenta
                # como fue (U082/U089) y se le dice cómo reclamar.
                title = "No registramos tu llegada"
                message = (
                    f"No registramos tu llegada al turno \"{nombre}\" y quedó "
                    "como ausencia. Si fue un error, escribinos desde Soporte."
                )
            elif _trigger == "review":
                title = "Revisamos tu aviso de llegada"
                message = (
                    f"Revisamos tu aviso de llegada al turno \"{nombre}\" y quedó "
                    "como ausencia. Si fue un error, escribinos desde Soporte."
                )
            else:
                title = "Te marcaron como no presentado"
                message = (
                    f"El comercio marcó que no te presentaste al turno "
                    f"\"{nombre}\". Esto impacta tu reputación. "
                    "Si fue un error, escribinos desde Soporte."
                )
            # El aviso tiene un solo destino: el perfil, donde se ve la
            # ausencia. «Soporte» queda como texto, no como segundo link.
            await self._notify_worker(
                absent_worker_profile_id,
                NotificationType.SHIFT_NO_SHOW,
                title,
                message,
                link="/profile",
            )
        # Al comercio, un aviso que le cuenta qué pasó y qué hizo la app con
        # el turno (antes de U080 la ausencia no le avisaba nada); y a quienes
        # están cerca, el turno reofrecido.
        await self._announce_reopen(
            updated,
            outcome,
            left_worker_profile_id=absent_worker_profile_id,
            motivo=MotivoDesasignacion.AUSENCIA,
            automatic=_trigger == "automatic",
            por_revision=_trigger == "review",
        )
        return updated

    async def list_shifts_awaiting_checkin(self) -> list[Shift]:
        """Turnos CONFIRMADO/EN_CAMINO sin check-in, para el scheduler de
        asistencia (ADR-0008). Sin scoping por comercio: lo recorre un
        proceso de sistema, no un request autenticado."""
        return await self._shifts.list_awaiting_checkin()

    async def send_checkin_reminder(self, shift_id: UUID, paso: int = 1) -> Shift:
        """Recordatorio de llegada número `paso` (puntualidad real, ADR-0008
        act. 2026-11-26): 10 minutos antes de la hora en que se espera a la
        persona, a esa hora y 5 minutos después. Lo dispara el scheduler
        (`punctuality.recordatorio_pendiente`). Guarda el paso para no
        repetirlo. Desde el segundo también se le avisa al comercio, una
        sola vez: si la persona no marcó, él dice si llegó."""
        shift = await self.get_shift(shift_id)
        # Entre que el scheduler listó el turno y esta lectura la persona pudo
        # marcar la llegada o dejar el turno: ya no hay a quién recordarle, y
        # escribir el paso le sacaría los recordatorios a quien lo tome después.
        if shift.worker_profile_id is None or shift.status not in (
            ShiftStatus.CONFIRMADO,
            ShiftStatus.EN_CAMINO,
        ):
            return shift
        if shift.checkin_reminder_step >= paso:
            return shift
        # Ya avisó que llegó (ADR-0061): no se le pide que marque, ni se le
        # dice al comercio que no marcó. Sin guardar el paso: si el comercio
        # dice «Todavía no llegó», los recordatorios siguen donde estaban.
        if shift.arrival_report_pending:
            return shift
        avisar_al_comercio = (
            paso >= PASO_AVISO_AL_COMERCIO
            and shift.checkin_reminder_step < PASO_AVISO_AL_COMERCIO
        )
        shift.checkin_reminder_step = paso
        shift.checkin_reminder_sent_at = datetime.now(timezone.utc)
        updated = await self._shifts.update(shift)
        if updated.worker_profile_id is None:
            return updated
        turno = f"\"{updated.title or updated.position.label}\""
        if paso == 1:
            titulo = "Tu turno está por empezar"
            mensaje = f"Cuando entres al local, marcá tu llegada en {turno}."
        elif paso == 2:
            titulo = "Es la hora de tu turno"
            mensaje = f"Si ya estás en el local, marcá tu llegada en {turno}."
        else:
            titulo = "¿Ya llegaste a tu turno?"
            mensaje = (
                f"Todavía no marcaste tu llegada en {turno}. Marcala para que "
                "el comercio sepa que ya estás."
            )
        await self._notify_worker(
            updated.worker_profile_id,
            NotificationType.CHECKIN_REMINDER,
            titulo,
            mensaje,
            # «Llegué» vive en Matches > Asignados (U066).
            link=f"/my-shifts?turno={updated.id}",
        )
        if avisar_al_comercio:
            nombre = await self._worker_name(updated.worker_profile_id) or "La persona asignada"
            await self._notify_company(
                updated.company_id,
                NotificationType.WORKER_NOT_CHECKED_IN,
                f"{nombre} todavía no marcó la llegada",
                (
                    f"Si ya está en el local, tocá «Ya llegó» en el turno {turno}. "
                    "Si no llega, podés marcar «No se presentó» desde «Más»."
                ),
                link=f"/shifts?turno={updated.id}",
            )
        return updated

    async def company_check_in(
        self, company_id: UUID, shift_id: UUID, *, on_time: bool
    ) -> Shift:
        """«Ya llegó»: el comercio marca la llegada de quien no la marcó, y
        dice si fue a horario o tarde (puntualidad real, ADR-0008 act.
        2026-11-26). La persona se entera."""
        shift = await self._get_owned(company_id, shift_id)
        worker_profile_id = shift.worker_profile_id
        shift.company_check_in(on_time)
        updated = await self._shifts.update(shift)
        if worker_profile_id is not None:
            # A quien tomó el turno ya empezado no se le mide la puntualidad:
            # el aviso no le dice «a horario» ni «tarde».
            como = (
                ""
                if updated.arrival_on_time is None
                else f" {'a horario' if updated.arrival_on_time else 'tarde'}"
            )
            await self._notify_worker(
                worker_profile_id,
                NotificationType.ARRIVAL_MARKED_BY_COMPANY,
                "El comercio marcó tu llegada",
                (
                    f"{await self._shift_name_with_company(updated)}: el comercio indicó que "
                    f"llegaste{como}. Tu llegada ya quedó "
                    "marcada: no hace falta que la marques. Si no fue así, escribinos "
                    "desde Soporte."
                ),
                link=f"/my-shifts?turno={updated.id}",
            )
        # Plazo nuevo: el aviso de marcar la salida (ADR-0053).
        notify_scheduler()
        return updated

    async def send_departure_reminder(self, shift_id: UUID) -> Shift:
        """Push al trabajador para que avise al comercio cuando sale ("va en
        camino"). Lo dispara el scheduler `DEPARTURE_REMINDER_LEAD` antes del
        inicio de un turno CONFIRMADO. No prende nada solo: compartir la
        ubicación sigue siendo un toque del trabajador, esto sólo le recuerda
        que existe. Idempotente vía `departure_reminder_sent_at`."""
        shift = await self.get_shift(shift_id)
        sent_at = datetime.now(timezone.utc)
        # Marca de sistema: no sube la versión del turno (ADR-0016), así un
        # «Confirmar» con la versión previa no da «El turno cambió».
        claimed = shift.worker_profile_id is not None and (
            await self._shifts.mark_departure_reminder_sent(
                shift.id, shift.worker_profile_id, sent_at
            )
        )
        updated = await self.get_shift(shift_id)
        if claimed and updated.worker_profile_id is not None:
            start_utc = updated.start_at
            if start_utc.tzinfo is None:  # SQLite (tests) devuelve naive, en UTC
                start_utc = start_utc.replace(tzinfo=timezone.utc)
            start = start_utc.astimezone(ARG_TZ)
            await self._notify_worker(
                updated.worker_profile_id,
                NotificationType.DEPARTURE_REMINDER,
                f"Tu turno arranca a las {start:%H:%M}",
                (
                    "Cuando salgas, tocá \"Va en camino\" para que el comercio "
                    "sepa que estás llegando."
                ),
                # «Va en camino» vive en Matches > Asignados (U066).
                link=f"/my-shifts?turno={updated.id}",
            )
        return updated

    # --- Reconfirmación antes del turno (ADR-0031, P3) ----------------------

    def _cuando(self, shift: Shift, ahora: datetime) -> str:
        """`hoy a las 21:00` o `mañana a las 21:00`, en hora argentina."""
        start = shift.start_at
        if start.tzinfo is None:  # SQLite (tests) devuelve naive, en UTC
            start = start.replace(tzinfo=timezone.utc)
        start = start.astimezone(ARG_TZ)
        if ahora.tzinfo is None:
            ahora = ahora.replace(tzinfo=timezone.utc)
        hoy = ahora.astimezone(ARG_TZ).date()
        if start.date() == hoy:
            dia = "hoy"
        elif start.date() == hoy + timedelta(days=1):
            dia = "mañana"
        else:
            dia = f"el {start:%d/%m}"
        return f"{dia} a las {start:%H:%M}"

    async def send_reconfirmation_request(
        self, shift_id: UUID, paso: PasoReconfirmacion
    ) -> Shift:
        """«¿Seguís disponible?» a quien confirmó el turno. Lo dispara el scheduler
        a las 24 y a las 3 horas del inicio (`reconfirmacion.paso_pendiente`).
        Idempotente: la marca del aviso se toma antes de mandarlo."""
        field = (
            "reconfirm_24h_sent_at"
            if paso is PasoReconfirmacion.PRIMER_AVISO
            else "reconfirm_3h_sent_at"
        )
        shift = await self.get_shift(shift_id)
        ahora = datetime.now(timezone.utc)
        claimed = shift.worker_profile_id is not None and (
            await self._shifts.mark_reconfirmation(
                shift.id, shift.worker_profile_id, field, ahora
            )
        )
        updated = await self.get_shift(shift_id)
        if claimed and updated.worker_profile_id is not None:
            company = await self._companies.get_by_id(updated.company_id)
            donde = f" en {company.name}" if company is not None and company.name else ""
            cuando = self._cuando(updated, ahora)
            # Se pregunta por la disponibilidad, no se controla si va a
            # cumplir (consulta legal, 2026-11-26).
            await self._notify_worker(
                updated.worker_profile_id,
                NotificationType.RECONFIRM_REQUEST,
                "¿Seguís disponible para este turno?",
                (
                    f"{cuando[0].upper()}{cuando[1:]}{donde}. Indicá si mantenés tu "
                    "disponibilidad para que el comercio pueda organizarse."
                ),
                link=f"/my-shifts?turno={updated.id}",
            )
        return updated

    async def alert_not_reconfirmed(self, shift_id: UUID) -> Shift:
        """Le avisa al comercio que la persona no contestó si sigue yendo. No
        le saca el turno a nadie: decide el comercio. Lo dispara el scheduler
        2 horas antes del inicio."""
        shift = await self.get_shift(shift_id)
        ahora = datetime.now(timezone.utc)
        worker_profile_id = shift.worker_profile_id
        claimed = worker_profile_id is not None and (
            await self._shifts.mark_reconfirmation(
                shift.id, worker_profile_id, "no_reconfirm_alert_sent_at", ahora
            )
        )
        updated = await self.get_shift(shift_id)
        if claimed and worker_profile_id is not None:
            name = await self._worker_name(worker_profile_id) or "La persona asignada"
            await self._notify_company(
                updated.company_id,
                NotificationType.WORKER_NOT_RECONFIRMED,
                f"Todavía no hay respuesta de {name}",
                (
                    f"Aún no indicó si mantiene su disponibilidad para el turno de "
                    f"{self._cuando(updated, ahora)}. Podés escribirle o decidir cómo seguir."
                ),
                link=f"/shifts?turno={updated.id}",
            )
        return updated

    async def reconfirm(self, worker_profile_id: UUID, shift_id: UUID) -> Shift:
        """«Sí, sigo disponible»: la persona asignada reconfirma que va. Queda la fecha y
        el comercio lo ve en el turno; no avisa a nadie ni sube la versión."""
        shift = await self._get_assigned_to(worker_profile_id, shift_id)
        if not self._reconfirmacion_activa or shift.status != ShiftStatus.CONFIRMADO:
            raise InvalidShiftTransitionError(no_se_puede("reconfirmar", shift.status))
        # Sólo contesta una pregunta hecha: un «Sí, sigo disponible» anticipado dejaría al
        # comercio sin el aviso de que la persona no contestó después. Sin
        # pregunta pendiente no hace nada (y un reintento no da error).
        if not shift.reconfirmation_pending:
            return shift
        await self._shifts.mark_reconfirmation(
            shift.id,
            worker_profile_id,
            "reconfirmed_at",
            datetime.now(timezone.utc),
            only_once=False,
        )
        return await self.get_shift(shift_id)

    async def auto_mark_no_show(self, shift_id: UUID) -> Shift:
        """Marca no-show automático (ADR-0008): lo dispara el scheduler
        cuando pasó `NO_SHOW_GRACE_PERIOD` desde `start_at` sin check-in.
        Reutiliza `mark_no_show` scopeado al `company_id` real del turno (no
        viene de un request de ese comercio, lo dispara un proceso de
        sistema)."""
        shift = await self.get_shift(shift_id)
        return await self.mark_no_show(shift.company_id, shift.id, _trigger="automatic")

    async def list_shifts_awaiting_coverage_check(self) -> list[Shift]:
        """Turnos PUBLICADO/BUSCANDO_PERSONAL/ASIGNADO cuyo `start_at` ya
        pasó (o está por pasar), para el scheduler de "no cubierto"
        (ADR-0015). Sin scoping por comercio: lo recorre un proceso de
        sistema, igual que `list_shifts_awaiting_checkin`."""
        return await self._shifts.list_awaiting_coverage_check()

    async def mark_not_covered(self, shift_id: UUID) -> Shift:
        """Resuelve automáticamente un turno cuyo período de gracia después
        de `start_at` se agotó sin llegar a CONFIRMADO (ADR-0015).

        Dispara `Shift.mark_not_covered()` (sin reputación, sin reabrir —ver
        su docstring) y avisa SÓLO al comercio: si había alguien asignado sin
        confirmar, no se le manda nada — no hay nada que ese trabajador tenga
        que hacer con esa noticia, el momento ya pasó.

        El scheduler decide llamar con una foto del turno leída antes: si en
        el medio se reofreció (U080), su plazo pasó a `end_at`. Con el turno
        recién leído, si todavía no corresponde (`coverage_deadline`), no se
        hace nada: la próxima pasada decide con el estado nuevo.

        Con la cuenta del comercio suspendida el turno vence igual, pero sin
        ningún aviso (ADR-0024, actualización 2026-11-18)."""
        shift = await self.get_shift(shift_id)
        if _naive(datetime.now(timezone.utc)) < coverage_deadline(shift):
            logger.info(
                "scheduler.skipped",
                extra={"shift_id": str(shift.id), "reason": "coverage_deadline_moved"},
            )
            return shift
        # Una ausencia previa (`no_show_at`, que sólo pone `Shift.no_show()` y
        # nunca se limpia) hace falso decir «nadie confirmó» (U082). El texto de
        # la ausencia vale en todos los caminos: aun si después se asignó a otra
        # persona y no llegó a confirmar o canceló, igual hubo alguien confirmado
        # que no se presentó y no se consiguió reemplazo a tiempo.
        tras_ausencia = shift.no_show_at is not None
        reofrecido = shift.is_reoffered
        # Comercio suspendido (ADR-0024, actualización 2026-11-18): el turno
        # estaba oculto. Vence igual, pero queda marcado (fuera de las métricas
        # de cobertura, también si la cuenta se reactiva) y no se avisa.
        suspendida = not await self.company_account_active(shift.company_id)
        shift.mark_not_covered(company_suspended=suspendida)
        updated = await self._shifts.update(shift)
        logger.info(
            "shift.not_covered",
            extra={
                "shift_id": str(updated.id),
                "company_id": str(updated.company_id),
                "company_suspended": suspendida,
            },
        )
        if suspendida:
            return updated
        nombre = updated.title or updated.position.label
        if reofrecido:
            # U080: se reabrió ya empezado y se ofreció mientras le quedaba
            # horario. Decir «nadie confirmó» sería falso: alguien lo tuvo y
            # lo dejó.
            message = (
                f"\"{nombre}\" quedó sin cubrir: lo reofrecimos como urgente y no "
                "se consiguió reemplazo a tiempo. Podés publicarlo de nuevo."
            )
        elif tras_ausencia:
            message = (
                f"\"{nombre}\" quedó sin cubrir: una "
                "persona confirmada no se presentó y no se consiguió reemplazo a "
                "tiempo. Podés publicarlo de nuevo."
            )
        else:
            message = (
                f"Se agotó el tiempo para cubrir \"{nombre}\" "
                "sin que nadie confirmara. Podés publicarlo de nuevo."
            )
        await self._notify_company(
            updated.company_id,
            NotificationType.SHIFT_NOT_COVERED,
            "Un turno quedó sin cubrir",
            message,
            link=f"/shifts?turno={updated.id}",
        )
        return updated

    async def assign_worker(
        self, company_id: UUID, shift_id: UUID, worker_profile_id: UUID
    ) -> Shift:
        """El comercio asigna el turno a uno de los candidatos recomendados.

        Este es el momento real de "aceptación" que ve el trabajador (el
        comercio elige a un postulante o asigna directo, ver
        `ApplicationService`): además de la notificación in-app, se le manda
        un email best-effort avisándole (`_send_acceptance_email`).

        Si el trabajador tenía una `ShiftApplication` a este mismo turno
        (PENDIENTE, o DESASIGNADA si ya lo había tenido y lo dejó), pasa a
        ACEPTADA (ver `_accept_application`). Si fue asignado directo
        (búsqueda/mapa, sin postulación previa) no hay nada que actualizar y
        no falla. Los demás postulantes del turno pasan a RECHAZADA
        (`_reject_pending_applicants`, TECH_DEBT P5): antes su postulación
        quedaba "pendiente" para siempre aunque ya no tuvieran chance. Si el
        turno se reabre (el asignado rechaza/cancela/no-show), esos rechazos se
        revierten (`_restore_rejected_applicants`)."""
        shift = await self._get_owned(company_id, shift_id)
        # Un perfil inexistente antes terminaba en error de FK (500).
        profile = await self._workers.get_by_id(worker_profile_id)
        if profile is None:
            raise AssigneeNotFoundError()
        # Arenero (ADR-0049): para un comercio real una persona de prueba no
        # existe (y al revés). Mismo 404 que un perfil que no está.
        if not se_cruzan(
            await self.company_is_test_account(company_id),
            await self._worker_is_test_account(worker_profile_id),
        ):
            raise AssigneeNotFoundError()
        # Primero el turno: si no admite la asignación, el error es el de
        # siempre y no depende de quién sea la persona (si no, el 409 de
        # abajo le diría al comercio que esa cuenta está suspendida sin que
        # pase nada: no-disclosure). `assign` lo vuelve a exigir.
        if not shift.admits_assignment:
            shift.assign(worker_profile_id)
        # Cuenta suspendida (ADR-0024): no podría entrar a confirmar y el
        # turno quedaría «Esperando que confirme» para siempre. Se corta acá,
        # antes de tocar el turno y a los demás postulantes.
        user = await self._users.get_by_id(profile.user_id)
        if user is None or not user.is_active:
            raise AssigneeUnavailableError()
        # Identidad sin verificar (2026-11-26): postularse es libre, pero
        # para que le asignen un turno la persona tiene que estar verificada.
        if self._verificacion_obligatoria and self._identity_verified is not None:
            if user.id not in await self._identity_verified([user.id]):
                raise AssigneeNotVerifiedError()
        # Ya se comprometió con otro turno a esa hora (ADR-0053): no iba a
        # poder confirmar, y este turno quedaba esperándola para nada.
        if await self._shifts.busy_worker_ids([worker_profile_id], shift):
            raise AssigneeBusyError()
        # Ni dos lugares iguales del mismo evento (ADR-0064), tampoco sin
        # confirmar todavía.
        if await self._holds_equal_place(shift, worker_profile_id):
            raise AssigneeBusyError()
        if await self._se_ofrecio_para_ya(shift, worker_profile_id):
            return await self._aceptar_y_confirmar(shift, worker_profile_id, company_id)
        shift.assign(worker_profile_id)
        updated = await self._shifts.update(shift)
        logger.info(
            "shift.assigned",
            extra={
                "shift_id": str(updated.id),
                "worker_profile_id": str(worker_profile_id),
                "company_id": str(company_id),
            },
        )
        await self._accept_application(shift_id, worker_profile_id)
        await self._reject_pending_applicants(shift_id)
        # Un verbo por acto: el local elige, quien trabaja confirma.
        company = await self._companies.get_by_id(updated.company_id)
        local = (company.name if company is not None else None) or "Un local"
        assert updated.confirm_by is not None  # lo pone `Shift.assign`
        hasta = format_hasta_art(updated.confirm_by)
        await self._notify_worker(
            worker_profile_id,
            NotificationType.SHIFT_ASSIGNED,
            f"Te eligieron para {updated.title or updated.position.label}",
            # Con el horario entero y el pago: pudo cambiar desde que se postuló.
            f"{local} te eligió para el {format_turno_art(updated.start_at, updated.end_at)}. "
            f"Paga {pesos(updated.pay_amount)}. "
            f"Falta que digas «¡oído!»: confirmá que vas, tenés hasta {hasta}.",
            # Directo a ese turno: uno de la semana que viene no está a la vista
            # al entrar a «Mis turnos», y el plazo corre.
            link=f"/my-shifts?turno={updated.id}",
        )
        await self._send_acceptance_email(worker_profile_id, updated)
        # Plazos nuevos: el recordatorio y el vencimiento de su respuesta.
        notify_scheduler()
        return updated

    async def _se_ofrecio_para_ya(self, shift: Shift, worker_profile_id: UUID) -> bool:
        """Carril urgente (`shift/domain/urgente.py`, ADR-0034): la persona
        reconoció «Puedo ir ya» al postularse, y eso se GUARDÓ en la
        postulación (`se_ofrecio_para_ya`): acá no se recalcula con fechas.
        Sólo cuenta una postulación vigente (PENDIENTE), sin importar desde qué
        lista la elija el comercio: a quien no se postuló, o vuelve a elegir
        después de que dejó el turno, se le sigue pidiendo que confirme."""
        if not self._urgente_directo:
            return False
        application = await self._applications.get_by_shift_and_worker(
            shift.id, worker_profile_id
        )
        return (
            application is not None
            and application.status == ApplicationStatus.PENDIENTE
            and application.se_ofrecio_para_ya
        )

    async def _aceptar_y_confirmar(
        self, shift: Shift, worker_profile_id: UUID, company_id: UUID
    ) -> Shift:
        """El comercio acepta a quien se ofreció para ya: el turno pasa a
        CONFIRMADO en el mismo paso. Mismas guardas que `confirm_assignment`
        (agenda serializada y regla de doble turno): si mientras tanto la
        persona quedó comprometida en otro lado, el turno no se toca."""
        await self._workers.lock_agenda(worker_profile_id)
        others = await self._shifts.list_by_worker_and_statuses(
            worker_profile_id, COMMITTED_STATUSES
        )
        others = [s for s in others if s.id != shift.id]
        if any(shift.overlaps(other) for other in others):
            raise AssigneeBusyError()
        shift.assign(worker_profile_id)
        shift.confirm(others)
        updated = await self._shifts.update(shift)
        logger.info(
            "shift.assigned_and_confirmed",
            extra={
                "shift_id": str(updated.id),
                "worker_profile_id": str(worker_profile_id),
                "company_id": str(company_id),
            },
        )
        await self._accept_application(updated.id, worker_profile_id)
        await self._reject_pending_applicants(updated.id)
        nombre = await self._shift_name_with_company(updated)
        await self._notify_worker(
            worker_profile_id,
            NotificationType.SHIFT_ASSIGNED,
            "¡Te aceptaron! El turno es tuyo",
            (
                f"{nombre}, {format_turno_art(updated.start_at, updated.end_at)}. "
                "Ya quedó confirmado: no hace falta que hagas nada más. Avisá cuando salgas."
            ),
            link=f"/my-shifts?turno={updated.id}",
        )
        await self._withdraw_overlapping_applications(worker_profile_id, updated)
        # El mismo mail de aceptación, en su variante «ya quedó confirmado».
        await self._send_acceptance_email(worker_profile_id, updated, confirmado=True)
        notify_scheduler()
        return updated

    async def _accept_application(self, shift_id: UUID, worker_profile_id: UUID) -> None:
        """Marca ACEPTADA la postulación de este trabajador a este turno, si
        existe (asignación directa sin postulación previa no tiene nada que
        actualizar acá). Vale para la PENDIENTE, para la DESASIGNADA (el
        comercio vuelve a elegir a quien había rechazado, cancelado o faltado)
        y para la RETIRADA (lo asigna igual, desde «Recomendados»)."""
        application = await self._applications.get_by_shift_and_worker(
            shift_id, worker_profile_id
        )
        if application is None or application.status not in ASSIGNABLE_FROM:
            return
        application.accept()
        await self._applications.update(application)
        logger.info(
            "application.accepted",
            extra={"shift_id": str(shift_id), "worker_profile_id": str(worker_profile_id)},
        )

    async def _reject_pending_applicants(self, shift_id: UUID) -> list[UUID]:
        """Marca RECHAZADA las postulaciones PENDIENTE que quedan en un turno
        que dejó de estar abierto (se asignó a alguien, o el comercio lo
        canceló): antes quedaban 'pendiente' para siempre (TECH_DEBT P5).

        La del elegido ya pasó a ACEPTADA en `_accept_application` (o nunca
        existió, si fue asignación directa), así que el filtro por PENDIENTE
        nunca la toca: sólo caen los NO elegidos. No se notifica al perdedor a
        propósito (evita un mensaje desalentador que además sería erróneo si el
        turno se reabre; la corrección es sólo de estado para que no quede
        'esperando respuesta' eterno).

        Devuelve los perfiles cuya postulación acaba de rechazar: al cancelar
        el turno sí se les avisa (`_notify_shift_cancelled`), porque un turno
        cancelado no se reabre."""
        rejected_profile_ids: list[UUID] = []
        for application in await self._applications.list_by_shift(shift_id):
            if application.status == ApplicationStatus.PENDIENTE:
                application.reject()
                await self._applications.update(application)
                rejected_profile_ids.append(application.worker_profile_id)
        rejected_count = len(rejected_profile_ids)
        if rejected_count:
            # Un solo log agregado (no uno por postulante rechazado): son
            # rechazos automáticos del mismo evento (se cubrió el turno),
            # no decisiones individuales que valga la pena narrar una por una.
            logger.info(
                "application.rejected",
                extra={"shift_id": str(shift_id), "count": rejected_count},
            )
        return rejected_profile_ids

    async def _mark_unassigned(
        self, shift_id: UUID, worker_profile_id: UUID, motivo: MotivoDesasignacion
    ) -> None:
        """Deja escrito que quien tenía el turno lo dejó, y por qué (G4): su
        postulación pasa a DESASIGNADA con el motivo. El comercio la sigue
        viendo, al final de los postulantes y con su marca, y puede volver a
        asignarle el turno.

        Si la persona fue asignada sin haberse postulado no había fila: se
        crea, ya DESASIGNADA. Antes la postulación quedaba ACEPTADA para
        siempre y nada registraba el rechazo, la cancelación ni la ausencia.

        El turno ya se reabrió cuando se llega acá: si esto falla se registra
        y no se propaga (se pierde la marca, no la reapertura). Se intenta dos
        veces: si entre leer y escribir otro pedido creó la fila (la persona
        se postuló justo), la segunda vuelta la encuentra y la marca."""
        for attempt in (1, 2):
            try:
                if await self._write_unassigned(shift_id, worker_profile_id, motivo):
                    logger.info(
                        "application.unassigned",
                        extra={
                            "shift_id": str(shift_id),
                            "worker_profile_id": str(worker_profile_id),
                            "motivo": motivo.value,
                        },
                    )
                return
            except Exception:
                logger.exception(
                    "No se pudo marcar la desasignación (shift_id=%s, motivo=%s, intento=%s)",
                    shift_id,
                    motivo.value,
                    attempt,
                )

    async def _write_unassigned(
        self, shift_id: UUID, worker_profile_id: UUID, motivo: MotivoDesasignacion
    ) -> bool:
        """Una vuelta de `_mark_unassigned`. Devuelve si dejó la marca."""
        # El turno se guardó reabierto antes de llegar acá. Si en ese hueco el
        # comercio volvió a asignar a la misma persona, hoy lo tiene: marcarla
        # la dejaría «desasignada» con el turno en la mano.
        shift = await self._shifts.get_by_id(shift_id)
        if shift is not None and shift.worker_profile_id == worker_profile_id:
            return False
        application = await self._applications.get_by_shift_and_worker(
            shift_id, worker_profile_id
        )
        if application is None:
            await self._applications.add(
                ShiftApplication.unassigned(shift_id, worker_profile_id, motivo)
            )
            return True
        if application.status in ASSIGNABLE_FROM:
            # No estaba ACEPTADA: una fila de antes de la migración 0051 (se
            # la asignó sin tocar su postulación), o se postuló en el hueco
            # entre que el turno se reabrió y esta escritura.
            application.accept()
        if application.status != ApplicationStatus.ACEPTADA:
            logger.warning(
                "application.unassign_skipped",
                extra={
                    "shift_id": str(shift_id),
                    "worker_profile_id": str(worker_profile_id),
                    "status": application.status.value,
                },
            )
            return False
        application.unassign(motivo)
        await self._applications.update(application)
        return True

    # --- Lugares iguales de un evento (ADR-0064) ----------------------------

    async def _equal_places(self, shift: Shift) -> list[Shift]:
        if shift.event_id is None:
            return []
        puestos = await self._shifts.list_by_event(shift.company_id, shift.event_id)
        return lugares_iguales(shift, puestos)

    async def _holds_equal_place(self, shift: Shift, worker_profile_id: UUID) -> bool:
        """¿Ya tiene asignado o confirmado otro lugar igual? Con la agenda
        tomada, para que dos elecciones a la vez no pasen las dos."""
        if shift.event_id is None:
            return False
        await self._workers.lock_agenda(worker_profile_id)
        return any(
            s.worker_profile_id == worker_profile_id and s.status != ShiftStatus.CANCELADO
            for s in await self._equal_places(shift)
        )

    async def _leave_equal_places(self, worker_profile_id: UUID, shift: Shift) -> None:
        """Retira, sin aviso, sus postulaciones pendientes o rechazadas en los
        lugares iguales a `shift`: porque confirmó ése, o porque lo rechazó o
        canceló."""
        for lugar in await self._equal_places(shift):
            application = await self._applications.get_by_shift_and_worker(
                lugar.id, worker_profile_id
            )
            if application is not None and application.leave_equal_place():
                await self._applications.update(application)

    async def _join_reopened_place(self, shift: Shift) -> None:
        """Al reabrirse un lugar, entra quien sigue en carrera: tiene una
        postulación pendiente o rechazada en un lugar igual y ninguno del
        grupo es suyo. Sin fila en éste se crea, y la retirada se reactiva;
        donde figura como desasignada no se toca. Un lugar cancelado no cuenta:
        quien sólo tenía fila en un lugar cancelado no entra, haya recibido el
        aviso de la cancelación (estaba pendiente) o no (ya había quedado
        afuera cuando ese lugar se cubrió).

        El turno ya se guardó reabierto: si falla con una persona se registra y
        se sigue, para no cortar ni a las demás ni la reapertura."""
        otros = [
            s for s in await self._equal_places(shift) if s.status != ShiftStatus.CANCELADO
        ]
        if not otros:
            return
        con_lugar = {s.worker_profile_id for s in otros if s.worker_profile_id}
        en_carrera: dict[UUID, None] = {}
        for lugar in [shift, *otros]:
            for application in await self._applications.list_by_shift(lugar.id):
                if application.status == ApplicationStatus.ACEPTADA:
                    con_lugar.add(application.worker_profile_id)
                elif lugar.id != shift.id and application.status in (
                    ApplicationStatus.PENDIENTE,
                    ApplicationStatus.RECHAZADA,
                ):
                    en_carrera[application.worker_profile_id] = None
        for worker_profile_id in en_carrera:
            if worker_profile_id in con_lugar:
                continue
            try:
                application = await self._applications.get_by_shift_and_worker(
                    shift.id, worker_profile_id
                )
                if application is None:
                    await self._applications.add(
                        ShiftApplication(shift_id=shift.id, worker_profile_id=worker_profile_id)
                    )
                elif application.status == ApplicationStatus.RETIRADA:
                    application.reapply()
                    await self._applications.update(application)
            except AlreadyAppliedError:
                # Tocó «Postularme» justo: ya quedó anotada.
                continue
            except Exception:
                logger.exception(
                    "No se pudo anotar en el lugar reabierto (shift_id=%s, worker_profile_id=%s)",
                    shift.id,
                    worker_profile_id,
                )

    async def _without_open_equal_place(
        self, shift: Shift, worker_profile_ids: list[UUID]
    ) -> list[UUID]:
        """De esas personas, las que no siguen pendientes en un lugar igual
        abierto."""
        if not worker_profile_ids:
            return []
        ahora = datetime.now(timezone.utc)
        siguen: set[UUID] = set()
        for lugar in await self._equal_places(shift):
            if not lugar.is_open_for_applications(ahora):
                continue
            siguen.update(
                a.worker_profile_id
                for a in await self._applications.list_by_shift(lugar.id)
                if a.status == ApplicationStatus.PENDIENTE
            )
        return [w for w in worker_profile_ids if w not in siguen]

    async def equal_places_open(self, shifts: list[Shift]) -> dict[UUID, int]:
        """Cuántos lugares iguales abiertos tiene cada turno de un evento,
        contándolo. Una sola consulta para todos; un turno sin evento no está
        en el resultado."""
        event_ids = {s.event_id for s in shifts if s.event_id is not None}
        if not event_ids:
            return {}
        ahora = datetime.now(timezone.utc)
        abiertos = Counter(
            clave_de_lugar(s)
            for s in await self._shifts.list_open_by_events(list(event_ids))
            if s.is_open_for_applications(ahora)
        )
        return {s.id: abiertos[clave_de_lugar(s)] for s in shifts if s.event_id is not None}

    async def _release_application(self, shift_id: UUID, worker_profile_id: UUID) -> None:
        """La postulación ACEPTADA de quien perdió el turno por la suspensión
        de su cuenta vuelve a PENDIENTE, sin marca (ADR-0024): no fue una
        decisión suya. Mientras siga suspendida la lista no la muestra."""
        application = await self._applications.get_by_shift_and_worker(
            shift_id, worker_profile_id
        )
        if application is None or application.status != ApplicationStatus.ACEPTADA:
            return
        application.release()
        await self._applications.update(application)

    async def _restore_rejected_applicants(self, shift_id: UUID) -> None:
        """Vuelve a PENDIENTE las postulaciones que habían quedado RECHAZADA al
        asignar, cuando el turno se REABRE (el asignado lo rechazó, canceló o no
        se presentó): los candidatos que quedaron afuera vuelven a estar en
        carrera. RECHAZADA sólo la escribe el auto-rechazo de arriba, así que
        restaurar todas las del turno es inambiguo (no hay rechazo 'manual' que
        pisar)."""
        for application in await self._applications.list_by_shift(shift_id):
            if application.status == ApplicationStatus.RECHAZADA:
                application.restore()
                await self._applications.update(application)

    async def _send_acceptance_email(
        self, worker_profile_id: UUID, shift: Shift, *, confirmado: bool = False
    ) -> None:
        """Avisa por email al trabajador aceptado para el turno.

        Best-effort: un error acá (proveedor caído, perfil/usuario
        inconsistente) nunca debe romper la asignación, que ya quedó
        persistida. Ver contrato de `EmailSender`.

        Con `run_after_response` el envío sale después de responder
        (2026-10-23): el comercio ya no espera al proveedor de email."""
        try:
            profile = await self._workers.get_by_id(worker_profile_id)
            if profile is None:
                return
            user = await self._users.get_by_id(profile.user_id)
            if user is None:
                return
            company = await self._companies.get_by_id(shift.company_id)
            company_name = (company.name if company is not None else None) or "Un comercio"
            position_label = shift.position.label
            # El asunto no lleva el nombre del comercio: es texto libre de
            # quien se registra, y en el asunto de un mail que sale del
            # dominio de Oído se presta para hacerse pasar por Oído. El
            # nombre va adentro, donde se lee como «quién te eligió».
            subject = f"Te eligieron: {position_label}. Falta que confirmes"
            if confirmado:
                subject = f"Turno confirmado: {position_label}"
            html = render_shift_accepted_email_html(
                user.full_name,
                position_label,
                company_name,
                format_turno_art(shift.start_at, shift.end_at),
                f"{settings.frontend_url}/my-shifts",
                confirmado=confirmado,
                hasta=format_hasta_art(shift.confirm_by) if shift.confirm_by else None,
                paga=pesos(shift.pay_amount),
            )
        except Exception:
            logger.exception(
                "No se pudo armar el email de aceptación de turno al trabajador %s",
                worker_profile_id,
            )
            return
        # Las lecturas de arriba usan la sesión del request y van antes de
        # responder; el envío (red, hasta 10 s) va después, si se puede.
        if self._run_after_response is not None:
            self._run_after_response(
                self._deliver_acceptance_email, worker_profile_id, user.email, subject, html
            )
        else:
            await self._deliver_acceptance_email(worker_profile_id, user.email, subject, html)

    async def _deliver_acceptance_email(
        self, worker_profile_id: UUID, to: str, subject: str, html: str
    ) -> None:
        """El envío en sí. Atrapa todo: corriendo después de la respuesta, una
        excepción acá ya no tiene a quién llegar más que al log."""
        try:
            await self._email_sender.send(
                to=to, subject=subject, html=html, priority=EmailPriority.IMPORTANTE
            )
        except Exception:
            logger.exception(
                "No se pudo enviar el email de aceptación de turno al trabajador %s",
                worker_profile_id,
            )

    async def confirm_assignment(
        self, worker_profile_id: UUID, shift_id: UUID, visto: LoQueVio | None = None
    ) -> Shift:
        """El trabajador asignado confirma su asistencia al turno. `visto`: el
        horario y el pago que tenía en pantalla (`domain/lo_acordado.py`).

        Regla de doble turno: antes de confirmar se chequea que no haya otro
        turno propio ya comprometido (`COMMITTED_STATUSES`) que se solape en
        horario (`Shift.confirm` hace el chequeo puro; acá sólo se junta la
        lista de turnos a comparar, consultando el repo). Si confirma con
        éxito, se retiran (RETIRADA) automáticamente las postulaciones
        PENDIENTE del trabajador cuyo turno se solapa con el recién
        confirmado: ya no puede trabajarlas, y libera al comercio de perseguir
        un candidato que en los hechos ya está comprometido en otro lado."""
        shift = await self._get_assigned_to(worker_profile_id, shift_id)
        shift.ensure_es_lo_que_vio(visto)
        # Dos confirmaciones a la vez de turnos que se superponen (dos
        # dispositivos) leían las dos «ninguno comprometido» y guardaban las
        # dos: la versión del turno no frena nada, son filas distintas (CON-11).
        # Se serializan por persona: la segunda espera acá a que la primera
        # confirme y recién entonces lee los comprometidos.
        await self._workers.lock_agenda(worker_profile_id)
        others = await self._shifts.list_by_worker_and_statuses(
            worker_profile_id, COMMITTED_STATUSES
        )
        others = [s for s in others if s.id != shift.id]
        shift.confirm(others)
        updated = await self._shifts.update(shift)
        # «¡Oído!» sólo cuando alguien dijo que sí. «Va en camino» lo prende
        # la persona (nunca arranca solo): el aviso no promete que llegue.
        nombre = await self._worker_name(worker_profile_id) or "La persona elegida"
        await self._notify_company(
            updated.company_id,
            NotificationType.SHIFT_CONFIRMED,
            f"¡Oído! {nombre} confirmó",
            f"Va {format_dia_y_hora_art(updated.start_at)} a cubrir "
            f"{updated.title or updated.position.label}. "
            "Si avisa que sale para allá, te llega otro aviso.",
            link=f"/shifts?turno={updated.id}",
        )
        await self._withdraw_overlapping_applications(worker_profile_id, updated)
        # Nuevas deadlines: recordatorio de salida, de check-in y no-show
        # alrededor del `start_at` del turno recién confirmado. Despierta al scheduler para
        # que las agende (ver `scheduler_signal.py`).
        notify_scheduler()
        return updated

    async def _withdraw_overlapping_applications(
        self, worker_profile_id: UUID, confirmed_shift: Shift
    ) -> None:
        """Retira (RETIRADA) las postulaciones PENDIENTE del trabajador cuyo
        turno se solapa con el que acaba de confirmar (no puede trabajarlas),
        y le avisa una sola vez cuáles fueron y por qué (U123): antes
        desaparecían de «Postulaciones» sin ninguna explicación.

        Las de los lugares iguales del evento se retiran antes y sin aviso
        (ADR-0064): ya consiguió ese trabajo, no perdió ninguno."""
        await self._leave_equal_places(worker_profile_id, confirmed_shift)
        pending = await self._applications.list_pending_by_worker(worker_profile_id)
        withdrawn: list[Shift] = []
        for application in pending:
            if application.shift_id == confirmed_shift.id:
                continue
            other_shift = await self._shifts.get_by_id(application.shift_id)
            if other_shift is None or not confirmed_shift.overlaps(other_shift):
                continue
            application.withdraw()
            await self._applications.update(application)
            withdrawn.append(other_shift)
        if not withdrawn:
            return
        try:
            await self._notify_withdrawn_applications(
                worker_profile_id, confirmed_shift, withdrawn
            )
        except Exception:
            # El turno ya quedó confirmado y las postulaciones retiradas: que
            # falle el aviso no puede hacer fallar la confirmación.
            logger.exception(
                "Aviso de postulaciones retiradas: fallo inesperado, no se "
                "propaga (shift_id=%s)",
                confirmed_shift.id,
            )

    async def _notify_withdrawn_applications(
        self, worker_profile_id: UUID, confirmed_shift: Shift, withdrawn: list[Shift]
    ) -> None:
        """Un solo aviso por confirmación, con los turnos nombrados (hasta
        tres; el resto, contado)."""
        named = [await self._shift_name_with_company(s) for s in withdrawn[:_MAX_NAMED_SHIFTS]]
        rest = len(withdrawn) - len(named)
        if rest:
            named.append(f"{rest} más")
        listed = named[0] if len(named) == 1 else f"{', '.join(named[:-1])} y {named[-1]}"
        confirmed_name = confirmed_shift.title or confirmed_shift.position.label
        if len(withdrawn) == 1:
            title = "Retiramos una postulación"
            what = f"retiramos tu postulación a {listed}, que es en el mismo horario"
        else:
            title = f"Retiramos {len(withdrawn)} postulaciones"
            what = f"retiramos tus postulaciones a turnos del mismo horario: {listed}"
        await self._notify_worker(
            worker_profile_id,
            NotificationType.APPLICATIONS_WITHDRAWN,
            title,
            (
                f"Confirmaste \"{confirmed_name}\", así que {what}. "
                "Si el turno confirmado se cae, podés volver a postularte."
            ),
            link=f"/my-shifts?turno={confirmed_shift.id}",
        )

    async def _shift_name_with_company(self, shift: Shift) -> str:
        """`"Mozo" en La Esquina`: dos turnos del mismo puesto se distinguen
        por el comercio."""
        name = f"\"{shift.title or shift.position.label}\""
        company = await self._companies.get_by_id(shift.company_id)
        return f"{name} en {company.name}" if company is not None and company.name else name

    async def reject_assignment(
        self, worker_profile_id: UUID, shift_id: UUID
    ) -> Shift:
        """El trabajador asignado rechaza el turno; vuelve a buscar personal."""
        shift = await self._get_assigned_to(worker_profile_id, shift_id)
        outcome = shift.reject()
        updated = await self._shifts.update(shift)
        await self._record_reopen(
            updated,
            outcome,
            left_worker_profile_id=worker_profile_id,
            motivo=MotivoDesasignacion.RECHAZO,
        )
        await self._announce_reopen(
            updated,
            outcome,
            left_worker_profile_id=worker_profile_id,
            motivo=MotivoDesasignacion.RECHAZO,
        )
        return updated

    async def worker_cancel(self, worker_profile_id: UUID, shift_id: UUID) -> Shift:
        """El trabajador asignado cancela su asignación ya confirmada
        (ADR-0004): sólo alcanzable desde `CONFIRMADO`, antes del check-in.

        A diferencia de `cancel_shift` (comercio, terminal), esta acción
        **reabre** el turno (vuelve a `BUSCANDO_PERSONAL`, sin trabajador
        asignado) porque el comercio sigue necesitando cubrir el puesto.
        También registra la cancelación en el perfil del trabajador
        (`WorkerProfile.cancellations`), lo que puede afectar sus
        insignias/nivel (ver `worker/domain/rules.py`), y notifica al
        comercio.
        """
        shift = await self._get_assigned_to(worker_profile_id, shift_id)
        # Avisar con tiempo no pesa (ADR-0031, decisión 1): la cancelación
        # queda registrada en la postulación, pero no suma al contador de la
        # persona. Se decide antes de reabrir, que borra las marcas.
        # Vale siempre, con la reconfirmación prendida o apagada (2026-11-26):
        # los Términos dicen que pesa cancelar «muy sobre la hora», no avisar
        # con días.
        sin_peso = cancelacion_sin_peso(shift, datetime.now(timezone.utc))
        outcome = shift.worker_cancel()
        updated = await self._shifts.update(shift)
        await self._record_reopen(
            updated,
            outcome,
            left_worker_profile_id=worker_profile_id,
            motivo=MotivoDesasignacion.CANCELACION,
        )
        # Tope (2026-11-26): dos avisos sin peso por período de 30 días; desde
        # el tercero cuentan como cualquier cancelación (`worker/domain/avisos.py`).
        if sin_peso:
            sin_peso = await self._workers.use_notice_allowance(
                worker_profile_id, datetime.now(timezone.utc)
            )
        if sin_peso:
            logger.info(
                "shift.worker_cancelled_with_notice",
                extra={"shift_id": str(updated.id), "company_id": str(updated.company_id)},
            )
        elif await self._counts_for_worker(updated, worker_profile_id):
            await self._workers.record_cancellation(worker_profile_id)
        await self._announce_reopen(
            updated,
            outcome,
            left_worker_profile_id=worker_profile_id,
            motivo=MotivoDesasignacion.CANCELACION,
        )
        return updated

    async def notice_allowance_left(self, worker_profile_id: UUID) -> bool:
        """¿A esta persona le queda algún aviso sin peso en el período? Lo usa
        la API para decirle, antes de cancelar, si esa cancelación va a sumar."""
        profile = await self._workers.get_by_id(worker_profile_id)
        if profile is None:
            return True
        return queda_aviso_sin_peso(
            profile.notice_window_started_at,
            profile.notice_cancellations_used,
            datetime.now(timezone.utc),
        )

    # --- Suspensión de una cuenta (ADR-0024) ---------------------------------

    async def list_public_index(self, limit: int = 1000) -> list[Shift]:
        """Los turnos con página pública indexable, para el mapa del sitio
        (ver `ShiftRepository.list_public_index`)."""
        return await self._shifts.list_public_index(limit=limit)

    async def company_account_active(self, company_id: UUID) -> bool:
        """¿La cuenta dueña de este comercio está activa? Con la cuenta
        suspendida, sus turnos no se muestran a quien no es parte (ADR-0024)."""
        company = await self._companies.get_by_id(company_id)
        if company is None:
            return False
        user = await self._users.get_by_id(company.user_id)
        return user is not None and user.is_active

    # --- Cuentas de prueba (ADR-0049) ---------------------------------------

    async def company_is_test_account(self, company_id: UUID) -> bool:
        """¿La cuenta dueña de este comercio es de prueba? Un comercio que no
        se encuentra cuenta como real."""
        company = await self._companies.get_by_id(company_id)
        if company is None:
            return False
        user = await self._users.get_by_id(company.user_id)
        return user is not None and user.is_test_account

    async def _worker_is_test_account(self, worker_profile_id: UUID | None) -> bool:
        if worker_profile_id is None:
            return False
        profile = await self._workers.get_by_id(worker_profile_id)
        if profile is None:
            return False
        user = await self._users.get_by_id(profile.user_id)
        return user is not None and user.is_test_account

    async def _counts_for_worker(self, shift: Shift, worker_profile_id: UUID) -> bool:
        """¿Lo que pasó en este turno toca la reputación de quien lo tuvo?
        Una cuenta real no carga con lo de un comercio de prueba."""
        return cuenta_en_la_reputacion(
            await self._worker_is_test_account(worker_profile_id),
            await self.company_is_test_account(shift.company_id),
        )

    async def _counts_for_company(self, shift: Shift, worker_profile_id: UUID | None) -> bool:
        """El espejo de `_counts_for_worker` para el comercio."""
        return cuenta_en_la_reputacion(
            await self.company_is_test_account(shift.company_id),
            await self._worker_is_test_account(worker_profile_id),
        )

    async def _involves_test_account(self, shift: Shift) -> bool:
        """¿El turno es de prueba (lo publicó o lo trabajó una cuenta de
        prueba)? No suma al uso del plan."""
        return await self.company_is_test_account(
            shift.company_id
        ) or await self._worker_is_test_account(shift.worker_profile_id)

    async def _worker_account_active(self, worker_profile_id: UUID | None) -> bool:
        """¿La cuenta de este trabajador está activa? El equivalente de
        `company_account_active`. Sin nadie asignado no hay en nombre de
        quién actuar: cuenta como activa."""
        if worker_profile_id is None:
            return True
        profile = await self._workers.get_by_id(worker_profile_id)
        if profile is None:
            return False
        user = await self._users.get_by_id(profile.user_id)
        return user is not None and user.is_active

    async def admin_close_plans(self, shifts: list[Shift]) -> dict[UUID, AdminClosePlan]:
        """Para la ficha de la admin: en qué turnos aplica «Cerrar turno» y
        qué haría (decisión 21). Sólo consulta las cuentas de los turnos que
        ya empezaron; la regla es `Shift.admin_close_plan`."""
        now = datetime.now(timezone.utc)
        plans: dict[UUID, AdminClosePlan] = {}
        for shift in shifts:
            if shift.status not in (
                ShiftStatus.CHECK_IN,
                ShiftStatus.TRABAJANDO,
                ShiftStatus.CHECK_OUT,
            ):
                continue
            try:
                plans[shift.id] = shift.admin_close_plan(
                    worker_active=await self._worker_account_active(shift.worker_profile_id),
                    company_active=await self.company_account_active(shift.company_id),
                    now=now,
                )
            except AdminCloseNotAllowedError:
                continue
        return plans

    async def close_for_suspended_account(
        self,
        admin_user_id: UUID,
        shift_id: UUID,
        expected: tuple[bool, bool] | None = None,
    ) -> AdminCloseResult:
        """«Cerrar turno» de la admin (decisión 21, ADR-0024): un turno ya
        empezado de una cuenta suspendida no se toca al suspender, pero esa
        parte ya no puede entrar a marcar la salida o a cerrarlo. La admin lo
        hace en su nombre, con registro en el turno (`closed_by_admin_*`):

        - trabajador suspendido: marca la salida (sin ubicación, con la hora
          de ahora) y le avisa al comercio que ya puede cerrar;
        - comercio suspendido: cierra el turno con los mismos efectos que
          `finish` (reputación y aviso al trabajador para calificar);
        - los dos: las dos cosas, sin avisos.

        `expected` es lo que confirmó la admin en el diálogo: si el plan de
        ahora es otro, 409 sin tocar nada. A la cuenta suspendida no se le
        avisa nada. No marca pagado. Si el
        trabajador o el comercio actuaron en el medio, el guardado con versión
        (ADR-0016) lo frena antes de cualquier efecto."""
        shift = await self.get_shift(shift_id)
        worker_profile_id = shift.worker_profile_id
        plan = shift.close_for_suspended_account(
            admin_user_id,
            worker_active=await self._worker_account_active(worker_profile_id),
            company_active=await self.company_account_active(shift.company_id),
            expected=expected,
        )
        if plan.finish:
            updated = await self._save_finished(shift)
        else:
            updated = await self._shifts.update(shift)
        logger.info(
            "shift.closed_by_admin",
            extra={
                "shift_id": str(updated.id),
                "admin_user_id": str(admin_user_id),
                "check_out": plan.check_out,
                "finish": plan.finish,
            },
        )
        if plan.notifies == "company" and updated.check_out_at is not None:
            await self._notify_company_admin_check_out(updated, worker_profile_id)
        return AdminCloseResult(shift=updated, plan=plan)

    async def _notify_company_admin_check_out(
        self, shift: Shift, worker_profile_id: UUID | None
    ) -> None:
        """Al comercio, cuando Oído marcó la salida de su trabajador
        suspendido: ya puede cerrar el turno. Best-effort: el turno ya quedó
        guardado."""
        name = "la persona asignada"
        if worker_profile_id is not None:
            worker = await self._workers.get_by_id(worker_profile_id)
            if worker is not None:
                user = await self._users.get_by_id(worker.user_id)
                if user is not None and user.full_name:
                    name = user.full_name
        assert shift.check_out_at is not None
        # La hora sola, sin «hoy»: el aviso se lee después, quizás otro día, y
        # la app ya muestra cuándo llegó.
        cuando = f"a las {to_art(shift.check_out_at):%H:%M}"
        try:
            await self._notify_company(
                shift.company_id,
                NotificationType.SHIFT_CHECKED_OUT,
                "Marcamos la salida de un turno",
                (
                    f"Oído marcó la salida de {name} en "
                    f"\"{shift.title or shift.position.label}\" {cuando}, "
                    "porque no pudo marcarla. Ya podés cerrar el turno."
                ),
                link=f"/shifts?turno={shift.id}",
            )
        except Exception:
            logger.exception(
                "Aviso de salida marcada por la admin: fallo inesperado, no se "
                "propaga (shift_id=%s)",
                shift.id,
            )

    async def preview_account_suspension(self, user_id: UUID) -> SuspensionImpact:
        """Cuántos turnos tocaría suspender esta cuenta, sin cambiar nada. Lo
        ve la admin antes de confirmar (ADR-0024, punto 4)."""
        impact = SuspensionImpact()
        company = await self._companies.get_by_user_id(user_id)
        if company is not None:
            open_shifts = await self._shifts.list_by_company_and_statuses(
                company.id, OPEN_STATUSES
            )
            taken = await self._shifts.list_by_company_and_statuses(
                company.id, TAKEN_NOT_STARTED_STATUSES
            )
            now = datetime.now(timezone.utc)
            hidden = shifts_hidden_by_company_suspension(open_shifts, now)
            impact += SuspensionImpact(
                hidden=len(hidden), cancelled=len(shifts_taken_not_started(taken, now))
            )
        worker = await self._workers.get_by_user_id(user_id)
        if worker is not None:
            taken = await self._shifts.list_by_worker_and_statuses(
                worker.id, TAKEN_NOT_STARTED_STATUSES
            )
            impact += SuspensionImpact(
                reopened=len(shifts_taken_not_started(taken, datetime.now(timezone.utc)))
            )
        return impact

    async def apply_account_suspension(self, user_id: UUID) -> SuspensionImpact:
        """Lo que la suspensión le hace a los turnos de esta cuenta (ADR-0024).

        - Comercio: los turnos con alguien asignado o confirmado que no
          empezaron se cancelan, con aviso a esa persona y sin cancelación
          tardía. Los abiertos no se tocan: se ocultan solos mientras la
          cuenta no esté activa (`ids_with_inactive_account`).
        - Trabajador: sus turnos asignados o confirmados que no empezaron se
          reabren, con aviso al comercio y sin sumarle una cancelación.

        La admin lo llama antes de marcar la cuenta como suspendida y otra
        vez después (`AdminService.suspend_user`). Cada turno se guarda por separado,
        como en el resto de los casos de uso; si uno falla, la cuenta queda
        sin suspender y la admin puede repetir: los turnos ya resueltos no
        vuelven a entrar (ya no están en esos estados) y siguen los que
        faltaban. Los avisos no hacen fallar nada."""
        hidden_count = (await self.preview_account_suspension(user_id)).hidden
        cancelled = 0
        reopened = 0
        company = await self._companies.get_by_user_id(user_id)
        if company is not None:
            taken = await self._shifts.list_by_company_and_statuses(
                company.id, TAKEN_NOT_STARTED_STATUSES
            )
            for shift in shifts_taken_not_started(taken, datetime.now(timezone.utc)):
                await self._cancel_for_company_suspension(shift)
                cancelled += 1
        worker = await self._workers.get_by_user_id(user_id)
        if worker is not None:
            taken = await self._shifts.list_by_worker_and_statuses(
                worker.id, TAKEN_NOT_STARTED_STATUSES
            )
            for shift in shifts_taken_not_started(taken, datetime.now(timezone.utc)):
                await self._reopen_for_worker_suspension(shift)
                reopened += 1
            # Los que quedaron a medias en un intento anterior: el turno ya se
            # reabrió pero falló la cola (restaurar rechazados, soltar la
            # postulación, avisar). Se repite la cola, que es idempotente.
            await self._finish_half_reopened(worker.id)
        return SuspensionImpact(hidden=hidden_count, cancelled=cancelled, reopened=reopened)

    async def _cancel_for_company_suspension(self, shift: Shift) -> None:
        """Cancela un turno tomado de un comercio suspendido. A diferencia de
        `cancel_shift`, no es cancelación tardía: no la decidió el comercio
        (no se llama a `record_late_cancellation`)."""
        assigned = shift.worker_profile_id
        shift.cancel()
        updated = await self._shifts.update(shift)
        logger.info(
            "shift.cancelled_by_suspension",
            extra={"shift_id": str(updated.id), "company_id": str(updated.company_id)},
        )
        if assigned is None:
            return
        name = updated.title or updated.position.label
        try:
            await self._notify_worker(
                assigned,
                NotificationType.SHIFT_CANCELLED,
                "Se canceló un turno tuyo",
                (
                    f"\"{name}\" se canceló. Ya no tenés que ir ni responder, y "
                    "no cuenta en tu reputación. Mirá otros turnos cerca."
                ),
                link="/feed",
            )
        except Exception:
            logger.exception(
                "Aviso de turno cancelado por suspensión: fallo inesperado, no se "
                "propaga (shift_id=%s)",
                updated.id,
            )

    async def _finish_half_reopened(self, worker_profile_id: UUID) -> None:
        """Repite la cola de la reapertura para los turnos que esta persona
        soltó a medias: su postulación sigue ACEPTADA pero el turno ya está
        abierto y ya no la tiene asignada. Sin esto, si la reapertura fallaba
        después de guardar el turno, la repetición no lo veía entre los
        tomados y los postulantes rechazados quedaban así para siempre."""
        accepted = [
            a
            for a in await self._applications.list_by_worker(
                worker_profile_id, limit=500
            )
            if a.status == ApplicationStatus.ACEPTADA
        ]
        if not accepted:
            return
        shifts = await self._shifts.list_by_ids([a.shift_id for a in accepted])
        by_id = {s.id: s for s in shifts}
        for application in accepted:
            shift = by_id.get(application.shift_id)
            if (
                shift is None
                or shift.status not in OPEN_STATUSES
                or shift.worker_profile_id == worker_profile_id
            ):
                continue
            await self._finish_reopen(shift, worker_profile_id)

    async def _reopen_for_worker_suspension(self, shift: Shift) -> None:
        """Reabre un turno de un trabajador suspendido, como `worker_cancel`
        (vuelve a buscar personal y los demás postulantes vuelven a estar en
        carrera), pero sin `record_cancellation`: la medida es la
        suspensión, no una cancelación suya.

        Hoy sólo llegan acá turnos que no empezaron (`shifts_taken_not_started`,
        ADR-0024 punto 3: lo empezado no se toca), así que el resultado es
        siempre `ABIERTO`. Igual se respeta lo que decida `release_worker`
        (U080) por si eso cambia: reofrecido, con el mismo aviso que el resto
        de las reaperturas; sin cubrir, sin devolver a nadie a la carrera."""
        released_worker_profile_id = shift.worker_profile_id
        outcome = shift.release_worker()
        updated = await self._shifts.update(shift)
        logger.info(
            "shift.reopened_by_suspension",
            extra={
                "shift_id": str(updated.id),
                "company_id": str(updated.company_id),
                "outcome": outcome.value,
            },
        )
        await self._finish_reopen(updated, released_worker_profile_id, outcome)

    async def _finish_reopen(
        self,
        updated: Shift,
        released_worker_profile_id: UUID | None,
        outcome: Reapertura = Reapertura.ABIERTO,
    ) -> None:
        """La cola de reabrir por suspensión, con el turno ya guardado:
        restaurar a los rechazados (salvo que haya quedado sin cubrir: ya no
        hay carrera), soltar la postulación de quien perdió el turno y avisar
        (`_announce_reopen`, el mismo aviso que el resto de las reaperturas).
        Un fallo al restaurar se registra y NO impide el aviso; en ese caso la
        postulación sigue ACEPTADA a propósito, para que
        `_finish_half_reopened` lo reintente en la repetición de la
        suspensión (ese reintento pasa `ABIERTO`: el turno ya está abierto y
        el aviso a quienes están cerca, si correspondía, ya salió)."""
        try:
            if outcome is not Reapertura.SIN_CUBRIR:
                await self._restore_rejected_applicants(updated.id)
                await self._join_reopened_place(updated)
            if released_worker_profile_id is not None:
                await self._release_application(updated.id, released_worker_profile_id)
        except Exception:
            logger.exception(
                "Reabrir por suspensión: no se pudo restaurar a los postulantes, "
                "se reintenta al repetir la suspensión (shift_id=%s)",
                updated.id,
            )
        try:
            await self._announce_reopen(
                updated,
                outcome,
                left_worker_profile_id=released_worker_profile_id,
                motivo=None,
            )
        except Exception:
            logger.exception(
                "Aviso de turno reabierto por suspensión: fallo inesperado, no se "
                "propaga (shift_id=%s)",
                updated.id,
            )

    async def depart(self, worker_profile_id: UUID, shift_id: UUID) -> Shift:
        """El trabajador asignado marca que salió hacia el turno."""
        shift = await self._get_assigned_to(worker_profile_id, shift_id)
        shift.depart()
        return await self._shifts.update(shift)

    async def report_en_route_location(
        self, worker_profile_id: UUID, shift_id: UUID, latitude: float, longitude: float
    ) -> Shift:
        """El trabajador comparte dónde está mientras viaja al turno.

        `_get_assigned_to` hace de guard de autorización: sólo el trabajador
        asignado a ESE turno puede reportar, y un tercero recibe 404 en vez de
        403 (no-disclosure, mismo criterio que el resto del módulo). Cuándo se
        acepta el reporte y cuándo se borra el dato son reglas de la entidad,
        no de acá.

        Avisa al comercio UNA sola vez, en el primer reporte del viaje ("salió
        para tu local"): los siguientes son periódicos mientras viaja, y un
        push por cada uno sería inusable. Después lo ve en el mapa del panel,
        que se refresca solo. Si el trabajador apaga y vuelve a prender, no se
        repite: `en_route_announced_at` sigue puesto hasta que llega o se lo
        desasigna (apagar borra la posición, no el aviso ya mandado).
        """
        shift = await self._get_assigned_to(worker_profile_id, shift_id)
        first_report = shift.en_route_announced_at is None
        shift.report_en_route_location(latitude, longitude)
        if first_report:
            shift.en_route_announced_at = shift.en_route_at
        updated = await self._shifts.update(shift)
        if first_report:
            await self._notify_company_worker_left(updated, worker_profile_id)
        return updated

    async def stop_en_route(self, worker_profile_id: UUID, shift_id: UUID) -> Shift:
        """El trabajador deja de compartir su ubicación: se borra en el
        momento, también para el comercio (U072, `Shift.stop_en_route`).

        Mismo guard que el reporte: sólo quien tiene el turno asignado; un
        tercero recibe 404. Apagar sin estar compartiendo no es un error y no
        escribe nada. Al comercio no se le manda un aviso: «dejó de compartir»
        no le pide hacer nada, y lo ve en el panel."""
        # Un reporte periódico puede estar escribiendo el turno en el mismo
        # momento. Apagar tiene que ganar: si choca, se relee y se repite (el
        # 409 dejaría la posición guardada con la persona creyendo que no).
        for attempt in range(_STOP_EN_ROUTE_ATTEMPTS):
            shift = await self._get_assigned_to(worker_profile_id, shift_id)
            if not shift.stop_en_route():
                return shift
            try:
                updated = await self._shifts.update(shift)
            except ShiftConcurrentModificationError:
                if attempt == _STOP_EN_ROUTE_ATTEMPTS - 1:
                    raise
                continue
            logger.info("shift.en_route_stopped", extra={"shift_id": str(updated.id)})
            return updated
        raise AssertionError("inalcanzable")  # pragma: no cover

    async def _notify_company_worker_left(
        self, shift: Shift, worker_profile_id: UUID
    ) -> None:
        name = "Tu trabajador"
        worker = await self._workers.get_by_id(worker_profile_id)
        if worker is not None:
            user = await self._users.get_by_id(worker.user_id)
            if user is not None and user.full_name:
                name = user.full_name
        distance = haversine_km(
            shift.en_route_latitude, shift.en_route_longitude, shift.latitude, shift.longitude
        )
        # La distancia es en línea recta, igual que en el mapa: se redondea
        # para no fingir una precisión que no tiene.
        if distance is None:
            where = "Ya está en viaje"
        elif distance < 1:
            where = "Está a menos de 1 km"
        else:
            where = f"Está a {distance:.1f} km".replace(".", ",")
        await self._notify_company(
            shift.company_id,
            NotificationType.WORKER_EN_ROUTE,
            f"{name} salió para tu local",
            f"{where}. Seguilo en el turno \"{shift.title or shift.position.label}\".",
            link=f"/shifts?turno={shift.id}",
        )

    async def check_in(
        self,
        worker_profile_id: UUID,
        shift_id: UUID,
        latitude: float,
        longitude: float,
        accuracy_m: float | None = None,
    ) -> Shift:
        """El trabajador marca su llegada al turno con su ubicación y el error
        que el teléfono informa para ella (`Shift._ensure_at_venue`)."""
        shift = await self._get_assigned_to(worker_profile_id, shift_id)
        shift.check_in(latitude, longitude, accuracy_m)
        updated = await self._shifts.update(shift)
        # Plazo nuevo: el aviso de marcar la salida (ADR-0053).
        notify_scheduler()
        return updated

    async def start_working(self, worker_profile_id: UUID, shift_id: UUID) -> Shift:
        """El trabajador marca el inicio efectivo del turno."""
        shift = await self._get_assigned_to(worker_profile_id, shift_id)
        shift.start_working()
        return await self._shifts.update(shift)

    async def check_out(
        self,
        worker_profile_id: UUID,
        shift_id: UUID,
        latitude: float | None = None,
        longitude: float | None = None,
        accuracy_m: float | None = None,
    ) -> Shift:
        """El trabajador marca el fin del turno: con su ubicación si todavía no
        terminó el horario; después, desde donde esté (`Shift.check_out`)."""
        shift = await self._get_assigned_to(worker_profile_id, shift_id)
        shift.check_out(latitude, longitude, accuracy_m=accuracy_m)
        updated = await self._shifts.update(shift)
        nombre = await self._worker_name(worker_profile_id) or "La persona elegida"
        # En pausa por un aviso de problema no se le pide cerrarlo: no puede.
        sigue = (
            SIGUE_EN_PAUSA_AL_COMERCIO
            if updated.problem_open
            else "Cerralo para calificar y registrar el pago."
        )
        await self._notify_company(
            updated.company_id,
            NotificationType.SHIFT_CHECKED_OUT,
            f"{nombre} terminó el turno",
            f"Marcó la salida de {updated.title or updated.position.label}. {sigue}",
            link=f"/shifts?turno={updated.id}",
        )
        return updated

    async def finish(self, company_id: UUID, shift_id: UUID) -> Shift:
        """El comercio cierra el turno trabajado.

        R2.4: al finalizar con éxito (el turno sólo llega acá habiendo pasado
        por check-in y check-out, ver `Shift._transition`) se actualizan las
        métricas de reputación reales del trabajador asignado; los efectos
        viven en `_save_finished`, compartidos con `auto_finish`.
        """
        shift = await self._get_owned(company_id, shift_id)
        shift.finish()
        return await self._save_finished(shift, automatic=False)

    async def list_shifts_awaiting_finish(self) -> list[Shift]:
        """Turnos CHECK_OUT (salida marcada, sin cerrar), para el chequeo de
        cierre automático del scheduler (decisión 24). Sin scoping por
        comercio: lo recorre un proceso de sistema."""
        return await self._shifts.list_awaiting_finish()

    async def send_finish_reminder(self, shift_id: UUID) -> Shift:
        """Le recuerda al comercio que cierre un turno con la salida marcada
        (decisión 24): lo dispara el scheduler a `FINISH_REMINDER_DELAY` de
        `check_out_at`. Marca de sistema reclamada con un UPDATE condicional
        (no sube la versión, ADR-0016): dos pasadas no mandan dos avisos. Con
        la cuenta del comercio suspendida la marca se pone igual, pero no se
        le avisa nada (ADR-0024)."""
        claimed = await self._shifts.mark_finish_reminder_sent(
            shift_id, datetime.now(timezone.utc)
        )
        updated = await self.get_shift(shift_id)
        if (
            claimed
            and updated.check_out_at is not None
            and await self.company_account_active(updated.company_id)
        ):
            # La fecha real de la salida, no «hace un día»: la pasada puede
            # llegar tarde (primer despliegue, Render dormido).
            now = datetime.now(timezone.utc)
            checked_out = format_inicio_art(updated.check_out_at, now)
            closes_at = format_inicio_art(updated.check_out_at + AUTO_FINISH_DELAY, now)
            # El pago registrado después de `PAYMENT_TOLERANCE` desde el fin
            # cuenta como tardío (`_was_paid_on_time`): se dice antes de que
            # pase, con la fecha (Julieta, 2026-11-18).
            paid_on_time_until = updated.payment_due_from + PAYMENT_TOLERANCE
            if _naive(now) < _naive(paid_on_time_until):
                pago = (
                    "Para que cuente como pago a tiempo, registralo hasta "
                    f"{format_inicio_art(paid_on_time_until, now)}."
                )
            else:
                pago = "Si registrás el pago ahora, ya cuenta como pago tardío."
            await self._notify_company(
                updated.company_id,
                NotificationType.SHIFT_FINISH_REMINDER,
                "Te falta cerrar un turno",
                (
                    f"La salida de \"{updated.title or updated.position.label}\" quedó marcada "
                    f"{checked_out}. Cerralo para poder calificar y registrar el pago. "
                    f"{pago} Si no lo cerrás, se cierra solo {closes_at}."
                ),
                link=f"/shifts?turno={updated.id}",
            )
        return updated

    async def auto_finish(self, shift_id: UUID) -> Shift:
        """Oído cierra solo el turno que el comercio no cerró (decisión 24):
        lo dispara el scheduler a `AUTO_FINISH_DELAY` de `check_out_at`.
        Mismos efectos que `finish` (`_save_finished`), con su propio aviso
        al trabajador, y además le avisa al comercio, salvo cuenta suspendida.

        Si el comercio cierra en el mismo instante gana uno solo: el guardado
        con versión (ADR-0016) hace que el otro falle antes de cualquier
        efecto (`ShiftConcurrentModificationError`, o
        `InvalidShiftTransitionError` si ya lo leyó cerrado); el scheduler lo
        saltea."""
        shift = await self.get_shift(shift_id)
        shift.auto_finish()
        updated = await self._save_finished(shift, automatic=True)
        if await self.company_account_active(updated.company_id):
            await self._notify_company(
                updated.company_id,
                NotificationType.SHIFT_AUTO_FINISHED,
                "Oído cerró un turno",
                (
                    f"Cerramos automáticamente \"{updated.title or updated.position.label}\": "
                    "pasaron 72 horas desde que quedó marcada la salida. "
                    "Te queda marcarlo como pagado: como pasaron más de 48 horas "
                    "desde el fin del turno, cuenta como pago tardío."
                ),
                link=f"/shifts?turno={updated.id}",
            )
        return updated

    async def _save_finished(
        self, shift: Shift, *, automatic: bool = False, avisar: bool = True
    ) -> Shift:
        """Lo común a cerrar un turno trabajado, lo cierre el comercio
        (`finish`) o el sistema (`auto_finish`): guardar con versión y, si
        hubo alguien, sumarle el turno completado a su reputación y avisarle
        que ya puede calificar. La puntualidad es la que quedó registrada en
        la llegada; vive en un solo lugar para que cambiarla toque los dos
        caminos a la vez.

        R2.4: `events_completed` (+1) y, si el turno cuenta para la
        puntualidad (llegada marcada, ADR-0047), una muestra más de
        `punctuality_rate`. Además suma el turno al uso del plan del comercio
        (ADR-0048). Mismo patrón que las notificaciones: el efecto vive dentro
        del caso de uso que cierra el ciclo, no en un job aparte.

        También lo usa «Cerrar turno» de la admin (decisión 21). A un
        trabajador con la cuenta suspendida el aviso le queda guardado en la
        app y no le llega al celular, como todos los avisos a una cuenta
        suspendida (ADR-0024, actualización del 2026-11-18, punto 4).

        Y la resolución de un aviso de problema como «se trabajó» (ADR-0057),
        con `avisar=False`: su propio aviso ya dice que puede calificar."""
        updated = await self._shifts.update(shift)
        if updated.worker_profile_id is not None:
            if await self._counts_for_worker(updated, updated.worker_profile_id):
                await self._workers.record_completed_shift(
                    updated.worker_profile_id, punctual=self._was_punctual(updated)
                )
            await self._register_plan_usage(updated)
            if not avisar:
                return updated
            # U018: al cerrar el turno el trabajador ya puede calificar al
            # comercio: el aviso abre ese turno, con su caja de calificación.
            company = await self._companies.get_by_id(updated.company_id)
            company_name = (company.name if company is not None else None) or "el comercio"
            name = updated.title or updated.position.label
            if automatic:
                title = "Se cerró tu turno"
                message = (
                    f"\"{name}\" se cerró solo: pasaron 72 horas desde que quedó "
                    "marcada tu salida. "
                    f"Ya podés calificar a {company_name}."
                )
            else:
                title = "Cerró tu turno"
                message = f"Calificá a {company_name} por el turno \"{name}\"."
            await self._notify_worker(
                updated.worker_profile_id,
                NotificationType.SHIFT_FINISHED,
                title,
                message,
                link=f"/my-shifts?turno={updated.id}",
            )
        return updated

    @staticmethod
    def _was_punctual(shift: Shift) -> bool | None:
        """Puntual = marcó hasta 5 min después de `start_at` (antes, siempre), o
        el comercio dijo que llegó a horario.
        `None` = este turno no mueve la puntualidad (lo tomó ya empezado,
        U080, o nadie marcó la llegada y el comercio no respondió, ADR-0047).

        La regla vive en `shift/domain/punctuality.py`.
        """
        return shift.counted_punctuality

    async def answer_arrival_at_close(
        self, company_id: UUID, shift_id: UUID, *, on_time: bool
    ) -> Shift:
        """«¿Llegó a horario?»: el comercio lo responde con la reseña de un
        turno completado sin llegada marcada o con la llegada marcada tarde
        (ADR-0047). Su respuesta reemplaza al dato de la llegada para la
        puntualidad: si el turno ya contaba como tarde se corrige esa muestra;
        si no contaba, se suma una. Una sola vez: si ya respondió, o el turno
        no la pide, `InvalidShiftTransitionError`."""
        shift = await self._get_owned(company_id, shift_id)
        previous = shift.answer_arrival_at_close(on_time)
        updated = await self._shifts.update(shift)
        if updated.worker_profile_id is not None and await self._counts_for_worker(
            updated, updated.worker_profile_id
        ):
            await self._workers.record_punctuality(
                updated.worker_profile_id, punctual=on_time, previous=previous
            )
        return updated

    @staticmethod
    def _was_paid_on_time(shift: Shift) -> bool:
        """A tiempo = `paid_at` dentro de `PAYMENT_TOLERANCE` desde que corre
        el plazo de pago (`Shift.payment_due_from`): el fin del turno o, si un
        aviso de problema lo tuvo en pausa, su resolución (ADR-0057). Sin eso,
        un comercio que esperó la resolución quedaba con pago tardío.

        Mismo criterio de normalización "naive" que `_was_punctual`. `paid_at`
        nunca es `None` acá: `mark_paid()` lo acaba de setear antes de llamar
        a esto (`Shift.mark_paid`, `shift/domain/entities.py`)."""
        assert shift.paid_at is not None
        return _naive(shift.paid_at) - _naive(shift.payment_due_from) <= PAYMENT_TOLERANCE

    async def mark_paid(self, company_id: UUID, shift_id: UUID) -> Shift:
        """El comercio confirma que pagó el turno finalizado.

        Reputación del comercio (`on_time_payment_rate`, docs/reference/REPUTATION.md):
        antes quedaba en 0 para siempre, sin cálculo automático. "A tiempo" =
        `paid_at` (recién seteado por `shift.mark_paid()`) dentro de
        `PAYMENT_TOLERANCE` desde `end_at` — no hay un plazo de pago pactado
        en el dominio (el pago ocurre fuera de la plataforma), así que es un
        valor semilla, no una fecha límite real acordada con el trabajador.

        Un turno que canceló con la persona ya en el local no entra en esa
        cuenta: no se trabajó entero y lo que paga lo arreglan entre los dos.
        """
        shift = await self._get_owned(company_id, shift_id)
        shift.mark_paid()
        updated = await self._shifts.update(shift)
        if updated.cancelled_after_arrival:
            if updated.worker_profile_id is not None:
                # Si ya dijo que cobró, no se le vuelve a preguntar.
                pregunta = (
                    ""
                    if updated.worker_confirmed_paid_at is not None
                    else " Decinos en Mis turnos si ya cobraste."
                )
                await self._notify_worker(
                    updated.worker_profile_id,
                    NotificationType.SHIFT_PAID,
                    "El comercio marcó que te pagó",
                    (
                        f"{await self._shift_name_with_company(updated)}: es por lo que "
                        f"trabajaste antes de que se cancelara.{pregunta}"
                    ),
                    link=f"/my-shifts?turno={updated.id}",
                )
            return updated
        if await self._counts_for_company(updated, updated.worker_profile_id):
            await self._companies.record_payment(
                company_id, on_time=self._was_paid_on_time(updated)
            )
        if updated.worker_profile_id is not None:
            await self._notify_worker(
                updated.worker_profile_id,
                NotificationType.SHIFT_PAID,
                "Te pagaron un turno",
                f"Te pagaron el turno \"{updated.title or updated.position.label}\".",
                link=f"/my-shifts?turno={updated.id}",
            )
        return updated

    async def confirm_payment_received(
        self, worker_profile_id: UUID, shift_id: UUID, *, now: datetime | None = None
    ) -> Shift:
        """«Sí, cobré»: la persona asignada confirma el cobro de un turno
        terminado (2026-11-27). Definitivo e idempotente. Es un registro y un
        aviso suave al comercio: no cambia el estado del turno ni su reputación
        de «pago a tiempo»."""
        shift = await self._get_assigned_to(worker_profile_id, shift_id)
        if not shift.worker_confirm_payment(now):
            return shift
        updated = await self._shifts.update(shift)
        nombre = await self._worker_name(worker_profile_id) or "La persona asignada"
        await self._notify_company(
            updated.company_id,
            NotificationType.WORKER_CONFIRMED_PAID,
            f"{nombre} confirmó que cobró",
            f"{nombre} confirmó que cobró el turno del {to_art(updated.start_at):%d/%m}.",
            link=f"/shifts?turno={updated.id}",
        )
        return updated

    async def report_payment_missing(
        self, worker_profile_id: UUID, shift_id: UUID, *, now: datetime | None = None
    ) -> Shift:
        """«Todavía no cobré»: la persona asignada avisa que no le pagaron
        (2026-11-27). Una sola vez por turno e idempotente. Avisa al comercio y
        abre un ticket de pagos para que la admin lo vea. Oído no sanciona a
        nadie por esto: sólo registra y avisa."""
        shift = await self._get_assigned_to(worker_profile_id, shift_id)
        changed = shift.worker_report_unpaid(now)
        if changed:
            shift = await self._shifts.update(shift)
        # Los pasos que siguen (ticket y aviso) pueden fallar después de que la
        # marca quedó guardada: el reintento los completa. Sin ticket guardado,
        # la marca todavía no terminó sus avisos.
        profile = await self._workers.get_by_id(worker_profile_id)
        abrir_ticket = self._payment_reports is not None and shift.unpaid_report_ticket_id is None
        if abrir_ticket and profile is None:
            logger.error(
                "shift.unpaid_report_without_profile",
                extra={"shift_id": str(shift.id), "worker_profile_id": str(worker_profile_id)},
            )
            abrir_ticket = False
        if not changed and not abrir_ticket:
            return shift
        nombre = await self._worker_name(worker_profile_id) or "La persona asignada"
        fecha = f"{to_art(shift.start_at):%d/%m}"
        if abrir_ticket:
            assert self._payment_reports is not None and profile is not None
            titulo = shift.title or shift.position.label
            comercio = await self._companies.get_by_id(shift.company_id)
            de = (comercio.name if comercio is not None else None) or "el comercio"
            if shift.cancelled_after_arrival:
                marcado = (
                    "El comercio canceló el turno después de que quedó marcada "
                    "la llegada"
                    + (" y marcó que ya le pagó." if shift.paid_at is not None else ".")
                )
            elif shift.paid_at is not None:
                marcado = "El comercio ya había marcado el turno como pagado."
            else:
                marcado = "El comercio no marcó el turno como pagado."
            shift.unpaid_report_ticket_id = await self._payment_reports.open_unpaid_ticket(
                worker_user_id=profile.user_id,
                shift_id=shift.id,
                subject=f"No cobré el turno del {fecha}",
                body=(
                    f"{nombre} avisó desde la app que todavía no cobró el turno "
                    f"\"{titulo}\" del {fecha} en {de}. {marcado} Oído no mueve "
                    "plata: lo cobra por fuera, directo del comercio."
                ),
            )
            shift = await self._shifts.update(shift)
            if self._admin_alerts is not None:
                await self._admin_alerts.send(
                    AdminAlert(
                        kind=AdminAlertKind.NO_COBRO,
                        title=f"No cobraron un turno del {fecha}",
                        message=f"{titulo} en {de}. {marcado} La consulta ya está abierta.",
                        link=f"/support/{shift.unpaid_report_ticket_id}",
                        about_user_id=profile.user_id,
                    )
                )
        await self._notify_company(
            shift.company_id,
            NotificationType.WORKER_REPORTED_UNPAID,
            f"{nombre} avisó que todavía no cobró",
            (
                f"{nombre} avisó que todavía no cobró el turno del {fecha}. Si ya "
                "le pagaste, pedile que lo confirme; si no, coordinalo por el chat."
            ),
            link=f"/shifts?turno={shift.id}",
        )
        return shift

    async def _notify_worker(
        self,
        worker_profile_id: UUID,
        type_: NotificationType,
        title: str,
        message: str,
        *,
        link: str,
    ) -> None:
        """`link` es obligatorio: un aviso de un turno abre ese turno (ADR-0054)."""
        profile = await self._workers.get_by_id(worker_profile_id)
        if profile is None:
            return
        await self._notifications.add(
            Notification(
                user_id=profile.user_id,
                type=type_,
                title=title,
                message=message,
                link=link,
            )
        )

    async def _notify_company(
        self,
        company_id: UUID,
        type_: NotificationType,
        title: str,
        message: str,
        *,
        link: str,
    ) -> None:
        """`link` es obligatorio, como en `_notify_worker`."""
        profile = await self._companies.get_by_id(company_id)
        if profile is None:
            return
        await self._notifications.add(
            Notification(
                user_id=profile.user_id,
                type=type_,
                title=title,
                message=message,
                link=link,
            )
        )

    async def _get_assigned_to(self, worker_profile_id: UUID, shift_id: UUID) -> Shift:
        shift = await self.get_shift(shift_id)
        if shift.worker_profile_id != worker_profile_id:
            raise ShiftNotAssignedToWorkerError(str(shift_id))
        return shift

    async def get_shift(self, shift_id: UUID) -> Shift:
        shift = await self._shifts.get_by_id(shift_id)
        if shift is None:
            raise ShiftNotFoundError(str(shift_id))
        return shift

    async def list_company_shifts(
        self, company_id: UUID, *, limit: int = 50, offset: int = 0
    ) -> list[Shift]:
        return await self._shifts.list_company_panel(company_id, limit=limit, offset=offset)

    async def pending_applicant_counts(self, shifts: list[Shift]) -> dict[UUID, int]:
        """Cuántas postulaciones PENDIENTES tiene cada turno (una sola consulta
        agrupada para toda la página). Sólo para el panel del comercio dueño."""
        return await self._applications.count_pending_by_shift_ids([s.id for s in shifts])

    async def eligible_applicant_counts(
        self, shifts: list[Shift], pending: dict[UUID, int]
    ) -> dict[UUID, int]:
        """De las postulaciones PENDIENTES, cuántas se pueden elegir YA. Con
        la verificación obligatoria prendida, sólo las de quien verificó su
        identidad (una sola consulta para toda la página); si no, todas."""
        if not (self._verificacion_obligatoria and self._identity_verified is not None):
            return dict(pending)
        by_shift = await self._applications.pending_applicant_user_ids_by_shift_ids(
            [s.id for s in shifts if pending.get(s.id)]
        )
        all_users = list({u for users in by_shift.values() for u in users})
        verified = await self._identity_verified(all_users) if all_users else set()
        return {
            shift_id: sum(1 for u in users if u in verified)
            for shift_id, users in by_shift.items()
        }

    async def list_worker_shifts(
        self, worker_profile_id: UUID, *, limit: int = 50, offset: int = 0
    ) -> list[Shift]:
        return await self._shifts.list_by_worker(
            worker_profile_id, limit=limit, offset=offset
        )

    async def list_feed(
        self,
        *,
        city: str | None = None,
        position: WorkerSkill | None = None,
        positions: list[WorkerSkill] | None = None,
        urgent: bool | None = None,
        limit: int = 50,
        offset: int = 0,
        origin: FeedOrigin | None = None,
        nearby_only: bool = False,
        arenero: bool | None = None,
    ) -> list[Shift]:
        """Turnos abiertos para el trabajador.

        `arenero` (ADR-0049): con una cuenta de prueba, sólo los turnos de
        comercios de prueba; con una real, sólo los de reales; `None` (la
        admin), todos.

        `origin` es desde dónde se mide «cerca» (la posición de "Disponible
        ahora" mientras está vigente, si no la zona de su perfil, o el punto
        de una búsqueda; lo resuelve `get_feed_origin`). `nearby_only` es el feed del Inicio y del
        Mapa: sólo lo que queda dentro de `FEED_RADIUS_KM`. Sin él es Buscar,
        la pantalla para mirar otras zonas: se muestra todo, ordenado por
        distancia cuando hay desde dónde medir.

        Antes esto era siempre "los 50 más nuevos del país, urgentes
        primero": con más de 50 abiertos, uno nuevo y cercano quedaba afuera de
        la página, y en «Cerca tuyo» aparecía uno de otra provincia.
        """
        filters = {
            "city": city,
            "position": position,
            "positions": positions,
            "urgent": urgent,
            "arenero": arenero,
        }
        point = origin.point if origin is not None else None

        if nearby_only and origin is not None and origin.is_known:
            # Filtro grueso en SQL (caja de coordenadas) y sin cortar la
            # página todavía; la distancia exacta y el corte van después.
            # Sin punto (perfil con ciudad pero sin coordenadas) no hay caja:
            # se traen los abiertos y se compara la ciudad.
            box = bounding_box(*point, FEED_RADIUS_KM) if point is not None else None
            candidates = await self._shifts.list_open_unpaged(**filters, box=box)
            # Los turnos que no dicen dónde son se miden desde el local del
            # comercio, igual que en el aviso (`zone_of`).
            locals_ = await locals_of_unplaced(candidates, self._companies)
            nearby = [
                s for s in candidates if is_nearby(s, origin, FEED_RADIUS_KM, locals_)
            ]
            # El corte de la página es por CERCANÍA y recién adentro van los
            # urgentes primero. Si el corte también fuera "urgentes primero",
            # una zona con más urgentes que el tope volvería a dejar afuera al
            # turno recién publicado de la vuelta, que todavía no es urgente.
            page = closest_first(nearby, origin, locals_)[offset : offset + limit]
            return urgent_first(page, origin, locals_)

        if point is not None:
            page = await self._shifts.list_open(
                **filters, limit=limit, offset=offset, nearest_to=point
            )
            return closest_first(page, origin)

        # Sin desde dónde medir (no es trabajador, o su perfil no tiene zona):
        # como siempre, urgentes primero y después los más nuevos.
        return await self._shifts.list_open(**filters, limit=limit, offset=offset)

    async def pay_bands(self, shifts: list[Shift]) -> dict[UUID, PayBand]:
        """Banda de pago de cada turno contra la referencia del mercado
        (ADR-0012): por encima / típico / por debajo de lo que se paga por
        hora para ese puesto en esa ciudad.

        Un turno queda FUERA del resultado cuando no hay con qué compararlo
        —muestra insuficiente, sin ciudad, o duración inconsistente— y eso es
        lo normal al arrancar, no un error: quien llama no muestra nada. Es
        preferible a inventar una referencia, que engañaría a las dos partes.

        UNA sola consulta para toda la página, sin importar cuántas
        combinaciones de puesto/ciudad aparezcan: el costo no crece con la
        variedad del feed (hay un test que lo fija).
        """
        pairs = {
            (shift.position, shift.city.lower()) for shift in shifts if shift.city
        }
        if not pairs:
            return {}

        since = datetime.now(timezone.utc) - timedelta(days=BENCHMARK_WINDOW_DAYS)
        samples = await self._shifts.hourly_pay_samples(sorted(pairs), since=_naive(since))
        benchmarks = {key: build_benchmark(rates) for key, rates in samples.items()}

        bands: dict[UUID, PayBand] = {}
        for shift in shifts:
            if not shift.city:
                continue
            benchmark = benchmarks.get((shift.position, shift.city.lower()))
            if benchmark is None:
                continue
            rate = hourly_rate(shift.pay_amount, shift.start_at, shift.end_at)
            if rate is None:
                continue
            bands[shift.id] = classify(rate, benchmark)
        return bands

    async def _get_owned(self, company_id: UUID, shift_id: UUID) -> Shift:
        shift = await self._shifts.get_by_id(shift_id)
        # No revelamos turnos de otros comercios: se tratan como inexistentes.
        if shift is None or shift.company_id != company_id:
            raise ShiftNotFoundError(str(shift_id))
        return shift
