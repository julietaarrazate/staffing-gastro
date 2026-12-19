"""Tests de la interpretación de texto libre para turnos vía Gemini (P2,
auditoría de producto 2026-08-10): unitarios del cliente HTTP (mockeado,
nunca pega a la red real) + integración del endpoint HTTP.
"""

import json
from datetime import timedelta

import pytest
from httpx import AsyncClient

from app.core.config import settings
from app.core.gemini import GeminiNotConfiguredError, GeminiRequestError, parse_shift_text
from app.core.tz import now_art
from tests.conftest import auth_headers


class _FakeResponse:
    # Faltaba imitar esto de httpx.Response: `_call_gemini` (core/gemini.py)
    # ahora lee `status_code`/`text` para loguear el error real de Google
    # antes de `raise_for_status()` — sin este atributo, el mock rompía con
    # AttributeError incluso en el camino feliz.
    status_code = 200
    text = ""

    def __init__(self, body: dict):
        self._body = body

    def raise_for_status(self) -> None:
        pass

    def json(self) -> dict:
        return self._body


class _FakeAsyncClient:
    """Reemplaza `httpx.AsyncClient` para no pegar a la red real en tests."""

    last_payload: dict | None = None
    last_url: str | None = None
    last_params: dict | None = None
    last_headers: dict | None = None
    next_gemini_text: str = ""

    def __init__(self, *args, **kwargs):
        pass

    async def __aenter__(self):
        return self

    async def __aexit__(self, *args):
        return False

    async def post(self, url, params=None, json=None, headers=None):
        _FakeAsyncClient.last_payload = json
        _FakeAsyncClient.last_url = url
        _FakeAsyncClient.last_params = params
        _FakeAsyncClient.last_headers = headers
        text = _FakeAsyncClient.next_gemini_text
        return _FakeResponse(
            {"candidates": [{"content": {"parts": [{"text": text}]}}]}
        )


def _gemini_json(**overrides) -> str:
    # Mañana, relativo al día en que corre la prueba: una fecha del modelo
    # fuera de [ayer, hoy + 366 días] se descarta (revisión 2026-12-19).
    manana = now_art().date() + timedelta(days=1)
    data = {
        "position": "mozo",
        "start_at": f"{manana.isoformat()}T20:00:00-03:00",
        "end_at": f"{(manana + timedelta(days=1)).isoformat()}T02:00:00-03:00",
        "pay_amount": 45000,
        "urgent": False,
        "meal": False,
        "tips": True,
        "dress_code": None,
    }
    data.update(overrides)
    return json.dumps(data)


@pytest.fixture
def configured_gemini(monkeypatch):
    monkeypatch.setattr(settings, "gemini_api_key", "test-gemini-key")
    monkeypatch.setattr("app.core.gemini.httpx.AsyncClient", _FakeAsyncClient)
    _FakeAsyncClient.next_gemini_text = _gemini_json()
    yield
    monkeypatch.setattr(settings, "gemini_api_key", "")


@pytest.mark.asyncio
async def test_parse_shift_text_raises_when_not_configured():
    assert settings.gemini_api_key == ""
    with pytest.raises(GeminiNotConfiguredError):
        await parse_shift_text("necesito 2 mozos el sábado a la noche")


@pytest.mark.asyncio
async def test_parse_shift_text_returns_structured_draft(configured_gemini):
    draft = await parse_shift_text("necesito un mozo el sábado a la noche, se paga 45000")
    assert draft.position == "mozo"
    assert draft.pay_amount == 45000
    assert draft.tips is True
    assert draft.urgent is False


@pytest.mark.asyncio
async def test_api_key_goes_in_header_not_in_url(configured_gemini):
    """STAFFYA-BACKEND-7: con la clave en `?key=`, httpx la metía en el texto
    de `HTTPStatusError` y Sentry la guardó entera. Va sólo en el header."""
    await parse_shift_text("necesito un mozo hoy a la noche")
    assert _FakeAsyncClient.last_headers == {"x-goog-api-key": "test-gemini-key"}
    assert not _FakeAsyncClient.last_params
    assert "test-gemini-key" not in (_FakeAsyncClient.last_url or "")


