"""Puertos del módulo identity hacia otras capas."""

from abc import ABC, abstractmethod
from contextlib import AbstractAsyncContextManager
from typing import Protocol
from uuid import UUID

from app.core.password_gate import HashWork


class LiveConnectionCloser(ABC):
    """Puerto: cortar las conexiones en vivo (avisos y chat por WebSocket)
    abiertas de una cuenta a la que se le revocaron todas las sesiones
    (contraseña nueva, reclamo por Google, alta de dos pasos).

    Un socket autoriza sólo al conectarse: sin este corte seguiría entregando
    lo de la cuenta hasta que venza su token (PRI-04)."""

    @abstractmethod
    async def close_for_user(self, user_id: UUID) -> int:
        """Cierra lo que esa persona tenga abierto. Devuelve cuántas conexiones."""


class UsedTicketRegistry(ABC):
    """Puerto: recordar qué pases de WebSocket ya se usaron (ADR-0035).

    Un pase vale una sola vez. Sólo hace falta recordarlo hasta que vence
    (segundos)."""

    @abstractmethod
    def consume(self, jti: str, expires_at: float) -> bool:
        """Marca el pase como usado. `False` si ya lo estaba."""


class PasswordTurn(Protocol):
    """Un lugar admitido para calcular un hash de contraseña."""

    async def hash(self, plain_password: str) -> str:
        """El hash bcrypt de una contraseña."""
        ...

    async def verify(self, plain_password: str, hashed_password: str) -> bool:
        """Si la contraseña corresponde a ese hash."""
        ...


class PasswordHasher(Protocol):
    """Puerto: el hash de contraseñas con tope (ADR-0040). Lo cumple
    `GatedPasswordHasher` (`core/security.py`).

    El caso de uso pide un turno ANTES de leer nada de la base
    (`async with hasher.turn(...)`): si no hay lugar, `ServerBusyError` sale
    ahí, sin haber tomado una conexión. Adentro del turno lee lo que necesite
    y pide el hash; quien lo implementa garantiza que ningún hash corre con
    una conexión de la base tomada."""

    def turn(self, kind: HashWork) -> AbstractAsyncContextManager[PasswordTurn]:
        """Admite el pedido o lanza `ServerBusyError`."""
        ...
