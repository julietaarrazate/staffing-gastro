"""`WebPushSender`: adaptador real de Web Push (RFC 8030) vía `pywebpush`.

`pywebpush.webpush` es una llamada de red **síncrona** (usa `requests` por
debajo); se corre en hilos para no bloquear el loop async del proceso. Los
hilos son propios y pocos (`_PUSH_EXECUTOR`): un servicio push lento no le
saca el hilo a otro trabajo del servidor (los hashes de contraseña usan el
conjunto por defecto).

Antes de cada envío se vuelve a mirar la dirección: la forma
(`is_known_push_endpoint`) y, además, el host que va a usar `requests`
(`_host_para_requests`). El pedido sale con una sesión que no sigue
redirecciones: la respuesta de un servicio push nunca manda al servidor a
otra dirección.

Reintentos: se reintenta solo lo que puede pasar solo (timeout o error de
conexión, y estados 429/500/502/503/504 del servicio push), hasta 3 intentos
en total, con espera exponencial de 1 s y 2 s multiplicada por un jitter en
[0.5, 1.5]. Un 429 con `Retry-After` en segundos (hasta 5) espera eso; si pide
más, no se reintenta. Motivo: el aviso de «turno cerca tuyo» es urgente y un
503 pasajero lo dejaba perdido. Cualquier otro fallo no se reintenta. La cola
durable queda para cuando haya datos de pérdidas que la justifiquen.

Si el proveedor entregó pero respondió 5xx o hubo timeout de lectura, el
reintento podría mostrar el aviso dos veces: por eso cada llamada a `send`
genera un único `tag` (va en el payload y se reusa en todos sus reintentos), y
el service worker lo usa como `tag` de la notificación, así el celular
reemplaza en silencio en vez de apilar. Un `SSLError` no es pasajero: no se
reintenta.
"""

import asyncio
import json
import logging
import random
from collections.abc import Awaitable, Callable
from concurrent.futures import ThreadPoolExecutor
from dataclasses import dataclass
from uuid import uuid4

import requests
from urllib3.exceptions import LocationParseError
from urllib3.util import parse_url

from app.core.config import Settings
from app.modules.notification.domain.entities import PushSubscription
from app.modules.notification.domain.push_policy import DEFAULT_PUSH_POLICY, PushPolicy
from app.modules.notification.domain.push_sender import PushSender, PushSendResult
from app.modules.notification.domain.value_objects import (
    is_known_push_endpoint,
    is_push_service_host,
)

logger = logging.getLogger(__name__)

_PUSH_TIMEOUT_SECONDS = 10

# Hilos propios de los envíos (ver docstring). Los hilos sólo esperan la
# respuesta del servicio push (no gastan CPU), así que son baratos: dieciséis
# dejan pasar el aviso de un turno nuevo a muchas personas sin que uno lento
# frene al resto, y siguen sin tocar el conjunto por defecto.
_PUSH_EXECUTOR = ThreadPoolExecutor(max_workers=16, thread_name_prefix="push")


class _SesionSinRedirecciones(requests.Session):
    """Sesión de `requests` que nunca sigue una redirección, la pida quien la
    pida: un 3xx vuelve como respuesta y `pywebpush` lo trata como fallo."""

    def request(self, method, url, **kwargs):  # type: ignore[no-untyped-def]
        kwargs["allow_redirects"] = False
        return super().request(method, url, **kwargs)


def _host_para_requests(endpoint: str) -> str | None:
    """El host al que `requests` le va a hablar con esta dirección (la lee con
    `urllib3`, no con `urllib.parse`). `None` si no la puede leer."""
    try:
        return parse_url(endpoint).host
    except (LocationParseError, ValueError):
        return None


def _endpoint_enviable(endpoint: str) -> bool:
    return is_known_push_endpoint(endpoint) and is_push_service_host(
        _host_para_requests(endpoint)
    )

_MAX_INTENTOS = 3
_BACKOFF_BASE_SECONDS = 1.0
_JITTER_MIN = 0.5
_JITTER_MAX = 1.5
_STATUS_REINTENTABLES = frozenset({429, 500, 502, 503, 504})
# Tope de espera por `Retry-After`: más que esto no vale la pena retener la
# tarea (el apagado cancela las pendientes a los 10 s).
_RETRY_AFTER_MAX_SECONDS = 5


@dataclass(frozen=True)
class _IntentoPush:
    """Resultado interno de un intento: el del puerto, más si conviene
    reintentar, cuánto pidió esperar el servicio y qué falló (para el log)."""

    resultado: PushSendResult
    reintentable: bool = False
    retry_after: int | None = None
    motivo: str = ""


def _parsear_retry_after(valor: object) -> int | None:
    """`Retry-After` en segundos enteros; una fecha HTTP u otro valor → None."""
    if not isinstance(valor, str):
        return None
    valor = valor.strip()
    # Largo acotado: un header gigante no debe llegar a `int()`.
    if len(valor) > 4:
        return None
    return int(valor) if valor.isascii() and valor.isdigit() else None


