"""Invitar a un turno (ADR-0046).

El comercio elige a mano, persona por persona, a quién invita a un turno
abierto (desde la ficha, desde /search o desde «Recomendados»). La persona
decide: «Voy» la deja confirmada en el turno en un solo paso; «No puedo» la
saca de la lista.

Lo que se GUARDA de una invitación es sólo lo que hizo la persona
(pendiente, aceptada, rechazada) y hasta cuándo vale (`expires_at`). Si el
turno se cubrió, se canceló o venció, se CALCULA al leer con el estado del
turno (`estado_visible`): así no hay que tocar las invitaciones en cada
transición del turno, y si el turno se reabre vuelven a valer solas.

Una invitación no da acceso al CV: eso sigue siendo sólo de quien se postuló.
"""

from dataclasses import dataclass, field
from datetime import datetime, timezone
from enum import Enum
from uuid import UUID, uuid4

from app.core.dt import naive as _naive
from app.modules.shift.domain.entities import Shift
from app.modules.shift.domain.exceptions import ShiftError
from app.modules.shift.domain.plazo_de_respuesta import plazo_para
from app.modules.shift.domain.value_objects import ShiftStatus

# Topes (Julieta, 2026-12-20). Como mucho 10 invitaciones esperando respuesta
# a la vez por turno: las rechazadas y las vencidas liberan su lugar. Una por
# persona y por turno (lo garantiza también un UNIQUE en la base). El tope
# diario por comercio es anti-abuso: cada invitación es un push a alguien.
MAX_INVITACIONES_VIGENTES_POR_TURNO = 10
MAX_INVITACIONES_POR_COMERCIO_POR_DIA = 150
# Y como mucho 5 invitaciones recibidas por persona por día de Argentina,
# sumando todos los comercios: que nadie se llene de pedidos.
MAX_INVITACIONES_RECIBIDAS_POR_DIA = 5


class InvitacionYaRespondidaError(ShiftError):
    """La invitación ya se aceptó o se rechazó."""


class InvitacionVencidaError(ShiftError):
    """Pasó el plazo de la invitación: ya no se puede aceptar."""


class InvitacionDuplicadaError(ShiftError):
    """Esa persona ya está invitada a ese turno (una por persona y turno)."""


class PersonaNoInvitableError(ShiftError):
    """La persona no recibe turnos ahora («Recibo turnos» apagado) o ya
    recibió el tope de invitaciones del día. Al comercio no se le dice cuál
    de las dos: es de ella."""


class TopeDeInvitacionesError(ShiftError):
    """El turno ya tiene `MAX_INVITACIONES_VIGENTES_POR_TURNO` esperando."""


class InvitacionNoEncontradaError(ShiftError):
    """No existe, o no es de quien pregunta (no-disclosure: 404)."""


class TurnoNoInvitableError(ShiftError):
    """El turno ya no está buscando a nadie (cubierto, cancelado o empezado)."""


class TurnoEmpezadoNoInvitableError(TurnoNoInvitableError):
    """El turno todavía busca a alguien, pero ya empezó (los minutos de margen
    después del inicio, o un turno reofrecido): se sigue pudiendo elegir entre
    quienes se postulen, no invitar."""


class EstadoInvitacion(str, Enum):
    """Lo que se guarda: lo que hizo la persona."""

    PENDIENTE = "pendiente"
    ACEPTADA = "aceptada"
    RECHAZADA = "rechazada"


class EstadoVisible(str, Enum):
    """Lo que se muestra: lo guardado más el estado del turno y la hora."""

    VIGENTE = "vigente"
    ACEPTADA = "aceptada"
    RECHAZADA = "rechazada"
    VENCIDA = "vencida"
    CUBIERTO = "cubierto"
    CANCELADO = "cancelado"


def _utc(moment: datetime) -> datetime:
    return moment if moment.tzinfo else moment.replace(tzinfo=timezone.utc)


def vencimiento_para(start_at: datetime, ahora: datetime) -> datetime:
    """Hasta cuándo vale una invitación mandada `ahora` (en UTC): el plazo
    por urgencia (`plazo_de_respuesta.py`), sin pasarse del inicio del turno."""
    hasta = _utc(ahora) + plazo_para(start_at, ahora)
    return min(hasta, _utc(start_at))


