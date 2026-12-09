"""Registro en memoria de los pases de WebSocket ya usados (ADR-0035).

Alcanza con la memoria del proceso porque el backend corre en una sola
instancia (los sockets abiertos también viven ahí, `core/ws_manager.py`).
Con más de una instancia, un pase usado en una se podría volver a usar en
otra durante sus segundos de vida: ese día el registro pasa a un almacén
compartido (va con R4, Redis)."""

import time

from app.modules.identity.application.ports import UsedTicketRegistry


class InMemoryUsedTicketRegistry(UsedTicketRegistry):
    def __init__(self) -> None:
        self._used: dict[str, float] = {}

    def consume(self, jti: str, expires_at: float) -> bool:
        now = time.time()
        # Lo vencido ya no hace falta: el token solo deja de valer.
        for old in [key for key, exp in self._used.items() if exp <= now]:
            del self._used[old]
        if expires_at <= now or jti in self._used:
            return False
        self._used[jti] = expires_at
        return True


# Uno por proceso: lo comparten todos los pedidos.
used_ws_tickets = InMemoryUsedTicketRegistry()
