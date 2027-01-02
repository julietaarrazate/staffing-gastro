"""Lo que el pedido dice con todas las letras queda cargado (2026-12-20).

Caso real (Julieta, comercio, por voz, domingo 20/12 a las 18:58): «Necesito
un mozo para hoy son 6 horas pago $70,000 a partir de las 8 de la noche». El
modelo devolvió el inicio sin fin ni pago y el chequeo previo quedó con
«Falta completar». El día, la hora, la duración y el monto se leen en código
(`app/core/gemini_texto.py`) y mandan sobre el modelo. Gemini simulado: nada
pega a la red."""

from datetime import datetime

import pytest
from httpx import AsyncClient

import app.core.gemini as gemini_mod
import app.modules.assistant.application.services as assistant_services
from app.core.gemini import interpret_assistant_query, parse_shift_text
from app.core.gemini_horarios import pistas_desde, resolver_horario
from app.core.gemini_texto import aplicar_lo_dicho, leer_lo_dicho
from app.core.tz import ARG_TZ
from tests.test_assistant import _assistant_json, _employer_with_company
from tests.test_gemini_shift_parser import (  # noqa: F401
    _FakeAsyncClient,
    _gemini_json,
    configured_gemini,
)

# Domingo 20/12/2026, 18:58 de Argentina: cuando Julieta lo dictó.
AHORA = datetime(2026, 12, 20, 18, 58, tzinfo=ARG_TZ)
JULIETA = "Necesito un mozo para hoy son 6 horas pago $70,000 a partir de las 8 de la noche"


@pytest.fixture
def reloj(monkeypatch):
    monkeypatch.setattr(gemini_mod, "now_art", lambda: AHORA)
    monkeypatch.setattr(assistant_services, "now_art", lambda: AHORA)
    return AHORA


def _resuelto(texto: str, **modelo) -> tuple[str | None, str | None, object, list[str]]:
    datos = aplicar_lo_dicho(
        {"start_at": None, "end_at": None, "pay_amount": None, **modelo}, texto, AHORA
    )
    h = resolver_horario(datos.get("start_at"), datos.get("end_at"), pistas_desde(datos), AHORA)
    return h.start_at, h.end_at, datos.get("pay_amount"), h.assumptions


@pytest.mark.asyncio
async def test_el_pedido_de_julieta_por_el_asistente_queda_completo(
    client: AsyncClient, configured_gemini, reloj
):
    """La respuesta plausible del modelo: el inicio bien, sin fin (no declaró
    la duración) y sin pago («$70,000» con coma de miles)."""
    employer = await _employer_with_company(client, "lo_dicho_julieta@staffya.com")
    _FakeAsyncClient.next_gemini_text = _assistant_json(
        intent="crear_turno",
        position="mozo",
        start_at="2026-12-20T20:00:00-03:00",
        end_at=None,
        pay_amount=None,
        urgent=True,
        tips=False,
        fecha_dicha="hoy",
        hora_inferida=False,
    )
    r = await client.post("/api/v1/assistant/query", headers=employer, json={"text": JULIETA})
    assert r.status_code == 200, r.text
    body = r.json()
    assert body["intent"] == "crear_turno"
    assert body["position"] == "mozo"
    assert body["start_at"] == "2026-12-20T20:00:00-03:00"
    assert body["end_at"] == "2026-12-21T02:00:00-03:00"
    assert body["pay_amount"] == "70000"
    assert body["missing"] == []
    assert "Calculé el fin: 02:00 del día siguiente (6 horas)" in body["assumptions"]


@pytest.mark.asyncio
async def test_el_pedido_de_julieta_aunque_el_modelo_no_devuelva_ningun_horario(
    configured_gemini, reloj
):
    _FakeAsyncClient.next_gemini_text = _assistant_json(
        intent="crear_turno", position="mozo", pay_amount=70
    )
    result = await interpret_assistant_query(JULIETA)
    assert (result.start_at, result.end_at) == (
        "2026-12-20T20:00:00-03:00",
        "2026-12-21T02:00:00-03:00",
    )
    # «$70,000» no es 70: la coma es de miles.
    assert result.pay_amount == 70000
    assert result.missing == []


