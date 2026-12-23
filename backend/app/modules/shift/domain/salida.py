"""La salida que nadie marcó (ADR-0053). Reglas puras.

Un turno con la llegada marcada sigue abierto hasta que alguien marca la
salida. Hasta el 2026-12-23 sólo podía la persona, y parada en el local: si se
olvidaba y se iba, el turno quedaba abierto para siempre, sin cerrarse, sin
pagarse y sin que nadie pudiera calificar.

Desde que termina el horario:

- la persona marca la salida desde donde esté, y el comercio también puede
  («Ya se fue»);
- a los 15 minutos, si nadie la marcó, sale un aviso a cada uno;
- a las 12 horas la marca Oído, y el cierre sigue como siempre (a las 24 y a
  las 72 horas de la salida).

Sin imports de la entidad `Shift`: este módulo lo usa ella.
"""

from datetime import datetime, timedelta
from enum import Enum

from app.core.dt import naive

# Quince minutos y no en punto: entre que termina el servicio y la persona se
# va suelen pasar unos minutos, y quien se acuerda solo no recibe ningún aviso.
AVISO_DE_SALIDA = timedelta(minutes=15)

# Doce horas alcanzan para que alguien se acuerde al otro día y no estiran de
# más el cobro: el plazo de cierre recién empieza cuando hay una salida.
SALIDA_SOLA = timedelta(hours=12)


class SalidaMarcadaPor(str, Enum):
    """Quién marcó la salida cuando no fue la persona. Si la marcó la admin en
    nombre de una cuenta suspendida, el registro es `closed_by_admin_*`."""

    COMERCIO = "comercio"
    OIDO = "oido"


class PasoDeSalida(str, Enum):
    AVISO = "aviso"
    MARCARLA = "marcarla"


def paso_de_salida(
    end_at: datetime, aviso_enviado_at: datetime | None, ahora: datetime
) -> tuple[PasoDeSalida | None, datetime | None]:
    """Qué le toca ahora a un turno sin la salida marcada y cuándo hay que
    volver a mirarlo. Si la pasada llega tarde y ya se cumplieron las 12 horas,
    va directo a marcarla: avisar y marcar en el mismo minuto no le sirve a
    nadie."""
    ahora = naive(ahora)
    aviso = naive(end_at) + AVISO_DE_SALIDA
    sola = naive(end_at) + SALIDA_SOLA
    if ahora >= sola:
        return PasoDeSalida.MARCARLA, None
    if aviso_enviado_at is not None:
        return None, sola
    if ahora >= aviso:
        return PasoDeSalida.AVISO, sola
    return None, aviso
