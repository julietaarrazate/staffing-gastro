"""Puerto del repositorio de turnos."""

from abc import ABC, abstractmethod
from collections.abc import Callable, Mapping, Sequence
from dataclasses import dataclass
from datetime import datetime
from decimal import Decimal
from uuid import UUID

from app.modules.shift.domain.entities import Shift
from app.modules.shift.domain.invitacion import InvitacionATurno
from app.modules.shift.domain.value_objects import ShiftStatus
from app.modules.worker.domain.value_objects import WorkerSkill


@dataclass
class ShiftPublicationStats:
    """Conteos agregados de `shifts` para `shift_assignment_rate`/
    `shift_completion_rate` (panel de admin) — dos métricas DISTINTAS a
    propósito (docs/audits/ETAPA1_QUALITY_REVIEW.md §1.1):

    - `assigned`: turnos que alguna vez tuvieron `first_assigned_at` seteado
      ("el comercio eligió a alguien", sin importar qué pasó después: un
      turno asignado→no-show→cancelado cuenta acá). Dato interno del embudo:
      NO es «cubierto» (eso es `first_confirmed_at`, ver `ShiftPeriodStats`).
    - `completed`: turnos cuyo `status` ACTUAL es `FINALIZADO` o `PAGADO`
      (`Shift.finish()`/`Shift.mark_paid()`, estados ya existentes del
      dominio — ningún estado nuevo). Mide cobertura real de punta a punta.

    La brecha entre `assigned/published` y `completed/published` es la
    señal útil: cuánto de lo "encontrado" efectivamente se trabajó.
    Calculado con `SUM(CASE...)` en SQL (mismo patrón que `UserCounts` de
    identity), no trayendo filas a Python. Excluye los turnos de las cuentas
    de prueba e invitadas (`exclude_company_emails`) y, de las tres cuentas,
    los que vencieron con la cuenta del comercio suspendida
    (`Shift.not_covered_while_suspended`, ADR-0024)."""

    published: int
    assigned: int
    completed: int


@dataclass
class ShiftPeriodStats:
    """Turnos publicados en un período (`published_at` dentro de la ventana)
    y cuántos de ésos se cubrieron, para "Métricas" con período del panel
    de admin.

    Definiciones (Julieta, 2026-11-17, docs/planning/BETA_TABLERO.md):
    - **cubierto** = la persona confirmó (`first_confirmed_at`), ya no que el
      comercio eligió (`first_assigned_at`).
    - **cumplido** = cubierto y con `check_in_at` (hubo llegada al local).
    - minutos hasta cubrir = `first_confirmed_at - published_at`.
    - **aviso corto** = `start_at - published_at <= 24 h`.

    `avg_minutes_to_cover` y `median_minutes_to_cover` son `None` sin turnos
    cubiertos (nunca un número sobre cero casos).
    `active_companies`: comercios distintos que publicaron en la ventana;
    `companies_with_covered`: de ésos, los que tuvieron al menos un turno
    cubierto.

    Los turnos que vencieron con la cuenta del comercio suspendida
    (`Shift.not_covered_while_suspended`, ADR-0024) quedan fuera de todo
    salvo de `active_companies`, que mide actividad (el comercio publicó) y
    no cobertura."""

    published: int
    covered: int
    covered_under_10_min: int
    avg_minutes_to_cover: float | None
    median_minutes_to_cover: float | None
    short_notice_covered: int
    short_notice_under_10_min: int
    fulfilled: int
    active_companies: int
    companies_with_covered: int
    # Los pedidos para ya: publicados a 6 horas o menos de su inicio (la misma
    # ventana del carril urgente). La promesa de cubrir en minutos se mide
    # sobre TODOS ellos, también los que nadie tomó: `urgent_covered_in_*` son
    # los confirmados dentro de 10, 30 y 60 minutos de publicados (cada uno
    # incluye al anterior) y `urgent_not_covered`, los que llegaron a su hora
    # de inicio sin que nadie confirmara. `urgent_withdrawn`: los que el
    # comercio canceló antes de que nadie confirmara; van aparte y NO están en
    # `urgent_published` (no se sabe si fue una corrección o un «nadie venía»).
    urgent_published: int = 0
    urgent_covered_in_10: int = 0
    urgent_covered_in_30: int = 0
    urgent_covered_in_60: int = 0
    urgent_not_covered: int = 0
    urgent_withdrawn: int = 0


