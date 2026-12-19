"""Claude como proveedor alternativo, preparado y apagado (ADR-0045).

Nada de acá llama a Anthropic: el cliente del SDK se reemplaza por un doble.
"""

import json
from datetime import timedelta
from types import SimpleNamespace

import anthropic
import httpx2
import pytest

from app.core import claude_alt, gemini
from app.core.config import Settings, settings
from app.core.gemini import (
    GeminiBlockedError,
    GeminiNotConfiguredError,
    GeminiTruncatedError,
    GeminiUnavailableError,
    parse_shift_text,
)
from app.core.tz import now_art


class _ClienteFalso:
    """Guarda lo que se le pidió y contesta lo que el test le cargó."""

    pedidos: list[tuple[str, dict]] = []
    respuesta: object = None
    error: Exception | None = None

    def __init__(self, **kwargs):
        type(self).config = kwargs
        hacer = self._crear
        self.messages = SimpleNamespace(create=lambda **kw: hacer("messages", kw))
        self.beta = SimpleNamespace(
            messages=SimpleNamespace(create=lambda **kw: hacer("beta", kw))
        )

    async def __aenter__(self):
        return self

    async def __aexit__(self, *exc):
        return False

    async def _crear(self, por: str, kwargs: dict):
        type(self).pedidos.append((por, kwargs))
        if type(self).error is not None:
            raise type(self).error
        return type(self).respuesta


def _respuesta(texto: str = "", stop_reason: str = "end_turn"):
    return SimpleNamespace(
        stop_reason=stop_reason,
        stop_details=SimpleNamespace(category="cyber"),
        content=[SimpleNamespace(type="thinking", thinking=""), SimpleNamespace(type="text", text=texto)],
    )


def _turno_json() -> str:
    manana = now_art().date() + timedelta(days=1)
    return json.dumps(
        {
            "position": "mozo",
            "start_at": f"{manana.isoformat()}T20:00:00-03:00",
            "end_at": f"{(manana + timedelta(days=1)).isoformat()}T02:00:00-03:00",
            "pay_amount": 45000,
            "urgent": False,
            "meal": False,
            "tips": True,
            "dress_code": None,
        }
    )


@pytest.fixture
def con_claude(monkeypatch):
    monkeypatch.setattr(settings, "ai_provider", "claude")
    monkeypatch.setattr(settings, "anthropic_api_key", "clave-de-prueba")
    monkeypatch.setattr(claude_alt.anthropic, "AsyncAnthropic", _ClienteFalso)
    _ClienteFalso.pedidos = []
    _ClienteFalso.error = None
    _ClienteFalso.respuesta = _respuesta(_turno_json())
    gemini.reset_gemini_daily_usage()
    yield
    gemini.reset_gemini_daily_usage()


def test_el_proveedor_por_defecto_es_gemini():
    assert Settings.model_fields["ai_provider"].default == "gemini"
    assert Settings.model_fields["anthropic_api_key"].default == ""


@pytest.mark.asyncio
async def test_con_gemini_no_se_toca_a_claude(monkeypatch):
    """Apagado quiere decir apagado: con el proveedor de siempre, tener la
    clave de Anthropic cargada no cambia nada."""
    monkeypatch.setattr(settings, "anthropic_api_key", "clave-de-prueba")
    monkeypatch.setattr(claude_alt.anthropic, "AsyncAnthropic", _ClienteFalso)
    _ClienteFalso.pedidos = []
    assert settings.gemini_api_key == ""
    with pytest.raises(GeminiNotConfiguredError):
        await parse_shift_text("necesito un mozo mañana a las 20")
    assert _ClienteFalso.pedidos == []


@pytest.mark.asyncio
async def test_claude_sin_clave_es_no_configurado(monkeypatch):
    monkeypatch.setattr(settings, "ai_provider", "claude")
    monkeypatch.setattr(settings, "gemini_api_key", "clave-de-gemini")
    assert settings.anthropic_api_key == ""
    with pytest.raises(GeminiNotConfiguredError):
        await parse_shift_text("necesito un mozo mañana a las 20")


@pytest.mark.asyncio
async def test_el_mismo_pedido_sale_por_claude(con_claude):
    borrador = await parse_shift_text("necesito un mozo mañana a las 20, 45 lucas")
    assert borrador.position == "mozo"
    assert borrador.pay_amount == 45000

    (por, pedido), = _ClienteFalso.pedidos
    # Opus 5.5 acepta el reintento del lado del servidor si el modelo declina.
    assert por == "beta"
    assert pedido["fallbacks"] == "default"
    assert pedido["betas"] == ["server-side-fallback-2026-07-01"]
    assert pedido["model"] == "claude-opus-5-5"
    assert "temperature" not in pedido
    assert "thinking" not in pedido
    # La instrucción de sistema y el texto del usuario son los de Gemini.
    assert "turno gastronómico" in pedido["system"]
    assert "45 lucas" in pedido["messages"][0]["content"]
    assert pedido["messages"][0]["role"] == "user"
    assert pedido["output_config"]["effort"] == "low"
    assert pedido["output_config"]["format"]["type"] == "json_schema"
    assert _ClienteFalso.config["api_key"] == "clave-de-prueba"


