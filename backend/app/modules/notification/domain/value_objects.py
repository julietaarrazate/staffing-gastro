"""Objetos de valor del dominio de notificaciones."""

import re
from enum import Enum
from urllib.parse import urlsplit


class NotificationType(str, Enum):
    """Tipos de evento que generan una notificación in-app."""

    SHIFT_ASSIGNED = "shift_assigned"
    SHIFT_CONFIRMED = "shift_confirmed"
    SHIFT_REJECTED = "shift_rejected"
    SHIFT_CHECKED_OUT = "shift_checked_out"
    SHIFT_PAID = "shift_paid"
    # «¿Ya cobraste?» (2026-11-27): al comercio, cuando la persona confirma que
    # cobró (suave) o avisa que todavía no cobró.
    WORKER_CONFIRMED_PAID = "worker_confirmed_paid"
    WORKER_REPORTED_UNPAID = "worker_reported_unpaid"
    # U018: el comercio cerró el turno; al trabajador se le avisa que ya puede
    # calificar al comercio.
    SHIFT_FINISHED = "shift_finished"
    # Decisión 24: el comercio no cerró el turno a las 72 h de la salida y
    # Oído lo cerró solo; al comercio se le avisa que le queda marcarlo como
    # pagado (al trabajador le llega SHIFT_FINISHED con su texto propio).
    SHIFT_AUTO_FINISHED = "shift_auto_finished"
    # Decisión 24: al comercio, a las 24 h de la salida, que le falta cerrar
    # el turno. Tipo propio (y no `shift_checked_out`) para que su push vaya
    # con urgencia normal: puede caer de madrugada si la salida fue de noche.
    SHIFT_FINISH_REMINDER = "shift_finish_reminder"
    # ADR-0053. Plazo para confirmar: a la persona elegida, a mitad de camino;
    # y cuando el turno dejó de ser suyo sin que llegara a confirmar (venció el
    # plazo o el comercio eligió a otra persona). No le cuesta reputación.
    CONFIRM_REMINDER = "confirm_reminder"
    ASSIGNMENT_ENDED = "assignment_ended"
    # ADR-0053. Salida sin marcar: a los dos, cuando termina el horario; y a la
    # persona, cuando la marcó el comercio u Oído.
    CHECK_OUT_REMINDER = "check_out_reminder"
    WORKER_NOT_CHECKED_OUT = "worker_not_checked_out"
    CHECK_OUT_MARKED = "check_out_marked"
    # ADR-0057. «Hubo un problema»: a la otra parte cuando una avisa (a la
    # persona, `problem_reported`; al comercio, `worker_reported_problem`), y a
    # las dos cuando se resuelve.
    PROBLEM_REPORTED = "problem_reported"
    WORKER_REPORTED_PROBLEM = "worker_reported_problem"
    PROBLEM_RESOLVED = "problem_resolved"
    SHIFT_PROBLEM_RESOLVED = "shift_problem_resolved"
    SHIFT_REOPENED = "shift_reopened"
    CHAT_MESSAGE = "chat_message"
    REVIEW_RECEIVED = "review_received"
    NEW_APPLICANT = "new_applicant"
    # ADR-0007 (Parte C, PRIMER_TURNO_REAL_SPEC): no-show y cancelación
    # tardía del comercio.
    SHIFT_NO_SHOW = "shift_no_show"
    SHIFT_CANCELLED_LATE = "shift_cancelled_late"
    # El comercio canceló un turno sin nadie comprometido todavía (T3e): al
    # asignado que no había confirmado, y a cada persona con la postulación
    # pendiente. No es cancelación tardía: no le cuesta nada al comercio.
    SHIFT_CANCELLED = "shift_cancelled"
    APPLIED_SHIFT_CANCELLED = "applied_shift_cancelled"
    # U123: al confirmar un turno, la app retira las postulaciones pendientes
    # del trabajador a turnos del mismo horario. Un solo aviso, con cuáles.
    APPLICATIONS_WITHDRAWN = "applications_withdrawn"
    # El comercio corrigió el horario de un turno al que la persona se había
    # postulado: que mire si le sigue sirviendo.
    APPLIED_SHIFT_CHANGED = "applied_shift_changed"
    # ADR-0015: el sistema resolvió solo un turno cuyo período de gracia se
    # agotó sin llegar a CONFIRMADO. Distinto de SHIFT_NO_SHOW/CANCELLED_LATE
    # a propósito: ninguno de esos dos es la causa, no hay culpa que avisar.
    SHIFT_NOT_COVERED = "shift_not_covered"
    # ADR-0046: un comercio invita a la persona a un turno; y al comercio,
    # una sola vez por ronda, que ninguna de sus invitaciones se aceptó.
    SHIFT_INVITATION = "shift_invitation"
    SHIFT_INVITATIONS_UNANSWERED = "shift_invitations_unanswered"
    # El aviso que cierra el circuito del marketplace: al publicarse un turno
    # se le avisa a los trabajadores mejor rankeados cerca. Sin esto el turno
    # sólo se cubría si alguien casualmente abría la app y scrolleaba el feed
    # — es decir, la promesa de "cubrir en menos de 10 minutos" dependía del
    # azar (ver PRODUCT.md, misión).
    NEW_SHIFT_NEARBY = "new_shift_nearby"
    # ADR-0008: recordatorio push para que el trabajador marque su llegada
    # cuando ya arrancó el turno y todavía no hizo check-in.
    CHECKIN_REMINDER = "checkin_reminder"
    # Puntualidad real (ADR-0008 act. 2026-11-26): al comercio, a la hora de
    # inicio, si la persona todavía no marcó la llegada. Él tiene la última
    # palabra: «Ya llegó» o «No llegó».
    WORKER_NOT_CHECKED_IN = "worker_not_checked_in"
    # A la persona, cuando el comercio marcó su llegada por ella.
    ARRIVAL_MARKED_BY_COMPANY = "arrival_marked_by_company"
    # Llegada avisada sin ubicación (ADR-0061). Al comercio: la persona avisó
    # que llegó y falta que lo confirme (el aviso, su recordatorio y el pase a
    # revisión). A la persona: qué pasó con su aviso (el local lo confirmó,
    # dijo que todavía no, o lo está revisando Oído).
    ARRIVAL_REPORTED = "arrival_reported"
    ARRIVAL_REPORT_ANSWERED = "arrival_report_answered"
    # «Disponible ahora» (ADR-0062): a la persona, un rato antes de que se
    # apague solo, para que elija seguir.
    AVAILABLE_NOW_EXPIRING = "available_now_expiring"
    # "Va en camino": al trabajador, un rato antes del turno, para que avise
    # cuando sale; y al comercio, una sola vez, cuando el trabajador salió.
    DEPARTURE_REMINDER = "departure_reminder"
    WORKER_EN_ROUTE = "worker_en_route"
    # Reconfirmación antes del turno (ADR-0031, P3): al trabajador, «¿Seguís
    # yendo?» a las 24 y a las 3 horas; al comercio, si a las 2 horas la
    # persona no contestó nunca.
    RECONFIRM_REQUEST = "reconfirm_request"
    WORKER_NOT_RECONFIRMED = "worker_not_reconfirmed"
    # Lo mismo, de un turno urgente: lo marcó así el comercio o empieza en
    # menos de 6 horas (ADR-0054).
    URGENT_SHIFT_NEARBY = "urgent_shift_nearby"
    # C.1 (auditoría de producto 2026-08-10): un admin respondió un ticket de
    # soporte del usuario.
    SUPPORT_REPLY = "support_reply"
    # Un admin aprobó o rechazó una verificación (DNI + selfie del trabajador
    # o constancia de AFIP del comercio). Antes la decisión no le llegaba a
    # nadie: la persona se enteraba sólo si volvía a mirar su perfil.
    VERIFICATION_DECIDED = "verification_decided"
    # ADR-0065: «subí tu constancia» al comercio y «verificá tu identidad» a
    # quien trabaja. Cada aviso trae su `link`.
    VERIFICATION_REMINDER = "verification_reminder"
    # Cobro mensual del comercio (ADR-0022): pago acreditado, aviso de
    # vencimiento (3 días antes y el día que vence), plan vencido y
    # arrepentimiento con reembolso.
    SUBSCRIPTION_PAID = "subscription_paid"
    SUBSCRIPTION_EXPIRING = "subscription_expiring"
    SUBSCRIPTION_EXPIRED = "subscription_expired"
    SUBSCRIPTION_REFUNDED = "subscription_refunded"
    # Novedad de la app para todo un rol (2026-12-11: puestos nuevos). Sale
    # una sola vez por persona, con el deploy (`scripts/novedades.py`); el
    # `link` de cada aviso lleva a donde se usa lo nuevo.
    NEW_POSITIONS = "new_positions"
    # A quien administra (ADR-0054): alguien no cobró, escribió a soporte, su
    # identidad frena un turno, o se publicó donde no hay gente. Cada aviso
    # trae el `link` a la pantalla que lo resuelve (`domain/admin_alerts.py`).
    ADMIN_ALERT = "admin_alert"
    # Un aviso guardado por una versión más nueva que ésta: pasa después de
    # volver atrás (Rollback de Render). Se muestra igual, con su texto y su
    # `link`; nadie crea avisos de este tipo.
    OTHER = "other"


