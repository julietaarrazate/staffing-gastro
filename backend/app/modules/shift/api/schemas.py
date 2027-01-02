"""Esquemas HTTP (Pydantic) del módulo shift."""

from datetime import date, datetime, timezone
from decimal import Decimal
from enum import Enum
from typing import Literal
from uuid import UUID

from pydantic import BaseModel, ConfigDict, Field, field_validator, model_validator
from pydantic_core import PydanticCustomError

from app.modules.review.domain.plazo import cierre_del_plazo
from app.modules.shift.domain.lo_acordado import LoQueVio
from app.modules.shift.domain.pay_benchmark import PayBand
from app.core.config import settings
from app.modules.shift.domain.problema import (
    MAX_DETALLE,
    MotivoDeProblema,
    QuienAviso,
    ResultadoDeProblema,
)
from app.modules.shift.domain.reconfirmacion import avisa_con_tiempo
from app.modules.shift.domain.salida import SalidaMarcadaPor
from app.modules.shift.domain.urgente import postularse_compromete
from app.modules.shift.domain.value_objects import ShiftStatus
from app.modules.worker.domain.value_objects import WorkerSkill


class FeedScope(str, Enum):
    """Alcance de `GET /shifts/feed`.

    - `nearby` (por defecto): sólo lo que queda cerca. Es el feed del Inicio
      y del Mapa.
    - `all`: todo el mercado, ordenado por distancia cuando hay desde dónde
      medir. Es Buscar, la pantalla para mirar otras zonas.
    """

    NEARBY = "nearby"
    ALL = "all"


class ShiftInput(BaseModel):
    """Payload de alta/edición de un turno."""

    position: WorkerSkill
    quantity: int = Field(
        default=1,
        ge=1,
        le=1,
        description=(
            "Por ahora, un turno = una persona. Para varios puestos creá "
            "varios turnos (falta multi-asignación, ver R1.4/TECH_DEBT P1)."
        ),
    )
    start_at: datetime
    end_at: datetime
    pay_amount: Decimal = Field(ge=1, max_digits=12, decimal_places=2)
    currency: Literal["ARS"] = "ARS"
    tips: bool = False
    meal: bool = False
    dress_code: str | None = Field(default=None, max_length=255)
    urgent: bool = False
    address: str | None = Field(default=None, max_length=255)
    city: str | None = Field(default=None, max_length=120)
    latitude: float | None = Field(default=None, ge=-90, le=90)
    longitude: float | None = Field(default=None, ge=-180, le=180)
    # El local del comercio donde se hace el turno (ADR-0063). Si viene, la
    # dirección, el barrio y el punto salen del local: los de arriba no se usan.
    location_id: UUID | None = None
    title: str | None = Field(default=None, max_length=255)
    description: str | None = Field(default=None, max_length=1000)

    @field_validator("quantity", mode="before")
    @classmethod
    def _capar_quantity_a_uno(cls, value: object) -> object:
        """Mensaje claro cuando se pide más de un puesto (decisión R1.4).

        `le=1` ya lo rechaza, pero acá damos un detalle en español legible en
        vez del genérico "Input should be less than or equal to 1".
        """
        if isinstance(value, int) and value != 1:
            raise ValueError(
                "Por ahora, un turno = una persona (quantity debe ser 1). "
                "Para cubrir varios puestos, creá varios turnos."
            )
        return value


class SeenTermsRequest(BaseModel):
    """El horario y el pago que la persona tenía en pantalla al tocar «Voy»,
    «Confirmar» o «Puedo ir ya» (`domain/lo_acordado.py`). Opcional: una app
    anterior al 2026-12-24 no lo manda."""

    start_at: datetime
    end_at: datetime
    pay_amount: Decimal = Field(ge=0, max_digits=12, decimal_places=2)

    def to_domain(self) -> LoQueVio:
        return LoQueVio(
            start_at=self.start_at, end_at=self.end_at, pay_amount=self.pay_amount
        )


class PublishRulesResponse(BaseModel):
    """Las reglas del servidor que la pantalla de publicar necesita conocer."""

    locales_validados_obligatorio: bool


