"""Política de entrega del push: tipo de aviso -> vigencia (TTL) y urgencia.

Un único lugar para decidir cuánto vale un aviso. La vigencia es el tiempo que
el servicio push (FCM, Mozilla, Apple) guarda el aviso si el celular no está
conectado en el momento del envío; la urgencia (RFC 8030, cabecera `Urgency`)
le dice si despertar al dispositivo aunque esté en ahorro de batería. Sin
vigencia (TTL 0) el aviso se descarta al instante y la persona nunca se entera.

Dominio puro: no conoce la librería de push; el adaptador traduce esto a
`ttl` y cabecera `Urgency`.

Criterio (decisión de producto):
- Turno nuevo o urgente cerca: 30 min, urgencia alta. Pasada media hora lo más
  probable es que ya esté cubierto: no tiene que llegar un aviso viejo.
- Lo que pide actuar sobre un turno o avisa de un cambio en un turno propio:
  12 h, urgencia alta.
- Avisos que solo valen en el momento (recordatorios de llegada y de salida,
  «va en camino»): 30 min, urgencia alta. Dicen una hora sin fecha o una
  distancia al salir: llegar horas tarde afirmaría algo que ya no es cierto
  (y la ubicación no debe quedar guardada de más en el servicio push).
- Todo lo demás (pagos, reseñas, verificación, soporte, plan): 24 h, normal.

Un `NotificationType` nuevo tiene que quedar en `_RULES` o en
`DEFAULT_POLICY_TYPES`: un test recorre el enum y falla si falta.
"""

from dataclasses import dataclass
from enum import Enum

from app.modules.notification.domain.value_objects import NotificationType


class PushUrgency(str, Enum):
    """Valores de la cabecera `Urgency` (RFC 8030 §5.3)."""

    VERY_LOW = "very-low"
    LOW = "low"
    NORMAL = "normal"
    HIGH = "high"


@dataclass(frozen=True)
class PushPolicy:
    ttl_seconds: int
    urgency: PushUrgency


_MINUTE = 60
_HOUR = 3600

DEFAULT_PUSH_POLICY = PushPolicy(ttl_seconds=24 * _HOUR, urgency=PushUrgency.NORMAL)

_TURNO_CERCA = PushPolicy(ttl_seconds=30 * _MINUTE, urgency=PushUrgency.HIGH)
_ACCION_SOBRE_TURNO = PushPolicy(ttl_seconds=12 * _HOUR, urgency=PushUrgency.HIGH)

# Invitación a un turno (ADR-0046) o recordatorio de confirmar (ADR-0053):
# vencen entre 15 minutos y 4 horas según lo urgente que sea el turno. Una hora
# de vida del push es el término medio: si llega tarde, la pantalla ya dice que
# venció.
_INVITACION = PushPolicy(ttl_seconds=1 * _HOUR, urgency=PushUrgency.HIGH)

_AVISO_DEL_MOMENTO = PushPolicy(ttl_seconds=30 * _MINUTE, urgency=PushUrgency.HIGH)

# «¿Seguís disponible?» (ADR-0062) sale 15 minutos antes de que se apague
# «Disponible ahora»: el push vive menos que eso. Con 30 minutos, un teléfono
# que recuperaba la señal lo recibía con «se apaga a las 21:00» a las 21:10.
_PREGUNTA_DISPONIBLE = PushPolicy(ttl_seconds=10 * _MINUTE, urgency=PushUrgency.HIGH)

_N = NotificationType