@pytest.mark.asyncio
async def test_parse_shift_text_caps_output_tokens(configured_gemini):
    """F4 (auditoría 2026-08-15): sin `maxOutputTokens`, el rate limit acota
    la cantidad de llamadas a Gemini pero no el gasto por token de CADA una."""
    await parse_shift_text("necesito un mozo el sábado")
    assert _FakeAsyncClient.last_payload["generationConfig"]["maxOutputTokens"] > 0


@pytest.mark.asyncio
async def test_gemini_model_comes_from_settings(configured_gemini, monkeypatch):
    """El modelo tiene que salir de `settings` EN CADA LLAMADA, no de una
    constante congelada al import: eso último es lo que obligaba a un deploy
    con cambio de código cada vez que Google daba de baja un modelo, aunque
    el operador ya supiera cuál poner (Julieta, 2026-08-17)."""
    monkeypatch.setattr(settings, "gemini_model", "gemini-9.9-turbo")
    await parse_shift_text("necesito un mozo el sábado")
    assert "models/gemini-9.9-turbo:generateContent" in _FakeAsyncClient.last_url


@pytest.mark.asyncio
async def test_gemini_model_default_is_pinned():
    """Nunca el alias `-latest`: un hot-swap de Google del otro lado rompería
    el `responseSchema` sin deploy nuestro (ver docstring de `gemini.py`)."""
    assert not settings.gemini_model.endswith("-latest")


@pytest.mark.asyncio
async def test_parse_shift_text_discards_unknown_position(configured_gemini, monkeypatch):
    _FakeAsyncClient.next_gemini_text = _gemini_json(position="desconocido")
    draft = await parse_shift_text("necesito gente para el sábado")
    assert draft.position is None


@pytest.mark.asyncio
async def test_parse_shift_text_raises_on_malformed_response(configured_gemini):
    _FakeAsyncClient.next_gemini_text = "esto no es JSON"
    with pytest.raises(GeminiRequestError):
        await parse_shift_text("cualquier texto")


@pytest.mark.asyncio
async def test_parse_text_endpoint_returns_503_when_not_configured(client: AsyncClient):
    employer = await auth_headers(client, "employer", "emp_gemini1@staffya.com")
    response = await client.post(
        "/api/v1/shifts/parse-text", json={"text": "necesito un mozo"}, headers=employer
    )
    assert response.status_code == 503


@pytest.mark.asyncio
async def test_parse_text_endpoint_returns_draft_when_configured(
    client: AsyncClient, configured_gemini
):
    employer = await auth_headers(client, "employer", "emp_gemini2@staffya.com")
    response = await client.post(
        "/api/v1/shifts/parse-text",
        json={"text": "necesito un mozo el sábado a la noche, se paga 45000"},
        headers=employer,
    )
    assert response.status_code == 200
    body = response.json()
    assert body["position"] == "mozo"
    assert body["pay_amount"] == "45000"
    assert body["tips"] is True


@pytest.mark.asyncio
async def test_worker_cannot_parse_shift_text(client: AsyncClient, configured_gemini):
    """Sólo el comercio publica turnos — el trabajador no tiene este endpoint."""
    worker = await auth_headers(client, "worker", "w_gemini1@staffya.com")
    response = await client.post(
        "/api/v1/shifts/parse-text", json={"text": "necesito un mozo"}, headers=worker
    )
    assert response.status_code == 403


@pytest.mark.asyncio
async def test_parse_text_endpoint_falls_back_gracefully_on_malformed_datetime(
    client: AsyncClient, configured_gemini
):
    """Un horario mal formado no rompe el endpoint entero: ese campo queda
    en null y el resto de los datos parseados se sigue devolviendo."""
    _FakeAsyncClient.next_gemini_text = _gemini_json(start_at="no es una fecha")
    employer = await auth_headers(client, "employer", "emp_gemini3@staffya.com")
    response = await client.post(
        "/api/v1/shifts/parse-text", json={"text": "necesito un mozo"}, headers=employer
    )
    assert response.status_code == 200
    body = response.json()
    assert body["start_at"] is None
    assert body["position"] == "mozo"


@pytest.mark.asyncio
async def test_parse_shift_text_reports_nothing_missing_when_text_is_complete(
    configured_gemini,
):
    """Texto que define los 4 campos obligatorios -> `missing` vacío."""
    draft = await parse_shift_text("necesito un mozo el sábado 20 a 2, pago 45000")
    assert draft.missing == []


