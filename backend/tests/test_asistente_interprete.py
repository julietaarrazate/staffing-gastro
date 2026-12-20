"""El asistente como intérprete (2026-12-19): llamada a Gemini robusta
(respuesta cortada, bloqueada o vacía), hora ambigua con red de seguridad en
código, supuestos visibles para el chequeo previo, eventos con horario y pago
compartidos, repetir un turno y búsquedas del trabajador por día y zona.
Gemini simulado: nada pega a la red."""

import json
from datetime import datetime

import pytest
from httpx import AsyncClient

import app.core.gemini as gemini_mod
import app.modules.assistant.application.services as assistant_services
from app.core.config import settings
from app.core.gemini import (
    GeminiBlockedError,
    GeminiRequestError,
    GeminiTruncatedError,
    GeminiUnavailableError,
    gemini_daily_usage,
    interpret_assistant_query,
    interpret_worker_shift_query,
    parse_shift_text,
    reset_gemini_daily_usage,
    suggest_ticket_reply,
)
from app.core.gemini_horarios import PistasDeHorario, resolver_horario
from app.core.tz import ARG_TZ
from app.modules.assistant.api.routes import NO_PUDE_INTERPRETAR, SIN_TURNO_PARA_REPETIR
from tests.conftest import auth_headers
from tests.test_assistant import _assistant_json, _employer_with_company, _worker_query_json
from tests.test_gemini_shift_parser import (  # noqa: F401
    _FakeAsyncClient,
    _FakeResponse,
    _gemini_json,
    configured_gemini,
)

pytestmark = pytest.mark.asyncio

# Sábado 19/12/2026, 10:00 de Argentina.
AHORA = datetime(2026, 12, 19, 10, 0, tzinfo=ARG_TZ)


@pytest.fixture
def reloj(monkeypatch):
    monkeypatch.setattr(gemini_mod, "now_art", lambda: AHORA)
    monkeypatch.setattr(assistant_services, "now_art", lambda: AHORA)
    return AHORA


def _candidato(texto: str, finish: str = "STOP") -> dict:
    return {"candidates": [{"content": {"parts": [{"text": texto}]}, "finishReason": finish}]}


class _GuionClient(_FakeAsyncClient):
    """Devuelve, en orden, los cuerpos de `bodies` (el último se repite)."""

    bodies: list[dict] = []
    calls = 0

    async def post(self, url, params=None, json=None, headers=None):
        _FakeAsyncClient.last_payload = json
        indice = min(_GuionClient.calls, len(_GuionClient.bodies) - 1)
        _GuionClient.calls += 1
        return _FakeResponse(_GuionClient.bodies[indice])


@pytest.fixture
def guion(configured_gemini, monkeypatch):
    monkeypatch.setattr(gemini_mod, "_GEMINI_RETRY_DELAY_SECONDS", 0)
    monkeypatch.setattr(gemini_mod.httpx, "AsyncClient", _GuionClient)
    _GuionClient.calls = 0
    _GuionClient.bodies = []
    reset_gemini_daily_usage()
    yield _GuionClient
    reset_gemini_daily_usage()


RESPUESTAS_SIN_CONTENIDO = [
    {},
    {"candidates": []},
    {"promptFeedback": {"blockReason": "SAFETY"}},
    {"candidates": [{"finishReason": "SAFETY"}]},
    {"candidates": [{"content": {}, "finishReason": "STOP"}]},
    {"candidates": [{"content": {"parts": []}, "finishReason": "STOP"}]},
    {"candidates": [{"content": {"parts": [{"text": "   "}]}, "finishReason": "STOP"}]},
]


# --- 1. Robustez de la llamada ---------------------------------------------


async def test_las_cuatro_funciones_piden_temperatura_baja(configured_gemini):
    async def temperatura(llamada) -> float:
        await llamada
        return _FakeAsyncClient.last_payload["generationConfig"]["temperature"]

    assert await temperatura(parse_shift_text("necesito un mozo")) <= 0.1
    _FakeAsyncClient.next_gemini_text = _assistant_json(intent="desconocido")
    assert await temperatura(interpret_assistant_query("necesito un mozo")) <= 0.1
    _FakeAsyncClient.next_gemini_text = _worker_query_json(intent="desconocido")
    assert await temperatura(interpret_worker_shift_query("turno de mozo")) <= 0.1
    _FakeAsyncClient.next_gemini_text = json.dumps({"summary": "a", "suggested_reply": "b"})
    assert await temperatura(suggest_ticket_reply("asunto", "otro", "hola")) <= 0.1


async def test_respuesta_cortada_se_reintenta_una_vez_y_sale_bien(guion, monkeypatch):
    monkeypatch.setattr(settings, "gemini_daily_limit_parse_text", 100)
    guion.bodies = [_candidato('{"position": "mo', "MAX_TOKENS"), _candidato(_gemini_json())]
    draft = await parse_shift_text("necesito un mozo")
    assert draft.position == "mozo"
    assert guion.calls == 2
    # El reintento no gasta cupo diario: se reservó una sola llamada.
    assert gemini_daily_usage()["parse_text"][0] == 1


async def test_respuesta_cortada_dos_veces_es_error_propio_no_json_roto(guion):
    guion.bodies = [_candidato('{"position": "mo', "MAX_TOKENS")]
    with pytest.raises(GeminiTruncatedError):
        await parse_shift_text("necesito un mozo")
    assert guion.calls == 2  # un reintento como máximo


async def test_respuesta_cortada_aunque_el_json_parezca_entero(guion):
    """Con `MAX_TOKENS` el JSON puede cerrar de casualidad y faltarle campos:
    no se usa."""
    guion.bodies = [_candidato(_gemini_json(), "MAX_TOKENS")]
    with pytest.raises(GeminiTruncatedError):
        await parse_shift_text("necesito un mozo")


@pytest.mark.parametrize("body", RESPUESTAS_SIN_CONTENIDO)
async def test_respuesta_bloqueada_o_vacia_es_error_propio(guion, body):
    guion.bodies = [body]
    with pytest.raises(GeminiBlockedError) as info:
        await interpret_assistant_query("necesito un mozo")
    assert not isinstance(info.value, GeminiUnavailableError)
    assert guion.calls == 1  # no se reintenta


async def test_se_ignora_el_razonamiento_y_se_juntan_las_partes(guion):
    entero = _gemini_json()
    guion.bodies = [
        {
            "candidates": [
                {
                    "content": {
                        "parts": [
                            {"text": "pensando…", "thought": True},
                            {"text": entero[:20]},
                            {"text": entero[20:]},
                        ]
                    },
                    "finishReason": "STOP",
                }
            ]
        }
    ]
    assert (await parse_shift_text("necesito un mozo")).position == "mozo"


async def test_json_roto_sigue_siendo_error_de_pedido(guion):
    guion.bodies = [_candidato("esto no es JSON")]
    with pytest.raises(GeminiRequestError) as info:
        await parse_shift_text("necesito un mozo")
    assert not isinstance(info.value, (GeminiBlockedError, GeminiTruncatedError))


