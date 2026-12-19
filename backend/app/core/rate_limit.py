"""Rate limiting simple en memoria.

Pensado para proteger endpoints sensibles (login/registro) de fuerza bruta sin
introducir infraestructura externa. Es **por proceso**: con un solo worker (el
deploy actual) alcanza; escalar horizontalmente requeriría un store compartido
(Redis) y un ADR. Ver docs/reference/SECURITY.md.
"""

import logging
import ipaddress
import math
import time
from collections import defaultdict

from fastapi import HTTPException, Request, status

from app.core.config import settings
from app.core.edge import client_ip

logger = logging.getLogger(__name__)



def espera_legible(seconds: int) -> str:
    """Cuánto esperar, en palabras: «30 segundos», «1 minuto», «15 minutos».
    Redondea para arriba (no promete menos de lo que falta)."""
    seconds = max(1, int(seconds))
    if seconds < 60:
        return f"{seconds} segundo" + ("" if seconds == 1 else "s")
    minutes = math.ceil(seconds / 60)
    if minutes < 60:
        return f"{minutes} minuto" + ("" if minutes == 1 else "s")
    hours = math.ceil(minutes / 60)
    return f"{hours} hora" + ("" if hours == 1 else "s")


def retry_after_headers(seconds: int) -> dict[str, str]:
    return {"Retry-After": str(max(1, int(seconds)))}


def network_key(ip: str) -> str:
    """La clave con la que se cuenta una IP. Una conexión IPv6 de hogar o de
    celular tiene un bloque /64 entero para ella: contando por dirección
    exacta, rotarla dentro del bloque salteaba el límite (12 altas de 12,
    revisión previa a la beta, 2026-12-16). IPv6 se cuenta por su /64; IPv4,
    por dirección. Lo que no sea una IP queda como llegó."""
    try:
        address = ipaddress.ip_address(ip)
    except ValueError:
        return ip
    if isinstance(address, ipaddress.IPv6Address):
        if address.ipv4_mapped is not None:
            return str(address.ipv4_mapped)
        return str(ipaddress.ip_network(f"{address}/64", strict=False))
    return str(address)


# Registro de todos los limitadores creados, para poder resetearlos en tests.
_registry: list["RateLimiter"] = []


class RateLimiter:
    """Ventana fija por IP. Usar como dependencia de FastAPI (`Depends`)."""

    def __init__(
        self,
        *,
        max_attempts: int,
        window_seconds: int,
        name: str,
        exceeded_message: str | None = None,
    ) -> None:
        # `exceeded_message`: texto fijo del 429 en vez del genérico «Esperá X»
        # (para topes diarios, donde «esperá 14 horas» confunde).
        self.exceeded_message = exceeded_message
        self.max_attempts = max_attempts
        self.window_seconds = window_seconds
        self.name = name
        self._hits: dict[str, list[float]] = defaultdict(list)
        _registry.append(self)

    def check(self, key: str) -> None:
        """Cuenta un intento contra `key` (IP, user id, lo que corresponda) y
        tira 429 si superó el límite. Separado de `__call__` para poder
        usarse en endpoints autenticados con una clave que no sea la IP
        (ver `chat/api/routes.py`, PRODUCTION_HARDENING.md)."""
        if not settings.rate_limit_enabled:
            return
        if self.is_exceeded(key):
            self.reject(key)
        self.record(key)

    def _recent(self, key: str) -> list[float]:
        now = time.monotonic()
        recent = [t for t in self._hits.get(key, []) if now - t < self.window_seconds]
        if recent:
            self._hits[key] = recent
        else:
            self._hits.pop(key, None)
        return recent

    def retry_after(self, key: str) -> int:
        """Segundos hasta que `key` vuelva a poder intentar: cuando vence el
        intento más viejo de la ventana (mínimo 1)."""
        recent = self._recent(key)
        if not recent:
            return 1
        return max(1, math.ceil(self.window_seconds - (time.monotonic() - min(recent))))

    def is_exceeded(self, key: str) -> bool:
        """Consulta sin sumar: ¿`key` ya llegó al límite en la ventana?
        Para limitadores que cuentan solo algunos intentos (los fallidos del
        login por email, ver `identity/api/routes.py`)."""
        if not settings.rate_limit_enabled:
            return False
        return len(self._recent(key)) >= self.max_attempts

    def remaining(self, key: str) -> int:
        """Consulta sin sumar: cuántos intentos le quedan a `key` en la
        ventana (para mostrar «te quedan N consultas hoy»)."""
        return max(0, self.max_attempts - len(self._recent(key)))

    def record(self, key: str) -> None:
        """Suma un intento contra `key` sin chequear el límite."""
        if not settings.rate_limit_enabled:
            return
        self._hits[key] = [*self._recent(key), time.monotonic()]

    def forget(self, key: str) -> None:
        """Olvida los intentos de `key` (p. ej. los fallos de ingreso de una
        cuenta que acaba de restablecer su contraseña)."""
        self._hits.pop(key, None)

    def reject(self, key: str, *, hint: str | None = None) -> None:
        """Tira el 429. PRODUCTION_HARDENING.md: un solo punto de log para
        los 429 de todos los limitadores (login/register/refresh/chat/etc.)
        — la `key` es IP, user_id o un hash, nunca un dato sensible en sí
        misma."""
        logger.warning("429 rate limit '%s' key=%s", self.name, key)
        wait = self.retry_after(key)
        raise HTTPException(
            status_code=status.HTTP_429_TOO_MANY_REQUESTS,
            detail=self.exceeded_message
            or (
                f"Demasiados intentos. Esperá {espera_legible(wait)} y volvé a probar."
                + (f" {hint}" if hint else "")
            ),
            headers=retry_after_headers(wait),
        )

    async def __call__(self, request: Request) -> None:
        self.check(network_key(client_ip(request)))

    def reset(self) -> None:
        self._hits.clear()


def reset_all_rate_limiters() -> None:
    """Limpia el estado de todos los limitadores (uso en tests)."""
    for limiter in _registry:
        limiter.reset()