@pytest.mark.asyncio
async def test_describi_el_turno_lee_lo_mismo(configured_gemini, reloj):
    """«Describí tu turno» (`/shifts/parse-text`) usa la misma lectura."""
    _FakeAsyncClient.next_gemini_text = _gemini_json(start_at=None, end_at=None, pay_amount=None)
    draft = await parse_shift_text(JULIETA)
    assert (draft.start_at, draft.end_at, draft.pay_amount) == (
        "2026-12-20T20:00:00-03:00",
        "2026-12-21T02:00:00-03:00",
        70000,
    )
    assert draft.missing == []


@pytest.mark.parametrize(
    ("texto", "inicio", "fin", "pago"),
    [
        (JULIETA, "2026-12-20T20:00:00-03:00", "2026-12-21T02:00:00-03:00", 70000),
        # Mañana, en 24 h y con «hasta las 2» (cruza la medianoche).
        (
            "un mozo mañana a las 22 hasta las 2, $45.000",
            "2026-12-21T22:00:00-03:00",
            "2026-12-22T02:00:00-03:00",
            45000,
        ),
        # «45 mil» y un rango «de 20 a 2».
        (
            "bartender el sábado de 20 a 2, 45 mil",
            "2026-12-26T20:00:00-03:00",
            "2026-12-27T02:00:00-03:00",
            45000,
        ),
        # Turno que no cruza la medianoche.
        (
            "cajero mañana de 10 a 18 pago 30000",
            "2026-12-21T10:00:00-03:00",
            "2026-12-21T18:00:00-03:00",
            30000,
        ),
        # Duración que no cruza la medianoche.
        (
            "barista mañana a las 8 de la mañana, 6 horas, 40 lucas",
            "2026-12-21T08:00:00-03:00",
            "2026-12-21T14:00:00-03:00",
            40000,
        ),
        # Sin pago: queda vacío (no se inventa).
        (
            "necesito un mozo hoy a las 22 por 5 horas",
            "2026-12-20T22:00:00-03:00",
            "2026-12-21T03:00:00-03:00",
            None,
        ),
        # «esta noche a las 9»: la noche aclara la hora.
        (
            "bachero esta noche a las 9, son seis horas, $50.000",
            "2026-12-20T21:00:00-03:00",
            "2026-12-21T03:00:00-03:00",
            50000,
        ),
    ],
)
def test_variantes_de_lo_dicho(texto, inicio, fin, pago):
    start, end, pay, _notas = _resuelto(texto)
    assert (start, end, pay) == (inicio, fin, pago)


def test_hora_ambigua_dicha_la_resuelve_la_red_de_seguridad():
    """«a las 8» sin noche ni mañana, dicho a las 18:58 de hoy: las 20."""
    start, end, _pay, notas = _resuelto("mozo hoy a las 8, 6 horas")
    assert (start, end) == ("2026-12-20T20:00:00-03:00", "2026-12-21T02:00:00-03:00")
    assert 'Entendí 20:00 (dijiste "a las 8")' in notas


def test_la_hora_clara_del_texto_manda_sobre_la_del_modelo():
    """El modelo leyó «8 de la noche» como las 08:00: manda el texto."""
    start, end, _pay, _notas = _resuelto(
        JULIETA, start_at="2026-12-21T08:00:00-03:00", hora_inferida=False
    )
    assert (start, end) == ("2026-12-20T20:00:00-03:00", "2026-12-21T02:00:00-03:00")


@pytest.mark.parametrize(
    "texto",
    [
        "mozo pagan 8000 hoy a las 20",
        "mozo hoy a las 22 por 5 horas",
        "mozo hoy a las 22, ofrezco cuatro mil quinientos",
    ],
)
def test_nunca_borra_el_pago_del_modelo(texto):
    """Si el texto no trae un monto que se lea sin dudas, queda el del modelo."""
    _s, _e, pay, _n = _resuelto(texto, pay_amount=8000)
    assert pay == 8000