# Pantalla que abre cada push al tocarlo. Sin esto todas las notificaciones
# caían en "/" (la landing) y el usuario tenía que buscar a mano de qué le
# hablaban — el aviso perdía la mitad de su utilidad. La pantalla se elige por
# el destinatario real de cada tipo (ver los `_notify_worker`/`_notify_company`
# de ShiftService): lo del trabajador va a sus turnos, lo del comercio a su
# panel.
_DEEP_LINKS: dict[NotificationType, str] = {
    # Trabajador
    NotificationType.SHIFT_ASSIGNED: "/my-shifts",
    NotificationType.SHIFT_PAID: "/my-shifts",
    NotificationType.SHIFT_FINISHED: "/my-shifts",
    NotificationType.SHIFT_NO_SHOW: "/profile",
    NotificationType.SHIFT_CANCELLED_LATE: "/my-shifts",
    # El turno cancelado sigue en «Asignados», con su sello de cancelado.
    NotificationType.SHIFT_CANCELLED: "/my-shifts",
    NotificationType.CHECKIN_REMINDER: "/my-shifts",
    NotificationType.ARRIVAL_MARKED_BY_COMPANY: "/my-shifts",
    NotificationType.ARRIVAL_REPORT_ANSWERED: "/my-shifts",
    # La tarjeta de «Disponible ahora» está en el Perfil: ahí elige seguir.
    NotificationType.AVAILABLE_NOW_EXPIRING: "/profile",
    NotificationType.CONFIRM_REMINDER: "/my-shifts",
    NotificationType.CHECK_OUT_REMINDER: "/my-shifts",
    NotificationType.CHECK_OUT_MARKED: "/my-shifts",
    NotificationType.PROBLEM_REPORTED: "/my-shifts",
    NotificationType.PROBLEM_RESOLVED: "/my-shifts",
    # Ya no es suyo: cada aviso trae su link (el turno, si se puede volver a
    # postular); el respaldo es el Inicio, con otros turnos.
    NotificationType.ASSIGNMENT_ENDED: "/feed",
    NotificationType.DEPARTURE_REMINDER: "/my-shifts",
    NotificationType.RECONFIRM_REQUEST: "/my-shifts",
    # Turno todavía no suyo. Los avisos nuevos traen su `link` a /turno/<id>;
    # este destino es el de respaldo (avisos viejos sin link): el Inicio.
    NotificationType.NEW_SHIFT_NEARBY: "/feed",
    NotificationType.URGENT_SHIFT_NEARBY: "/feed",
    # La postulación a un turno cancelado ya no figura en ninguna lista suya:
    # lo útil es el Inicio, con los otros turnos a los que puede postularse.
    NotificationType.APPLIED_SHIFT_CANCELLED: "/feed",
    # Se retiraron postulaciones por confirmar otro turno: «Mis turnos», donde
    # está el turno confirmado y lo que sigue postulado.
    NotificationType.APPLICATIONS_WITHDRAWN: "/my-shifts",
    NotificationType.APPLIED_SHIFT_CHANGED: "/my-shifts",
    # Cada aviso trae su link a la invitación; éste es el respaldo.
    NotificationType.SHIFT_INVITATION: "/my-shifts?tab=invitaciones",
    # Comercio
    NotificationType.NEW_APPLICANT: "/shifts",
    NotificationType.SHIFT_CONFIRMED: "/shifts",
    NotificationType.SHIFT_REJECTED: "/shifts",
    NotificationType.SHIFT_CHECKED_OUT: "/shifts",
    NotificationType.SHIFT_AUTO_FINISHED: "/shifts",
    NotificationType.SHIFT_FINISH_REMINDER: "/shifts",
    NotificationType.SHIFT_REOPENED: "/shifts",
    NotificationType.WORKER_EN_ROUTE: "/shifts",
    NotificationType.WORKER_NOT_CHECKED_IN: "/shifts",
    NotificationType.ARRIVAL_REPORTED: "/shifts",
    NotificationType.WORKER_NOT_CHECKED_OUT: "/shifts",
    NotificationType.WORKER_NOT_RECONFIRMED: "/shifts",
    NotificationType.WORKER_CONFIRMED_PAID: "/shifts",
    NotificationType.WORKER_REPORTED_UNPAID: "/shifts",
    NotificationType.WORKER_REPORTED_PROBLEM: "/shifts",
    NotificationType.SHIFT_PROBLEM_RESOLVED: "/shifts",
    # Sólo al comercio (ADR-0015): si había un trabajador asignado sin
    # confirmar, no se lo penaliza ni se le avisa nada — no es una noticia
    # accionable para él, el momento ya pasó.
    NotificationType.SHIFT_NOT_COVERED: "/shifts",
    NotificationType.SHIFT_INVITATIONS_UNANSWERED: "/shifts",
    # Ambos roles
    NotificationType.CHAT_MESSAGE: "/chats",
    NotificationType.REVIEW_RECEIVED: "/profile",
    NotificationType.SUPPORT_REPLY: "/support",
    NotificationType.VERIFICATION_DECIDED: "/profile",
    NotificationType.VERIFICATION_REMINDER: "/profile",
    # Comercio: todo lo del cobro mensual abre "Mi plan".
    NotificationType.SUBSCRIPTION_PAID: "/subscription",
    NotificationType.SUBSCRIPTION_EXPIRING: "/subscription",
    NotificationType.SUBSCRIPTION_EXPIRED: "/subscription",
    NotificationType.SUBSCRIPTION_REFUNDED: "/subscription",
    # Respaldo: cada aviso trae su `link` (perfil o publicar turno, según el
    # rol). Sin link, el perfil.
    NotificationType.NEW_POSITIONS: "/profile",
    NotificationType.ADMIN_ALERT: "/admin",
    NotificationType.OTHER: "/profile",
}