@dataclass
class ShiftReturnStats:
    """«Comercios que vuelven a publicar»: de los comercios cuya primera
    confirmación fue hace al menos `window_days` (`sample_size`: la cohorte
    que ya tuvo la ventana entera), cuántos publicaron otro turno dentro de
    los `window_days` siguientes a esa confirmación (`returned`)."""

    sample_size: int
    returned: int


@dataclass(frozen=True)
class WorkerEarningsTotals:
    """Lo ganado por un trabajador, sumado en la base (sin tope de filas):
    total histórico, cantidad de turnos ganados y lo ganado dentro de la
    ventana pedida (el mes, para el resumen del perfil)."""

    total: Decimal
    count: int
    in_window: Decimal


@dataclass(frozen=True)
class TurnosTerminados:
    """Turnos terminados (finalizados o pagados) de una persona: cuántos en un
    puesto y cuántos en un comercio. Lo usa el orden de los postulantes
    (ADR-0031)."""

    en_el_puesto: int = 0
    en_el_comercio: int = 0


@dataclass
class ShiftLiveCounts:
    """Totales de "Turnos en vivo" sobre TODOS los turnos sin cubrir (no sobre
    la página que se muestra): total, urgentes, los que no tienen a nadie cerca
    a quien avisarle (`Shift.notified_count` en cero), y las ausencias del día
    argentino."""

    total: int
    urgent: int
    nobody_near: int
    no_shows: int


@dataclass
class ShiftDayActivity:
    """Lo que pasó con los turnos en un día argentino: cuántos se publicaron
    ese día y cuántos se cubrieron (la persona confirmó, `first_confirmed_at`)
    ese día, sea de cuando sea el turno. Es actividad del día, no la cohorte
    de lo publicado de `ShiftPeriodStats`."""

    published: int
    covered: int


@dataclass
class ShiftTodayCounts:
    """Lo que la portada "Hoy" del panel de admin pide mirar ya: turnos
    urgentes todavía sin nadie asignado, y ausencias (no-show) marcadas en
    el día argentino."""

    urgent_uncovered: int
    no_shows_today: int
    # Turnos en pausa por un aviso de problema sin resolver (ADR-0057). No es
    # «de hoy»: cuenta todos los abiertos, porque esperan a la administración.
    open_problems: int = 0
    # Llegadas avisadas sin ubicación que el comercio no contestó (ADR-0061):
    # también esperan a la administración, de cualquier día.
    arrival_reviews: int = 0