def sigue_buscando(shift: Shift, ahora: datetime) -> bool:
    """¿El turno sigue buscando a alguien? Las mismas dos condiciones que
    exige asignar y que mira el Inicio."""
    return shift.admits_assignment and shift.is_open_for_applications(ahora)


def esta_vigente_para_el_turno(shift: Shift, ahora: datetime) -> bool:
    """¿Vale invitar, o aceptar una invitación, a este turno? Tiene que seguir
    buscando a alguien **y no haber empezado**.

    Un turno se sigue ofreciendo unos minutos después de su inicio
    (`TOLERANCIA_INICIO`) y, si se reofreció, con el horario en curso. Invitar
    ahí no sirve: una invitación vale como mucho hasta el inicio
    (`vencimiento_para`), así que nacería vencida, gastaría el cupo del día del
    comercio y, como hay una sola por persona y turno, no dejaría volver a
    invitarla. Y la ronda cerrada a la hora del turno avisaría «nadie aceptó»
    cuando ya no hay a quién invitar."""
    return sigue_buscando(shift, ahora) and _utc(shift.start_at) > _utc(ahora)


@dataclass
class InvitacionATurno:
    shift_id: UUID
    worker_profile_id: UUID
    company_id: UUID
    expires_at: datetime
    id: UUID = field(default_factory=uuid4)
    status: EstadoInvitacion = EstadoInvitacion.PENDIENTE
    created_at: datetime | None = None
    responded_at: datetime | None = None
    # Cuándo se cerró la «ronda» de esta invitación: alguien aceptó, o se le
    # avisó al comercio que nadie contestó. Sirve para mandar ese aviso una
    # sola vez por ronda.
    ronda_cerrada_at: datetime | None = None

    def vencida(self, ahora: datetime) -> bool:
        return self.status == EstadoInvitacion.PENDIENTE and _naive(ahora) >= _naive(
            self.expires_at
        )

    def ocupa_lugar(self, ahora: datetime) -> bool:
        """¿Cuenta para el tope de vigentes? Pendiente y sin vencer."""
        return self.status == EstadoInvitacion.PENDIENTE and not self.vencida(ahora)

    def _responder(self, nuevo: EstadoInvitacion, ahora: datetime) -> None:
        if self.status != EstadoInvitacion.PENDIENTE:
            raise InvitacionYaRespondidaError(str(self.id))
        if self.vencida(ahora):
            raise InvitacionVencidaError(str(self.id))
        self.status = nuevo
        self.responded_at = _utc(ahora)

    def aceptar(self, ahora: datetime) -> None:
        self._responder(EstadoInvitacion.ACEPTADA, ahora)

    def rechazar(self, ahora: datetime) -> None:
        self._responder(EstadoInvitacion.RECHAZADA, ahora)

    def estado_visible(self, shift: Shift, ahora: datetime) -> EstadoVisible:
        if self.status == EstadoInvitacion.ACEPTADA:
            return EstadoVisible.ACEPTADA
        if self.status == EstadoInvitacion.RECHAZADA:
            return EstadoVisible.RECHAZADA
        if shift.status == ShiftStatus.CANCELADO:
            return EstadoVisible.CANCELADO
        if self.vencida(ahora):
            return EstadoVisible.VENCIDA
        if not esta_vigente_para_el_turno(shift, ahora):
            return EstadoVisible.CUBIERTO
        return EstadoVisible.VIGENTE


def ronda_sin_respuesta(invitaciones: list[InvitacionATurno], ahora: datetime) -> bool:
    """¿Hay que avisarle al comercio que nadie contestó? Sí cuando hay
    invitaciones de una ronda abierta y ninguna sigue esperando ni fue
    aceptada: todas vencieron o dijeron que no."""
    abiertas = [i for i in invitaciones if i.ronda_cerrada_at is None]
    if not abiertas:
        return False
    if any(i.status == EstadoInvitacion.ACEPTADA for i in abiertas):
        return False
    return not any(i.ocupa_lugar(ahora) for i in abiertas)