@pytest.mark.parametrize(
    ("texto", "monto"),
    [
        ("mozo pagan 8000 hoy a las 20", 8000),
        ("ofrezco 4500", 4500),
        ("abono 6000 por el turno", 6000),
        ("sueldo 50000", 50000),
        ("un mozo a 6000", 6000),
        # Sin «$», separador ni palabra de plata no es plata (CUIT, legajo, teléfono).
        ("cuit 20123456789", None),
        ("legajo 45678", None),
        ("llamame al 1145678901", None),
        # Tope razonable.
        ("pago $50.000.000", None),
    ],
)
def test_palabras_de_plata(texto, monto):
    assert leer_lo_dicho(texto).monto == monto


@pytest.mark.parametrize(
    ("texto", "modelo", "inicio"),
    [
        (
            "mozo hoy a las 8 y media de la noche",
            "2026-12-20T20:30:00-03:00",
            "2026-12-20T20:30:00-03:00",
        ),
        ("mozo hoy a las 8 y media de la noche", None, "2026-12-20T20:30:00-03:00"),
        ("mozo hoy a las 8 y cuarto de la noche", None, "2026-12-20T20:15:00-03:00"),
        ("mozo hoy a las 9 menos cuarto de la noche", None, "2026-12-20T20:45:00-03:00"),
        ("mozo hoy a las 20:30", None, "2026-12-20T20:30:00-03:00"),
        ("mozo hoy a las 8 y 10 de la noche", None, "2026-12-20T20:10:00-03:00"),
        ("mozo hoy a las 8.30 de la noche", None, "2026-12-20T20:30:00-03:00"),
        # Un sufijo que no se entiende: no se pisa lo del modelo.
        ("mozo hoy a las 8 y pico", "2026-12-20T20:10:00-03:00", "2026-12-20T20:10:00-03:00"),
    ],
)
def test_minutos(texto, modelo, inicio):
    start, _e, _p, _n = _resuelto(texto, start_at=modelo)
    assert start == inicio


@pytest.mark.parametrize(
    "texto",
    [
        "barista esta mañana a las 9",
        "barista turno mañana a las 9",
        "mozo a la mañana a las 9",
        "mozo por la mañana a las 9",
        "mozo en la mañana a las 9",
    ],
)
def test_la_manana_como_parte_del_dia_no_es_el_dia_manana(texto):
    assert leer_lo_dicho(texto).dia in (None, "fecha")


def test_turno_manana_dudoso_deja_el_dia_del_modelo():
    start, _e, _p, _n = _resuelto(
        "barista turno mañana a las 9 de la mañana", start_at="2026-12-21T09:00:00-03:00"
    )
    assert start == "2026-12-21T09:00:00-03:00"


def test_manana_a_la_manana():
    start, _e, _p, _n = _resuelto("mozo mañana a la mañana a las 10")
    assert start == "2026-12-21T10:00:00-03:00"


@pytest.mark.parametrize(
    ("texto", "inicio", "fin"),
    [
        (
            "mozo hoy a las 12 de la noche por 6 horas",
            "2026-12-21T00:00:00-03:00",
            "2026-12-21T06:00:00-03:00",
        ),
        (
            "mozo hoy a la 1 de la madrugada por 5 horas",
            "2026-12-21T01:00:00-03:00",
            "2026-12-21T06:00:00-03:00",
        ),
    ],
)
def test_la_madrugada_es_del_dia_siguiente(texto, inicio, fin):
    start, end, _p, notas = _resuelto(texto)
    assert (start, end) == (inicio, fin)
    assert not any("ya pasó" in n for n in notas)


def test_sin_horario_en_el_texto_no_se_inventa():
    start, end, pay, notas = _resuelto("necesito un mozo")
    assert (start, end, pay, notas) == (None, None, None, [])