_RULES: dict[NotificationType, PushPolicy] = {
    # Turno que todavía no es de nadie: vence rápido.
    _N.NEW_SHIFT_NEARBY: _TURNO_CERCA,
    _N.URGENT_SHIFT_NEARBY: _TURNO_CERCA,
    # Piden actuar sobre un turno o avisan un cambio en un turno propio.
    _N.NEW_APPLICANT: _ACCION_SOBRE_TURNO,
    _N.SHIFT_ASSIGNED: _ACCION_SOBRE_TURNO,
    _N.SHIFT_CONFIRMED: _ACCION_SOBRE_TURNO,
    _N.SHIFT_REJECTED: _ACCION_SOBRE_TURNO,
    _N.SHIFT_CANCELLED_LATE: _ACCION_SOBRE_TURNO,
    _N.SHIFT_CANCELLED: _ACCION_SOBRE_TURNO,
    _N.APPLIED_SHIFT_CANCELLED: _ACCION_SOBRE_TURNO,
    _N.APPLIED_SHIFT_CHANGED: _ACCION_SOBRE_TURNO,
    _N.SHIFT_NO_SHOW: _ACCION_SOBRE_TURNO,
    # «No cobré»: pide mirar el turno y hablar con la persona.
    _N.WORKER_REPORTED_UNPAID: _ACCION_SOBRE_TURNO,
    # «Hubo un problema»: el turno quedó en pausa y la otra parte tiene un
    # plazo para contar su versión; la resolución le dice a cada una qué sigue.
    _N.PROBLEM_REPORTED: _ACCION_SOBRE_TURNO,
    _N.WORKER_REPORTED_PROBLEM: _ACCION_SOBRE_TURNO,
    _N.PROBLEM_RESOLVED: _ACCION_SOBRE_TURNO,
    _N.SHIFT_PROBLEM_RESOLVED: _ACCION_SOBRE_TURNO,
    _N.SHIFT_CHECKED_OUT: _ACCION_SOBRE_TURNO,
    _N.SHIFT_REOPENED: _ACCION_SOBRE_TURNO,
    _N.SHIFT_NOT_COVERED: _ACCION_SOBRE_TURNO,
    _N.SHIFT_INVITATION: _INVITACION,
    _N.CONFIRM_REMINDER: _INVITACION,
    # Ya no tiene el turno: si estaba por salir, que no salga.
    _N.ASSIGNMENT_ENDED: _ACCION_SOBRE_TURNO,
    # Falta marcar la salida: los dos la pueden marcar, y sirve aunque llegue
    # más tarde (la marca Oído recién a las 12 horas).
    _N.CHECK_OUT_REMINDER: _ACCION_SOBRE_TURNO,
    _N.WORKER_NOT_CHECKED_OUT: _ACCION_SOBRE_TURNO,
    # «Nadie aceptó tu invitación»: pide invitar a otras personas.
    _N.SHIFT_INVITATIONS_UNANSWERED: _ACCION_SOBRE_TURNO,
    _N.CHAT_MESSAGE: _ACCION_SOBRE_TURNO,
    # A la administración: hay alguien esperando del otro lado.
    _N.ADMIN_ALERT: _ACCION_SOBRE_TURNO,
    # Reconfirmación (ADR-0031): piden contestar o actuar sobre un turno propio.
    _N.RECONFIRM_REQUEST: _ACCION_SOBRE_TURNO,
    _N.WORKER_NOT_RECONFIRMED: _ACCION_SOBRE_TURNO,
    # Solo valen en el momento: pasada media hora el texto ya no es cierto.
    _N.WORKER_EN_ROUTE: _AVISO_DEL_MOMENTO,
    _N.CHECKIN_REMINDER: _AVISO_DEL_MOMENTO,
    _N.WORKER_NOT_CHECKED_IN: _AVISO_DEL_MOMENTO,
    _N.ARRIVAL_MARKED_BY_COMPANY: _ACCION_SOBRE_TURNO,
    # Llegada avisada sin ubicación (ADR-0061): piden contestar o cuentan qué
    # pasó con el aviso. Sirven aunque lleguen más tarde.
    _N.ARRIVAL_REPORTED: _ACCION_SOBRE_TURNO,
    _N.ARRIVAL_REPORT_ANSWERED: _ACCION_SOBRE_TURNO,
    _N.DEPARTURE_REMINDER: _AVISO_DEL_MOMENTO,
    # «¿Seguís disponible?» (ADR-0062): más tarde ya se apagó.
    _N.AVAILABLE_NOW_EXPIRING: _PREGUNTA_DISPONIBLE,
}

# Caen en `DEFAULT_PUSH_POLICY` a propósito (pagos, reseñas, verificación,
# soporte, plan). Anotar acá un tipo nuevo es la decisión explícita.
DEFAULT_POLICY_TYPES: frozenset[NotificationType] = frozenset(
    {
        _N.SHIFT_PAID,
        # «Sí, cobré»: informativo, no pide hacer nada.
        _N.WORKER_CONFIRMED_PAID,
        _N.SHIFT_FINISHED,
        # Oído cerró el turno solo: queda marcarlo pagado, sin apuro de hora.
        _N.SHIFT_AUTO_FINISHED,
        # Recordatorio de cerrar el turno: sale a la hora de la salida más un
        # día, que puede ser de madrugada; no tiene que despertar a nadie.
        _N.SHIFT_FINISH_REMINDER,
        # La salida la marcó otro: informativo, y puede caer de madrugada.
        _N.CHECK_OUT_MARKED,
        # Informativo: no pide hacer nada ahora.
        _N.APPLICATIONS_WITHDRAWN,
        _N.REVIEW_RECEIVED,
        _N.VERIFICATION_DECIDED,
        _N.VERIFICATION_REMINDER,
        _N.SUPPORT_REPLY,
        _N.SUBSCRIPTION_PAID,
        _N.SUBSCRIPTION_EXPIRING,
        _N.SUBSCRIPTION_EXPIRED,
        _N.SUBSCRIPTION_REFUNDED,
        # Novedad de la app: informativa, no tiene apuro ni despierta a nadie.
        _N.NEW_POSITIONS,
        # Sólo se lee (lo guardó una versión más nueva): no manda push.
        _N.OTHER,
    }
)


def push_policy_for(type_: NotificationType) -> PushPolicy:
    """Vigencia y urgencia del push de este tipo. Sin regla, el default."""
    return _RULES.get(type_, DEFAULT_PUSH_POLICY)


def types_with_explicit_rule() -> set[NotificationType]:
    return set(_RULES)