class ShiftRepository(ABC):
    """Puerto de persistencia para Turno."""

    @abstractmethod
    async def add(self, shift: Shift) -> Shift:
        """Persiste un nuevo turno y lo devuelve."""

    @abstractmethod
    async def add_many(
        self, shifts: list[Shift], *, al_guardar: Callable[[], None] | None = None
    ) -> list[Shift]:
        """Persiste varios turnos nuevos en una sola escritura: se guardan
        todos o ninguno. Los devuelve en el mismo orden.

        `al_guardar` se llama en el instante en que quedaron guardados, antes
        de cualquier otra cosa que pueda fallar (releerlos incluido): quien
        llama lo usa para saber que ya no debe repetir la escritura."""

    @abstractmethod
    async def update(self, shift: Shift) -> Shift:
        """Actualiza un turno existente y lo devuelve."""

    @abstractmethod
    async def mark_departure_reminder_sent(
        self, shift_id: UUID, worker_profile_id: UUID, sent_at: datetime
    ) -> bool:
        """Registra que se mandó el recordatorio de salida SIN subir la
        `version` del turno (ADR-0016): es una marca del sistema, no una
        decisión de nadie, y no debe invalidar la lectura que tiene el
        cliente (p. ej. quien está por tocar «Confirmar»). Sólo marca si el
        turno sigue asignado o confirmado a esa persona, sin marca previa y sin «Va en
        camino»; devuelve si marcó (si no, no hay que avisar)."""

    @abstractmethod
    async def mark_reconfirmation(
        self,
        shift_id: UUID,
        worker_profile_id: UUID,
        field: str,
        at: datetime,
        *,
        only_once: bool = True,
    ) -> bool:
        """Escribe una marca de la reconfirmación (ADR-0031, P3) sin subir la
        versión del turno, sólo si sigue CONFIRMADO con esa persona. Con
        `only_once`, sólo si la marca estaba vacía: de dos pasadas a la vez
        gana una. Devuelve si la escribió. `field` es uno de los cuatro
        campos de reconfirmación del turno."""

    @abstractmethod
    async def mark_plan_usage_counted(self, company_id: UUID, counted_at: datetime) -> int:
        """Marca como sumados al uso del plan (ADR-0048) los turnos
        completados (finalizados o pagados) con alguien asignado de este
        comercio que todavía no tienen la marca, sin subir la `version`, y
        devuelve cuántos marcó. Cada turno se cuenta una sola vez aunque el
        cierre se reintente o lleguen dos a la vez. **No confirma**: quien
        llama suma esa cantidad y confirma las dos cosas juntas; si algo
        falla en el medio no queda nada marcado, y el próximo cierre del
        comercio levanta lo que quedó sin contar."""

    @abstractmethod
    async def mark_finish_reminder_sent(self, shift_id: UUID, sent_at: datetime) -> bool:
        """Registra que se le recordó al comercio cerrar el turno (decisión
        24), sin subir la `version` (ADR-0016), igual que
        `mark_departure_reminder_sent`. Sólo marca si el turno sigue en
        CHECK_OUT y sin marca previa; devuelve si marcó (si no, no hay que
        avisar: dos pasadas a la vez mandan un solo aviso)."""

    @abstractmethod
    async def mark_confirm_reminder_sent(
        self, shift_id: UUID, worker_profile_id: UUID, sent_at: datetime
    ) -> bool:
        """Registra que se le recordó a la persona elegida que confirme
        (ADR-0053), sin subir la `version`. Sólo marca si el turno sigue
        ASIGNADO a esa persona y sin marca previa; devuelve si marcó (si no, no
        hay que avisar)."""

    @abstractmethod
    async def mark_check_out_reminder_sent(
        self, shift_id: UUID, worker_profile_id: UUID, sent_at: datetime
    ) -> bool:
        """Registra que se avisó que faltaba marcar la salida (ADR-0053), sin
        subir la `version`. Sólo marca si esa persona sigue con la llegada
        marcada y sin marca previa; devuelve si marcó."""

    @abstractmethod
    async def get_by_id(self, shift_id: UUID) -> Shift | None:
        """Busca un turno por su id."""

    @abstractmethod
    async def companies_with_inactive_account(
        self, company_ids: Sequence[UUID]
    ) -> set[UUID]:
        """De estos comercios, los que tienen la cuenta suspendida (ADR-0024):
        sus turnos abiertos no se muestran a quien no es parte."""

    @abstractmethod
    async def list_by_ids(self, shift_ids: Sequence[UUID]) -> list[Shift]:
        """Trae varios turnos por id en UNA query (`WHERE id IN (...)`).

        Evita el N+1 de red al resolver el detalle de una lista de
        postulaciones: en vez de un GET /shifts/{id} por postulación (cada uno
        pagando el round-trip a la base remota), el cliente pide las
        postulaciones ya con su turno embebido (ver `/applications/mine` y
        `docs/audits/PERFORMANCE_REPORT.md`)."""

    @abstractmethod
    async def list_by_company(
        self, company_id: UUID, *, limit: int = 50, offset: int = 0
    ) -> list[Shift]:
        """Lista los turnos publicados por un comercio (más recientes primero, paginado)."""

    @abstractmethod
    async def list_company_panel(
        self, company_id: UUID, *, limit: int = 50, offset: int = 0
    ) -> list[Shift]:
        """Lo que ve el comercio en su panel: todos sus turnos activos, sin
        tope y por fecha de inicio, y después los `limit` más nuevos del
        historial (`HISTORY_STATUSES`).

        `limit` y `offset` cuentan sólo sobre el historial: con `offset`, llega
        nada más que la página que sigue. Uno que se canceló con la persona ya
        en el local es activo hasta que alguien diga que está pago. Y un evento
        con algún puesto activo viaja entero, para que «3/5 cubiertos» los
        cuente a todos."""

    @abstractmethod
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
        """Lista los turnos abiertos del feed público, con filtros opcionales (paginado).

        `arenero` (ADR-0049): `True` sólo turnos de comercios de prueba,
        `False` sólo de reales, `None` todos.

        Sólo turnos de comercios con la cuenta activa: los de un comercio
        suspendido no se ofrecen (ADR-0024). Va en la misma consulta, para
        que la página salga entera y sin un viaje más a la base.

        `position` filtra por un rubro puntual (override explícito, por
        ejemplo un filtro manual en la UI); `positions` filtra por varios a
        la vez (los rubros que eligió el trabajador en su perfil, para que
        el feed sólo le muestre lo que le sirve — ver `ShiftService.list_feed`).

        Orden: urgentes primero y después los más nuevos. Con `nearest_to`
        (lat, lng), en cambio, del más cercano a ese punto al más lejano
        (distancia aproximada, alcanza para elegir la página; los turnos sin
        coordenadas van al final): es lo que usa Buscar para que el tope de
        la página se llene con lo que queda a mano y no con lo último que se
        publicó en el país.
        """

    @abstractmethod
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
        """Los turnos abiertos SIN paginar, para quien después decide en
        Python qué queda cerca, ordena y recién ahí corta la página
        (`ShiftService.list_feed`). Cortar antes de filtrar era el problema:
        la página se llenaba con turnos de otra provincia.

        `box` = `(lat_min, lat_max, lng_min, lng_max)` es el filtro grueso
        (ver `app.core.geo.bounding_box`): devuelve los turnos que caen
        adentro MÁS los que no tienen coordenadas, que no se pueden ubicar y
        se resuelven por ciudad. Sin `box`, todos los abiertos.
        Sin comercios suspendidos y con `arenero`, como `list_open`.
        """

    @abstractmethod
    async def list_public_index(self, *, limit: int) -> list[Shift]:
        """Los turnos que hoy tienen página pública indexable (`/turno/{id}`),
        para el mapa del sitio: publicados alguna vez (`published_at`), en un
        estado abierto, con la hora de inicio todavía por delante y de un
        comercio con la cuenta activa. Más nuevos primero (por `published_at`),
        con tope `limit`. Es un subconjunto de lo que `GET /shifts/{id}/public`
        contesta con 200: el reofrecido (que ya empezó) no entra.
        """

    @abstractmethod
    async def list_by_worker(
        self, worker_profile_id: UUID, *, limit: int = 50, offset: int = 0
    ) -> list[Shift]:
        """Lista los turnos asignados a un trabajador (más recientes primero, paginado)."""

    @abstractmethod
    async def list_history_by_worker(
        self, worker_profile_id: UUID, *, limit: int = 50
    ) -> list[Shift]:
        """Historial de un trabajador para el panel de admin: los turnos que
        tiene asignados MÁS aquellos donde faltó (`last_no_show_worker_profile_id`),
        que ya no lo tienen como asignado (`no_show()` limpia
        `worker_profile_id`). Más recientes primero."""

    @abstractmethod
    async def sum_worker_earnings(
        self,
        worker_profile_id: UUID,
        statuses: frozenset[ShiftStatus],
        *,
        window_start: datetime,
        window_end: datetime,
    ) -> WorkerEarningsTotals:
        """Suma lo que se paga por los turnos del trabajador en `statuses`
        (el monto prorrateado de un turno reofrecido, si no `pay_amount`:
        misma regla que `Shift.amount_due`), en
        la base y sin tope de filas: total, cantidad y lo que cae en
        `[window_start, window_end)` según `start_at`. Los límites son
        instantes (con zona): quien llama decide a qué hora local cortan."""

    @abstractmethod
    async def list_by_worker_and_statuses(
        self, worker_profile_id: UUID, statuses: frozenset[ShiftStatus]
    ) -> list[Shift]:
        """Turnos de un trabajador en alguno de los estados dados, sin paginar.

        Uso interno (no expuesto por API): detectar solapamiento de horarios
        al confirmar un turno (regla de doble turno, `COMMITTED_STATUSES`)."""

    @abstractmethod
    async def list_by_event(self, company_id: UUID, event_id: UUID) -> list[Shift]:
        """Los puestos de un evento de este comercio, en todos los estados y
        sin paginar (un evento tiene pocos). Vacío si el evento no existe o es
        de otro comercio: quien llama no distingue los dos casos (U084)."""

    @abstractmethod
    async def list_open_by_events(self, event_ids: Sequence[UUID]) -> list[Shift]:
        """Los turnos en estado abierto de esos eventos, en una consulta (para
        contar lugares iguales, ADR-0064)."""

    @abstractmethod
    async def list_by_company_and_statuses(
        self, company_id: UUID, statuses: frozenset[ShiftStatus]
    ) -> list[Shift]:
        """Turnos de un comercio en alguno de los estados dados, sin paginar.

        Uso interno (no expuesto por API): qué turnos toca la suspensión del
        comercio (ADR-0024)."""

    @abstractmethod
    async def list_awaiting_checkin(self) -> list[Shift]:
        """Turnos CONFIRMADO/EN_CAMINO (todavía sin check-in), sin paginar.

        Uso interno (no expuesto por API): el scheduler de asistencia
        (ADR-0008) los recorre para decidir —comparando `start_at` en
        Python, mismo criterio que `_naive` en `ShiftService` para no
        pelearse con el tz-naive de SQLite en tests— si mandar el
        recordatorio de check-in o marcar no-show automático."""

    @abstractmethod
    async def list_awaiting_confirmation(self) -> list[Shift]:
        """Turnos ASIGNADO con un plazo para confirmar corriendo o cumplido
        (ADR-0053), sin paginar.

        Uso interno (no expuesto por API): el scheduler los recorre para
        recordarle a la persona que confirme o para soltar el turno. Los que se
        asignaron antes de que hubiera plazo no salen: los resuelve la
        cobertura, como hasta entonces."""

    @abstractmethod
    async def list_awaiting_check_out(self) -> list[Shift]:
        """Turnos con la llegada marcada y sin la salida (CHECK_IN y
        TRABAJANDO), sin paginar. Uso interno: el scheduler avisa cuando terminó
        el horario y, si nadie la marca, la marca Oído (ADR-0053)."""

    @abstractmethod
    async def busy_worker_ids(
        self, worker_profile_ids: Sequence[UUID], shift: Shift
    ) -> set[UUID]:
        """De estas personas, las que ya tienen otro turno comprometido
        (`COMMITTED_STATUSES`) que se superpone con el horario de `shift`: hoy
        no lo podrían confirmar (ADR-0053). UNA consulta para toda la lista de
        postulantes."""

    @abstractmethod
    async def list_awaiting_finish(self) -> list[Shift]:
        """Turnos CHECK_OUT (salida marcada, sin cerrar), sin paginar.

        Uso interno (no expuesto por API): el scheduler (decisión 24) los
        recorre —comparando `check_out_at` en Python, como el resto de los
        chequeos— para recordarle al comercio que lo cierre o cerrarlo solo.
        Sin los que tienen un aviso de problema abierto: están en pausa
        (ADR-0057)."""

    @abstractmethod
    async def list_with_arrival_in_review(self) -> list[Shift]:
        """Turnos con una llegada avisada sin ubicación que el comercio no
        contestó y pasó a revisión (ADR-0061), del más viejo al más nuevo, sin
        paginar: los lee la administración para resolverlos."""

    @abstractmethod
    async def list_with_open_problem(self) -> list[Shift]:
        """Turnos con un aviso de problema sin resolver (ADR-0057), del más
        viejo al más nuevo, sin paginar: los lee la administración para
        resolverlos y el scheduler para cerrar los que pasaron su plazo."""

    @abstractmethod
    async def list_recently_filled(
        self, *, exclude_company_emails: frozenset[str] = frozenset(), limit: int = 500
    ) -> list[Shift]:
        """Turnos con `published_at` Y `first_confirmed_at` seteados (los
        cubiertos: los que aportan dato a la métrica de tiempo de cobertura),
        más recientes primero, acotado a `limit`. Sin los turnos de comercios
        cuyo email está en `exclude_company_emails` (cuentas de prueba e
        invitadas) ni los que vencieron con la cuenta del comercio suspendida
        (`Shift.not_covered_while_suspended`, ADR-0024).

        Uso interno (no expuesto por API): `AdminService.get_stats` calcula
        el promedio y el % cubierto en <10 min sobre esta muestra."""

    @abstractmethod
    async def list_still_searching(self, now: datetime) -> list[Shift]:
        """Turnos publicados que en `now` todavía no empezaron y no tienen a
        nadie (`OPEN_STATUSES`), sin paginar.

        Uso interno (no expuesto por API): el scheduler los recorre para ver si
        les toca otra tanda de avisos o pasar a urgentes (ADR-0054). Sin los de
        comercios suspendidos (ADR-0024): están ocultos, y avisar sería ofrecer
        algo que nadie puede ver."""

    @abstractmethod
    async def mark_wide_notice(
        self, shift_id: UUID, at: datetime, *, previous: datetime | None
    ) -> bool:
        """Anota que sale una tanda amplia de avisos (`Shift.escalated_at`), y
        devuelve si la tomó quien llama: sólo si el turno sigue sin nadie y la
        última tanda sigue siendo `previous`. Se llama ANTES de avisar, así dos
        pasadas a la vez no mandan lo mismo dos veces.

        Marca de sistema, sin versión (ADR-0016): no genera conflictos."""

    @abstractmethod
    async def forget_notices(self, shift_id: UUID, *, wide_too: bool) -> None:
        """Olvida a cuánta gente le llegó (`record_notified`), porque ese número
        dejó de ser cierto: era cero y alguien se postuló. Con `wide_too`, también
        cuándo salió la última tanda amplia (`mark_wide_notice`): los avisos
        fueron para otra gente. Marca de sistema, sin versión. Cuando la búsqueda
        empieza de nuevo (`searching_since`) el alcance se olvida solo, al guardar
        el turno."""

    @abstractmethod
    async def record_notified(
        self,
        reach: Mapping[UUID, int],
        live: Mapping[UUID, int] | None = None,
        dormant: Mapping[UUID, int] | None = None,
    ) -> None:
        """Anota a cuántas personas les llegó el aviso de cada turno
        (`Shift.notified_count`). Queda el de la tanda que más alcanzó, desde
        que está libre. `live` dice cuántas de esas estaban «Disponible ahora»
        (`Shift.notified_live_count`, ADR-0059) y se guarda junto con su total.
        `dormant`, a cuántas que no abren la app hace rato les llegó además
        (`Shift.notified_dormant_count`): queda el mayor, aunque el total no
        haya subido.

        Marca de sistema, sin versión (ADR-0016): no genera conflictos."""

    @abstractmethod
    async def list_awaiting_coverage_check(self) -> list[Shift]:
        """Turnos en `UNCOVERED_ELIGIBLE_STATUSES` (PUBLICADO/
        BUSCANDO_PERSONAL/ASIGNADO), sin paginar.

        Uso interno (no expuesto por API): el scheduler de "no cubierto"
        (ADR-0015) los recorre para decidir —comparando `start_at` en Python,
        mismo criterio que el resto de los chequeos del scheduler— si ya se
        agotó el período de gracia sin llegar a CONFIRMADO."""

    @abstractmethod
    async def hourly_pay_samples(
        self, pairs: Sequence[tuple[WorkerSkill, str]], *, since: datetime
    ) -> dict[tuple[WorkerSkill, str], list[Decimal]]:
        """Pagos POR HORA de los turnos ya publicados desde `since`, agrupados
        por (puesto, ciudad) — la muestra del pago de referencia (ADR-0012).

        Recibe TODAS las combinaciones de una página y devuelve todas juntas,
        en UNA consulta: si fuera una por combinación, un feed con turnos de
        seis barrios distintos dispararía seis consultas y el costo crecería
        con la variedad de la página. Es la misma disciplina que `list_by_ids`
        (P3, docs/audits/PERFORMANCE_REPORT.md), y hay un test que la fija.

        Devuelve pagos por hora ya normalizados, no montos de turno: los
        turnos duran distinto y comparar el pago de uno de 4 horas contra uno
        de 8 no compara nada.

        La ciudad se compara sin distinguir mayúsculas; las claves del
        resultado vienen con la ciudad en minúsculas.

        Se excluyen los BORRADOR a propósito: un borrador no es una oferta
        del mercado, es una idea a medio escribir. Un turno cancelado sí
        cuenta — se publicó a ese precio, y eso es lo que mide la referencia.
        """

    @abstractmethod
    async def count_publication_stats(
        self, *, exclude_company_emails: frozenset[str] = frozenset()
    ) -> ShiftPublicationStats:
        """Cuenta turnos publicados, asignados y completados
        (`shift_assignment_rate`/`shift_completion_rate`, panel de admin) —
        agregado en SQL, no una lista de filas. Sin los turnos de
        `exclude_company_emails`."""

    @abstractmethod
    async def list_live(
        self, *, limit: int = 200, urgent_only: bool = False, nobody_near_only: bool = False
    ) -> list[Shift]:
        """Turnos publicados que todavía no tienen a nadie confirmado
        (`UNCOVERED_ELIGIBLE_STATUSES`: PUBLICADO, BUSCANDO_PERSONAL y
        ASIGNADO sin confirmar), para "Turnos en vivo" del panel de admin.

        Ordenados por lo que más apura: urgentes primero, dentro de ellos
        los que no tienen a nadie cerca, y después el publicado más reciente
        (si hay más que `limit`, lo que queda afuera es lo más viejo, y la
        pantalla lo avisa con `count_live`). Primero filtra y después corta: un
        turno sin gente cerca aparece aunque haya doscientos urgentes. Una sola
        consulta, acotada."""

    @abstractmethod
    async def count_live(self, *, day_start: datetime, day_end: datetime) -> ShiftLiveCounts:
        """Totales de la lista en vivo (mismo criterio que `list_live`) más
        las ausencias con `no_show_at` en `[day_start, day_end)`, sin el
        tope de `limit`. Una sola consulta con SUM/CASE."""

    @abstractmethod
    async def list_no_shows(
        self, *, day_start: datetime, day_end: datetime, limit: int = 200
    ) -> list[Shift]:
        """Turnos con `no_show_at` en `[day_start, day_end)` (las ausencias de
        hoy de la portada), la más reciente primero. Una consulta, acotada."""

    @abstractmethod
    async def count_today(
        self, *, day_start: datetime, day_end: datetime
    ) -> ShiftTodayCounts:
        """Urgentes sin cubrir (abiertos, `urgent`, con `start_at` en
        `[day_start, day_end)`) y no-shows con
        `no_show_at` en `[day_start, day_end)` — el día de negocio lo arma
        quien llama con `hoy_art()`. Una sola consulta con SUM/CASE."""

    @abstractmethod
    async def count_day_activity(
        self,
        *,
        day_start: datetime,
        day_end: datetime,
        exclude_company_emails: frozenset[str] = frozenset(),
    ) -> ShiftDayActivity:
        """Turnos publicados (`published_at`) y cubiertos (`first_confirmed_at`)
        en `[day_start, day_end)`, sin los de comercios de
        `exclude_company_emails` ni los que vencieron con la cuenta suspendida
        (mismo criterio que `count_window_stats`). Una consulta."""

    @abstractmethod
    async def company_user_ids_who_published(self, user_ids: Sequence[UUID]) -> set[UUID]:
        """De esas cuentas de comercio, las que alguna vez publicaron un turno
        (con las mismas exclusiones que «publicado» en `count_window_stats`)."""

    @abstractmethod
    async def company_user_ids_with_covered_shift(self, user_ids: Sequence[UUID]) -> set[UUID]:
        """De esas cuentas de comercio, las que alguna vez tuvieron un turno
        cubierto: publicado y con la primera confirmación (misma definición
        que «cubierto» en `count_window_stats`)."""

    @abstractmethod
    async def worker_user_ids_with_confirmed_shift(self, user_ids: Sequence[UUID]) -> set[UUID]:
        """De esas cuentas de trabajador, las que hoy tienen un turno asignado
        y confirmado por ellas. Quien confirmó y después dejó el turno ya no
        figura acá: eso lo dice la postulación desasignada."""

    @abstractmethod
    async def company_user_ids_published_since(self, since: datetime) -> set[UUID]:
        """Las cuentas de comercio que publicaron un turno desde `since`."""

    @abstractmethod
    async def worker_user_ids_active_since(self, since: datetime) -> set[UUID]:
        """Las cuentas de trabajador con un turno asignado que, según la
        base, tuvo movimiento desde `since`: lo confirmaron o se lo asignaron
        (`confirmed_at`, `first_assigned_at`), o empieza (empezó) desde
        entonces."""

    @abstractmethod
    async def last_published_at(self, user_ids: Sequence[UUID]) -> dict[UUID, datetime]:
        """Cuándo publicó su último turno cada comercio; sin entrada, quien
        nunca publicó."""

    @abstractmethod
    async def last_assigned_at(self, user_ids: Sequence[UUID]) -> dict[UUID, datetime]:
        """El último movimiento de un turno asignado a cada trabajador (la
        misma marca que `worker_user_ids_active_since`); sin entrada, quien
        nunca tuvo un turno asignado."""

    @abstractmethod
    async def count_window_stats(
        self,
        *,
        windows: Sequence[tuple[datetime, datetime]],
        exclude_company_emails: frozenset[str] = frozenset(),
    ) -> list[ShiftPeriodStats]:
        """Una `ShiftPeriodStats` por ventana `[inicio, fin)`, en el mismo
        orden: turnos publicados en cada una, sin los de comercios cuyo email
        está en `exclude_company_emails`. Las ventanas no se superponen (el
        período y el anterior de «Métricas», o las semanas de la serie M7).
        Los agregados salen de UNA consulta (SUM/CASE por ventana) y la
        mediana de otra, así sumar ventanas no suma round-trips."""

    @abstractmethod
    async def count_return_stats(
        self,
        *,
        exclude_company_emails: frozenset[str] = frozenset(),
        window_days: int = 30,
        now: datetime | None = None,
    ) -> ShiftReturnStats:
        """Comercios que vuelven a publicar: ver `ShiftReturnStats`. Sin los
        comercios de `exclude_company_emails`."""

    @abstractmethod
    async def count_finished_by_workers(
        self,
        worker_profile_ids: Sequence[UUID],
        *,
        position: WorkerSkill,
        company_id: UUID,
    ) -> dict[UUID, TurnosTerminados]:
        """Por persona, sus turnos terminados (finalizados o pagados) en ese
        puesto y en ese comercio, en UNA consulta. Quien no terminó ninguno
        no aparece en el resultado."""


