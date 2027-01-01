"""Regla de puntualidad del check-in (R2.4, docs/reference/REPUTATION.md)."""

from datetime import datetime, timedelta

from app.core.dt import naive as _naive

# Puntual es estar a la hora de inicio (puntualidad real, ADR-0008 act.
# 2026-11-26). Este margen es sólo para el trámite de marcar (sacar el
# celular, que haya señal), no para llegar tarde: la llegada se puede marcar
# desde 30 minutos antes (`EARLY_CHECKIN_WINDOW`). Hasta el 2026-11-26 eran 15.
PUNCTUALITY_TOLERANCE = timedelta(minutes=5)

# Para que nadie se olvide de marcar: tres recordatorios, 10 minutos antes de
# la hora en que se espera a la persona, a esa hora y 5 minutos después. Con
# el segundo se le avisa también al comercio, que tiene la última palabra.
RECORDATORIOS_DE_LLEGADA = (
    timedelta(minutes=-10),
    timedelta(0),
    timedelta(minutes=5),
)
# El paso en el que también se le avisa al comercio (a la hora de inicio).
PASO_AVISO_AL_COMERCIO = 2
# Quien toma un turno reofrecido ya empezado (el reemplazo, U080) acaba de
# confirmar y está yendo: no tiene sentido avisarle «es la hora» en ese mismo
# momento ni alarmar al comercio. Le toca un solo recordatorio, a los 20
# minutos de confirmar (el de antes de la puntualidad real); con él sí se le
# avisa al comercio, que puede decir «Ya llegó» o «No se presentó».
RECORDATORIO_AL_REEMPLAZO = timedelta(minutes=20)

# Cuánto después de la hora en que se la espera se marca la ausencia sola
# (ADR-0008). Los recordatorios de llegada (10 minutos antes, a la hora y 5
# después) van antes; 2 horas es tiempo de sobra para que, si llegó, alguno
# haya surtido efecto o el comercio haya dicho «Ya llegó».
NO_SHOW_GRACE_PERIOD = timedelta(hours=2)

# Llegada avisada sin ubicación (ADR-0061): la persona avisó que llegó porque
# su teléfono no pudo ubicarse, y falta que el comercio diga si es así.
# - Si no contestó, se le recuerda una vez, a este rato del aviso.
# - Si a la hora de la ausencia automática sigue sin contestar, el turno pasa
#   a revisión de la administración en vez de quedar como ausencia; nunca
#   antes de este otro rato desde el aviso, para que el comercio haya tenido
#   tiempo de verlo.
# - Si el comercio dice «Todavía no llegó» con menos de ese mismo rato por
#   delante antes de la ausencia automática (o ya en revisión), el aviso no se
#   borra: a la persona no le quedaría tiempo de marcar la llegada o avisar
#   de nuevo, así que decide la administración con las dos versiones.
# - Si nadie lo resuelve, se cierra solo sin efectos para ninguna de las dos
#   partes (ADR-0053: nada queda esperando para siempre).
RECORDATORIO_DE_LLEGADA_AVISADA = timedelta(minutes=10)
ESPERA_MINIMA_ANTES_DE_REVISAR = timedelta(minutes=30)
PLAZO_PARA_REVISAR_LA_LLEGADA = timedelta(days=7)


def arrived_on_time(check_in_at: datetime | None, start_at: datetime) -> bool:
    """Puntual = marcó hasta 5 min después del inicio; antes, siempre.

    Sin check-in no hay llegada: no es puntual. Normaliza a "naive" (en
    SQLite los datetimes vuelven sin tzinfo; se asume UTC en ambos).
    """
    if check_in_at is None:
        return False
    return _naive(check_in_at) - _naive(start_at) <= PUNCTUALITY_TOLERANCE