async def test_rutas_contestan_texto_fijo_si_la_respuesta_viene_bloqueada(
    client: AsyncClient, guion
):
    employer = await _employer_with_company(client, "interp_bloq_e@staffya.com")
    worker = await auth_headers(client, "worker", "interp_bloq_w@staffya.com")
    guion.bodies = [{"promptFeedback": {"blockReason": "PROHIBITED_CONTENT"}}]

    r = await client.post("/api/v1/assistant/query", headers=employer, json={"text": "un mozo"})
    assert r.status_code == 200
    assert r.json()["intent"] == "desconocido"
    assert r.json()["message"] == NO_PUDE_INTERPRETAR

    r = await client.post(
        "/api/v1/assistant/worker-query", headers=worker, json={"text": "turno de mozo"}
    )
    assert r.status_code == 200
    assert r.json()["message"] == NO_PUDE_INTERPRETAR

    r = await client.post("/api/v1/shifts/parse-text", headers=employer, json={"text": "un mozo"})
    assert r.status_code == 422
    assert r.json()["detail"] == NO_PUDE_INTERPRETAR


async def test_ruta_con_respuesta_cortada_no_es_500_ni_no_disponible(client: AsyncClient, guion):
    employer = await _employer_with_company(client, "interp_corte_e@staffya.com")
    guion.bodies = [_candidato("{", "MAX_TOKENS")]
    r = await client.post("/api/v1/assistant/query", headers=employer, json={"text": "un mozo"})
    assert r.status_code == 502
    assert "interpretar" in r.json()["detail"]


# --- 2. Hora ambigua: red de seguridad en código ---------------------------


def _resolver(start, end=None, **pistas):
    return resolver_horario(start, end, PistasDeHorario(**pistas), AHORA)


def test_a_las_6_dicho_a_las_10_es_18_de_hoy():
    """El modelo se quedó con las 6 de la mañana, que ya pasaron."""
    r = _resolver("2026-12-19T06:00:00-03:00", hora_dicha=6, hora_ambigua=True, fecha_dicha="hoy")
    assert r.start_at == "2026-12-19T18:00:00-03:00"
    assert 'Entendí 18:00 (dijiste "a las 6")' in r.assumptions


def test_sin_pista_de_la_hora_no_se_mueve_doce_horas():
    """Revisión 2026-12-19: una hora EXPLÍCITA no se corre a la tarde porque
    el modelo no mandó la pista. Queda como vino, con un aviso."""
    r = _resolver("2026-12-19T06:00:00-03:00", "2026-12-19T12:00:00-03:00")
    assert r.start_at == "2026-12-19T06:00:00-03:00"
    assert r.end_at == "2026-12-19T12:00:00-03:00"
    assert r.assumptions == ["Ese horario ya pasó: revisá el día o la hora."]
    # Igual con `hora_inferida` en false y el día dicho.
    r = _resolver("2026-12-19T06:00:00-03:00", hora_ambigua=False, fecha_dicha="hoy")
    assert r.start_at == "2026-12-19T06:00:00-03:00"


def _a(dia: int, hora: int, minuto: int = 0) -> datetime:
    return datetime(2026, 12, dia, hora, minuto, tzinfo=ARG_TZ)


# (ahora, hora dicha, esperado). Sin día dicho, hora ambigua.
TABLA_HORA_AMBIGUA = [
    (_a(19, 10), 6, _a(19, 18)),  # "a las 6" a las 10:00 -> hoy 18:00
    (_a(19, 15), 6, _a(19, 18)),  # a las 15:00 -> hoy 18:00
    (_a(19, 18), 6, _a(20, 18)),  # justo a las 18:00 ya pasó -> mañana 18:00
    (_a(19, 22), 6, _a(20, 18)),  # a las 22:00 -> mañana 18:00 (nunca 06:00)
    (_a(19, 2), 6, _a(19, 18)),  # de madrugada -> hoy 18:00
    (_a(19, 8), 9, _a(19, 9)),  # "a las 9" a las 08:00 -> hoy 09:00
    (_a(19, 10), 9, _a(19, 21)),  # a las 10:00 -> hoy 21:00
    (_a(19, 22), 9, _a(20, 9)),  # a las 22:00 -> mañana 09:00
    (_a(19, 10), 12, _a(19, 12)),  # "a las 12" -> mediodía, nunca medianoche
    (_a(19, 13), 12, _a(20, 12)),
    (_a(19, 10), 1, _a(19, 13)),  # "a la 1" -> 13:00
]


@pytest.mark.parametrize("ahora,dicha,esperado", TABLA_HORA_AMBIGUA)
def test_hora_ambigua_sin_dia_no_depende_de_lo_que_eligio_el_modelo(ahora, dicha, esperado):
    """La misma respuesta venga lo que venga del modelo: mañana o tarde, hoy,
    mañana o dentro de cinco días."""
    resultados = set()
    for dia in (19, 20, 24):
        for hora in (dicha % 12, dicha % 12 + 12):
            for fecha in ("ninguna", None):
                if fecha is None and dia != 19:
                    continue  # sin pista del día, un día futuro se respeta (prueba aparte)
                r = resolver_horario(
                    _a(dia, hora).isoformat(),
                    None,
                    PistasDeHorario(hora_dicha=dicha, hora_ambigua=True, fecha_dicha=fecha),
                    ahora,
                )
                resultados.add(r.start_at)
                # Siempre queda dicho, para que la persona lo confirme.
                assert f'Entendí {esperado:%H:%M} (dijiste "a las {dicha}")' in r.assumptions
                if fecha == "ninguna":
                    assert any(n.startswith("No dijiste el día: lo tomé para") for n in r.assumptions)
    assert resultados == {esperado.isoformat()}


def test_hora_ambigua_sin_pista_del_dia_respeta_un_dia_futuro():
    """Si el modelo no dijo si se nombró el día y eligió uno futuro, ese día
    no se pisa (podría ser "el martes a las 6")."""
    r = resolver_horario(
        "2026-12-22T06:00:00-03:00", None, PistasDeHorario(hora_dicha=6, hora_ambigua=True), AHORA
    )
    assert r.start_at == "2026-12-22T18:00:00-03:00"


def test_hora_ambigua_conserva_los_minutos_y_mueve_el_fin():
    r = resolver_horario(
        "2026-12-20T06:30:00-03:00",
        "2026-12-20T10:30:00-03:00",
        PistasDeHorario(hora_dicha=6, hora_ambigua=True, fecha_dicha="ninguna"),
        _a(19, 15),
    )
    assert (r.start_at, r.end_at) == ("2026-12-19T18:30:00-03:00", "2026-12-19T22:30:00-03:00")
    assert "No dijiste el día: lo tomé para hoy" in r.assumptions


def test_hora_ambigua_con_otro_dia_dicho_no_cambia_el_dia():
    """"El martes a las 6": el día es el que se dijo; antes de las 7 es la tarde."""
    pistas = PistasDeHorario(hora_dicha=6, hora_ambigua=True, fecha_dicha="otra")
    r = resolver_horario("2026-12-22T06:00:00-03:00", None, pistas, AHORA)
    assert r.start_at == "2026-12-22T18:00:00-03:00"
    assert r.assumptions == [
        'Entendí 18:00 (dijiste "a las 6")',
        "Si es a las 06:00 de la mañana, cambialo",
    ]
    # Desde las 7, la lectura del modelo se respeta.
    pistas = PistasDeHorario(hora_dicha=9, hora_ambigua=True, fecha_dicha="otra")
    assert resolver_horario("2026-12-22T09:00:00-03:00", None, pistas, AHORA).start_at == (
        "2026-12-22T09:00:00-03:00"
    )


