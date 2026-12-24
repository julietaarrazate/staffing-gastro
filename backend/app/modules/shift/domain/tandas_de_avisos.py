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
   volver a salir a buscar. Si al reabrirse no quedó nadie más postulado, no hay
   nada que esperar: sale en el momento.
3. El último llamado, cuando faltan 6 horas y sigue sin nadie.

Entre una y otra pasa un rato, y de madrugada no sale ninguna que pueda
esperar: a quien se despierta por un aviso le quedan ganas de apagarlos, y ese
canal es el que sostiene la promesa de cubrir en minutos.

Sin imports de la entidad `Shift`: este módulo lo usa ella.
"""

from datetime import datetime, timedelta

from app.core.dt import naive
from app.core.tz import to_art
from app.modules.shift.domain.urgente import VENTANA_URGENTE, empieza_pronto

# Un poco antes de los 10 minutos de la promesa (PRODUCT.md): para actuar
# mientras hay margen y no después de incumplirla. Valor semilla.
ESPERA_SEGUNDA_TANDA = timedelta(minutes=8)

# Dos tandas seguidas les llegan casi a las mismas personas (no hay registro de
# a quién se le avisó de qué turno): más cerca que esto es insistir. Si se
# reabre uno que empieza en menos de 6 horas, media hora: ahí apura más.
SEPARACION_ENTRE_TANDAS = timedelta(hours=2)
SEPARACION_SI_EMPIEZA_PRONTO = timedelta(minutes=30)

# De 0 a 8, hora argentina. No arranca antes porque a las 22 o 23 el rubro está
# despierto: es cuando se cae alguien y hay que cubrir esa misma noche.
_FIN_DE_LA_MADRUGADA = 8
_LA_NOCHE_ANTERIOR = 21

# Lo mínimo que tiene que quedar a las 8 para que valga la pena haber esperado.
# Con menos, un turno de mañana se quedaría sin tiempo de encontrar a nadie.
_PARA_ORGANIZARSE = timedelta(hours=3)


def _de_madrugada(momento: datetime) -> bool:
    return to_art(momento).hour < _FIN_DE_LA_MADRUGADA


def _a_las(hora: int, momento: datetime) -> datetime:
    """Esa hora en punto del día argentino de `momento`, sin zona."""
    return naive(to_art(momento).replace(hour=hora, minute=0, second=0, microsecond=0))


def _espera_a_la_manana(momento: datetime, inicio: datetime) -> datetime | None:
    """Las 8 de ese día, si `momento` cae de madrugada y a las 8 todavía queda
    tiempo para organizarse. `None` si no hay que esperar."""
    if not _de_madrugada(momento):
        return None
    las_ocho = _a_las(_FIN_DE_LA_MADRUGADA, momento)
    return las_ocho if inicio - las_ocho >= _PARA_ORGANIZARSE else None


def ultimo_llamado(start_at: datetime) -> datetime:
    """Cuándo sale el último llamado: 6 horas antes de empezar. Si eso cae de
    madrugada, a las 8; y si a esa hora ya queda poco (un turno de mañana), a
    las 21 de la noche anterior."""
    inicio = naive(start_at)
    cuando = inicio - VENTANA_URGENTE
    if not _de_madrugada(cuando):
        return cuando
    return _espera_a_la_manana(cuando, inicio) or _a_las(
        _LA_NOCHE_ANTERIOR, cuando - timedelta(days=1)
    )


def proxima_tanda(
    *,
    libre_desde: datetime,
    start_at: datetime,
    ultima_tanda: datetime | None,
    ahora: datetime,
    sin_esperar: bool = False,
) -> datetime | None:
    """Cuándo sale la próxima tanda de avisos de un turno que sigue sin nadie, o
    `None` si ya salieron todas. Un momento que ya pasó quiere decir que toca
    ahora.

    `ultima_tanda` es la última de las amplias (`Shift.escalated_at`).
    `sin_esperar` saltea los 8 minutos: es para uno que se reabrió y no tiene a
    nadie más postulado."""
    inicio, ahora, libre = naive(start_at), naive(ahora), naive(libre_desde)
    ultima = naive(ultima_tanda) if ultima_tanda is not None else None
    desde_libre = libre if sin_esperar else libre + ESPERA_SEGUNDA_TANDA
    if ultima is None:
        cuando = desde_libre
    elif ultima < libre:
        # Se reabrió después de la última: quienes la recibieron lo dan por
        # tomado, así que hay que volver a avisar.
        separacion = (
            SEPARACION_SI_EMPIEZA_PRONTO
            if empieza_pronto(inicio, libre)
            else SEPARACION_ENTRE_TANDAS
        )
        cuando = max(desde_libre, ultima + separacion)
    else:
        cuando = ultimo_llamado(inicio)
        if ultima > cuando - SEPARACION_ENTRE_TANDAS:
            return None
    cuando = _espera_a_la_manana(max(cuando, ahora), inicio) or cuando
    # Con el turno empezado ya nadie se puede postular. (Uno que se reabre
    # empezado se reofrece y avisa en el momento: `Shift._reopen`.)
    return cuando if max(cuando, ahora) < inicio else None