def test_el_mismo_dia_de_la_semana_ya_pasado_es_el_de_la_semana_que_viene():
    """«el domingo a las 10», dicho un domingo a las 18:58: el próximo domingo."""
    start, _end, _pay, _notas = _resuelto("mozo el domingo a las 10 de la mañana por 6 horas")
    assert start == "2026-12-27T10:00:00-03:00"


def test_dos_montos_distintos_no_se_elige_ninguno():
    """Un evento con pago por rol: el texto no da un único pago."""
    assert leer_lo_dicho("2 mozos a 40 lucas y un bartender a 50 lucas").monto is None


@pytest.mark.parametrize(
    ("texto", "monto"),
    [
        ("pago $70,000", 70000),
        ("pago 70.000", 70000),
        ("pago $45.000", 45000),
        ("45 mil", 45000),
        ("70 lucas", 70000),
        ("se paga 45000", 45000),
        ("pago 8.000", 8000),
        ("$ 1.500.000", 1500000),
        ("a las 20:30 por 6 horas", None),
        ("el 24/12 a las 21", None),
    ],
)
def test_montos(texto, monto):
    assert leer_lo_dicho(texto).monto == monto


@pytest.mark.asyncio
async def test_evento_no_reparte_entre_roles_un_pago_que_el_texto_no_dijo(configured_gemini, reloj):
    _FakeAsyncClient.next_gemini_text = _assistant_json(
        intent="crear_evento",
        event_positions=[
            {"position": "mozo", "quantity": 2},
            {"position": "bartender", "quantity": 1},
        ],
        start_at="2026-12-26T20:00:00-03:00",
        end_at="2026-12-27T02:00:00-03:00",
        pay_amount=40000,
    )
    result = await interpret_assistant_query("el sábado 2 mozos y un bartender de 20 a 2")
    # El del evento queda (lo confirma el chequeo); a los roles no se copia.
    assert result.pay_amount == 40000
    assert [rol.pay_amount for rol in result.event_positions] == [None, None]


@pytest.mark.asyncio
async def test_evento_con_pago_dicho_lo_reparte(configured_gemini, reloj):
    _FakeAsyncClient.next_gemini_text = _assistant_json(
        intent="crear_evento",
        event_positions=[
            {"position": "mozo", "quantity": 2},
            {"position": "bartender", "quantity": 1},
        ],
        start_at="2026-12-26T20:00:00-03:00",
        end_at="2026-12-27T02:00:00-03:00",
        pay_amount=40000,
    )
    result = await interpret_assistant_query(
        "el sábado 2 mozos y un bartender de 20 a 2, 40 lucas cada uno"
    )
    assert [rol.pay_amount for rol in result.event_positions] == [40000, 40000]