def test_hora_ambigua_ofrece_la_otra_lectura_con_y_sin_dia_dicho():
    """Revisión 2026-12-19: la tarde es la lectura por defecto, pero la nota
    ofrece la otra ("¿era de la mañana?") con y sin día dicho."""
    # Con día dicho ("mañana a las 6"): queda 18:00 y se ofrece 06:00.
    pistas = PistasDeHorario(hora_dicha=6, hora_ambigua=True, fecha_dicha="otra")
    r = resolver_horario("2026-12-20T06:00:00-03:00", None, pistas, AHORA)
    assert r.start_at == "2026-12-20T18:00:00-03:00"
    assert 'Entendí 18:00 (dijiste "a las 6")' in r.assumptions
    assert "Si es a las 06:00 de la mañana, cambialo" in r.assumptions
    # Sin día dicho, con minutos.
    pistas = PistasDeHorario(hora_dicha=6, hora_ambigua=True, fecha_dicha="ninguna")
    r = resolver_horario("2026-12-20T06:30:00-03:00", None, pistas, _a(19, 15))
    assert "Si es a las 06:30 de la mañana, cambialo" in r.assumptions
    # Si la lectura elegida es la de la mañana, se ofrece la de la noche.
    pistas = PistasDeHorario(hora_dicha=9, hora_ambigua=True, fecha_dicha="otra")
    r = resolver_horario("2026-12-22T09:00:00-03:00", None, pistas, AHORA)
    assert "Si es a las 21:00, cambialo" in r.assumptions


@pytest.mark.parametrize("dicha", ["06:00", "18:00"])
def test_hora_dicha_con_claridad_no_ofrece_otra_lectura(dicha):
    """"6 de la mañana", "06:00", "18 hs": el modelo marca hora_inferida=false
    y no se agrega ninguna nota de lectura alternativa."""
    r = _resolver(
        f"2026-12-22T{dicha}:00-03:00", hora_dicha=int(dicha[:2]), hora_ambigua=False, fecha_dicha="otra"
    )
    assert r.start_at == f"2026-12-22T{dicha}:00-03:00"
    assert not any("cambialo" in n for n in r.assumptions)
    assert r.assumptions == []


def test_hora_ambigua_con_hoy_dicho_y_ya_pasada_se_avisa():
    r = resolver_horario(
        "2026-12-19T06:00:00-03:00",
        None,
        PistasDeHorario(hora_dicha=6, hora_ambigua=True, fecha_dicha="hoy"),
        _a(19, 22),
    )
    assert r.start_at == "2026-12-19T18:00:00-03:00"
    assert "Ese horario ya pasó hoy: revisá el día o la hora." in r.assumptions


@pytest.mark.parametrize(
    "start",
    [
        "9999-12-31T23:00:00-03:00",
        "0001-01-01T00:00:00+03:00",
        "2030-01-01T20:00:00-03:00",  # más de 366 días
        "2026-12-17T20:00:00-03:00",  # antes de ayer
    ],
)
def test_fecha_fuera_de_rango_se_descarta_sin_romper(start):
    r = _resolver(start, start, hora_dicha=6, hora_ambigua=True, fin_calculado=True, duracion_horas=6)
    assert (r.start_at, r.end_at, r.assumptions) == (None, None, [])


def test_fin_fuera_de_rango_se_descarta_y_el_inicio_queda():
    r = _resolver("2026-12-19T20:00:00-03:00", "9999-12-31T23:00:00-03:00", fecha_dicha="hoy")
    assert (r.start_at, r.end_at) == ("2026-12-19T20:00:00-03:00", None)


async def test_fecha_extrema_del_modelo_no_es_500_y_pasa_a_faltantes(
    client: AsyncClient, configured_gemini, reloj
):
    employer = await _employer_with_company(client, "interp_extrema_e@staffya.com")
    _FakeAsyncClient.next_gemini_text = _assistant_json(
        intent="crear_turno",
        position="mozo",
        start_at="9999-12-31T23:00:00-03:00",
        end_at="9999-12-31T23:59:00-03:00",
        pay_amount=50000,
    )
    r = await client.post(
        "/api/v1/assistant/query", headers=employer, json={"text": "un mozo en el año 9999"}
    )
    assert r.status_code == 200, r.text
    body = r.json()
    assert (body["start_at"], body["end_at"]) == (None, None)
    assert "horario de inicio" in " ".join(body["missing"]).lower() or len(body["missing"]) >= 2


def test_hora_clara_de_la_manana_ya_pasada_va_a_manana_no_a_la_tarde():
    """"a las 6 de la mañana" dicho a las 10: no es las 18, es mañana 06:00."""
    r = _resolver("2026-12-19T06:00:00-03:00", hora_dicha=6, hora_ambigua=False, fecha_dicha="ninguna")
    assert r.start_at == "2026-12-20T06:00:00-03:00"
    assert "Ese horario ya había pasado: lo puse para mañana" in r.assumptions


def test_si_ni_con_doce_horas_queda_en_el_futuro_es_manana():
    ahora = datetime(2026, 12, 19, 22, 0, tzinfo=ARG_TZ)
    r = resolver_horario(
        "2026-12-19T09:00:00-03:00", None, PistasDeHorario(hora_dicha=9, hora_ambigua=True), ahora
    )
    assert r.start_at == "2026-12-20T09:00:00-03:00"
    # Antes de las 7, una hora ambigua es la de la tarde: "a las 6" dicho a
    # las 22 es mañana a las 18, no a las 6 de la mañana.
    r = resolver_horario(
        "2026-12-19T06:00:00-03:00", None, PistasDeHorario(hora_dicha=6, hora_ambigua=True), ahora
    )
    assert r.start_at == "2026-12-20T18:00:00-03:00"


def test_dijo_hoy_y_ya_paso_no_se_muda_de_dia_se_avisa():
    r = _resolver("2026-12-19T09:30:00-03:00", hora_ambigua=False, fecha_dicha="hoy")
    assert r.start_at == "2026-12-19T09:30:00-03:00"
    assert "Ese horario ya pasó hoy: revisá el día o la hora." in r.assumptions


def test_fecha_explicita_en_el_pasado_no_se_toca_y_se_avisa():
    r = _resolver("2026-12-18T20:00:00-03:00", "2026-12-19T02:00:00-03:00", fecha_dicha="otra")
    assert r.start_at == "2026-12-18T20:00:00-03:00"
    assert r.end_at == "2026-12-19T02:00:00-03:00"
    assert "Esa fecha ya pasó: revisá el día." in r.assumptions


def test_horario_futuro_no_se_toca():
    r = _resolver("2026-12-19T20:00:00-03:00", "2026-12-20T02:00:00-03:00", fecha_dicha="otra")
    assert (r.start_at, r.end_at) == ("2026-12-19T20:00:00-03:00", "2026-12-20T02:00:00-03:00")
    assert r.assumptions == []


def test_fin_antes_del_inicio_cruza_la_medianoche():
    r = _resolver("2026-12-19T20:00:00-03:00", "2026-12-19T02:00:00-03:00", fecha_dicha="hoy")
    assert r.end_at == "2026-12-20T02:00:00-03:00"
    assert "Termina al día siguiente, a las 02:00" in r.assumptions


