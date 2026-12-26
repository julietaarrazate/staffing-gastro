"""«Hubo un problema» (ADR-0057). Reglas puras.

Un turno empezado se cerraba solo, con todos sus efectos, aunque una de las dos
partes supiera que había salido mal: la persona a la que mandaron a la casa a
la hora, el comercio al que se le fueron a mitad del servicio. Lo único que
había era escribir a Soporte, y Soporte no frenaba el cierre ni tenía cómo
cerrarlo de otra forma.

Desde que queda marcada la llegada y hasta que el turno se cierra, cualquiera
de las dos partes puede avisar que hubo un problema. Es una marca en el turno,
no un estado nuevo (ADR-0052: la versión anterior de la app la ignora):

- mientras está abierta el turno queda en pausa: no lo cierra el comercio ni
  el reloj, no se cancela, y no se le suma ni se le resta nada a nadie;
- se le avisa a la otra parte, que cuenta su versión por Soporte, y a la
  administración en el momento;
- lo resuelve una persona de la administración, con uno de los cuatro
  resultados de `ResultadoDeProblema`. Cada uno termina en un final que el
  turno ya tenía;
- si nadie lo resuelve en `PLAZO_PARA_RESOLVER`, se cierra solo como
  `ResultadoDeProblema.PARCIAL`: sin efectos para ninguna de las dos (ADR-0053:
  todo estado que espera a una persona tiene un plazo).

Sin imports de la entidad `Shift`: este módulo lo usa ella.
"""

from datetime import datetime, timedelta
from enum import Enum


class QuienAviso(str, Enum):
    PERSONA = "persona"
    COMERCIO = "comercio"


class MotivoDeProblema(str, Enum):
    """Lista corta: sirve para ordenar lo que llega, no para decidir. Lo que
    pasó lo cuenta el texto. El valor entra en 30 caracteres."""

    ME_MANDARON_ANTES = "me_mandaron_antes"
    NO_ERA_LO_ACORDADO = "no_era_lo_acordado"
    SE_FUE_ANTES = "se_fue_antes"
    NO_HIZO_EL_TRABAJO = "no_hizo_el_trabajo"
    MALTRATO = "maltrato"
    OTRO = "otro"


MOTIVOS_POR_PARTE: dict[QuienAviso, tuple[MotivoDeProblema, ...]] = {
    QuienAviso.PERSONA: (
        MotivoDeProblema.ME_MANDARON_ANTES,
        MotivoDeProblema.NO_ERA_LO_ACORDADO,
        MotivoDeProblema.MALTRATO,
        MotivoDeProblema.OTRO,
    ),
    QuienAviso.COMERCIO: (
        MotivoDeProblema.SE_FUE_ANTES,
        MotivoDeProblema.NO_HIZO_EL_TRABAJO,
        MotivoDeProblema.MALTRATO,
        MotivoDeProblema.OTRO,
    ),
}

# Como lo lee la administración (la consulta y su pantalla).
ETIQUETA_DEL_MOTIVO: dict[MotivoDeProblema, str] = {
    MotivoDeProblema.ME_MANDARON_ANTES: "La mandaron a la casa antes de terminar",
    MotivoDeProblema.NO_ERA_LO_ACORDADO: "No era lo acordado (tarea, horario o pago)",
    MotivoDeProblema.SE_FUE_ANTES: "Se fue antes de terminar",
    MotivoDeProblema.NO_HIZO_EL_TRABAJO: "No hizo el trabajo",
    MotivoDeProblema.MALTRATO: "Hubo maltrato",
    MotivoDeProblema.OTRO: "Otro motivo",
}


class ResultadoDeProblema(str, Enum):
    """Cómo lo cierra la administración. El valor entra en 20 caracteres."""

    # Se trabajó entero: cierre común, con todos sus efectos.
    TRABAJADO = "trabajado"
    # Se trabajó una parte, o no fue culpa de nadie: se cierra como el turno
    # que el comercio cancela con la persona ya ahí, sin sumarle nada a nadie.
    PARCIAL = "parcial"
    # La persona se fue o no trabajó: además, cuenta como una ausencia.
    PERSONA_SE_FUE = "persona_se_fue"
    # El comercio no la dejó trabajar: además, cuenta como cancelación tardía.
    COMERCIO_NO_DEJO = "comercio_no_dejo"


# Lo que se le dice a la otra parte: cuánto tiene para contar su versión.
# Pasado ese plazo la administración resuelve con lo que haya.
PLAZO_PARA_RESPONDER = timedelta(hours=48)

# Si la administración no lo resolvió, se cierra solo sin efectos para nadie.
PLAZO_PARA_RESOLVER = timedelta(days=7)

# El texto libre de quien avisa. Va a la consulta de Soporte, no al turno.
MAX_DETALLE = 600

# Un aviso queda a medias si la marca se guardó y falló lo que sigue (la
# consulta de Soporte y los avisos). Mientras el diálogo está abierto lo
# reintenta la persona; pasado este rato lo termina el reloj.
ESPERA_PARA_COMPLETAR = timedelta(minutes=2)


def responde_hasta(reported_at: datetime) -> datetime:
    return reported_at + PLAZO_PARA_RESPONDER


def se_cierra_solo_el(reported_at: datetime) -> datetime:
    return reported_at + PLAZO_PARA_RESOLVER


YA_HAY_UN_AVISO = (
    "Este turno ya tiene un aviso de problema abierto y Oído lo está mirando. "
    "Si querés contar tu versión, escribinos desde Soporte."
)
MOTIVO_NO_VALIDO = "Elegí uno de los motivos de la lista."
NO_HAY_AVISO_ABIERTO = "Este turno no tiene un aviso de problema abierto."
PROBLEMA_ABIERTO = (
    "Este turno tiene un aviso de problema abierto: queda en pausa hasta que "
    "Oído lo revise. No hace falta que hagas nada más."
)
PROBLEMA_ABIERTO_PARA_LA_ADMIN = (
    "Este turno tiene un aviso de problema abierto: se resuelve desde "
    "«Problemas en turnos»."
)
# Lo que se dice de la salida mientras el turno está en pausa. La salida se
# sigue marcando (es un dato), pero nadie tiene que cerrar nada ni se promete
# un cierre: los avisos de siempre («cerralo para calificar y registrar el
# pago») le pedirían al comercio algo que la pausa no lo deja hacer.
SIGUE_EN_PAUSA_AL_COMERCIO = (
    "El turno sigue en pausa por el aviso de problema: no hace falta que lo cierres."
)
SIGUE_EN_PAUSA_A_LA_PERSONA = (
    "El turno sigue en pausa por el aviso de problema: te avisamos cuando Oído "
    "lo resuelva."
)
TODAVIA_NO_EMPEZO = (
    "Desde acá se puede avisar un problema cuando queda marcada la llegada. "
    "Si pasó algo antes, escribinos desde Soporte."
)
YA_SE_CERRO = "Este turno ya se cerró. Si hubo un problema, escribinos desde Soporte."