def deep_link_for(type_: NotificationType) -> str:
    """Ruta del frontend que debe abrir el push de este tipo de notificación."""
    return _DEEP_LINKS.get(type_, "/")


# Servicios push de los navegadores (Chrome/Samsung/Opera, Firefox, Safari,
# Edge). El backend le hace POST al `endpoint` que manda el navegador: sin
# esta lista, cualquier usuario podía registrar una URL propia o interna y el
# servidor le pegaba en cada aviso (revisión de seguridad 2026-10-20).
_PUSH_SERVICE_HOSTS = (
    "fcm.googleapis.com",
    "updates.push.services.mozilla.com",
    "push.apple.com",
    "notify.windows.com",
)


# Cuántos dispositivos puede tener registrados una cuenta. Una persona usa
# uno o dos navegadores; el tope evita que una sola cuenta multiplique los
# envíos de cada aviso. Al registrar uno más se da de baja el más viejo.
MAX_PUSH_DEVICES_PER_ACCOUNT = 10

# La forma exacta de la dirección que entrega un navegador: `https`, un host
# en minúsculas, sin puerto (los navegadores no lo mandan), y un camino con los caracteres que
# usan los servicios reales (letras, números y `-._~%:/?=&+`). Todo lo demás
# se rechaza —credenciales, barra invertida, espacios, caracteres de control,
# fragmento—: así no queda ninguna parte de la dirección que dos lectores
# puedan entender de manera distinta.
_PUSH_ENDPOINT_FORM = re.compile(
    r"https://(?P<host>[a-z0-9](?:[a-z0-9.-]*[a-z0-9])?)/[A-Za-z0-9\-._~%:/?=&+]*"
)


def is_push_service_host(host: str | None) -> bool:
    """¿`host` es un servicio push conocido, o un subdominio suyo? Lo usan la
    validación de la dirección y, antes de cada envío, el adaptador con el
    host que va a usar la librería que envía."""
    if not host or ".." in host:
        return False
    host = host.lower()
    return any(host == h or host.endswith("." + h) for h in _PUSH_SERVICE_HOSTS)


def is_known_push_endpoint(endpoint: str) -> bool:
    """La dirección tiene la forma que entrega un navegador y su host es de un
    servicio push conocido (o subdominio suyo)."""
    match = _PUSH_ENDPOINT_FORM.fullmatch(endpoint)
    if match is None or not is_push_service_host(match["host"]):
        return False
    # Segunda lectura, con la librería estándar: tiene que dar el mismo host.
    try:
        parts = urlsplit(endpoint)
        return parts.hostname == match["host"] and parts.port is None
    except ValueError:
        return False
