"""Cuándo se le avisa de un turno a la gente que está cerca (ADR-0054).
Reglas puras.

Hasta el 2026-12-24 avisar de nuevo y ser urgente eran una sola cosa: a los 8
minutos de publicado, todo turno sin cubrir quedaba «urgente» para siempre,
también uno para dentro de veinte días. Si todo es urgente, nada lo es. Ahora
son dos preguntas. Si es urgente lo contesta `urgente.py`; acá, si le toca otra
tanda de avisos:

1. La primera sale al publicar, a quienes están más cerca (no pasa por acá).
2. La segunda, a los 8 minutos de estar libre y sin nadie, a más gente y más
   lejos. «Libre» es publicado o reabierto: si quien lo tenía se baja, hay que
   volver a salir a buscar.
3. El último llamado, cuando faltan 6 horas y sigue sin nadie.

Entre una y otra pasan al menos 2 horas, y de madrugada no sale ninguna que
pueda esperar: a quien se despierta por un aviso le quedan ganas de apagarlos,
y ese canal es el que sostiene la promesa de cubrir en minutos.

Sin imports de la entidad `Shift`: este módulo lo usa ella.
"""

from datetime import datetime, timedelta

from app.core.dt import naive
from app.core.tz import to_art
from app.modules.shift.domain.urgente import VENTANA_URGENTE

# Un poco antes de los 10 minutos de la promesa (PRODUCT.md): para actuar
# mientras hay margen y no después de incumplirla. Valor semilla.
ESPERA_SEGUNDA_TANDA = timedelta(minutes=8)

# Dos tandas seguidas les llegan casi a las mismas personas (no hay registro de
# a quién se le avisó de qué turno): más cerca que esto es insistir.
SEPARACION_ENTRE_TANDAS = timedelta(hours=2)

# De 0 a 8, hora argentina. No arranca antes porque a las 22 o 23 el rubro está
# despierto: es cuando se cae alguien y hay que cubrir esa misma noche.
_FIN_DE_LA_MADRUGADA = 8
_LA_NOCHE_ANTERIOR = 21

# Lo mínimo entre un último llamado a las 8 de la mañana y el inicio. Con menos,
# conviene haber avisado la noche anterior.
_PARA_ORGANIZARSE = timedelta(hours=4)


def _las_ocho(momento: datetime) -> datetime | None:
    """Las 8 de la mañana de ese día, si `momento` cae de madrugada."""
    en_argentina = to_art(momento)
    if en_argentina.hour >= _FIN_DE_LA_MADRUGADA:
        return None
    return naive(
        en_argentina.replace(hour=_FIN_DE_LA_MADRUGADA, minute=0, second=0, microsecond=0)
    )


def ultimo_llamado(start_at: datetime) -> datetime:
    """Cuándo sale el último llamado: 6 horas antes de empezar. Si eso cae de
    madrugada, a las 8; y si a esa hora ya queda poco para organizarse (un turno
    de mañana), a las 21 de la noche anterior."""
    inicio = naive(start_at)
    cuando = inicio - VENTANA_URGENTE
    a_la_manana = _las_ocho(cuando)
    if a_la_manana is None:
        return cuando
    if inicio - a_la_manana >= _PARA_ORGANIZARSE:
        return a_la_manana
    anoche = to_art(cuando) - timedelta(days=1)
    return naive(anoche.replace(hour=_LA_NOCHE_ANTERIOR, minute=0, second=0, microsecond=0))


def proxima_tanda(
    *,
    libre_desde: datetime,
    start_at: datetime,
    ultima_tanda: datetime | None,
    ahora: datetime,
) -> datetime | None:
    """Cuándo sale la próxima tanda de avisos de un turno que sigue sin nadie, o
    `None` si ya salieron todas. Un momento que ya pasó quiere decir que toca
    ahora.

    `ultima_tanda` es la última de las amplias (`Shift.escalated_at`)."""
    inicio, ahora, libre = naive(start_at), naive(ahora), naive(libre_desde)
    ultima = naive(ultima_tanda) if ultima_tanda is not None else None
    if ultima is None:
        cuando = libre + ESPERA_SEGUNDA_TANDA
    elif ultima < libre:
        # Se reabrió después de la última: quienes la recibieron lo dan por
        # tomado, así que hay que volver a avisar.
        cuando = max(libre + ESPERA_SEGUNDA_TANDA, ultima + SEPARACION_ENTRE_TANDAS)
    else:
        cuando = ultimo_llamado(inicio)
        if ultima > cuando - SEPARACION_ENTRE_TANDAS:
            return None
    # De madrugada espera a la mañana, salvo que el turno empiece antes: ahí es
    # ahora o nunca.
    a_la_manana = _las_ocho(max(cuando, ahora))
    if a_la_manana is not None and a_la_manana < inicio:
        cuando = a_la_manana
    # Con el turno empezado ya nadie se puede postular. (Uno que se reabre
    # empezado se reofrece y avisa en el momento: `Shift._reopen`.)
    return cuando if max(cuando, ahora) < inicio else None