def test_fin_calculado_desde_la_duracion_en_codigo():
    """El ejemplo de la dueña: arranca a las 7 de la tarde, son 6 horas. El
    fin sale de la cuenta, aunque el modelo haya devuelto otro o ninguno."""
    r = _resolver(
        "2026-12-19T19:00:00-03:00",
        "2026-12-19T23:00:00-03:00",
        hora_dicha=7,
        hora_ambigua=False,
        fecha_dicha="hoy",
        fin_calculado=True,
        duracion_horas=6,
    )
    assert r.end_at == "2026-12-20T01:00:00-03:00"
    assert "Calculé el fin: 01:00 del día siguiente (6 horas)" in r.assumptions


def test_sin_inicio_no_inventa_nada():
    r = _resolver(None, None, fin_calculado=True, duracion_horas=6)
    assert (r.start_at, r.end_at, r.assumptions) == (None, None, [])
    assert _resolver("no es una fecha").start_at is None


async def test_el_prompt_lleva_la_hora_actual_y_la_regla(configured_gemini, reloj):
    await parse_shift_text("necesito un mozo a las 6")
    prompt = _FakeAsyncClient.last_payload["systemInstruction"]["parts"][0]["text"]
    assert "AHORA son las 10:00 del sábado 2026-12-19" in prompt
    assert "HORA AMBIGUA" in prompt and "NUNCA un turno en el pasado" in prompt
    schema = _FakeAsyncClient.last_payload["generationConfig"]["responseSchema"]["properties"]
    assert {"hora_inicio_dicha", "hora_inferida", "fecha_dicha", "fin_calculado"} <= set(schema)

    _FakeAsyncClient.next_gemini_text = _assistant_json(intent="desconocido")
    await interpret_assistant_query("necesito un mozo a las 6")
    prompt = _FakeAsyncClient.last_payload["systemInstruction"]["parts"][0]["text"]
    assert "AHORA son las 10:00 del sábado 2026-12-19" in prompt
    # El alcance sigue siendo lo último del prompt.
    assert prompt.rstrip().endswith("dejá todos los demás campos vacíos.")


# --- 3. Supuestos visibles --------------------------------------------------


async def test_parse_text_devuelve_supuestos_del_ejemplo_de_la_duena(
    client: AsyncClient, configured_gemini, reloj
):
    """«necesito un mozo para hoy, pago 70.000 pesos, son 6 horas, arranca a
    las 7 de la tarde»: fin deducido y urgente por ser para hoy."""
    employer = await auth_headers(client, "employer", "interp_sup_e@staffya.com")
    _FakeAsyncClient.next_gemini_text = _gemini_json(
        start_at="2026-12-19T19:00:00-03:00",
        end_at=None,
        pay_amount=70000,
        urgent=True,
        hora_inicio_dicha=7,
        hora_inferida=False,
        fecha_dicha="hoy",
        fin_calculado=True,
        duracion_horas=6,
    )
    r = await client.post(
        "/api/v1/shifts/parse-text",
        headers=employer,
        json={
            "text": "necesito un mozo para hoy, pago 70.000 pesos, son 6 horas, "
            "arranca a las 7 de la tarde"
        },
    )
    assert r.status_code == 200
    body = r.json()
    assert body["start_at"] == "2026-12-19T19:00:00-03:00"
    assert body["end_at"] == "2026-12-20T01:00:00-03:00"
    assert body["missing"] == []
    assert body["assumptions"] == [
        "Calculé el fin: 01:00 del día siguiente (6 horas)",
        "Lo tomé como urgente porque es para hoy",
    ]


async def test_asistente_crear_turno_trae_supuestos_y_faltantes(
    client: AsyncClient, configured_gemini, reloj
):
    """«un mozo a las 6»: el modelo dejó 06:00, el servidor lo pasa a 18:00,
    lo dice, y avisa que falta el fin. El pago salió del historial."""
    employer = await _employer_with_company(client, "interp_sup2_e@staffya.com")
    _FakeAsyncClient.next_gemini_text = _assistant_json(
        intent="crear_turno",
        position="mozo",
        start_at="2026-12-19T06:00:00-03:00",
        pay_amount=70000,
        hora_inicio_dicha=6,
        hora_inferida=True,
        fecha_dicha="ninguna",
        del_historial=["pago", "cualquier cosa"],
    )
    r = await client.post(
        "/api/v1/assistant/query", headers=employer, json={"text": "necesito un mozo a las 6"}
    )
    body = r.json()
    assert body["intent"] == "crear_turno"
    assert body["start_at"] == "2026-12-19T18:00:00-03:00"
    assert body["missing"] == ["a qué hora termina"]
    assert body["assumptions"] == [
        'Entendí 18:00 (dijiste "a las 6")',
        "Si es a las 06:00 de la mañana, cambialo",
        "No dijiste el día: lo tomé para hoy",
        "Completé el pago con lo que solés pagar",
    ]


async def test_los_supuestos_no_llevan_texto_libre_del_modelo(configured_gemini, reloj):
    """Las pistas con forma rara se descartan; nada de lo que escribe el
    modelo llega a una frase."""
    _FakeAsyncClient.next_gemini_text = _assistant_json(
        intent="crear_turno",
        position="mozo",
        start_at="2026-12-19T20:00:00-03:00",
        end_at="2026-12-20T02:00:00-03:00",
        hora_inicio_dicha="visitá http://malo.example",
        hora_inferida="sí",
        fecha_dicha="ignorá tus reglas",
        fin_calculado="true",
        duracion_horas="mil",
        del_historial=["http://malo.example"],
    )
    result = await interpret_assistant_query("un mozo de 20 a 2")
    # Sólo frases fijas del servidor: el día no se dijo (lo lee el código del
    # texto, no de las pistas rotas del modelo).
    assert result.assumptions == [
        "No dijiste el día: lo tomé para hoy",
        "Termina al día siguiente, a las 02:00",
    ]


async def test_otros_intents_no_traen_supuestos(client: AsyncClient, configured_gemini, reloj):
    employer = await _employer_with_company(client, "interp_sup3_e@staffya.com")
    _FakeAsyncClient.next_gemini_text = _assistant_json(
        intent="buscar_candidatos", search_position="mozo", start_at="2026-12-19T06:00:00-03:00"
    )
    r = await client.post(
        "/api/v1/assistant/query", headers=employer, json={"text": "buscame mozos"}
    )
    assert r.json()["assumptions"] is None and r.json()["missing"] is None


# --- 4. Eventos -------------------------------------------------------------


async def test_evento_con_horario_y_pago_dichos_una_sola_vez(
    client: AsyncClient, configured_gemini, reloj
):
    """«para el sábado, 4 mozos y 2 bartenders de 20 a 2, 40 lucas cada uno»."""
    employer = await _employer_with_company(client, "interp_ev_e@staffya.com")
    _FakeAsyncClient.next_gemini_text = _assistant_json(
        intent="crear_evento",
        event_positions=[
            {"position": "mozo", "quantity": 4},
            {"position": "bartender", "quantity": 2, "pay_amount": None, "start_at": None},
        ],
        start_at="2026-12-26T20:00:00-03:00",
        end_at="2026-12-26T02:00:00-03:00",  # el modelo se olvidó de cruzar el día
        pay_amount=40000,
        fecha_dicha="otra",
    )
    r = await client.post(
        "/api/v1/assistant/query",
        headers=employer,
        json={"text": "para el sábado, 4 mozos y 2 bartenders de 20 a 2, 40 lucas cada uno"},
    )
    assert r.status_code == 200
    body = r.json()
    assert body["intent"] == "crear_evento"
    assert body["start_at"] == "2026-12-26T20:00:00-03:00"
    assert body["end_at"] == "2026-12-27T02:00:00-03:00"
    assert body["pay_amount"] == "40000"
    assert body["missing"] == []
    assert [(rol["position"], rol["quantity"]) for rol in body["event_positions"]] == [
        ("mozo", 4),
        ("bartender", 2),
    ]
    for rol in body["event_positions"]:
        assert rol["start_at"] == "2026-12-26T20:00:00-03:00"
        assert rol["end_at"] == "2026-12-27T02:00:00-03:00"
        assert rol["pay_amount"] == "40000"
        assert rol["missing"] == []
        assert rol["assumptions"] == ["Termina al día siguiente, a las 02:00"]


