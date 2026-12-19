"""Utilidades de seguridad: hashing de contraseñas y tokens JWT.

Mantiene la criptografía aislada del dominio para que los casos de uso
dependan de funciones puras y testeables.
"""

from collections.abc import AsyncIterator, Awaitable, Callable
from contextlib import asynccontextmanager
from datetime import datetime, timedelta, timezone
from typing import Any

import bcrypt
import jwt

from app.core.config import settings
from app.core import password_gate as gate_module
from app.core.password_gate import HashGate, HashTurn, HashWork

# bcrypt sólo mira los primeros 72 bytes. passlib (hasta el 2026-10-21)
# cortaba en silencio y bcrypt 5 en cambio da error, así que se corta acá:
# si no, las contraseñas de más de 72 bytes guardadas con passlib dejarían de
# verificar. Una contraseña admite hasta 128 caracteres (schemas de identity).
_BCRYPT_MAX_BYTES = 72


def _bcrypt_input(plain_password: str) -> bytes:
    return plain_password.encode("utf-8")[:_BCRYPT_MAX_BYTES]

# Tipos de token emitidos
ACCESS_TOKEN = "access"
REFRESH_TOKEN = "refresh"
# Pase de un solo uso para abrir un WebSocket (ADR-0035). Vence en segundos:
# es lo único de la sesión que viaja en una dirección.
WS_TICKET = "ws_ticket"
WS_TICKET_TTL_SECONDS = 30


# --- Contraseñas ---
def hash_password(plain_password: str) -> str:
    """Devuelve el hash bcrypt de una contraseña en texto plano."""
    salt = bcrypt.gensalt(rounds=settings.bcrypt_rounds)
    return bcrypt.hashpw(_bcrypt_input(plain_password), salt).decode("ascii")


def password_needs_rehash(hashed_password: str) -> bool:
    """Si el hash guardado tiene un costo distinto del actual (`bcrypt_rounds`):
    las cuentas de antes del cambio a 10 tienen costo 12."""
    partes = hashed_password.split("$")
    try:
        return len(partes) == 4 and int(partes[2]) != settings.bcrypt_rounds
    except ValueError:
        return False


def verify_password(plain_password: str, hashed_password: str) -> bool:
    """Compara una contraseña en texto plano contra su hash."""
    try:
        return bcrypt.checkpw(_bcrypt_input(plain_password), hashed_password.encode("ascii"))
    except ValueError:
        # Hash con formato inválido: no verifica, en vez de un 500.
        return False


# bcrypt tarda ~250 ms a costo 12 (~60 ms a costo 10, el de hoy) y es CPU puro.
# El backend corre en un solo proceso de uvicorn: llamado directo desde un handler async congela el event
# loop y con él a todos los usuarios. Por eso corre en un hilo (bcrypt suelta
# el GIL mientras calcula), y siempre detrás del tope de hashes a la vez
# (`core/password_gate.py`, ADR-0040): si no hay lugar, `ServerBusyError`.
class _GatedTurn:
    def __init__(
        self, turn: HashTurn, before_hash: Callable[[], Awaitable[None]] | None
    ) -> None:
        self._turn = turn
        self._before_hash = before_hash

    async def hash(self, plain_password: str) -> str:
        await self._rest()
        return await self._turn.run(hash_password, plain_password)

    async def verify(self, plain_password: str, hashed_password: str) -> bool:
        await self._rest()
        return await self._turn.run(verify_password, plain_password, hashed_password)

    async def _rest(self) -> None:
        if self._before_hash is not None:
            await self._before_hash()


class GatedPasswordHasher:
    """El hash de contraseñas con tope: lo que usan los casos de uso de
    identity (puerto `PasswordHasher`).

    `async with hasher.turn(kind) as turn:` admite el pedido (o lanza
    `ServerBusyError`, sin esperar nada) y adentro `turn.hash` / `turn.verify`
    esperan su turno de CPU y calculan.

    `before_hash` corre antes de cada hash, y antes de esperar el turno de
    CPU: en un pedido de la API suelta la conexión de la base
    (`core/database.py::release_connection`), así ni la espera ni el cálculo
    retienen una. Sin él (scripts), sólo aplica el tope."""

    def __init__(
        self,
        gate: HashGate | None = None,
        *,
        before_hash: Callable[[], Awaitable[None]] | None = None,
    ) -> None:
        self._gate = gate
        self._before_hash = before_hash

    @asynccontextmanager
    async def turn(self, kind: HashWork) -> AsyncIterator[_GatedTurn]:
        gate = self._gate or gate_module.password_gate
        async with gate.turn(kind) as turn:
            yield _GatedTurn(turn, self._before_hash)


async def hash_password_async(plain_password: str) -> str:
    """`hash_password` en un hilo del tope, sin bloquear el event loop. Para
    lo que no tiene una conexión de la base tomada; identity usa su
    `PasswordHasher`."""
    async with GatedPasswordHasher().turn(HashWork.OTHER) as turn:
        return await turn.hash(plain_password)


async def verify_password_async(plain_password: str, hashed_password: str) -> bool:
    """`verify_password` en un hilo del tope, sin bloquear el event loop."""
    async with GatedPasswordHasher().turn(HashWork.OTHER) as turn:
        return await turn.verify(plain_password, hashed_password)


# --- JWT ---
def _create_token(
    subject: str,
    token_type: str,
    expires_delta: timedelta,
    extra_claims: dict[str, Any] | None = None,
) -> str:
    now = datetime.now(timezone.utc)
    payload: dict[str, Any] = {
        "sub": subject,
        "type": token_type,
        "iat": now,
        "exp": now + expires_delta,
    }
    if extra_claims:
        payload.update(extra_claims)
    return jwt.encode(payload, settings.jwt_secret_key, algorithm=settings.jwt_algorithm)


def create_access_token(subject: str, extra_claims: dict[str, Any] | None = None) -> str:
    """Genera un access token de corta duración."""
    return _create_token(
        subject,
        ACCESS_TOKEN,
        timedelta(minutes=settings.access_token_expire_minutes),
        extra_claims,
    )


def create_refresh_token(
    subject: str, jti: str, extra_claims: dict[str, Any] | None = None
) -> str:
    """Genera un refresh token de larga duración.

    `jti` identifica la sesión (tabla `refresh_sessions`) para permitir
    revocación server-side y rotación (ADR-0002). Lo genera y persiste quien
    llama (capa de aplicación), no esta función. `extra_claims` lleva lo que
    tiene que sobrevivir a la rotación (la marca de sesión verificada en dos
    pasos, ADR-0023).
    """
    return _create_token(
        subject,
        REFRESH_TOKEN,
        timedelta(days=settings.refresh_token_expire_days),
        extra_claims={**(extra_claims or {}), "jti": jti},
    )


def create_ws_ticket(subject: str, jti: str, extra_claims: dict[str, Any] | None = None) -> str:
    """Genera el pase para abrir un WebSocket. `jti` lo identifica para que
    se pueda usar una sola vez (lo registra la capa de aplicación)."""
    return _create_token(
        subject,
        WS_TICKET,
        timedelta(seconds=WS_TICKET_TTL_SECONDS),
        extra_claims={**(extra_claims or {}), "jti": jti},
    )


def decode_token(token: str) -> dict[str, Any]:
    """Decodifica y valida un JWT. Lanza jwt.PyJWTError si es inválido o expiró."""
    return jwt.decode(
        token,
        settings.jwt_secret_key,
        algorithms=[settings.jwt_algorithm],
    )
