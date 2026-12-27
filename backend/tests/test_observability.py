"""Tests del formatter JSON de logging (app/core/observability.py).

Unitarios, sin DB: `_JsonFormatter` no depende de nada async ni de sesión.
"""

import json
import logging

from app.core.observability import (
    SENTRY_FAILED_STATUS_CODES,
    _JsonFormatter,
    request_id_var,
    scrub_sentry_event,
)


def _make_record(
    msg: str, *, extra: dict | None = None, level: int = logging.INFO
) -> logging.LogRecord:
    record = logging.LogRecord(
        name="test.logger",
        level=level,
        pathname=__file__,
        lineno=1,
        msg=msg,
        args=(),
        exc_info=None,
    )
    for key, value in (extra or {}).items():
        setattr(record, key, value)
    return record


def test_json_formatter_includes_core_fields():
    record = _make_record("shift.published")
    payload = json.loads(_JsonFormatter().format(record))
    assert payload["message"] == "shift.published"
    assert payload["level"] == "INFO"
    assert payload["logger"] == "test.logger"
    assert "ts" in payload
    assert "data" not in payload  # sin extra, no hay clave "data"


def test_json_formatter_merges_extra_under_data():
    """Los campos de `extra=` de un business event (shift_id, company_id,
    etc.) viajan bajo "data" en el JSON — antes de este cambio se
    descartaban silenciosamente (ver docs/audits/OBSERVABILITY_AND_PRODUCT_ANALYTICS.md §5)."""
    record = _make_record(
        "shift.published", extra={"shift_id": "abc-123", "company_id": "def-456"}
    )
    payload = json.loads(_JsonFormatter().format(record))
    assert payload["data"] == {"shift_id": "abc-123", "company_id": "def-456"}


def test_json_formatter_includes_request_id_from_contextvar():
    token = request_id_var.set("req-xyz")
    try:
        payload = json.loads(_JsonFormatter().format(_make_record("evt")))
        assert payload["request_id"] == "req-xyz"
    finally:
        request_id_var.reset(token)


def test_json_formatter_serializes_non_json_native_extra_values():
    """Un valor no serializable directamente (UUID) no debe romper el log —
    `default=str` en `json.dumps` lo convierte a texto en vez de lanzar."""
    from uuid import uuid4

    shift_id = uuid4()
    record = _make_record("shift.published", extra={"shift_id": shift_id})
    payload = json.loads(_JsonFormatter().format(record))
    assert payload["data"]["shift_id"] == str(shift_id)


def test_json_formatter_does_not_leak_standard_record_attrs_into_data():
    """Atributos estándar de `LogRecord` (module, funcName, etc., seteados
    automáticamente por el logger real, no por `extra=`) no deben aparecer
    en "data" — sólo lo que un caller pasó explícitamente."""
    logger = logging.getLogger("test.real.logger")
    record = logger.makeRecord(
        logger.name, logging.INFO, __file__, 1, "shift.published", (), None
    )
    payload = json.loads(_JsonFormatter().format(record))
    assert "data" not in payload


# --- before_send de Sentry (revisión de seguridad 2026-10-20) ---------------


def test_scrub_tapa_la_clave_en_la_url_de_un_error():
    """STAFFYA-BACKEND-7: la clave de Gemini llegó entera en el mensaje de
    `HTTPStatusError` (`...:generateContent?key=AQ...`)."""
    msg = (
        "Server error '503' for url 'https://generativelanguage.googleapis.com"
        "/v1beta/models/x:generateContent?key=SECRETO123&alt=json'"
    )
    event = {
        "exception": {"values": [{"type": "HTTPStatusError", "value": msg}]},
        "logentry": {"message": msg},
    }
    out = scrub_sentry_event(event, {})
    assert "SECRETO123" not in str(out)
    assert "?key=[Filtered]&alt=json" in out["exception"]["values"][0]["value"]


def test_scrub_tapa_campos_sensibles_del_cuerpo_y_bearer():
    event = {
        "request": {
            "data": {"email": "a@b.com", "new_password": "x", "pin": "1234"},
            "headers": {"Authorization": "Bearer abc.def", "Accept": "json"},
        },
        "extra": {"nota": "token Bearer eyJhbGci.xyz en el texto"},
    }
    out = scrub_sentry_event(event, {})
    assert out["request"]["data"] == {
        "email": "a@b.com",
        "new_password": "[Filtered]",
        "pin": "[Filtered]",
    }
    assert out["request"]["headers"]["Authorization"] == "[Filtered]"
    assert out["request"]["headers"]["Accept"] == "json"
    assert "eyJhbGci" not in out["extra"]["nota"]
def test_uvicorn_logs_hide_the_websocket_token():
    """Revisión de seguridad 2026-10-20: el handshake del WebSocket lleva el
    access token en `?token=` y uvicorn loguea el path completo."""
    from app.core.observability import _RedactTokenFilter

    record = logging.LogRecord(
        "uvicorn.error",
        logging.INFO,
        __file__,
        1,
        '%s - "WebSocket %s" [accepted]',
        ("1.2.3.4:5", "/api/v1/notifications/ws?token=eyJhbGci.abc.def&x=1"),
        None,
    )
    assert _RedactTokenFilter().filter(record)
    text = record.getMessage()
    assert "eyJhbGci" not in text
    assert "?token=[Filtered]&x=1" in text