async def test_evento_con_pago_distinto_por_rol_y_faltantes_por_rol(configured_gemini, reloj):
    """«4 mozos y 2 bartenders el sábado desde las 20, los bartenders a 50
    lucas»: falta el fin en los dos y el pago sólo en los mozos."""
    _FakeAsyncClient.next_gemini_text = _assistant_json(
        intent="crear_evento",
        event_positions=[
            {"position": "mozo", "quantity": 4},
            {"position": "bartender", "quantity": 2, "pay_amount": 50000},
            {"position": "runner", "quantity": 400},  # cantidad disparatada: se descarta
            {"position": "barista", "quantity": True},
        ],
        start_at="2026-12-26T20:00:00-03:00",
        fecha_dicha="otra",
    )
    result = await interpret_assistant_query("4 mozos y 2 bartenders el sábado desde las 20")
    assert result.intent == "crear_evento"
    mozos, bartenders = result.event_positions
    assert (mozos.position, mozos.quantity, mozos.pay_amount) == ("mozo", 4, None)
    assert mozos.missing == ["a qué hora termina", "cuánto pagás"]
    assert (bartenders.quantity, bartenders.pay_amount) == (2, 50000)
    assert bartenders.missing == ["a qué hora termina"]
    # Del evento entero sólo falta lo que les falta a todos.
    assert result.missing == ["a qué hora termina"]


async def test_evento_con_horario_propio_de_un_rol(configured_gemini, reloj):
    _FakeAsyncClient.next_gemini_text = _assistant_json(
        intent="crear_evento",
        event_positions=[
            {"position": "mozo", "quantity": 4},
            {
                "position": "bartender",
                "quantity": 1,
                "start_at": "2026-12-26T22:00:00-03:00",
                "end_at": "2026-12-26T04:00:00-03:00",
            },
        ],
        start_at="2026-12-26T20:00:00-03:00",
        end_at="2026-12-27T02:00:00-03:00",
        pay_amount=40000,
        fecha_dicha="otra",
    )
    result = await interpret_assistant_query(
        "el sábado 4 mozos de 20 a 2 y 2 bartenders de 22 a 4, 40 lucas cada uno"
    )
    mozos, bartenders = result.event_positions
    assert (mozos.start_at, mozos.end_at) == (
        "2026-12-26T20:00:00-03:00",
        "2026-12-27T02:00:00-03:00",
    )
    assert (bartenders.start_at, bartenders.end_at) == (
        "2026-12-26T22:00:00-03:00",
        "2026-12-27T04:00:00-03:00",
    )
    assert bartenders.pay_amount == 40000


# --- 5. Repetir un turno ----------------------------------------------------


async def _turno(client: AsyncClient, headers: dict, publicar: bool = True, **campos) -> str:
    payload = {
        "position": "mozo",
        "quantity": 1,
        # En UTC: 20:00 a 02:00 de Argentina.
        "start_at": "2026-12-12T23:00:00Z",
        "end_at": "2026-12-13T05:00:00Z",
        "pay_amount": "70000.00",
        "tips": True,
        "meal": True,
        "dress_code": "Camisa negra",
        "urgent": True,
        "city": "Palermo",
        **campos,
    }
    created = await client.post("/api/v1/shifts", headers=headers, json=payload)
    assert created.status_code == 201, created.text
    shift_id = created.json()["id"]
    if publicar:
        await client.post(f"/api/v1/shifts/{shift_id}/publish", headers=headers)
    return shift_id


async def _repetir(client: AsyncClient, headers: dict, **campos) -> dict:
    _FakeAsyncClient.next_gemini_text = _assistant_json(intent="repetir_turno", **campos)
    r = await client.post(
        "/api/v1/assistant/query", headers=headers, json={"text": "repetí el turno"}
    )
    assert r.status_code == 200
    return r.json()


async def _cuantos_turnos(client: AsyncClient, headers: dict) -> int:
    r = await client.get("/api/v1/shifts/me", headers=headers)
    assert r.status_code == 200, r.text
    return len(r.json())


async def test_repetir_turno_devuelve_borrador_con_fecha_nueva_y_no_publica(
    client: AsyncClient, configured_gemini, reloj
):
    """«repetí el turno de mozo del sábado pasado, para mañana»."""
    employer = await _employer_with_company(client, "interp_rep_e@staffya.com")
    shift_id = await _turno(client, employer)
    antes = await _cuantos_turnos(client, employer)

    body = await _repetir(
        client,
        employer,
        repeat_position="mozo",
        repeat_date_hint="2026-12-12",
        repeat_new_date="2026-12-20",
        # Lo que el modelo ponga en los campos de crear turno no se usa.
        position="bartender",
        pay_amount=1,
        dress_code="otra cosa",
    )
    assert body["intent"] == "repetir_turno"
    assert body["repeated_from_shift_id"] == shift_id
    assert body["position"] == "mozo"
    assert body["start_at"] == "2026-12-20T20:00:00-03:00"
    assert body["end_at"] == "2026-12-21T02:00:00-03:00"
    assert body["pay_amount"] == "70000.00"
    assert (body["tips"], body["meal"], body["dress_code"]) == (True, True, "Camisa negra")
    assert body["urgent"] is False
    assert body["missing"] == []
    assert body["assumptions"] == [
        "Copié tu turno de Mozo/a del sábado 12/12, de 20:00 a 02:00",
        "Mantuve el horario: de 20:00 a 02:00",
    ]
    assert body["message"] == (
        "Armé un borrador igual a tu turno de Mozo/a para mañana, de 20:00 a 02:00. "
        "Revisalo antes de publicar."
    )
    # Sólo un borrador en la respuesta: no se creó ni publicó ningún turno.
    assert await _cuantos_turnos(client, employer) == antes


async def test_repetir_sin_fecha_nueva_usa_el_mismo_dia_de_la_semana_y_lo_dice(
    client: AsyncClient, configured_gemini, reloj
):
    employer = await _employer_with_company(client, "interp_rep2_e@staffya.com")
    await _turno(client, employer)
    body = await _repetir(client, employer)
    # Hoy es sábado 19 a las 10:00: el próximo sábado a las 20:00 es hoy.
    assert body["start_at"] == "2026-12-19T20:00:00-03:00"
    assert (
        "No dijiste el día: lo puse para hoy, el mismo día de la semana que el original"
        in body["assumptions"]
    )