def punctuality_of(
    check_in_at: datetime | None,
    start_at: datetime,
    taken_after_start: bool,
    arrival_on_time: bool | None = None,
    arrival_on_time_at_close: bool | None = None,
    arrival_from_report: bool = False,
) -> bool | None:
    """Qué le suma este turno a la puntualidad de quien lo trabajó: `True`
    (puntual), `False` (tarde) o `None` (no la mueve).

    Quien tomó el turno ya empezado (`Shift.taken_after_start`: el reemplazo
    de un reofrecido, U080, o alguien a quien el comercio eligió tarde) no
    tiene una hora pactada contra la cual medirlo: el turno cuenta como
    completado y **su puntualidad no se mueve, ni a favor ni en contra**. Si
    no llega, la ausencia sí cuenta. En un turno común en el que la eligieron
    antes de empezar se mide contra `start_at` aunque haya confirmado tarde.

    Sin llegada marcada (ni por la persona ni por el comercio) tampoco la
    mueve. La respuesta del comercio a «¿Llegó a horario?» al calificar
    (`arrival_on_time_at_close`, ADR-0047) manda sobre todo lo demás: se pide
    cuando no hubo llegada marcada o cuando la marcada quedó tarde.

    Una llegada avisada sin ubicación que confirmó el comercio o la
    administración (`arrival_from_report`, ADR-0061) tampoco la mueve: la
    hora es la que declaró la persona, no una que el teléfono haya medido, y
    al comercio no se le pregunta si fue a horario.

    Es el único lugar que lo decide. Si más adelante se quiere medir «llegó
    hasta X minutos después de confirmar», se cambia acá.
    """
    if taken_after_start or arrival_from_report:
        return None
    # La palabra del comercio al cerrar reemplaza al dato de la llegada.
    if arrival_on_time_at_close is not None:
        return arrival_on_time_at_close
    # La llegada la marcó el comercio («Ya llegó»): vale lo que dijo, a
    # horario o tarde. La hora en que lo tocó no es la hora en que llegó.
    if arrival_on_time is not None:
        return arrival_on_time
    if check_in_at is not None:
        return arrived_on_time(check_in_at, start_at)
    # Sin llegada marcada el turno no cuenta, ni a favor ni en contra
    # (ADR-0047). Antes contaba como tarde: un olvido de marcar daba 0 %.
    return None


def minutes_late(check_in_at: datetime | None, start_at: datetime) -> int | None:
    """Cuántos minutos después del inicio marcó la llegada, si quedó tarde
    (pasada la tolerancia). `None` si no marcó o si quedó a horario."""
    if check_in_at is None or arrived_on_time(check_in_at, start_at):
        return None
    return int((_naive(check_in_at) - _naive(start_at)).total_seconds() // 60)


def recordatorio_pendiente(
    expected_from: datetime,
    enviados: int,
    ahora: datetime,
    *,
    taken_after_start: bool = False,
) -> tuple[int | None, datetime | None]:
    """Qué recordatorio de llegada toca mandar ahora y cuándo volver a mirar.

    `enviados` es el último paso ya mandado (0 = ninguno). Devuelve
    `(paso, proxima)`: `paso` es el recordatorio a mandar (1, 2 o 3) o `None`;
    `proxima`, el momento del próximo. Si varios quedaron atrás se manda sólo
    el último: nadie recibe tres avisos juntos."""
    esperada = _naive(expected_from)
    ahora = _naive(ahora)
    if taken_after_start:
        # Un solo recordatorio, que vale por los tres.
        deltas = (RECORDATORIO_AL_REEMPLAZO,) * len(RECORDATORIOS_DE_LLEGADA)
    else:
        deltas = RECORDATORIOS_DE_LLEGADA
    momentos = [esperada + delta for delta in deltas]
    vencidos = sum(1 for m in momentos if m <= ahora)
    proxima = next((m for m in momentos if m > ahora), None)
    # Sin tope de tiempo propio: quien confirmó tarde o agarró al scheduler
    # caído recibe igual el último, hasta que la ausencia automática lo resuelva.
    if vencidos > enviados:
        return vencidos, proxima
    return None, proxima
