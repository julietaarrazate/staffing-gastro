"""Cadena de modelos de Gemini (2026-12-19): con `GEMINI_FALLBACK_MODELS`, un
429 de cupo diario o un 404 (modelo dado de baja) pasa al siguiente modelo sin
gastar reintentos; una ráfaga se reintenta primero en el mismo modelo; la marca
de «agotado» vence; sin reserva todo sigue igual. Todo con httpx mockeado:
nunca se llama a la API real."""

import json
from datetime import UTC, datetime, timedelta

import pytest

import app.core.gemini as gemini_mod
from app.core.config import Settings, settings
from app.core.gemini import (
    GeminiUnavailableError,
    _call_gemini,
    gemini_models_in_use,
    reset_gemini_daily_usage,
    reset_gemini_model_state,
)

pytestmark = pytest.mark.asyncio

OK_TEXT = json.dumps({"hola": "mundo"})
DIARIO = '{"error":{"code":429,"details":[{"violations":[{"quotaId":"GenerateRequestsPerDayPerProjectPerModel-FreeTier"}]}]}}'
POR_MINUTO = '{"error":{"code":429,"details":[{"violations":[{"quotaId":"GenerateRequestsPerMinutePerProjectPerModel"}]}]}}'


class _Resp:
    def __init__(self, status: int, text: str = ""):
        self.status_code = status
        self.text = text

    def raise_for_status(self) -> None:
        if self.status_code >= 400:
            raise RuntimeError(f"HTTP {self.status_code}")

    def json(self) -> dict:
        return {"candidates": [{"content": {"parts": [{"text": OK_TEXT}]}}]}


class _Cliente:
    """`respuestas[modelo]` = lista de (status, texto) que se van consumiendo;
    la última se repite. Anota en `llamadas` el modelo de cada pedido."""

    respuestas: dict[str, list[tuple[int, str]]] = {}
    llamadas: list[str] = []

    def __init__(self, *args, **kwargs):
        pass

    async def __aenter__(self):
        return self

    async def __aexit__(self, *args):
        return False

    async def post(self, url, json=None, headers=None, params=None):
        modelo = url.split("/models/")[1].split(":")[0]
        _Cliente.llamadas.append(modelo)
        cola = _Cliente.respuestas[modelo]
        status, texto = cola.pop(0) if len(cola) > 1 else cola[0]
        return _Resp(status, texto)


@pytest.fixture
def cadena(monkeypatch):
    monkeypatch.setattr(settings, "gemini_api_key", "k")
    monkeypatch.setattr(settings, "gemini_model", "principal")
    monkeypatch.setattr(settings, "gemini_fallback_models", "reserva, otra")
    monkeypatch.setattr(settings, "gemini_daily_limit_parse_text", 0)
    monkeypatch.setattr(gemini_mod, "_GEMINI_RETRY_DELAY_SECONDS", 0)
    monkeypatch.setattr(gemini_mod.httpx, "AsyncClient", _Cliente)
    _Cliente.llamadas = []
    _Cliente.respuestas = {"principal": [(200, "")], "reserva": [(200, "")], "otra": [(200, "")]}
    reset_gemini_model_state()
    reset_gemini_daily_usage()
    yield _Cliente
    reset_gemini_model_state()


def _hora(monkeypatch, momento: datetime) -> None:
    monkeypatch.setattr(gemini_mod, "_utc_now", lambda: momento)


async def _llamar():
    return await _call_gemini({}, budget="parse_text")


async def test_sin_reserva_se_comporta_como_siempre(cadena, monkeypatch):
    monkeypatch.setattr(settings, "gemini_fallback_models", "")
    cadena.respuestas["principal"] = [(429, DIARIO)]
    with pytest.raises(GeminiUnavailableError):
        await _llamar()
    assert cadena.llamadas == ["principal"] * 3
    # Sin a quién pasarle, el próximo pedido lo intenta igual.
    cadena.respuestas["principal"] = [(200, "")]
    assert await _llamar() == {"hola": "mundo"}


async def test_429_de_cupo_diario_pasa_a_la_reserva_sin_gastar_reintentos(cadena):
    cadena.respuestas["principal"] = [(429, DIARIO)]
    assert await _llamar() == {"hola": "mundo"}
    assert cadena.llamadas == ["principal", "reserva"]


async def test_modelo_agotado_se_saltea_en_los_pedidos_siguientes(cadena):
    cadena.respuestas["principal"] = [(429, DIARIO)]
    await _llamar()
    await _llamar()
    assert cadena.llamadas == ["principal", "reserva", "reserva"]