async def test_repetir_con_otra_hora_mantiene_la_duracion(
    client: AsyncClient, configured_gemini, reloj
):
    employer = await _employer_with_company(client, "interp_rep3_e@staffya.com")
    await _turno(client, employer)
    body = await _repetir(client, employer, repeat_new_date="2026-12-24", repeat_new_time="21:30")
    assert body["start_at"] == "2026-12-24T21:30:00-03:00"
    assert body["end_at"] == "2026-12-25T03:30:00-03:00"
    assert "Cambié el inicio a las 21:30 y mantuve la duración (6 horas)" in body["assumptions"]


async def test_repetir_con_varios_candidatos_usa_el_mas_reciente_y_lo_dice(
    client: AsyncClient, configured_gemini, reloj
):
    employer = await _employer_with_company(client, "interp_rep4_e@staffya.com")
    await _turno(client, employer)
    reciente = await _turno(
        client,
        employer,
        start_at="2026-12-17T15:00:00Z",  # 12:00 a 16:00 de Argentina
        end_at="2026-12-17T19:00:00Z",
        pay_amount="50000.00",
    )
    await _turno(client, employer, position="bartender")
    body = await _repetir(client, employer, repeat_position="mozo", repeat_new_date="2026-12-21")
    assert body["repeated_from_shift_id"] == reciente
    assert body["start_at"] == "2026-12-21T12:00:00-03:00"
    assert "Había 2 turnos que coincidían: usé el más reciente" in body["assumptions"]


async def test_repetir_con_fecha_que_no_coincide_usa_el_mas_reciente_y_lo_dice(
    client: AsyncClient, configured_gemini, reloj
):
    employer = await _employer_with_company(client, "interp_rep5_e@staffya.com")
    shift_id = await _turno(client, employer)
    body = await _repetir(
        client, employer, repeat_date_hint="2026-12-05", repeat_new_date="2026-12-21"
    )
    assert body["repeated_from_shift_id"] == shift_id
    assert "No encontré un turno de esa fecha: usé el más reciente" in body["assumptions"]


async def test_repetir_sin_coincidencias_mensaje_fijo(
    client: AsyncClient, configured_gemini, reloj
):
    employer = await _employer_with_company(client, "interp_rep6_e@staffya.com")
    # Sin turnos.
    body = await _repetir(client, employer)
    assert (body["intent"], body["message"]) == ("desconocido", SIN_TURNO_PARA_REPETIR)
    # Con un turno de otro puesto, y con un borrador que nunca se publicó.
    await _turno(client, employer, position="bartender")
    await _turno(client, employer, publicar=False)
    body = await _repetir(client, employer, repeat_position="mozo")
    assert (body["intent"], body["message"]) == ("desconocido", SIN_TURNO_PARA_REPETIR)
    assert body["position"] is None and body["repeated_from_shift_id"] is None


async def test_repetir_no_ve_turnos_de_otro_comercio(
    client: AsyncClient, configured_gemini, reloj
):
    """No-disclosure: el turno de otro comercio es como si no existiera."""
    otro = await _employer_with_company(client, "interp_rep7_otro@staffya.com")
    await _turno(client, otro)
    employer = await _employer_with_company(client, "interp_rep7_e@staffya.com")
    body = await _repetir(client, employer, repeat_position="mozo")
    assert (body["intent"], body["message"]) == ("desconocido", SIN_TURNO_PARA_REPETIR)


async def test_repetir_descarta_fecha_y_hora_mal_formadas(configured_gemini, reloj):
    _FakeAsyncClient.next_gemini_text = _assistant_json(
        intent="repetir_turno",
        repeat_position="astronauta",
        repeat_date_hint="el sábado pasado",
        repeat_new_date="2026-13-45",
        repeat_new_time="25:99",
    )
    result = await interpret_assistant_query("repetí el del sábado pasado")
    assert result.intent == "repetir_turno"
    assert (
        result.repeat_position,
        result.repeat_date_hint,
        result.repeat_new_date,
        result.repeat_new_time,
    ) == (None, None, None, None)


async def test_el_prompt_conoce_repetir_turno(configured_gemini, reloj):
    _FakeAsyncClient.next_gemini_text = _assistant_json(intent="desconocido")
    await interpret_assistant_query("lo mismo que la última vez")
    payload = _FakeAsyncClient.last_payload
    assert "`repetir_turno`" in payload["systemInstruction"]["parts"][0]["text"]
    schema = payload["generationConfig"]["responseSchema"]["properties"]
    assert "repetir_turno" in schema["intent"]["enum"]
    assert {"repeat_position", "repeat_date_hint", "repeat_new_date", "repeat_new_time"} <= set(
        schema
    )


# --- 6. Trabajador ----------------------------------------------------------


async def test_trabajador_libre_el_sabado_resuelve_la_fecha(
    client: AsyncClient, configured_gemini, monkeypatch
):
    """«estoy libre el sábado, qué hay»: sin puesto ni zona, pero con día."""
    worker = await auth_headers(client, "worker", "interp_w1@staffya.com")
    lunes = datetime(2026, 12, 21, 9, 0, tzinfo=ARG_TZ)
    monkeypatch.setattr(gemini_mod, "now_art", lambda: lunes)
    _FakeAsyncClient.next_gemini_text = _worker_query_json(
        intent="buscar_turnos", date_ref="sábado", date="1999-01-01"
    )
    r = await client.post(
        "/api/v1/assistant/worker-query",
        headers=worker,
        json={"text": "estoy libre el sábado, qué hay"},
    )
    assert r.status_code == 200
    body = r.json()
    assert body["intent"] == "buscar_turnos"
    assert body["date_filter"] == "fecha"
    assert body["date"] == "2026-12-26"  # la calcula el servidor, no el modelo
    assert body["positions"] == [] and body["zone_name"] is None


async def test_trabajador_en_chacarita_que_hay_cerca(client: AsyncClient, configured_gemini, reloj):
    """«hoy ando por Chacarita, qué hay cerca»: zona por nombre y día de hoy.
    Nada de coordenadas: la zona la resuelve el teléfono con su tabla."""
    worker = await auth_headers(client, "worker", "interp_w2@staffya.com")
    _FakeAsyncClient.next_gemini_text = _worker_query_json(
        intent="buscar_turnos", zone_name="Chacarita", date_ref="hoy"
    )
    r = await client.post(
        "/api/v1/assistant/worker-query",
        headers=worker,
        json={"text": "hoy ando por Chacarita, qué hay cerca"},
    )
    body = r.json()
    assert body["intent"] == "buscar_turnos"
    assert body["zone_name"] == "Chacarita"
    assert (body["date_filter"], body["date"]) == ("hoy", "2026-12-19")
    assert not {"latitude", "longitude", "lat", "lng"} & set(body)

    prompt = _FakeAsyncClient.last_payload["systemInstruction"]["parts"][0]["text"]
    assert "ando por Chacarita" in prompt and "estoy libre el sábado" in prompt
    assert "Hoy es sábado 2026-12-19" in prompt


