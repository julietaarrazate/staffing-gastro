"""Claude como proveedor alternativo de IA — PREPARADO Y APAGADO (ADR-0045).

Gemini sigue siendo el proveedor. Este archivo existe para que, si Google
deja de servir (cupo gratis que cambia, modelo dado de baja, caída larga),
pasar a Claude sea cambiar dos variables de entorno (`AI_PROVIDER=claude` y
`ANTHROPIC_API_KEY`) y no escribir código con la app caída.

No es un segundo juego de prompts: recibe el MISMO pedido que `core/gemini.py`
arma para `generateContent` (instrucción de sistema, texto del usuario y
esquema de respuesta) y lo traduce a la API de Mensajes de Anthropic. Así las
reglas, los topes diarios y la validación posterior son los mismos con
cualquiera de los dos.

La API de Anthropic es paga: no se prende sin el «sí» de Julieta y sin un
tope de gasto en la consola de Anthropic (ADR-0030). Nunca se probó contra la
API real: antes de prenderlo en producción se corre `scripts/eval_asistente.py`
con este proveedor.
"""

import json
import logging

import anthropic

from app.core.config import settings

logger = logging.getLogger(__name__)

# Más holgado que el de Gemini (20 s): estos modelos razonan antes de
# contestar. Sin reintentos del SDK: cada llamada es paga y el tope diario
# cuenta pedidos, no intentos; un reintento duplicaría el gasto por reserva.
_TIMEOUT_SECONDS = 30.0
_MAX_RETRIES = 0

# El razonamiento cuenta dentro de este tope, por eso es más alto que el de
# Gemini (4096) aunque la respuesta sea un JSON corto.
_MAX_TOKENS = 16000

# Modelos que aceptan el reintento del lado del servidor cuando el modelo
# pedido declina por sus filtros (`fallbacks`). En los demás, mandarlo es un
# error de validación.
_CON_FALLBACK = frozenset(
    {
        "claude-fable-5-2",
        "claude-fable-5-1",
        "claude-opus-5-5",
        "claude-opus-5",
        "claude-sonnet-5-5",
    }
)
_BETA_FALLBACK = "server-side-fallback-2026-07-01"

_TIPOS = {
    "OBJECT": "object",
    "ARRAY": "array",
    "STRING": "string",
    "NUMBER": "number",
    "INTEGER": "integer",
    "BOOLEAN": "boolean",
}


class ClaudeDeclinedError(Exception):
    """El modelo no quiso contestar (filtros) o contestó vacío."""


class ClaudeTruncatedError(Exception):
    """La respuesta se cortó por el tope de salida."""


class ClaudeUnavailableError(Exception):
    """Anthropic no respondió (5xx, 429, timeout, red) tras reintentar."""


def a_json_schema(schema: dict) -> dict:
    """Traduce un esquema de respuesta escrito para Gemini (`"type": "STRING"`,
    `"nullable": True`) al JSON Schema que pide Anthropic: tipos en minúscula,
    lo anulable como unión con `null` y objetos cerrados
    (`additionalProperties: false`)."""
    tipo = _TIPOS[schema["type"]]
    anulable = bool(schema.get("nullable"))
    salida: dict = {"type": [tipo, "null"] if anulable else tipo}
    if "enum" in schema:
        valores = list(schema["enum"])
        salida["enum"] = [*valores, None] if anulable else valores
    if tipo == "object":
        salida["properties"] = {
            nombre: a_json_schema(sub) for nombre, sub in schema.get("properties", {}).items()
        }
        salida["required"] = list(schema.get("required", []))
        salida["additionalProperties"] = False
    if tipo == "array":
        salida["items"] = a_json_schema(schema["items"])
    return salida


def _texto_de(partes: object) -> str:
    return "\n\n".join(
        parte["text"]
        for parte in (partes if isinstance(partes, list) else [])
        if isinstance(parte, dict) and isinstance(parte.get("text"), str)
    )


def traducir_pedido(payload: dict) -> dict:
    """Del pedido de `generateContent` a los argumentos de `messages.create`.
    Sin `temperature`: los modelos actuales de Claude la rechazan."""
    sistema = _texto_de(payload.get("systemInstruction", {}).get("parts"))
    usuario = "\n\n".join(
        _texto_de(contenido.get("parts")) for contenido in payload.get("contents", [])
    )
    formato = {
        "type": "json_schema",
        "schema": a_json_schema(payload["generationConfig"]["responseSchema"]),
    }
    salida: dict = {"format": formato}
    if settings.anthropic_effort:
        salida["effort"] = settings.anthropic_effort
    return {
        "model": settings.anthropic_model,
        "max_tokens": _MAX_TOKENS,
        "system": sistema,
        "messages": [{"role": "user", "content": usuario}],
        "output_config": salida,
    }


def _leer_respuesta(respuesta: object) -> dict:
    motivo = getattr(respuesta, "stop_reason", None)
    if motivo == "refusal":
        detalle = getattr(respuesta, "stop_details", None)
        raise ClaudeDeclinedError(f"declinó: {getattr(detalle, 'category', None)}")
    if motivo == "max_tokens":
        raise ClaudeTruncatedError("respuesta cortada por el tope de salida")
    texto = "".join(
        bloque.text
        for bloque in getattr(respuesta, "content", [])
        if getattr(bloque, "type", None) == "text"
    )
    if not texto.strip():
        raise ClaudeDeclinedError("respuesta vacía")
    data = json.loads(texto)
    if not isinstance(data, dict):
        raise ValueError("la respuesta no es un objeto JSON")
    return data


async def call_claude(payload: dict) -> dict:
    """Manda a Claude el pedido armado para Gemini y devuelve el JSON de la
    respuesta. El tope diario lo reserva quien llama (`core/gemini.py`)."""
    pedido = traducir_pedido(payload)
    try:
        async with anthropic.AsyncAnthropic(
            api_key=settings.anthropic_api_key,
            timeout=_TIMEOUT_SECONDS,
            max_retries=_MAX_RETRIES,
        ) as client:
            if settings.anthropic_model in _CON_FALLBACK:
                respuesta = await client.beta.messages.create(
                    **pedido, betas=[_BETA_FALLBACK], fallbacks="default"
                )
            else:
                respuesta = await client.messages.create(**pedido)
    except anthropic.RateLimitError as exc:
        raise ClaudeUnavailableError("HTTP 429") from exc
    except anthropic.APIStatusError as exc:
        if exc.status_code >= 500:
            raise ClaudeUnavailableError(f"HTTP {exc.status_code}") from exc
        # Clave, modelo dado de baja, pedido mal armado: es de configuración.
        # Va el mensaje de Anthropic (no trae la clave) para ver el motivo real.
        logger.error(
            "Claude (%s) respondió %s: %s", settings.anthropic_model, exc.status_code, exc.message
        )
        raise
    except anthropic.APIConnectionError as exc:
        raise ClaudeUnavailableError(type(exc).__name__) from exc
    return _leer_respuesta(respuesta)