def test_scrub_tapa_el_token_al_principio_del_query_string():
    """El SDK de Sentry guarda `request.query_string` sin el `?` adelante:
    `token=…` al principio también se tiene que tapar."""
    event = {"request": {"query_string": "token=eyJsecreto&x=1"}}
    scrubbed = scrub_sentry_event(event, None)
    assert scrubbed["request"]["query_string"] == "token=[Filtered]&x=1"


def test_sentry_no_reporta_las_caidas_de_servicios_de_afuera():
    """502/503 son respuestas a propósito cuando Gemini u OpenStreetMap no
    responden; un 500 es un bug y se reporta."""
    assert 502 not in SENTRY_FAILED_STATUS_CODES
    assert 503 not in SENTRY_FAILED_STATUS_CODES
    assert 500 in SENTRY_FAILED_STATUS_CODES
    assert 504 in SENTRY_FAILED_STATUS_CODES


def test_sentry_mide_uno_de_cada_diez_pedidos_por_defecto():
    from app.core.config import Settings

    assert Settings.model_fields["sentry_traces_sample_rate"].default == 0.1


def test_scrub_tapa_el_token_en_una_medicion():
    event = {"type": "transaction", "request": {"url": "https://api.oido.com.ar/ws?token=eyJabc"}}
    out = scrub_sentry_event(event, None)
    assert "eyJabc" not in out["request"]["url"]


# --- Auditoría antes de la beta (A7): los registros de producción llevan sus
# datos, y cada error dice de qué versión es. ---


def _formato_de_los_registros(monkeypatch, *, environment: str, log_json: bool = False):
    """El formato que `setup_logging` deja puesto, sin tocar el del resto de
    la corrida: arma el root de nuevo y lo devuelve como estaba."""
    from app.core import observability
    from app.core.config import settings

    root = logging.getLogger()
    antes = (root.handlers[:], root.level, getattr(root, "_staffya_configured", False))
    monkeypatch.setattr(settings, "environment", environment)
    monkeypatch.setattr(settings, "log_json", log_json)
    root._staffya_configured = False  # type: ignore[attr-defined]
    try:
        observability.setup_logging()
        return root.handlers[0].formatter
    finally:
        root.handlers, root.level = antes[0], antes[1]
        root._staffya_configured = antes[2]  # type: ignore[attr-defined]


def test_en_produccion_los_registros_llevan_sus_datos(monkeypatch):
    """Con el texto plano, lo que va en `extra` (cuántas sesiones borró la
    limpieza, a quién se le avisó) no se escribía: en producción se perdía."""
    formato = _formato_de_los_registros(monkeypatch, environment="production")
    linea = json.loads(formato.format(_make_record("scheduler.retention", extra={"borradas": 3})))
    assert linea["data"] == {"borradas": 3}


def test_fuera_de_produccion_los_registros_siguen_en_texto(monkeypatch):
    formato = _formato_de_los_registros(monkeypatch, environment="development")
    assert not isinstance(formato, _JsonFormatter)
    # Y se puede pedir el JSON a mano, como antes.
    formato = _formato_de_los_registros(monkeypatch, environment="development", log_json=True)
    assert isinstance(formato, _JsonFormatter)


def test_cada_registro_dice_de_que_version_es(monkeypatch):
    from app.core.config import settings

    monkeypatch.setattr(settings, "render_git_commit", "0123456789abcdef0123456789abcdef01234567")
    linea = json.loads(_JsonFormatter().format(_make_record("algo")))
    assert linea["version"] == "0123456"
    # Fuera de Render no hay versión que decir.
    monkeypatch.setattr(settings, "render_git_commit", "")
    assert "version" not in json.loads(_JsonFormatter().format(_make_record("algo")))


def _arrancar_sentry(monkeypatch) -> dict:
    """Arranca Sentry contra un SDK de mentira y devuelve con qué lo llamó."""
    import sys
    import types

    from app.core import observability
    from app.core.config import settings

    recibido: dict = {}
    falso = types.ModuleType("sentry_sdk")
    falso.init = lambda **kwargs: recibido.update(kwargs)
    fastapi = types.ModuleType("sentry_sdk.integrations.fastapi")
    starlette = types.ModuleType("sentry_sdk.integrations.starlette")
    fastapi.FastApiIntegration = lambda **kwargs: object()
    starlette.StarletteIntegration = lambda **kwargs: object()
    monkeypatch.setitem(sys.modules, "sentry_sdk", falso)
    monkeypatch.setitem(sys.modules, "sentry_sdk.integrations", types.ModuleType("sentry_sdk.integrations"))
    monkeypatch.setitem(sys.modules, "sentry_sdk.integrations.fastapi", fastapi)
    monkeypatch.setitem(sys.modules, "sentry_sdk.integrations.starlette", starlette)
    monkeypatch.setattr(settings, "sentry_dsn", "https://clave@o0.ingest.sentry.io/0")
    observability.setup_sentry()
    return recibido


def test_sentry_recibe_la_version_desplegada(monkeypatch):
    """Sin esto un error no dice si es del deploy de hoy o del de ayer."""
    from app.core.config import settings

    monkeypatch.setattr(settings, "render_git_commit", "0123456789abcdef0123456789abcdef01234567")
    assert _arrancar_sentry(monkeypatch)["release"] == "0123456789abcdef0123456789abcdef01234567"


def test_sin_version_sentry_arranca_igual(monkeypatch):
    from app.core.config import settings

    monkeypatch.setattr(settings, "render_git_commit", "")
    assert _arrancar_sentry(monkeypatch)["release"] is None