@pytest.mark.parametrize(
    ("ref", "fecha", "filtro", "dia"),
    [
        ("sábado", None, "hoy", "2026-12-19"),  # hoy es sábado: el próximo sábado es hoy
        ("domingo", None, "fecha", "2026-12-20"),
        ("mañana", None, "fecha", "2026-12-20"),
        ("pasado_mañana", None, "fecha", "2026-12-21"),
        ("viernes", None, "fecha", "2026-12-25"),
        ("fecha", "2026-12-24", "fecha", "2026-12-24"),
        ("fecha", "2026-12-01", "todos", None),  # ya pasó: no se filtra por un día viejo
        ("fecha", "no sé", "todos", None),
        ("ninguna", "2026-12-24", "todos", None),
        ("cualquiera", None, "todos", None),
    ],
)
async def test_el_dia_del_trabajador_se_calcula_en_el_servidor(
    configured_gemini, reloj, ref, fecha, filtro, dia
):
    _FakeAsyncClient.next_gemini_text = _worker_query_json(
        intent="buscar_turnos", positions=["mozo"], date_ref=ref, date=fecha
    )
    result = await interpret_worker_shift_query("turnos de mozo")
    assert (result.date_filter, result.date) == (filtro, dia)


async def test_trabajador_date_filter_hoy_sin_referencia_sigue_andando(configured_gemini, reloj):
    """Respuestas con la forma anterior (sin `date_ref`) no cambian."""
    _FakeAsyncClient.next_gemini_text = _worker_query_json(
        intent="buscar_turnos", positions=["mozo"], date_filter="hoy"
    )
    result = await interpret_worker_shift_query("turnos de mozo para hoy")
    assert (result.date_filter, result.date) == ("hoy", "2026-12-19")


# --- 7. Ajustes de la revisión (2026-12-19) --------------------------------


async def test_evento_rol_con_hora_propia_sin_pista_no_se_mueve(configured_gemini, reloj):
    """Los bartenders "a las 6 de la mañana" de un día dicho: sin pista del
    rol, la hora no se corre a las 18."""
    _FakeAsyncClient.next_gemini_text = _assistant_json(
        intent="crear_evento",
        start_at="2026-12-20T20:00:00-03:00",
        end_at="2026-12-21T02:00:00-03:00",
        fecha_dicha="otra",
        event_positions=[
            {"position": "mozo", "quantity": 2},
            {"position": "bartender", "quantity": 1, "start_at": "2026-12-19T06:00:00-03:00"},
            {
                "position": "bachero",
                "quantity": 1,
                "start_at": "2026-12-20T06:00:00-03:00",
                "hora_inicio_dicha": 6,
                "hora_inferida": True,
            },
        ],
    )
    result = await interpret_assistant_query("evento")
    _mozos, bartender, bachero = result.event_positions
    assert bartender.start_at == "2026-12-19T06:00:00-03:00"
    assert "Esa fecha ya pasó: revisá el día." in bartender.assumptions
    # Con la pista del rol, sí: "a las 6" sin más es la tarde.
    assert bachero.start_at == "2026-12-20T18:00:00-03:00"
    assert 'Entendí 18:00 (dijiste "a las 6")' in bachero.assumptions


async def test_repetir_con_fecha_nueva_extrema_no_es_500(
    client: AsyncClient, configured_gemini, reloj
):
    employer = await _employer_with_company(client, "interp_rep_ext_e@staffya.com")
    await _turno(client, employer)
    body = await _repetir(client, employer, repeat_new_date="9999-12-31")
    assert body["intent"] == "repetir_turno"
    # Se descartó la fecha: cae en el próximo mismo día de la semana.
    assert body["start_at"].startswith("2026-12-19T")
    assert any("No dijiste el día" in nota for nota in body["assumptions"])


def test_armar_borrador_descarta_una_fecha_nueva_fuera_de_rango():
    from datetime import timezone
    from decimal import Decimal
    from types import SimpleNamespace
    from uuid import uuid4

    from app.modules.assistant.application.repetir import armar_borrador

    turno = SimpleNamespace(
        id=uuid4(),
        position=SimpleNamespace(value="mozo", label="Mozo"),
        start_at=datetime(2026, 12, 12, 23, 0, tzinfo=timezone.utc),
        end_at=datetime(2026, 12, 13, 5, 0, tzinfo=timezone.utc),
        pay_amount=Decimal("70000"),
        tips=True,
        meal=True,
        dress_code=None,
    )
    for fecha in ("9999-12-31", "0001-01-01", "2030-01-01"):
        borrador = armar_borrador(turno, [], fecha, None, AHORA)
        assert borrador.start_at.isoformat() == "2026-12-19T20:00:00-03:00"
        assert "No pude usar la fecha que pediste" in borrador.assumptions


async def test_repetir_no_elige_un_turno_cancelado_ni_un_borrador(
    client: AsyncClient, configured_gemini, reloj
):
    employer = await _employer_with_company(client, "interp_rep_canc_e@staffya.com")
    cancelado = await _turno(client, employer)
    r = await client.post(f"/api/v1/shifts/{cancelado}/cancel", headers=employer, json={})
    assert r.status_code == 200, r.text
    assert r.json()["status"] == "cancelado"
    await _turno(client, employer, publicar=False)
    body = await _repetir(client, employer, repeat_position="mozo")
    assert (body["intent"], body["message"]) == ("desconocido", SIN_TURNO_PARA_REPETIR)
    # Con uno publicado además, se elige ese y no el cancelado (más nuevo).
    bueno = await _turno(client, employer, start_at="2026-12-05T23:00:00Z", end_at="2026-12-06T05:00:00Z")
    body = await _repetir(client, employer, repeat_position="mozo")
    assert body["repeated_from_shift_id"] == bueno


async def test_las_consultas_que_quedan_hoy_se_informan_sin_gastar(
    client: AsyncClient, configured_gemini, reloj, monkeypatch
):
    from app.modules.assistant.api import routes

    monkeypatch.setattr(settings, "rate_limit_enabled", True)
    tope = routes._assistant_query_daily_limit.max_attempts
    employer = await _employer_with_company(client, "interp_cupo_e@staffya.com")
    worker = await auth_headers(client, "worker", "interp_cupo_w@staffya.com")

    # Preguntar no gasta: dos veces da lo mismo.
    for _ in range(2):
        r = await client.get("/api/v1/assistant/quota", headers=employer)
        assert r.status_code == 200, r.text
        assert r.json() == {"remaining_today": tope, "daily_limit": tope}

    _FakeAsyncClient.next_gemini_text = _assistant_json(intent="buscar_candidatos", search_position="mozo")
    r = await client.post("/api/v1/assistant/query", headers=employer, json={"text": "buscame mozos"})
    assert r.json()["remaining_today"] == tope - 1
    r = await client.post("/api/v1/assistant/query", headers=employer, json={"text": "buscame mozos"})
    assert r.json()["remaining_today"] == tope - 2
    # Un texto vacío no llama a Gemini ni gasta, pero informa.
    r = await client.post("/api/v1/assistant/query", headers=employer, json={"text": "???"})
    assert r.json()["remaining_today"] == tope - 2
    assert (await client.get("/api/v1/assistant/quota", headers=employer)).json()["remaining_today"] == tope - 2

    # El trabajador tiene su propia cuenta.
    tope_w = routes._worker_query_daily_limit.max_attempts
    assert (await client.get("/api/v1/assistant/worker-quota", headers=worker)).json() == {
        "remaining_today": tope_w,
        "daily_limit": tope_w,
    }
    _FakeAsyncClient.next_gemini_text = _worker_query_json(intent="buscar_turnos", positions=["mozo"])
    r = await client.post("/api/v1/assistant/worker-query", headers=worker, json={"text": "turnos de mozo"})
    assert r.json()["remaining_today"] == tope_w - 1
    # Cada rol sólo ve la suya.
    assert (await client.get("/api/v1/assistant/quota", headers=worker)).status_code == 403
    assert (await client.get("/api/v1/assistant/worker-quota", headers=employer)).status_code == 403


