"""Cuándo se vuelve a avisar de un turno que sigue sin nadie (ADR-0054).

Horas en Argentina (UTC-3). El 2 de enero de 2027 es sábado."""

from datetime import datetime, timedelta
from zoneinfo import ZoneInfo

import pytest

from app.core.dt import naive
from app.modules.shift.domain.tandas_de_avisos import (
    ESPERA_SEGUNDA_TANDA,
    proxima_tanda,
    ultimo_llamado,
)

ART = ZoneInfo("America/Argentina/Buenos_Aires")


def _art(dia: int, hora: int, minuto: int = 0) -> datetime:
    return datetime(2027, 1, dia, hora, minuto, tzinfo=ART)


def _proxima(
    *,
    libre: datetime,
    inicio: datetime,
    ultima: datetime | None = None,
    ahora: datetime | None = None,
    sin_esperar: bool = False,
) -> datetime | None:
    return proxima_tanda(
        libre_desde=libre,
        start_at=inicio,
        ultima_tanda=ultima,
        ahora=ahora or libre,
        sin_esperar=sin_esperar,
    )


# --- El último llamado ---------------------------------------------------------


@pytest.mark.parametrize(
    ("inicio", "esperado"),
    [
        # Lo normal: 6 horas antes.
        (_art(2, 20), _art(2, 14)),
        (_art(2, 14), _art(2, 8)),
        # Un turno de noche que arranca pasada la medianoche.
        (_art(3, 0, 30), _art(2, 18, 30)),
        # Caería de madrugada y a las 8 todavía quedan 3 horas: a las 8.
        (_art(2, 13), _art(2, 8)),
        (_art(2, 11), _art(2, 8)),
        # A las 8 quedaría poco: a las 21 de la noche anterior.
        (_art(2, 10, 59), _art(1, 21)),
        (_art(2, 7), _art(1, 21)),
        (_art(2, 6), _art(1, 21)),
        # 6 horas antes todavía es de noche: no hace falta correrlo.
        (_art(2, 5, 30), _art(1, 23, 30)),
    ],
)
def test_ultimo_llamado(inicio, esperado):
    assert ultimo_llamado(inicio) == naive(esperado)


# --- La segunda tanda ------------------------------------------------------------


def test_la_segunda_sale_a_los_8_minutos():
    libre = _art(1, 15)
    assert _proxima(libre=libre, inicio=_art(2, 20)) == naive(libre + ESPERA_SEGUNDA_TANDA)


def test_a_la_noche_tambien():
    """A las 23 el rubro está despierto: es cuando se cae alguien."""
    assert _proxima(libre=_art(1, 23), inicio=_art(2, 9)) == naive(_art(1, 23, 8))


def test_de_madrugada_espera_a_las_8():
    assert _proxima(libre=_art(2, 1), inicio=_art(2, 20)) == naive(_art(2, 8))
    # Se publicó a las 23:55: los 8 minutos caen después de medianoche.
    assert _proxima(libre=_art(1, 23, 55), inicio=_art(2, 20)) == naive(_art(2, 8))


def test_de_madrugada_no_espera_si_a_las_8_ya_queda_poco():
    assert _proxima(libre=_art(2, 1), inicio=_art(2, 10)) == naive(_art(2, 1, 8))
    assert _proxima(libre=_art(2, 1), inicio=_art(2, 7)) == naive(_art(2, 1, 8))


def test_si_el_reloj_se_atraso_hasta_la_madrugada_tambien_espera():
    """Tocaba a las 20:08 y el servidor volvió a las 3: despertar a alguien por
    un turno de la noche siguiente no tiene sentido."""
    assert _proxima(libre=_art(1, 20), inicio=_art(2, 20), ahora=_art(2, 3)) == naive(
        _art(2, 8)
    )
    # Atrasado de día, toca ya.
    vencida = _proxima(libre=_art(1, 10), inicio=_art(2, 20), ahora=_art(1, 12))
    assert vencida == naive(_art(1, 10, 8))


# --- Reabierto ----------------------------------------------------------------------


def test_reabierto_vuelve_a_avisar_a_los_8_minutos():
    """Quien recibió la tanda anterior lo da por tomado."""
    proxima = _proxima(libre=_art(1, 18), inicio=_art(2, 20), ultima=_art(1, 10))
    assert proxima == naive(_art(1, 18, 8))


def test_reabierto_enseguida_espera_para_no_insistir():
    proxima = _proxima(libre=_art(1, 11), inicio=_art(2, 20), ultima=_art(1, 10, 30))
    assert proxima == naive(_art(1, 12, 30))


def test_reabierto_a_pocas_horas_espera_menos():
    proxima = _proxima(libre=_art(2, 16), inicio=_art(2, 20), ultima=_art(2, 15, 50))
    assert proxima == naive(_art(2, 16, 20))


def test_reabierto_sin_nadie_mas_postulado_sale_en_el_momento():
    libre = _art(1, 18)
    assert _proxima(libre=libre, inicio=_art(2, 20), ultima=_art(1, 10), sin_esperar=True) == (
        naive(libre)
    )
    # Igual respeta la separación y la madrugada.
    assert _proxima(
        libre=libre, inicio=_art(2, 20), ultima=_art(1, 17), sin_esperar=True
    ) == naive(_art(1, 19))
    assert _proxima(libre=_art(2, 3), inicio=_art(2, 20), sin_esperar=True) == naive(_art(2, 8))


# --- El último llamado, después de la segunda ------------------------------------------


def test_despues_de_la_segunda_queda_el_ultimo_llamado():
    proxima = _proxima(libre=_art(1, 10), inicio=_art(2, 20), ultima=_art(1, 10, 8))
    assert proxima == naive(_art(2, 14))


def test_no_hay_ultimo_llamado_si_recien_se_aviso():
    """Publicado 7 horas antes: la segunda salió a las 13:08 y el último
    llamado caería a las 14."""
    assert _proxima(libre=_art(2, 13), inicio=_art(2, 20), ultima=_art(2, 13, 8)) is None


def test_no_hay_mas_despues_del_ultimo_llamado():
    ultima = _art(2, 14)
    assert _proxima(libre=_art(1, 10), inicio=_art(2, 20), ultima=ultima, ahora=ultima) is None


def test_con_el_turno_empezado_no_sale_ninguna():
    inicio = _art(2, 20)
    assert _proxima(libre=_art(2, 19, 55), inicio=inicio) is None
    assert _proxima(libre=_art(1, 10), inicio=inicio, ahora=inicio + timedelta(minutes=1)) is None
    # El reloj volvió tarde: el último llamado ya no le sirve a nadie.
    assert (
        _proxima(
            libre=_art(1, 10), inicio=inicio, ultima=_art(1, 10, 8), ahora=_art(2, 20, 5)
        )
        is None
    )


@pytest.mark.parametrize("sin_zona", [True, False])
def test_acepta_fechas_con_y_sin_zona(sin_zona):
    """SQLite las devuelve sin zona y Postgres con: la cuenta es la misma."""
    pasar = naive if sin_zona else (lambda momento: momento)
    assert proxima_tanda(
        libre_desde=pasar(_art(1, 15)),
        start_at=pasar(_art(2, 20)),
        ultima_tanda=pasar(_art(1, 10)),
        ahora=_art(1, 15),
    ) == naive(_art(1, 15, 8))