async def test_cupo_diario_dura_hasta_la_medianoche_del_pacifico(cadena, monkeypatch):
    # 2026-12-19 20:00 UTC = 12:00 en el Pacífico (UTC-8 en invierno).
    _hora(monkeypatch, datetime(2026, 12, 19, 20, 0, tzinfo=UTC))
    cadena.respuestas["principal"] = [(429, DIARIO), (200, "")]
    await _llamar()

    # 23:59 del Pacífico (07:59 UTC del 20): sigue marcado.
    _hora(monkeypatch, datetime(2026, 12, 20, 7, 59, tzinfo=UTC))
    await _llamar()
    assert cadena.llamadas == ["principal", "reserva", "reserva"]

    # 00:00 del Pacífico (08:00 UTC del 20): el cupo se reinició.
    _hora(monkeypatch, datetime(2026, 12, 20, 8, 0, tzinfo=UTC))
    await _llamar()
    assert cadena.llamadas[-1] == "principal"


async def test_429_de_rafaga_se_reintenta_en_el_mismo_modelo(cadena):
    cadena.respuestas["principal"] = [(429, POR_MINUTO), (200, "")]
    await _llamar()
    assert cadena.llamadas == ["principal", "principal"]
    assert not gemini_mod._model_exhausted


async def test_rafaga_que_no_cede_pasa_a_la_reserva_con_marca_corta_que_crece(cadena, monkeypatch):
    ahora = datetime(2026, 12, 19, 12, 0, tzinfo=UTC)
    _hora(monkeypatch, ahora)
    cadena.respuestas["principal"] = [(429, POR_MINUTO)]
    await _llamar()
    assert cadena.llamadas == ["principal"] * 3 + ["reserva"]

    _hora(monkeypatch, ahora + timedelta(seconds=59))
    await _llamar()
    assert cadena.llamadas.count("principal") == 3

    # Al minuto vence: se prueba el principal, sigue en 429 y la marca pasa a 2 min.
    _hora(monkeypatch, ahora + timedelta(minutes=1))
    await _llamar()
    assert cadena.llamadas.count("principal") == 6
    _hora(monkeypatch, ahora + timedelta(minutes=2, seconds=59))
    await _llamar()
    assert cadena.llamadas.count("principal") == 6

    # Cuando vuelve a andar, se limpia la marca.
    cadena.respuestas["principal"] = [(200, "")]
    _hora(monkeypatch, ahora + timedelta(minutes=3))
    await _llamar()
    assert cadena.llamadas[-1] == "principal"
    assert "principal" not in gemini_mod._model_exhausted


async def test_404_de_modelo_pasa_al_siguiente_y_loguea_error(cadena, caplog):
    cadena.respuestas["principal"] = [(404, "model not found")]
    with caplog.at_level("ERROR"):
        assert await _llamar() == {"hola": "mundo"}
    assert cadena.llamadas == ["principal", "reserva"]
    assert any("principal" in r.getMessage() and "404" in r.getMessage() for r in caplog.records)


async def test_404_sin_siguiente_sigue_siendo_error_de_configuracion(cadena, monkeypatch):
    monkeypatch.setattr(settings, "gemini_fallback_models", "")
    cadena.respuestas["principal"] = [(404, "model not found")]
    with pytest.raises(RuntimeError):
        await _llamar()
    assert cadena.llamadas == ["principal"]


async def test_todos_sin_cupo_responde_no_disponible_sin_llamar(cadena):
    for modelo in ("principal", "reserva", "otra"):
        cadena.respuestas[modelo] = [(429, DIARIO)]
    with pytest.raises(GeminiUnavailableError):
        await _llamar()
    llamadas = len(cadena.llamadas)
    with pytest.raises(GeminiUnavailableError):
        await _llamar()
    assert len(cadena.llamadas) == llamadas  # no pegó a Google


async def test_5xx_se_reintenta_en_el_mismo_modelo(cadena):
    cadena.respuestas["principal"] = [(503, "x"), (200, "")]
    await _llamar()
    assert cadena.llamadas == ["principal", "principal"]


async def test_la_cadena_ignora_repetidos_y_vacios(monkeypatch):
    monkeypatch.setattr(settings, "gemini_model", "a")
    monkeypatch.setattr(settings, "gemini_fallback_models", " b, ,a,c ")
    assert gemini_mod._model_chain() == ["a", "b", "c"]
    assert gemini_models_in_use() == ("a", ["b", "c"])


async def test_defaults_confirmados_en_ai_studio():
    assert Settings.model_fields["gemini_model"].default == "gemini-3.5-flash-lite"
    assert (
        Settings.model_fields["gemini_fallback_models"].default
        == "gemini-3.6-flash,gemini-3-flash"
    )


async def test_url_usa_el_modelo_pedido():
    assert gemini_mod._gemini_url("x").endswith("/models/x:generateContent")
