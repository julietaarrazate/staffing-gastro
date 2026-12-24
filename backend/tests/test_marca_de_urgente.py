"""Cuándo un turno es urgente (ADR-0054): lo que marca el comercio, y lo que
empieza en menos de 6 horas y sigue sin nadie. Dominio, sin base."""

from datetime import datetime, timedelta, timezone
from decimal import Decimal
from uuid import uuid4

import pytest

from app.modules.shift.application.services import (
    NOT_COVERED_GRACE_NORMAL,
    NOT_COVERED_GRACE_URGENT,
    coverage_deadline,
)
from app.modules.shift.domain.entities import Shift
from app.modules.shift.domain.value_objects import ShiftStatus
from app.modules.worker.domain.value_objects import WorkerSkill

AHORA = datetime(2027, 1, 2, 18, 0, tzinfo=timezone.utc)
UN_MINUTO = timedelta(minutes=1)
SEIS_HORAS = timedelta(hours=6)


def _turno(*, empieza_en: timedelta, status=ShiftStatus.PUBLICADO, **otros) -> Shift:
    inicio = AHORA + empieza_en
    return Shift(
        company_id=uuid4(),
        position=WorkerSkill.MOZO,
        quantity=1,
        start_at=inicio,
        end_at=inicio + timedelta(hours=5),
        pay_amount=Decimal("50000"),
        status=status,
        published_at=None if status == ShiftStatus.BORRADOR else AHORA - timedelta(days=2),
        **otros,
    )


# --- La marca que pone Oído -----------------------------------------------------


def test_se_marca_desde_6_horas_antes():
    falta_mas = _turno(empieza_en=SEIS_HORAS + UN_MINUTO)
    assert falta_mas.marcar_urgente(AHORA) is False
    assert falta_mas.urgent is False and falta_mas.urgent_at is None

    justo = _turno(empieza_en=SEIS_HORAS)
    assert justo.marcar_urgente(AHORA) is True
    assert justo.urgent is True and justo.urgent_at == AHORA
    # Una sola vez: la segunda pasada del reloj no tiene nada que guardar.
    assert justo.marcar_urgente(AHORA + UN_MINUTO) is False
    assert justo.urgent_at == AHORA


@pytest.mark.parametrize(
    "status",
    [
        ShiftStatus.BORRADOR,
        ShiftStatus.ASIGNADO,
        ShiftStatus.CONFIRMADO,
        ShiftStatus.CANCELADO,
        ShiftStatus.NO_CUBIERTO,
    ],
)
def test_solo_si_esta_buscando(status):
    shift = _turno(empieza_en=timedelta(hours=1), status=status)
    assert shift.pasa_a_urgente is None
    assert shift.marcar_urgente(AHORA) is False


def test_la_del_comercio_no_se_toca():
    shift = _turno(empieza_en=timedelta(hours=1), urgent=True)
    assert shift.marcar_urgente(AHORA) is False
    assert shift.urgent_at is None


# --- El comercio corrige el turno --------------------------------------------------


def test_corregir_sin_tocar_la_marca_la_deja_como_estaba():
    del_comercio = _turno(empieza_en=timedelta(days=3), urgent=True)
    del_comercio.corregir_urgencia(True, AHORA)
    assert del_comercio.urgent is True and del_comercio.urgent_at is None

    de_oido = _turno(empieza_en=timedelta(hours=2), urgent=True, urgent_at=AHORA)
    de_oido.corregir_urgencia(True, AHORA + UN_MINUTO)
    assert de_oido.urgent is True and de_oido.urgent_at == AHORA


def test_si_se_corre_y_vuelve_a_haber_tiempo_se_va_la_de_oido_y_no_la_del_comercio():
    de_oido = _turno(empieza_en=timedelta(days=1), urgent=True, urgent_at=AHORA)
    de_oido.corregir_urgencia(True, AHORA)
    assert de_oido.urgent is False and de_oido.urgent_at is None
    # Cuando vuelva a faltar poco, se marca otra vez.
    assert de_oido.marcar_urgente(AHORA + timedelta(hours=20)) is True

    del_comercio = _turno(empieza_en=timedelta(days=1), urgent=True)
    del_comercio.corregir_urgencia(True, AHORA)
    assert del_comercio.urgent is True


def test_sacarsela_a_uno_que_empieza_pronto_vale():
    shift = _turno(empieza_en=timedelta(hours=2), urgent=True, urgent_at=AHORA)
    shift.corregir_urgencia(False, AHORA)
    assert shift.urgent is False
    assert shift.pasa_a_urgente is None  # el reloj no se la vuelve a poner
    assert shift.marcar_urgente(AHORA + UN_MINUTO) is False


def test_sacarsela_con_tiempo_no_impide_marcarlo_despues():
    shift = _turno(empieza_en=timedelta(days=1), urgent=True)
    shift.corregir_urgencia(False, AHORA)
    assert shift.urgent is False and shift.urgent_at is None
    assert shift.marcar_urgente(AHORA + timedelta(hours=20)) is True


def test_en_un_borrador_no_se_anota_nada():
    shift = _turno(empieza_en=timedelta(hours=2), urgent=True, status=ShiftStatus.BORRADOR)
    shift.corregir_urgencia(False, AHORA)
    assert shift.urgent is False and shift.urgent_at is None


# --- Cuánto se espera antes de darlo por no cubierto ----------------------------------


def test_se_espera_poco_solo_si_el_comercio_lo_pidio_para_ya():
    """Antes todo turno quedaba «urgente» a los 8 minutos, así que la espera de
    2 horas no la tenía ninguno."""
    con_tiempo = _turno(empieza_en=timedelta(hours=1))
    con_tiempo.marcar_urgente(AHORA)
    assert con_tiempo.urgent is True and con_tiempo.pedido_para_ya is False

    marcado = _turno(empieza_en=timedelta(hours=1), urgent=True)
    sobre_la_hora = _turno(empieza_en=timedelta(hours=1))
    sobre_la_hora.published_at = AHORA - timedelta(hours=3)
    assert marcado.pedido_para_ya and sobre_la_hora.pedido_para_ya

    def espera(shift: Shift) -> timedelta:
        return coverage_deadline(shift) - shift.start_at.replace(tzinfo=None)

    assert espera(con_tiempo) == NOT_COVERED_GRACE_NORMAL == timedelta(hours=2)
    assert espera(marcado) == espera(sobre_la_hora) == NOT_COVERED_GRACE_URGENT