@pytest.mark.asyncio
async def test_parse_shift_text_lists_what_is_missing(configured_gemini):
    """Julieta, 2026-08-17: "si algo no se dijo, que pregunte qué falta para
    poder completar". La lista se calcula en código sobre el borrador ya
    parseado (regla fija: los 4 campos que el wizard exige), no se le pide a
    Gemini — determinística y sin gastar tokens en algo que ya sabemos."""
    _FakeAsyncClient.next_gemini_text = _gemini_json(end_at=None, pay_amount=None)
    draft = await parse_shift_text("necesito un mozo el sábado a las 20")
    assert draft.missing == ["a qué hora termina", "cuánto pagás"]


@pytest.mark.asyncio
async def test_missing_counts_unknown_position_as_missing(configured_gemini):
    """Un puesto que Gemini no supo inferir llega como "desconocido" y se
    normaliza a `None`: tiene que contar como FALTANTE. Si `missing` se
    calculara sobre el dict crudo de Gemini, "desconocido" pasaría por un
    puesto definido y el wizard no preguntaría."""
    _FakeAsyncClient.next_gemini_text = _gemini_json(position="desconocido")
    draft = await parse_shift_text("necesito gente para el sábado")
    assert draft.position is None
    assert "qué puesto necesitás" in draft.missing


@pytest.mark.asyncio
async def test_parse_text_endpoint_exposes_missing(client: AsyncClient, configured_gemini):
    """El wizard necesita `missing` en la respuesta HTTP para poder
    preguntarlo (ver `app/shifts/new/page.tsx`)."""
    _FakeAsyncClient.next_gemini_text = _gemini_json(pay_amount=None)
    employer = await auth_headers(client, "employer", "emp_gemini_missing@staffya.com")
    response = await client.post(
        "/api/v1/shifts/parse-text", json={"text": "necesito un mozo el sábado"}, headers=employer
    )
    assert response.status_code == 200
    assert response.json()["missing"] == ["cuánto pagás"]


class _FlakyClient(_FakeAsyncClient):
    """Falla `fail_times` veces con `fail_status` y después responde bien."""

    calls = 0
    fail_times = 0
    fail_status = 503

    async def post(self, url, params=None, json=None, headers=None):
        _FlakyClient.calls += 1
        if _FlakyClient.calls <= _FlakyClient.fail_times:
            resp = _FakeResponse({})
            resp.status_code = _FlakyClient.fail_status
            resp.text = "unavailable"
            return resp
        return await super().post(url, params=params, json=json, headers=headers)


@pytest.fixture
def flaky(configured_gemini, monkeypatch):
    import app.core.gemini as gemini_mod

    monkeypatch.setattr(gemini_mod, "_GEMINI_RETRY_DELAY_SECONDS", 0)
    monkeypatch.setattr(gemini_mod.httpx, "AsyncClient", _FlakyClient)
    _FlakyClient.calls = 0
    _FakeAsyncClient.next_gemini_text = _gemini_json()
    return _FlakyClient


@pytest.mark.asyncio
async def test_gemini_retries_transient_5xx_then_succeeds(flaky):
    flaky.fail_times = 2
    draft = await parse_shift_text("necesito un mozo")
    assert draft is not None
    assert flaky.calls == 3


@pytest.mark.asyncio
async def test_gemini_unavailable_after_retries(flaky):
    from app.core.gemini import GeminiUnavailableError

    flaky.fail_times = 99
    with pytest.raises(GeminiUnavailableError):
        await parse_shift_text("necesito un mozo")
    assert flaky.calls == 3


@pytest.mark.asyncio
async def test_gemini_4xx_is_not_retried(flaky):
    flaky.fail_times = 99
    flaky.fail_status = 404

    # raise_for_status del fake no levanta: un 4xx cae en el parseo y falla
    # como GeminiRequestError (no Unavailable), sin reintentar.
    from app.core.gemini import GeminiUnavailableError

    with pytest.raises(GeminiRequestError) as info:
        await parse_shift_text("necesito un mozo")
    assert not isinstance(info.value, GeminiUnavailableError)
    assert flaky.calls == 1
    flaky.fail_status = 503