class MyReviewResponse(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    rating: int
    comment: str | None
    comment_hidden: bool
    # `None`: la otra parte todavía no la ve (falta que califique o que
    # cierre el plazo, `window_closes_at`).
    published_at: datetime | None = None
    window_closes_at: datetime | None = None


class ShiftResponse(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: UUID
    company_id: UUID
    position: WorkerSkill
    quantity: int
    start_at: datetime
    end_at: datetime
    pay_amount: Decimal
    currency: str
    tips: bool
    meal: bool = False
    dress_code: str | None
    urgent: bool
    address: str | None
    city: str | None
    latitude: float | None
    longitude: float | None
    # El local del comercio (ADR-0063); `None` en turnos de antes y eventos.
    location_id: UUID | None = None
    title: str | None
    description: str | None
    status: ShiftStatus
    worker_profile_id: UUID | None
    # "Va en camino": última posición del trabajador viajando al turno. `None`
    # salvo mientras efectivamente va en camino — se borra al llegar.
    en_route_latitude: float | None = None
    en_route_longitude: float | None = None
    en_route_at: datetime | None = None
    check_in_latitude: float | None
    check_in_longitude: float | None
    check_in_at: datetime | None
    check_out_latitude: float | None
    check_out_longitude: float | None
    check_out_at: datetime | None
    # Quién marcó la salida si no fue la persona (ADR-0053): `comercio` u
    # `oido`. En esos casos `check_out_at` es cuándo se marcó.
    check_out_by: SalidaMarcadaPor | None = None
    paid_at: datetime | None
    # «¿Ya cobraste?» (2026-11-27): lo que dijo la persona asignada del cobro, y
    # desde cuándo puede avisar que no cobró (`None` si el turno no terminó).
    worker_confirmed_paid_at: datetime | None = None
    worker_reported_unpaid_at: datetime | None = None
    unpaid_report_opens_at: datetime | None = None
    # «Hubo un problema» (ADR-0057). Sólo para las dos partes. El motivo y lo
    # que escribió quien avisó no viajan acá: los lee la administración.
    problem_reported_at: datetime | None = None
    problem_reported_by: QuienAviso | None = None
    problem_resolved_at: datetime | None = None
    problem_resolution: ResultadoDeProblema | None = None
    problem_open: bool | None = None
    can_report_problem: bool | None = None
    no_show_at: datetime | None = None
    last_no_show_worker_profile_id: UUID | None = None
    event_id: UUID | None = None
    event_name: str | None = None
    # Cuántos lugares iguales abiertos hay contando éste (ADR-0064): mismo
    # evento, puesto, horario y pago. `None` si no es de un evento. Lo llenan
    # el listado y el detalle de un turno.
    equal_places_open: int | None = None
    published_at: datetime | None = None
    # A cuántas personas de la zona les avisamos (ADR-0054). Cero: no hay nadie
    # cerca con ese puesto. `None`: no se sabe (publicado antes de contarlo).
    # `urgent_at`, con `urgent` prendido, dice que la marca la puso Oído porque
    # faltaba poco. Las dos, sólo para el comercio dueño y admin.
    notified_count: int | None = None
    # De esas, cuántas estaban «Disponible ahora» (ADR-0059). `None`: no se sabe.
    notified_live_count: int | None = None
    urgent_at: datetime | None = None
    first_assigned_at: datetime | None = None
    created_at: datetime | None = None
    # Turno reofrecido (U080): se reabrió con el horario ya empezado y se
    # ofrece como urgente hasta `offered_until`. Mientras nadie marcó la llegada, lo
    # que se muestra es el valor por hora (`hourly_pay_amount`, calculado en
    # el dominio; `None` en cualquier otro turno), porque el total depende de
    # cuándo llegue quien lo tome. Son datos del turno: los ve cualquiera.
    reoffered_at: datetime | None = None
    hourly_pay_amount: Decimal | None = None
    # Lo que se paga por un turno reofrecido, fijado cuando el reemplazo marca
    # la llegada. Es de las partes (el comercio dueño y la persona asignada):
    # `without_worker_data` lo borra, porque de él se deduce a qué hora llegó.
    prorated_pay_amount: Decimal | None = None
    # Cuándo confirmó quien tiene el turno ahora. De las partes: el panel lo
    # usa para saber desde cuándo se puede marcar «No se presentó» a quien
    # tomó un turno ya empezado.
    confirmed_at: datetime | None = None
    # Desde cuándo se espera a quien tiene el turno (`Shift.expected_from`):
    # el inicio o, si lo tomó con el turno ya empezado (un reemplazo, o
    # alguien a quien eligieron tarde), el momento en que confirmó. Lo manda
    # el servidor para que las pantallas no repitan la regla. De las partes:
    # de él se deduce cuándo confirmó.
    expected_from: datetime | None = None
    # Hasta cuándo puede confirmar quien fue elegido y todavía no contestó
    # (ADR-0053). `None` en cualquier otro estado. De las partes.
    confirm_by: datetime | None = None
    # Puntualidad real (ADR-0008 act. 2026-11-26). De las partes: si la
    # llegada la marcó el comercio y qué dijo (a horario o tarde).
    arrival_marked_by_company_at: datetime | None = None
    arrival_on_time: bool | None = None
    # Llegada avisada sin ubicación (ADR-0061). De las partes: cuándo avisó la
    # persona que llegó, si lo está revisando la administración y cuándo el
    # comercio dijo «Todavía no llegó» (`arrival_declined_at`).
    # Con el turno todavía sin llegada marcada, el aviso espera respuesta;
    # después queda como registro.
    arrival_reported_at: datetime | None = None
    arrival_in_review: bool | None = None
    arrival_declined_at: datetime | None = None
    # Hasta cuándo el comercio no puede marcar «No se presentó» porque acaba
    # de decir «Todavía no llegó» a un aviso: el rato que tiene la persona
    # para marcar la llegada o avisar de nuevo.
    no_show_blocked_until: datetime | None = None
    # ADR-0047. De las partes: lo que respondió el comercio al calificar
    # («¿Llegó a horario?»), si todavía le toca responderlo (no hubo llegada
    # marcada o la persona la marcó tarde) y cuántos minutos tarde la marcó.
    arrival_on_time_at_close: bool | None = None
    asks_arrival_at_close: bool | None = None
    arrival_late_minutes: int | None = None
    # Reconfirmación antes del turno (ADR-0031, P3). De las partes: a la
    # persona, si tiene una pregunta sin contestar; al comercio, cuándo
    # reconfirmó o cuándo se le avisó que no contestó.
    # ¿El comercio lo puede corregir? Mientras nadie esté asignado
    # (`Shift.is_editable`). La pantalla lo usa para ofrecer «Editar».
    is_editable: bool = False
    reconfirmation_pending: bool | None = None
    reconfirmed_at: datetime | None = None
    no_reconfirm_alert_sent_at: datetime | None = None
    # ¿Cancelar ahora es avisar con tiempo, y entonces no le suma una
    # cancelación a la persona? Para que el cartel de «Cancelar mi
    # asignación» diga la verdad. `None` si el turno no está confirmado. Las dos marcas de abajo sólo sirven para
    # calcularlo: no salen en la respuesta.
    cancel_with_notice: bool | None = None
    # Carril urgente: postularse ahora es «Puedo ir ya» (si el comercio
    # acepta, queda confirmado sin otro paso). La pantalla lo dice antes de
    # que la persona toque. Sólo en turnos abiertos y con la regla prendida.
    apply_commits: bool = False
    reconfirm_24h_sent_at: datetime | None = Field(default=None, exclude=True)
    reconfirm_3h_sent_at: datetime | None = Field(default=None, exclude=True)
    company_name: str | None = None
    company_logo_url: str | None = None
    company_cover_url: str | None = None
    # Pago de referencia (ADR-0012): dónde cae el pago por hora de este turno
    # respecto de lo que se paga para el mismo puesto en la misma ciudad.
    # `None` cuando no hay con qué comparar (muestra insuficiente, sin ciudad)
    # — que es lo normal al arrancar. La UI no muestra nada en ese caso: una
    # referencia inventada engañaría al trabajador Y al comercio.
    pay_band: PayBand | None = None
    # Nombre del trabajador asignado. Se completa SÓLO en `/shifts/me` (los
    # turnos del propio comercio): es un dato de una persona, y el feed y
    # `/shifts/mine` los leen otros trabajadores, que no tienen por qué ver
    # quién tomó cada turno. Hoy lo usa "va en camino" para decir "Juan va en
    # camino" en vez del genérico.
    worker_name: str | None = None
    # Postulaciones PENDIENTES del turno. Como `worker_name`: se completa SÓLO
    # en `/shifts/me` (el comercio dueño) y es `None` en el feed, el turno
    # público y `/shifts/mine`; `without_worker_data` también lo borra.
    pending_applicants_count: int | None = None
    # De esas, cuántas se pueden elegir ya (con la verificación obligatoria,
    # sólo las de quien verificó su identidad). Igual que la de arriba: sólo
    # en `/shifts/me`.
    eligible_applicants_count: int | None = None
    # Invitaciones a este turno (ADR-0046), sólo en `/shifts/me`: cuántas
    # esperan respuesta, cuántas dijeron que no y cuántas vencieron.
    invitations_waiting_count: int | None = None
    invitations_declined_count: int | None = None
    invitations_expired_count: int | None = None
    # ¿Lo cubrió alguien que aceptó una invitación? Para medir si invitar
    # sirve (ADR-0046). Sólo en `/shifts/me`.
    covered_by_invitation: bool | None = None
    # La reseña que el comercio ya dejó en este turno, sólo en `/shifts/me`:
    # así el panel no pide una por fila.
    my_review: MyReviewResponse | None = None
    # Hasta cuándo se puede calificar un turno cerrado (14 días desde su
    # fin, `review/domain/plazo.py`). `None` si todavía no se califica.
    review_closes_at: datetime | None = None
    # ADR-0011: claim `negocio_verificado` del dueño del comercio
    # (`CompanyProfile.user_id`) — no hay flujo de envío/revisión de
    # evidencias de negocio todavía, así que hoy siempre da `False`; el
    # campo queda listo para cuando exista (sin datos simulados).
    company_verified: bool = False

    @model_validator(mode="after")
    def _cancelar_con_aviso(self) -> "ShiftResponse":
        if (
            # Sólo para las partes: a quien no lo es, `without_worker_data`
            # le borra la persona asignada. Sin esta condición FastAPI, al
            # validar de nuevo la respuesta, lo volvía a calcular para ellos.
            self.worker_profile_id is not None
            and self.cancel_with_notice is None
            and self.status == ShiftStatus.CONFIRMADO
        ):
            self.cancel_with_notice = avisa_con_tiempo(
                self.start_at,
                self.reconfirm_24h_sent_at,
                self.reconfirm_3h_sent_at,
                datetime.now(timezone.utc),
            )
        self.apply_commits = (
            settings.urgente_directo
            and self.status in (ShiftStatus.PUBLICADO, ShiftStatus.BUSCANDO_PERSONAL)
            and postularse_compromete(self.start_at, datetime.now(timezone.utc))
        )
        if self.status in (ShiftStatus.FINALIZADO, ShiftStatus.PAGADO):
            self.review_closes_at = cierre_del_plazo(self.end_at)
        return self


# Datos de una PERSONA (el trabajador del turno), no del turno: quién lo tomó,
# dónde está viajando, dónde marcó llegada y salida, quién faltó.
WORKER_DATA_FIELDS = (
    "worker_profile_id",
    "worker_name",
    "pending_applicants_count",
    "eligible_applicants_count",
    "invitations_waiting_count",
    "invitations_declined_count",
    "invitations_expired_count",
    "covered_by_invitation",
    "my_review",
    "en_route_latitude",
    "en_route_longitude",
    "en_route_at",
    "check_in_latitude",
    "check_in_longitude",
    "check_in_at",
    "check_out_latitude",
    "check_out_longitude",
    "check_out_at",
    "check_out_by",
    # Cuándo el comercio le pagó a quien lo trabajó: a un postulante que no
    # quedó, o a quien sólo lo guardó, no le corresponde (pasada de
    # privacidad 2026-11-19, PRI-05).
    "paid_at",
    "worker_confirmed_paid_at",
    "worker_reported_unpaid_at",
    "unpaid_report_opens_at",
    "problem_reported_at",
    "problem_reported_by",
    "problem_resolved_at",
    "problem_resolution",
    "problem_open",
    "can_report_problem",
    "no_show_at",
    "last_no_show_worker_profile_id",
    "prorated_pay_amount",
    "confirmed_at",
    "expected_from",
    "confirm_by",
    "arrival_marked_by_company_at",
    "arrival_on_time",
    "arrival_reported_at",
    "arrival_in_review",
    "arrival_declined_at",
    "no_show_blocked_until",
    "arrival_on_time_at_close",
    "asks_arrival_at_close",
    "arrival_late_minutes",
    "reconfirmation_pending",
    "reconfirmed_at",
    "no_reconfirm_alert_sent_at",
    "cancel_with_notice",
)


# Lo que es sólo del comercio: ni siquiera quien tiene el turno lo ve.
EMPLOYER_FIELDS = ("notified_count", "notified_live_count", "urgent_at")


def without_worker_data(response: ShiftResponse) -> ShiftResponse:
    """La vista de un turno para quien no es parte de él: todo lo del turno,
    nada del trabajador ni de lo que sólo le interesa al comercio.

    Vive acá (y no en `routes.py`) porque no es sólo del detalle del turno:
    cualquier endpoint que embeba un `ShiftResponse` para alguien que no es
    parte —turnos guardados, "mis postulaciones"— tiene que pasar por acá."""
    return response.model_copy(
        update={field: None for field in (*WORKER_DATA_FIELDS, *EMPLOYER_FIELDS)}
    )


# La última ausencia del turno: quién faltó y cuándo. Es un dato de QUIEN
# FALTÓ, no de quien tiene el turno ahora. Un turno reofrecido (U080) se
# reasigna con esos campos puestos, y quien lo tomaba después los heredaba
# como "parte" del turno; con el id llegaba al perfil público de quien faltó
# (pasada de privacidad 2026-11-19, PRI-01). Los ve el comercio dueño, admin
# y la propia persona que faltó.
NO_SHOW_FIELDS = ("no_show_at", "last_no_show_worker_profile_id")


def for_worker(
    response: ShiftResponse, worker_profile_id: UUID, *, queda_aviso: bool | None = None
) -> ShiftResponse:
    """La vista de un turno para un TRABAJADOR: si no lo tiene asignado, la
    de quien no es parte (`without_worker_data`); si lo tiene, el turno
    entero salvo la ausencia de otra persona y lo que es sólo del comercio.

    Toda respuesta que embeba un `ShiftResponse` para un trabajador pasa por
    acá: el detalle, `/shifts/mine`, «Mis postulaciones», «Guardados» y las
    respuestas de sus propias acciones (confirmar, llegar, salir…)."""
    if response.worker_profile_id != worker_profile_id:
        return without_worker_data(response)
    # `cancel_with_notice` depende también del tope de la persona (dos avisos
    # sin peso cada 30 días). Las rutas que lo consultaron lo pasan
    # (`/shifts/mine` y el detalle, de donde lee el cartel de cancelar); las
    # demás no afirman nada: `None`, no un «no suma» que podría ser falso.
    if response.cancel_with_notice is True and queda_aviso is not True:
        response = response.model_copy(
            update={"cancel_with_notice": False if queda_aviso is False else None}
        )
    ocultos = EMPLOYER_FIELDS
    if response.last_no_show_worker_profile_id != worker_profile_id:
        ocultos += NO_SHOW_FIELDS
    return response.model_copy(update={field: None for field in ocultos})


# Tope de puestos de un evento entero, sumando todos los roles, y por lo tanto
# de cada rol. Con sólo los topes por rol (50) y de roles (20) entraban 1.000
# turnos en un pedido. Son 25 (Julieta, 2026-12-26): queda debajo de los 40
# que un comercio puede publicar por hora, es un equipo que se puede seguir
# puesto por puesto desde el Panel y, con la gente que hay en la beta, uno
# más grande no se cubre. Quien necesita más publica una segunda tanda. Se
# revisa con los eventos reales de la beta.
MAX_PUESTOS_POR_EVENTO = 25


class EventRoleInput(BaseModel):
    """Un rol dentro de una publicación masiva: "necesito 3 mozos a $50000"."""

    position: WorkerSkill
    count: int = Field(ge=1, le=MAX_PUESTOS_POR_EVENTO)
    pay_amount: Decimal = Field(ge=1, max_digits=12, decimal_places=2)
    # Horario propio del rol, opcional: van los dos o ninguno. Sin ellos el
    # rol usa el del evento. Pasa por las mismas reglas que cualquier turno
    # (inicio no pasado, 1 a 16 horas) al crear cada puesto.
    start_at: datetime | None = None
    end_at: datetime | None = None

    @model_validator(mode="after")
    def _horario_entero(self) -> "EventRoleInput":
        if (self.start_at is None) != (self.end_at is None):
            raise PydanticCustomError(
                "horario_del_rol_incompleto",
                "El horario propio de un puesto necesita inicio y fin.",
            )
        return self


class EventInput(BaseModel):
    """Payload de "Publicar para un evento": un formulario, varios roles —
    cada uno se publica como turno individual (ver `ShiftService.create_event`,
    ADR-0003 sigue vigente: quantity=1 por turno)."""

    name: str = Field(min_length=1, max_length=200)
    start_at: datetime
    end_at: datetime
    roles: list[EventRoleInput] = Field(min_length=1, max_length=20)
    currency: Literal["ARS"] = "ARS"
    tips: bool = False
    meal: bool = False
    dress_code: str | None = Field(default=None, max_length=255)
    urgent: bool = False
    address: str | None = Field(default=None, max_length=255)
    city: str | None = Field(default=None, max_length=120)
    latitude: float | None = Field(default=None, ge=-90, le=90)
    longitude: float | None = Field(default=None, ge=-180, le=180)
    description: str | None = Field(default=None, max_length=1000)

    @model_validator(mode="after")
    def _tope_de_puestos(self) -> "EventInput":
        if sum(role.count for role in self.roles) > MAX_PUESTOS_POR_EVENTO:
            raise PydanticCustomError(
                "evento_demasiado_grande",
                f"Un evento puede tener hasta {MAX_PUESTOS_POR_EVENTO} personas en total. "
                "Si necesitás más, publicalo en dos eventos.",
            )
        return self

    @model_validator(mode="after")
    def _exigir_zona(self) -> "EventInput":
        """Un evento no se publica sin zona: sin ciudad el panel y las tarjetas
        dicen «Ubicación a confirmar», y sin coordenadas no se avisa a nadie
        cerca (el aviso mide la distancia con ellas; la ciudad sola no entra).
        Se piden las dos. Vive acá y no sólo en el formulario para que no
        dependa del cliente (app, asistente, scripts)."""
        tiene_ciudad = bool(self.city and self.city.strip())
        tiene_coordenadas = self.latitude is not None and self.longitude is not None
        if not (tiene_ciudad and tiene_coordenadas):
            # PydanticCustomError y no ValueError: este último antepone
            # «Value error, » al mensaje.
            raise PydanticCustomError(
                "zona_requerida",
                "Elegí la zona del evento (provincia y barrio, o tu local con "
                "ubicación): sin eso no podemos avisar a la gente que está cerca.",
            )
        return self


class EventCancelResponse(BaseModel):
    """Resultado de cancelar un evento entero (U084): los puestos que se
    cancelaron ahora. Los que ya habían terminado o estaban cancelados no
    vienen."""

    event_id: UUID
    cancelled: list[ShiftResponse]


class EventResponse(BaseModel):
    """Resultado de publicar un evento: `requested` vs. la cantidad real de
    `shifts` — si son distintos, el plan del comercio se quedó sin cupo a
    mitad de camino (publicación parcial)."""

    event_id: UUID
    requested: int
    shifts: list[ShiftResponse]
    # A cuántas personas distintas les llegó (cada puesto trae las suyas, y una
    # misma persona puede servir para dos). `None` si no se pudo saber.
    notified_count: int | None = None
    # De esas, cuántas estaban «Disponible ahora» (ADR-0059).
    notified_live_count: int | None = None


class ShiftPublicResponse(BaseModel):
    """Vista pública de un turno (sin autenticación), para compartir por
    WhatsApp/redes. Sólo campos seguros: nada de contacto del comercio,
    postulantes, ni ids internos más allá del propio turno. Los textos que
    escribe el comercio (nombre, vestimenta, dirección, zona) no salen si
    traen un teléfono, un enlace o un usuario de redes
    (`shift/domain/texto_publico.py`)."""

    model_config = ConfigDict(from_attributes=True)

    id: UUID
    position: WorkerSkill
    start_at: datetime
    end_at: datetime
    # La dirección escrita del local (decisión de Julieta, 2026-11-27: la de un
    # local ya es pública y ayuda a postularse y a Google). Sólo la trae un
    # turno publicado EN el local: uno «en otra zona» o un evento no tienen
    # `address` (nunca se completa con la del local). Las coordenadas exactas
    # siguen FUERA de la vista pública.
    address: str | None = None
    city: str | None
    pay_amount: Decimal
    currency: str
    # Turno reofrecido (U080): ya empezó y se ofrece hasta `offered_until`; se
    # muestra el valor por hora. Ver `ShiftResponse`.
    reoffered_at: datetime | None = None
    hourly_pay_amount: Decimal | None = None
    company_name: str | None = None
    # ¿El comercio está verificado por Oído (ADR-0011)? Sin verificar, la
    # página se abre igual por su enlace, pero no se le anuncia a Google como
    # oferta de ese local ni entra al mapa del sitio: el nombre lo escribe la
    # cuenta, y nadie comprobó que el local sea suyo (2026-12-28).
    company_verified: bool = False
    # Las condiciones del turno, que es con lo que alguien decide si le
    # conviene registrarse (Julieta, 2026-09-22). Son del turno, no de una
    # persona. Siguen FUERA: las coordenadas, la descripción libre (la
    # escribe el comercio y puede traer un teléfono) y el logo del comercio.
    tips: bool = False
    meal: bool = False
    dress_code: str | None = None
    urgent: bool = False
    # Cuándo se publicó: lo pide el marcado de oferta de trabajo que lee
    # Google (`JobPosting.datePosted`, `frontend/lib/seo.ts`). Es del turno.
    published_at: datetime | None = None
    # La foto del local SÍ va (Julieta, 2026-09-23): es del lugar, no de una
    # persona, y ver dónde se trabaja es lo que convence a quien llega por un
    # link de registrarse. El logo sigue afuera, como se decidió el 2026-09-22.
    company_cover_url: str | None = None


class ShiftPublicIndexItem(BaseModel):
    """Una entrada del mapa del sitio: sólo el id del turno y cuándo se
    publicó. Nada del comercio ni de ninguna persona."""

    model_config = ConfigDict(from_attributes=True)

    id: UUID
    published_at: datetime


class CheckOutRequest(BaseModel):
    """Marcar la salida (trabajador). La ubicación va sólo si todavía no
    terminó el horario del turno; después se puede marcar sin ella y, si llega
    igual, no se guarda (`Shift.check_out`, ADR-0053)."""

    latitude: float | None = Field(default=None, ge=-90, le=90)
    longitude: float | None = Field(default=None, ge=-180, le=180)
    # El error que el teléfono informa para esa posición, en metros. Sin tope:
    # una compu ubicada por la red puede informar cientos de km, y el margen
    # que suma ya está acotado (`CHECK_ACCURACY_MARGIN_MAX_KM`).
    accuracy: float | None = Field(default=None, ge=0)


class CompanyCheckInRequest(BaseModel):
    """«Ya llegó»: el comercio marca la llegada de quien no la marcó."""

    on_time: bool


class InviteWorkerRequest(BaseModel):
    """Invitar a UNA persona a un turno (ADR-0046): el comercio elige a mano."""

    worker_profile_id: UUID


class InvitationStatus(str, Enum):
    """Cómo está una invitación ahora (`EstadoVisible` del dominio)."""

    VIGENTE = "vigente"
    ACEPTADA = "aceptada"
    RECHAZADA = "rechazada"
    VENCIDA = "vencida"
    CUBIERTO = "cubierto"
    CANCELADO = "cancelado"


class ShiftInvitationResponse(BaseModel):
    """Una invitación vista por el comercio que la mandó."""

    id: UUID
    shift_id: UUID
    worker_profile_id: UUID
    worker_name: str | None = None
    status: InvitationStatus
    created_at: datetime | None = None
    expires_at: datetime
    responded_at: datetime | None = None
    # Sólo al invitar: cuántas esperan respuesta en el turno con ésta (para
    # la medición y para decir «quedan N lugares»).
    shift_waiting_count: int | None = None


class MyInvitationResponse(BaseModel):
    """Una invitación vista por quien la recibió, con el turno (sin datos de
    otras personas)."""

    id: UUID
    status: InvitationStatus
    created_at: datetime | None = None
    expires_at: datetime
    responded_at: datetime | None = None
    shift: "ShiftResponse"


class ArrivalAtCloseRequest(BaseModel):
    """«¿Llegó a horario?» al cerrar un turno sin llegada marcada (ADR-0047)."""

    on_time: bool


class AssignWorkerRequest(BaseModel):
    """Payload para asignar el turno a un candidato."""

    worker_profile_id: UUID


class GeoCheckRequest(BaseModel):
    """Payload de la llegada o del «va en camino», con la ubicación del
    trabajador. La salida tiene el suyo (`CheckOutRequest`)."""

    latitude: float = Field(ge=-90, le=90)
    longitude: float = Field(ge=-180, le=180)
    # El error que el teléfono informa para esa posición, en metros. En la
    # llegada se suma al radio del local, con tope (`Shift._ensure_at_venue`);
    # el dato en sí va sin tope: una compu ubicada por la red informa cientos
    # de km y rechazarle el pedido por eso sería peor que no mirarlo.
    accuracy: float | None = Field(default=None, ge=0)


class ParseShiftTextRequest(BaseModel):
    """Texto libre a interpretar (P2, auditoría de producto 2026-08-10)."""

    text: str = Field(min_length=3, max_length=500)


class ParsedShiftDraftResponse(BaseModel):
    """Campos parciales para PRECARGAR el wizard — el comercio revisa y
    confirma cada paso a mano, esto nunca publica un turno directamente."""

    position: WorkerSkill | None
    start_at: datetime | None
    end_at: datetime | None
    pay_amount: Decimal | None
    urgent: bool
    meal: bool
    tips: bool
    dress_code: str | None
    # Qué falta definir, en palabras ("a qué hora termina"), para que la UI
    # pueda PREGUNTARLO en vez de dejar al comercio adivinar por qué el
    # wizard frenó donde frenó. Lista vacía = el texto alcanzó para todo.
    missing: list[str] = []
    # Qué DEDUJO la interpretación y el texto no decía tal cual ("Entendí
    # 18:00 (dijiste "a las 6")", "Calculé el fin: 01:00 del día siguiente (6
    # horas)"), para el chequeo previo. Frases armadas en código.
    assumptions: list[str] = []
    # El día que el texto nombró, aunque no haya dicho la hora (hora argentina).
    dia_nombrado: date | None = None


class ReportProblemRequest(BaseModel):
    """«Hubo un problema» (ADR-0057): el motivo, de la lista de quien avisa, y
    lo que quiera contar."""

    reason: MotivoDeProblema
    detail: str = Field(default="", max_length=MAX_DETALLE)


class ResolveProblemRequest(BaseModel):
    resolution: ResultadoDeProblema


class ResolveArrivalReviewRequest(BaseModel):
    """La administración dice qué pasó con una llegada avisada que el comercio
    no contestó (ADR-0061): llegó, o no se presentó."""

    arrived: bool


class ArrivalReviewResponse(BaseModel):
    """Una llegada avisada sin ubicación en revisión, para la administración:
    el turno, las dos partes, cuándo avisó, cuántas veces esa persona ya avisó
    así y cuándo se cierra solo si nadie lo resuelve."""

    shift_id: UUID
    title: str | None
    position: WorkerSkill
    start_at: datetime
    end_at: datetime
    status: ShiftStatus
    company_name: str | None
    company_user_id: UUID | None
    worker_name: str | None
    worker_user_id: UUID | None
    worker_arrival_reports: int
    reported_at: datetime
    # Si el comercio contestó «Todavía no llegó» cuando ya no quedaba tiempo
    # para borrar el aviso: cuándo lo dijo. Vacío = no contestó.
    declined_at: datetime | None = None
    review_since: datetime
    closes_alone_at: datetime


class ShiftProblemResponse(BaseModel):
    """Un aviso de problema abierto, para la administración: el turno, las dos
    partes, quién avisó y por qué, y hasta cuándo hay para resolverlo."""

    shift_id: UUID
    title: str | None
    position: WorkerSkill
    start_at: datetime
    end_at: datetime
    status: ShiftStatus
    check_in_at: datetime | None
    check_out_at: datetime | None
    check_out_by: SalidaMarcadaPor | None
    pay_amount: Decimal
    company_name: str | None
    company_user_id: UUID | None
    worker_name: str | None
    worker_user_id: UUID | None
    reported_at: datetime
    reported_by: QuienAviso
    reason: MotivoDeProblema | None
    reason_label: str | None
    ticket_id: UUID | None
    respond_by: datetime
    closes_alone_at: datetime