@pytest.mark.asyncio
@pytest.mark.parametrize(
    ("texto", "dia"),
    [
        # Sin hora no hay horario, pero el día dicho no se puede perder.
        ("un mozo este sábado, 45000", "2026-12-26"),
        ("un mozo hoy, 45000", "2026-12-20"),
        ("un mozo mañana, 45000", "2026-12-21"),
        # El viernes de esta semana ya pasó (AHORA es domingo): el que viene.
        ("un mozo el viernes", "2026-12-25"),
        ("necesito un mozo, 45000", None),
        # Una fecha o un «que viene» no los resuelve el código.
        ("un mozo el sábado que viene", None),
        ("un mozo el viernes día 15", None),
        ("un mozo el viernes quince", None),
        ("un mozo el otro sábado", None),
        ("un mozo el sábado siguiente", None),
        ("un mozo el sábado subsiguiente", None),
        ("un mozo el sábado de la semana entrante", None),
        ("un mozo el sábado en ocho", None),
        ("un mozo el sábado de acá a dos semanas", None),
        ("un mozo sábado (9)", None),
        ("un mozo sábado - 9", None),
        ("un mozo sábado, enero 9", None),
        ("un mozo sábado: 9", None),
        ("un mozo el sábado nueve", None),
        ("un mozo el viernes día quince", None),
        ("un mozo este sábado", "2026-12-26"),
        ("un mozo el sábado", "2026-12-26"),
        ("un mozo el sábado dos mozos", "2026-12-26"),
        ("mañana 2 runners", "2026-12-21"),
        ("el sábado, un mozo", "2026-12-26"),
        ("un mozo el sábado 9 de enero, 45000", None),
        ("el viernes 15 de enero", None),
        ("un mozo el lunes 11", None),
        ("un mozo el viernes de la semana que viene", None),
        ("un mozo el sábado en quince días", None),
        ("un mozo el sábado dentro de dos semanas", None),
        ("un mozo sábado 9", None),
        ("un mozo sábado, 9", None),
        ("un mozo sábado 9 de enero a las 20", None),
        ("un mozo el viernes 1º", None),
        ("un mozo el sábado de la otra semana", None),
        ("un mozo el lunes 11 a las 20", None),
        ("el sábado 2 mozos", "2026-12-26"),
        ("el sábado 1 bartender, 45000", "2026-12-26"),
        ("el sábado 2 o 3 mozos", "2026-12-26"),
        ("un mozo el sábado a las 9", "2026-12-26"),
        ("un mozo el sábado 21 hs", "2026-12-26"),
        ("un mozo el sábado 20 a 02", "2026-12-26"),
        ("un mozo el sábado 9 de la noche", "2026-12-26"),
        ("un mozo el sábado 20:30", "2026-12-26"),
        ("un mozo este sábado, 6 horas", "2026-12-26"),
    ],
)
async def test_el_dia_nombrado_se_devuelve_aunque_no_haya_hora(configured_gemini, reloj, texto, dia):
    _FakeAsyncClient.next_gemini_text = _gemini_json(start_at=None, end_at=None, pay_amount=None)
    draft = await parse_shift_text(texto)
    assert draft.dia_nombrado == dia


@pytest.mark.parametrize(
    ("texto", "inicio", "fin"),
    [
        # Lo que da `origin/main` con el modelo puesto en otro día: con hora,
        # el filtro de fechas de `dia_nombrado` no cambia nada.
        ("el viernes a las 21 en Plaza de Mayo", "2026-12-25T21:00:00-03:00", None),
        ("mañana a las 21 en Av de Mayo 500", "2026-12-21T21:00:00-03:00", None),
        ("el viernes a las 21 en 25 de mayo 300", "2026-12-25T21:00:00-03:00", None),
        ("el viernes a las 21 en Avenida 9 de julio", "2026-12-25T21:00:00-03:00", None),
        ("el viernes 2 puestos a las 21", "2026-12-25T21:00:00-03:00", None),
        ("el viernes 8 30", "2026-12-25T20:00:00-03:00", None),
        ("el viernes 21,30", "2026-12-25T20:00:00-03:00", None),
        ("el viernes 21hrs", "2026-12-25T20:00:00-03:00", None),
        ("viernes 8 y 30 de la noche", "2026-12-25T20:00:00-03:00", None),
        ("hoy a las 12 de la noche en Av de Mayo", "2026-12-21T00:00:00-03:00", None),
        ("el sábado a las 12 de la noche, 2 puestos", "2026-12-26T00:00:00-03:00", None),
        ("el sábado 9 de enero a las 20", "2026-12-26T20:00:00-03:00", None),
        ("el viernes 15 de enero de 20 a 2", "2026-12-25T20:00:00-03:00", "2026-12-26T02:00:00-03:00"),
        ("el lunes 11 a las 20", "2026-12-21T20:00:00-03:00", None),
        ("el viernes de la semana que viene a las 20", "2026-12-25T20:00:00-03:00", None),
        ("el sábado en quince días a las 20", "2026-12-26T20:00:00-03:00", None),
        ("el sábado 2 mozos a las 20", "2026-12-26T20:00:00-03:00", None),
        ("el sábado 21 hs", "2026-12-26T20:00:00-03:00", None),
    ],
)
def test_con_hora_el_dia_se_corrige_igual_que_antes(texto, inicio, fin):
    start, end, _p, _n = _resuelto(texto, start_at="2026-12-23T20:00:00-03:00")
    assert (start, end) == (inicio, fin)