class WebPushSender(PushSender):
    """Adaptador real: envía la notificación al servicio push del navegador
    (Chrome/Firefox/Edge) cifrada con las claves de la suscripción, firmada
    con las claves VAPID del servidor."""

    def __init__(
        self,
        settings: Settings,
        *,
        dormir: Callable[[float], Awaitable[None]] = asyncio.sleep,
        jitter: Callable[[float, float], float] = random.uniform,
    ) -> None:
        self._settings = settings
        # Inyectables para que los tests no esperen de verdad.
        self._dormir = dormir
        self._jitter = jitter

    async def send(
        self,
        subscription: PushSubscription,
        *,
        title: str,
        body: str,
        url: str = "/",
        policy: PushPolicy = DEFAULT_PUSH_POLICY,
    ) -> PushSendResult:
        if not _endpoint_enviable(subscription.endpoint):
            # Suscripciones guardadas con una validación anterior, más laxa:
            # nunca se les hace POST. `GONE`
            # hace que el llamador la purgue, igual que un 404/410. No se
            # loguea el endpoint: puede ser una URL interna o con datos.
            logger.warning(
                "WebPushSender: endpoint fuera de los servicios push conocidos, "
                "se descarta sin enviar (user_id=%s)",
                subscription.user_id,
            )
            return PushSendResult.GONE
        # Un solo tag por llamada, igual en cada reintento (ver docstring).
        tag = f"staffya-{uuid4().hex}"
        intento = 1
        while True:
            try:
                resultado = await asyncio.get_running_loop().run_in_executor(
                    _PUSH_EXECUTOR, self._send_sync, subscription, title, body, url, tag, policy
                )
            except Exception:
                # Defensa en profundidad: aunque `_send_sync` ya atrapa sus
                # propios errores, un fallo inesperado acá tampoco debe
                # propagarse (contrato del puerto: nunca lanza).
                logger.exception(
                    "WebPushSender: fallo inesperado enviando push (user_id=%s)",
                    subscription.user_id,
                )
                return PushSendResult.FAILED
            if not resultado.reintentable:
                return resultado.resultado
            espera = self._espera_antes_de_reintentar(intento, resultado.retry_after)
            if intento >= _MAX_INTENTOS or espera is None:
                logger.warning(
                    "WebPushSender: se rinde tras %s intento(s) (%s, user_id=%s)",
                    intento,
                    resultado.motivo,
                    subscription.user_id,
                )
                return PushSendResult.FAILED
            logger.info(
                "WebPushSender: reintento (%s, intento %s de %s, user_id=%s)",
                resultado.motivo,
                intento,
                _MAX_INTENTOS,
                subscription.user_id,
            )
            await self._dormir(espera)
            intento += 1

    def _espera_antes_de_reintentar(self, intento: int, retry_after: int | None) -> float | None:
        """Segundos a esperar, o None si el servicio pide esperar demasiado."""
        if retry_after is not None:
            return float(retry_after) if retry_after <= _RETRY_AFTER_MAX_SECONDS else None
        base = _BACKOFF_BASE_SECONDS * (2 ** (intento - 1))
        return base * self._jitter(_JITTER_MIN, _JITTER_MAX)

    def _send_sync(
        self,
        subscription: PushSubscription,
        title: str,
        body: str,
        url: str,
        tag: str,
        policy: PushPolicy,
    ) -> _IntentoPush:
        from pywebpush import WebPushException, webpush

        sesion = _SesionSinRedirecciones()
        try:
            webpush(
                subscription_info={
                    "endpoint": subscription.endpoint,
                    "keys": {
                        "p256dh": subscription.p256dh_key,
                        "auth": subscription.auth_key,
                    },
                },
                data=json.dumps({"title": title, "body": body, "url": url, "tag": tag}),
                vapid_private_key=self._settings.vapid_private_key,
                vapid_claims={"sub": f"mailto:{self._settings.vapid_contact_email}"},
                # Sin timeout, un servicio que no responde dejaba un hilo del
                # pool colgado por cada aviso (revisión de seguridad 2026-10-20).
                timeout=_PUSH_TIMEOUT_SECONDS,
                # Vigencia: cuánto guarda el servicio push el aviso si el
                # celular no está conectado. La librería usa 0 por defecto, y
                # con 0 el aviso se descarta al instante (sin señal, subte,
                # ahorro de batería): la persona nunca se entera.
                ttl=policy.ttl_seconds,
                headers={"Urgency": policy.urgency.value},
                requests_session=sesion,
            )
            return _IntentoPush(PushSendResult.SENT)
        except requests.exceptions.SSLError as exc:
            # Subclase de ConnectionError pero no es pasajero: no se reintenta.
            logger.warning(
                "WebPushSender: error TLS, no se reintenta (user_id=%s): %s",
                subscription.user_id,
                type(exc).__name__,
            )
            return _IntentoPush(PushSendResult.FAILED)
        except (requests.exceptions.Timeout, requests.exceptions.ConnectionError) as exc:
            return _IntentoPush(PushSendResult.FAILED, reintentable=True, motivo=type(exc).__name__)
        except WebPushException as exc:
            status_code = getattr(exc.response, "status_code", None)
            if status_code in (404, 410):
                logger.info(
                    "WebPushSender: endpoint dado de baja (status=%s, user_id=%s)",
                    status_code,
                    subscription.user_id,
                )
                return _IntentoPush(PushSendResult.GONE)
            if status_code in _STATUS_REINTENTABLES:
                retry_after = None
                if status_code == 429:
                    headers = getattr(exc.response, "headers", None) or {}
                    retry_after = _parsear_retry_after(headers.get("Retry-After"))
                return _IntentoPush(
                    PushSendResult.FAILED,
                    reintentable=True,
                    retry_after=retry_after,
                    motivo=f"status={status_code}",
                )
            logger.warning(
                "WebPushSender: fallo del proveedor (status=%s, user_id=%s): %s",
                status_code,
                subscription.user_id,
                exc,
            )
            return _IntentoPush(PushSendResult.FAILED)
        finally:
            sesion.close()
