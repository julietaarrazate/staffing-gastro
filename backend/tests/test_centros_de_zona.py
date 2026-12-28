"""GEO2 (repaso de geolocalización, 2026-12-28): un local con la calle escrita
y el punto en el centro del barrio rechazaba a quien estaba en la puerta."""

import re
from datetime import datetime, timedelta, timezone
from pathlib import Path
from uuid import uuid4

import pytest

from app.core.centros_de_zona import CENTROS_DE_ZONA, es_centro_de_zona
from app.modules.shift.domain.entities import Shift, ShiftStatus
from app.modules.shift.domain.exceptions import WorkerTooFarFromShiftError
from app.modules.worker.domain.entities import WorkerSkill

# El centro de Palermo que guarda el selector y la Plaza Serrano, que queda en
# Palermo y a casi un kilómetro de ese centro.
PALERMO = (-34.5775, -58.4256)
PLAZA_SERRANO = (-34.5885, -58.4303)
CORDOBA = (-31.4201, -64.1888)


def _turno(**cambios) -> Shift:
    ahora = datetime.now(timezone.utc)
    datos = dict(
        company_id=uuid4(),
        position=WorkerSkill("mozo"),
        quantity=1,
        start_at=ahora + timedelta(minutes=10),
        end_at=ahora + timedelta(hours=6),
        pay_amount=70000,
        status=ShiftStatus.CONFIRMADO,
        worker_profile_id=uuid4(),
    )
    datos.update(cambios)
    return Shift(**datos)


def test_la_lista_del_servidor_es_la_del_selector():
    """La copia del servidor tiene los mismos puntos que `locations.ts`."""
    ts = Path(__file__).resolve().parents[2] / "frontend" / "lib" / "locations.ts"
    texto = ts.read_text()
    pares = re.findall(r"lat:\s*(-?\d+(?:\.\d+)?),\s*lng:\s*(-?\d+(?:\.\d+)?)", texto)
    assert len(pares) > 40
    # Toda entrada con `lat:` se leyó: una escrita con otra forma (la longitud
    # primero, por ejemplo) no pasa de largo.
    assert len(pares) == len(re.findall(r"\blat:\s*-?\d", texto))
    assert {(float(lat), float(lng)) for lat, lng in pares} == set(CENTROS_DE_ZONA)


def test_el_centro_de_palermo_es_un_centro_y_la_plaza_no():
    assert PALERMO in CENTROS_DE_ZONA
    assert es_centro_de_zona(*PALERMO)
    assert not es_centro_de_zona(*PLAZA_SERRANO)
    assert not es_centro_de_zona(None, None)
    assert not es_centro_de_zona(PALERMO[0], None)


def test_un_punto_a_una_cuadra_del_centro_no_es_el_centro():
    # 0,001 grados son unos 110 metros.
    assert not es_centro_de_zona(PALERMO[0] + 0.001, PALERMO[1])
    # Lo que se pierde al guardar y leer el número, sí.
    assert es_centro_de_zona(PALERMO[0] + 0.00001, PALERMO[1] - 0.00001)


def test_con_calle_y_el_centro_del_barrio_como_punto_quien_esta_en_la_puerta_marca_la_llegada():
    turno = _turno(address="Serrano 1500", latitude=PALERMO[0], longitude=PALERMO[1])
    assert turno.has_exact_location is False
    turno.check_in(*PLAZA_SERRANO)
    assert turno.status == ShiftStatus.CHECK_IN


def test_con_calle_y_un_punto_marcado_en_el_mapa_se_sigue_midiendo():
    turno = _turno(address="Serrano 1500", latitude=PLAZA_SERRANO[0], longitude=PLAZA_SERRANO[1])
    assert turno.has_exact_location is True
    with pytest.raises(WorkerTooFarFromShiftError):
        turno.check_in(*CORDOBA)
    turno.check_in(PLAZA_SERRANO[0] + 0.001, PLAZA_SERRANO[1])
    assert turno.status == ShiftStatus.CHECK_IN


def test_con_calle_y_sin_punto_no_hay_contra_que_medir():
    turno = _turno(address="Serrano 1500", latitude=None, longitude=None)
    assert turno.has_exact_location is False
    turno.check_in(*CORDOBA)
    assert turno.status == ShiftStatus.CHECK_IN