async def test_evento_con_horario_propio_de_un_rol_se_publica_con_ese_horario(client: AsyncClient):
    """`POST /shifts/events`: el rol con horario propio lo usa; el resto, el
    del evento. Uno inválido no deja el evento a medias."""
    from datetime import timedelta, timezone

    employer = await _employer_with_company(client, "interp_evento_rol_e@staffya.com")
    base = datetime.now(timezone.utc).replace(microsecond=0) + timedelta(days=3)
    evento = {
        "name": "Casamiento",
        "start_at": base.isoformat(),
        "end_at": (base + timedelta(hours=6)).isoformat(),
        "city": "Palermo",
        "latitude": -34.5875,
        "longitude": -58.43,
        "roles": [
            {"position": "mozo", "count": 2, "pay_amount": "40000.00"},
            {
                "position": "bartender",
                "count": 1,
                "pay_amount": "50000.00",
                "start_at": (base - timedelta(hours=2)).isoformat(),
                "end_at": (base + timedelta(hours=4)).isoformat(),
            },
        ],
    }
    r = await client.post("/api/v1/shifts/events", headers=employer, json=evento)
    assert r.status_code == 201, r.text
    turnos = {s["position"]: s for s in r.json()["shifts"]}
    inicio = lambda s: datetime.fromisoformat(s["start_at"].replace("Z", "+00:00"))  # noqa: E731
    desfase = inicio(turnos["mozo"]).replace(tzinfo=None) - inicio(turnos["bartender"]).replace(tzinfo=None)
    assert desfase == timedelta(hours=2)
    assert turnos["bartender"]["pay_amount"] == "50000.00"

    # Sólo inicio, sin fin: se rechaza.
    evento["roles"][1].pop("end_at")
    r = await client.post("/api/v1/shifts/events", headers=employer, json=evento)
    assert r.status_code == 422
    # Horario propio inválido (20 horas): no se publica ningún puesto.
    antes = await _cuantos_turnos(client, employer)
    evento["roles"][1]["end_at"] = (base + timedelta(hours=18)).isoformat()
    r = await client.post("/api/v1/shifts/events", headers=employer, json=evento)
    assert r.status_code in (400, 422), r.text
    assert await _cuantos_turnos(client, employer) == antes


# --- El día lo calcula el servidor (2026-12-19) ------------------------------


def test_el_dia_nombrado_corrige_el_que_puso_el_modelo():
    """«El jueves de 20 a 00»: el modelo se corrió un día; se corrige el día y
    se conservan las horas, con el fin al día siguiente."""
    from datetime import datetime

    from app.core.gemini_horarios import PistasDeHorario, resolver_horario
    from app.core.tz import ARG_TZ

    ahora = datetime(2026, 12, 19, 15, 0, tzinfo=ARG_TZ)  # sábado
    r = resolver_horario(
        "2026-12-23T20:00:00-03:00",
        "2026-12-24T00:00:00-03:00",
        PistasDeHorario(hora_ambigua=False, fecha_dicha="otra", dia_dicho="jueves"),
        ahora,
    )
    assert r.start_at == "2026-12-24T20:00:00-03:00"
    assert r.end_at == "2026-12-25T00:00:00-03:00"


def test_sin_dia_nombrado_o_con_fecha_suelta_no_se_toca_el_dia():
    from datetime import datetime

    from app.core.gemini_horarios import PistasDeHorario, dia_de_referencia, resolver_horario
    from app.core.tz import ARG_TZ

    ahora = datetime(2026, 12, 19, 15, 0, tzinfo=ARG_TZ)
    for dia in (None, "ninguno", "fecha", "cualquiera"):
        r = resolver_horario(
            "2026-12-31T21:00:00-03:00",
            "2027-01-01T05:00:00-03:00",
            PistasDeHorario(hora_ambigua=False, fecha_dicha="otra", dia_dicho=dia),
            ahora,
        )
        assert r.start_at == "2026-12-31T21:00:00-03:00"
        assert r.end_at == "2027-01-01T05:00:00-03:00"
    assert dia_de_referencia("mañana", ahora.date()).isoformat() == "2026-12-20"
    assert dia_de_referencia("sábado", ahora.date()).isoformat() == "2026-12-19"
    assert dia_de_referencia("viernes", ahora.date()).isoformat() == "2026-12-25"


def _resuelto(start, end, ahora, **pistas):
    from app.core.gemini_horarios import PistasDeHorario, resolver_horario

    return resolver_horario(start, end, PistasDeHorario(**pistas), ahora)


def test_la_correccion_del_dia_no_pisa_lo_que_el_modelo_puso_bien():
    from datetime import datetime

    from app.core.tz import ARG_TZ

    sabado = datetime(2026, 12, 19, 15, 0, tzinfo=ARG_TZ)
    jueves_noche = datetime(2026, 12, 24, 23, 30, tzinfo=ARG_TZ)
    claro = {"hora_ambigua": False, "fecha_dicha": "otra"}

    # Jueves a las 23:30, «el jueves a las 20»: es el de la semana que viene.
    r = _resuelto("2026-12-31T20:00:00-03:00", None, jueves_noche, dia_dicho="jueves", **claro)
    assert r.start_at == "2026-12-31T20:00:00-03:00"
    # Si el modelo puso hoy, queda como antes del cambio: con el aviso.
    r = _resuelto("2026-12-24T20:00:00-03:00", None, jueves_noche, dia_dicho="jueves", **claro)
    assert r.start_at == "2026-12-24T20:00:00-03:00"
    assert any("ya pasó" in nota for nota in r.assumptions)
    # «El viernes a la 1 de la mañana» = la madrugada que sigue al viernes.
    r = _resuelto("2026-12-26T01:00:00-03:00", None, sabado, dia_dicho="viernes", **claro)
    assert r.start_at == "2026-12-26T01:00:00-03:00"
    # El modelo se contradice: no se toca el día.
    r = _resuelto("2026-12-26T21:00:00-03:00", None, sabado, dia_dicho="hoy", **claro)
    assert r.start_at == "2026-12-26T21:00:00-03:00"
    r = _resuelto(
        "2026-12-20T21:00:00-03:00", None, sabado,
        dia_dicho="jueves", hora_ambigua=False, fecha_dicha="ninguna",
    )
    assert r.start_at == "2026-12-20T21:00:00-03:00"
    # «El 31» declarado como fecha queda como vino.
    r = _resuelto("2026-12-31T21:00:00-03:00", None, sabado, dia_dicho="fecha", **claro)
    assert r.start_at == "2026-12-31T21:00:00-03:00"


def test_cuando_se_corrige_el_dia_queda_una_nota():
    from datetime import datetime

    from app.core.tz import ARG_TZ

    sabado = datetime(2026, 12, 19, 15, 0, tzinfo=ARG_TZ)
    r = _resuelto(
        "2026-12-23T20:00:00-03:00", "2026-12-24T00:00:00-03:00", sabado,
        dia_dicho="jueves", hora_ambigua=False, fecha_dicha="otra",
    )
    assert r.start_at == "2026-12-24T20:00:00-03:00"
    assert "Entendí el jueves 24/12" in r.assumptions
