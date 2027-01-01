"""Excepciones del dominio de turnos."""


class ShiftError(Exception):
    """Excepción base del módulo shift."""


class ShiftNotFoundError(ShiftError):
    """No se encontró el turno solicitado (o no pertenece al comercio)."""


class AssigneeNotFoundError(ShiftError):
    """El perfil de trabajador a asignar no existe."""


class AssigneeUnavailableError(ShiftError):
    """La persona a asignar tiene la cuenta suspendida (ADR-0024): no podría
    entrar a confirmar, y el turno quedaría esperando para siempre."""


class AssigneeNotVerifiedError(ShiftError):
    """La persona a asignar todavía no verificó su identidad, y la
    verificación es obligatoria para tomar un turno
    (`settings.verificacion_obligatoria`)."""


class InvalidShiftTransitionError(ShiftError):
    """La transición de estado solicitada no es válida desde el estado actual."""


class WorkerTooFarFromShiftError(ShiftError):
    """La posición informada al marcar llegada/salida queda fuera del radio
    permitido alrededor del local del turno."""


class ShiftNotEditableError(ShiftError):
    """El turno no puede editarse en su estado actual."""


class ShiftPlaceNotAllowedError(ShiftError):
    """El turno no se puede hacer en ese lugar: no es un local del comercio,
    o el local todavía no está validado (ADR-0063). El mensaje dice qué
    hacer."""


class TurnoCambioError(ShiftError):
    """La persona dijo que sí a un horario o a un pago que ya no son los del
    turno: el comercio lo editó mientras ella lo miraba (`lo_acordado.py`)."""


class InvalidShiftScheduleError(ShiftError):
    """El horario del turno es inválido (p. ej. fin anterior al inicio)."""


class ShiftTextNotAllowedError(ShiftError):
    """Un texto libre del turno (la vestimenta, el nombre del evento, la
    descripción) trae un teléfono, un mail, un usuario de redes o un enlace.
    El mensaje se le muestra a quien publica."""


class ShiftNotAssignedToWorkerError(ShiftError):
    """El turno no está asignado al trabajador que intenta confirmarlo/rechazarlo."""


class OverlappingShiftError(ShiftError):
    """El trabajador ya tiene otro turno comprometido cuyo horario se solapa
    con el que intenta confirmar (regla de doble turno)."""


class ShiftConcurrentModificationError(ShiftError):
    """Otro pedido modificó el turno entre que se leyó y se quiso guardar
    (ADR-0016). Nada se guardó: hay que volver a leerlo y decidir de nuevo."""


class AdminCloseNotAllowedError(ShiftError):
    """«Cerrar turno» de la admin no aplica a este turno (decisión 21,
    ADR-0024): ninguna parte suspendida, el turno no empezó o ya terminó, o
    el paso que falta le toca a la parte con la cuenta activa. El mensaje es
    para la admin."""


class PaymentReportNotAllowedError(ShiftError):
    """La persona no puede decir ahora si cobró (el turno no terminó, ya
    confirmó el cobro, o todavía es pronto para avisar que no cobró). El
    mensaje es para ella."""


class ProblemReportNotAllowedError(ShiftError):
    """«Hubo un problema» no aplica ahora (ADR-0057): el turno no empezó, ya
    se cerró, ya tiene un aviso o no tiene uno abierto para resolver. El
    mensaje es para quien lo intentó."""


class AssigneeBusyError(ShiftError):
    """Carril urgente: la persona se ofreció («Puedo ir ya») pero mientras
    tanto quedó comprometida con otro turno que se superpone."""