@pytest.mark.asyncio
async def test_un_modelo_sin_fallback_va_por_la_api_comun(con_claude, monkeypatch):
    monkeypatch.setattr(settings, "anthropic_model", "claude-haiku-5-5")
    await parse_shift_text("necesito un mozo mañana a las 20")
    (por, pedido), = _ClienteFalso.pedidos
    assert por == "messages"
    assert "fallbacks" not in pedido and "betas" not in pedido


def test_el_esquema_de_gemini_se_traduce_a_json_schema():
    esquema = claude_alt.a_json_schema(
        {
            "type": "OBJECT",
            "properties": {
                "position": {"type": "STRING", "enum": ["mozo", "bachero"], "nullable": True},
                "urgent": {"type": "BOOLEAN"},
                "pay_amount": {"type": "NUMBER", "nullable": True},
                "roles": {
                    "type": "ARRAY",
                    "nullable": True,
                    "items": {
                        "type": "OBJECT",
                        "properties": {"quantity": {"type": "INTEGER"}},
                        "required": ["quantity"],
                    },
                },
            },
            "required": ["urgent"],
        }
    )
    assert esquema == {
        "type": "object",
        "properties": {
            "position": {"type": ["string", "null"], "enum": ["mozo", "bachero", None]},
            "urgent": {"type": "boolean"},
            "pay_amount": {"type": ["number", "null"]},
            "roles": {
                "type": ["array", "null"],
                "items": {
                    "type": "object",
                    "properties": {"quantity": {"type": "integer"}},
                    "required": ["quantity"],
                    "additionalProperties": False,
                },
            },
        },
        "required": ["urgent"],
        "additionalProperties": False,
    }


def test_los_cuatro_esquemas_reales_se_traducen():
    for esquema in (
        gemini._RESPONSE_SCHEMA,
        gemini._SUPPORT_RESPONSE_SCHEMA,
        gemini._ASSISTANT_RESPONSE_SCHEMA,
        gemini._WORKER_QUERY_RESPONSE_SCHEMA,
    ):
        traducido = claude_alt.a_json_schema(esquema)
        assert traducido["type"] == "object"
        assert traducido["additionalProperties"] is False
        assert "nullable" not in json.dumps(traducido)
        assert "STRING" not in json.dumps(traducido)


@pytest.mark.asyncio
async def test_si_declina_es_bloqueada(con_claude):
    _ClienteFalso.respuesta = _respuesta(stop_reason="refusal")
    with pytest.raises(GeminiBlockedError):
        await parse_shift_text("necesito un mozo mañana a las 20")


@pytest.mark.asyncio
async def test_si_se_corta_es_truncada(con_claude):
    _ClienteFalso.respuesta = _respuesta('{"position": "mo', stop_reason="max_tokens")
    with pytest.raises(GeminiTruncatedError):
        await parse_shift_text("necesito un mozo mañana a las 20")


def _error(clase, status: int):
    pedido = httpx2.Request("POST", "https://api.anthropic.com/v1/messages")
    return clase("falló", response=httpx2.Response(status, request=pedido), body=None)


@pytest.mark.asyncio
@pytest.mark.parametrize(
    "error",
    [
        _error(anthropic.RateLimitError, 429),
        _error(anthropic.InternalServerError, 500),
        anthropic.APIConnectionError(
            request=httpx2.Request("POST", "https://api.anthropic.com/v1/messages")
        ),
    ],
)
async def test_caida_de_anthropic_es_no_disponible(con_claude, error):
    _ClienteFalso.error = error
    with pytest.raises(GeminiUnavailableError):
        await parse_shift_text("necesito un mozo mañana a las 20")


@pytest.mark.asyncio
async def test_error_de_configuracion_no_se_disfraza_de_caida(con_claude):
    """Clave inválida o modelo dado de baja: error de pedido, no «probá de
    nuevo en un rato»."""
    _ClienteFalso.error = _error(anthropic.AuthenticationError, 401)
    with pytest.raises(gemini.GeminiRequestError) as info:
        await parse_shift_text("necesito un mozo mañana a las 20")
    assert not isinstance(info.value, GeminiUnavailableError)


@pytest.mark.asyncio
async def test_el_tope_diario_tambien_frena_a_claude(con_claude, monkeypatch):
    """Claude es pago: el tope por función es la primera barrera de gasto."""
    monkeypatch.setattr(settings, "gemini_daily_limit_parse_text", 1)
    await parse_shift_text("necesito un mozo mañana a las 20")
    with pytest.raises(GeminiUnavailableError):
        await parse_shift_text("necesito un bachero mañana a las 20")
    assert len(_ClienteFalso.pedidos) == 1


def test_un_proveedor_mal_escrito_no_tira_abajo_el_arranque():
    from app.core.config import Settings

    for valor, esperado in [("", "gemini"), ("Claude ", "claude"), ("cluade", "gemini"), ("GEMINI", "gemini")]:
        assert Settings(ai_provider=valor).ai_provider == esperado