class PaymentReportOpener(ABC):
    """Puerto hacia soporte: abre un ticket en nombre de quien avisa algo de un
    turno (que todavía no lo cobró, o que hubo un problema), para que la admin
    lo vea. El cruce con el módulo `support` queda del otro lado del puerto."""

    @abstractmethod
    async def open_unpaid_ticket(
        self, *, worker_user_id: UUID, shift_id: UUID, subject: str, body: str
    ) -> UUID:
        """Crea el ticket de pagos atado al turno y devuelve su id."""

    @abstractmethod
    async def open_problem_ticket(
        self, *, user_id: UUID, shift_id: UUID, subject: str, body: str
    ) -> UUID:
        """«Hubo un problema» (ADR-0057): crea la consulta atada al turno, a
        nombre de la parte que avisó (la persona o el comercio), y devuelve
        su id. Categoría `turno`, que ya existía: una nueva no se podría leer
        si hubiera que volver a la versión anterior (ADR-0052)."""


class InvitacionRepository(ABC):
    """Puerto de las invitaciones a turnos (ADR-0046)."""

    @abstractmethod
    async def add(self, invitacion: InvitacionATurno) -> InvitacionATurno:
        """Guarda una invitación nueva. Si esa persona ya estaba invitada a
        ese turno, `InvitacionDuplicadaError` (UNIQUE en la base)."""

    @abstractmethod
    async def update(self, invitacion: InvitacionATurno) -> InvitacionATurno: ...

    @abstractmethod
    async def get_by_id(self, invitacion_id: UUID) -> InvitacionATurno | None: ...

    @abstractmethod
    async def get_by_shift_and_worker(
        self, shift_id: UUID, worker_profile_id: UUID
    ) -> InvitacionATurno | None: ...

    @abstractmethod
    async def list_by_shift(self, shift_id: UUID) -> list[InvitacionATurno]: ...

    @abstractmethod
    async def list_by_shift_ids(
        self, shift_ids: Sequence[UUID]
    ) -> dict[UUID, list[InvitacionATurno]]:
        """Las invitaciones de varios turnos en UNA consulta (panel)."""

    @abstractmethod
    async def list_by_worker(
        self, worker_profile_id: UUID, *, since: datetime, limit: int = 50
    ) -> list[InvitacionATurno]:
        """Las invitaciones de una persona creadas desde `since`, las más
        nuevas primero."""

    @abstractmethod
    async def count_received_since(self, worker_profile_id: UUID, since: datetime) -> int:
        """Cuántas invitaciones recibió la persona desde `since`."""

    @abstractmethod
    async def shift_ids_con_ronda_abierta(self) -> list[UUID]:
        """Turnos con invitaciones pendientes cuya ronda todavía no se
        cerró: los que el scheduler mira para avisar «nadie contestó»."""

    @abstractmethod
    async def bloquear_turno(self, shift_id: UUID) -> None:
        """Toma el lock de la fila del turno hasta el próximo commit, para
        que dos invitaciones simultáneas no pasen juntas el tope."""

    @abstractmethod
    async def renovar_sin_contestar(
        self, shift_id: UUID, *, hasta: datetime, ahora: datetime
    ) -> list[InvitacionATurno]:
        """El turno cambió: las invitaciones que siguen esperando respuesta en
        `ahora` pasan a valer hasta `hasta`. Es un UPDATE condicional: quien
        contestó en el mismo momento no vuelve a quedar pendiente. Devuelve
        las renovadas."""

    @abstractmethod
    async def cerrar_ronda(self, shift_id: UUID, cuando: datetime) -> bool:
        """Marca cerrada la ronda abierta de todas las invitaciones del
        turno (el aviso al comercio sale una sola vez por ronda). Devuelve
        si cerró algo: sólo quien la cerró avisa."""
