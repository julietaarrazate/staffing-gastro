"""Tope de hashes de contraseña a la vez, con cola acotada (ADR-0040).

bcrypt a costo 12 es CPU puro: un cuarto de segundo de un núcleo entero por
hash. El backend corre en una fracción de núcleo, así que los hashes que se
piden a la vez no se hacen más rápido: se reparten la misma CPU, tardan todos
más y le sacan tiempo al resto de la app. Sin tope, una tanda de altas o de
ingresos dejaba sin responder también a quien ya estaba adentro.

Este módulo decide cuántos hashes corren a la vez, cuántos pedidos esperan y
cuánto. Lo que no entra recibe `ServerBusyError` (la API lo contesta como 503
con `Retry-After`) en el acto, antes de tocar la base.

Dos cupos distintos:

- **Admisión** (`turn`): cuántos pedidos están adentro, entre los que
  calculan y los que esperan. Se decide al entrar, sin esperar nada: o hay
  lugar o no. Así la cola no crece sin límite. De esos lugares, lo que no es
  ingreso (el alta, la contraseña nueva) no puede ocupar los últimos
  `login_reserve`: una tanda de altas no deja sin lugar al ingreso. Y el
  ingreso deja siempre `OTHERS_FLOOR` lugar libre para el resto: una tanda
  de ingresos tampoco deja al alta en cero.
- **CPU** (`run`): cuántos hashes calculan a la vez. Quien no consigue turno
  dentro de `max_wait` segundos recibe el mismo `ServerBusyError`. El turno
  es primero para los ingresos, pero no más de `LOGIN_BURST` seguidos
  mientras espere otro pedido.

El lugar de CPU se devuelve cuando el hilo TERMINA, no cuando quien lo pidió
deja de esperar: si el navegador corta el pedido, bcrypt sigue calculando y
ese lugar sigue ocupado de verdad. Devolverlo antes dejaría entrar más hashes
de los que la CPU aguanta, que es el problema que este módulo resuelve.

El estado vive en la memoria del proceso: alcanza porque el backend corre en
una sola instancia (lo mismo que el límite de intentos, `core/rate_limit.py`).
"""

from __future__ import annotations

import asyncio
import logging
import time
from collections import deque
from collections.abc import Callable
from concurrent.futures import ThreadPoolExecutor
from enum import Enum
from typing import Any, TypeVar

from app.core.config import settings

logger = logging.getLogger(__name__)

T = TypeVar("T")

SERVER_BUSY_CODE = "server_busy"
SERVER_BUSY_MESSAGE = "Está entrando mucha gente. Probá de nuevo en unos segundos."

# El ingreso con contraseña no pide cuenta: cualquiera lo dispara con un email
# inventado (el hash de relleno). Por eso su ventaja tiene techo: deja un lugar
# para el resto y cede el turno después de dos seguidos.
OTHERS_FLOOR = 1
LOGIN_BURST = 2
# Un aviso de rechazo en el registro cada tantos segundos, con la cuenta de
# los que hubo: con el tope lleno hay un rechazo por pedido. El primero de una
# tanda se avisa en el acto; los que siguen, juntos, al cerrar la ventana.
BUSY_LOG_EVERY_SECONDS = 10.0


class ServerBusyError(Exception):
    """No hay lugar para otro hash de contraseña ahora. `retry_after` son los
    segundos que la API le dice al cliente que espere (`Retry-After`)."""

    def __init__(self, retry_after: int) -> None:
        super().__init__(SERVER_BUSY_MESSAGE)
        self.retry_after = retry_after


class HashWork(str, Enum):
    """Qué pide el hash. La reserva y la prioridad son sólo del ingreso."""

    # Ingreso con contraseña, también su hash de relleno. Usa los lugares
    # reservados y pasa adelante en la cola (es de quien ya tiene cuenta),
    # con el techo de `OTHERS_FLOOR` y `LOGIN_BURST`.
    LOGIN = "login"
    SIGNUP = "signup"
    # Contraseña nueva y lo interno (panel de admin). Como el alta, no usa
    # los lugares reservados.
    OTHER = "other"


class HashTurn:
    """Un lugar admitido en el tope. Se usa como `async with gate.turn(...)`:
    adentro se lee lo que haga falta de la base y se pide el hash con `run`.
    Al salir el lugar se devuelve, salvo que un hilo de este turno siga
    calculando: ahí lo devuelve el hilo al terminar."""

    def __init__(self, gate: HashGate, kind: HashWork) -> None:
        self._gate = gate
        self.kind = kind
        self._in_flight = 0
        self._closed = False
        self._released = False

    async def __aenter__(self) -> HashTurn:
        return self

    async def __aexit__(self, *_exc: object) -> None:
        self.close()

    def close(self) -> None:
        self._closed = True
        self._gate._release_admission_if_idle(self)

    async def run(self, fn: Callable[..., T], *args: Any) -> T:
        """Corre `fn(*args)` (un hash o una verificación) en un hilo del tope,
        esperando turno de CPU como mucho `max_wait` segundos."""
        return await self._gate._run(self, fn, *args)


class HashGate:
    def __init__(
        self,
        *,
        concurrency: int,
        queue: int,
        max_wait_seconds: float,
        login_reserve: int,
        retry_after_seconds: int,
    ) -> None:
        self._concurrency = max(1, concurrency)
        self._capacity = self._concurrency + max(0, queue)
        # Lo que no es ingreso siempre conserva al menos un lugar: una reserva
        # mal puesta no puede dejar al alta afuera para siempre.
        self._unreserved_capacity = max(1, self._capacity - max(0, login_reserve))
        # Y al revés: el ingreso no ocupa el último lugar (si hay más de uno).
        self._login_capacity = max(1, self._capacity - OTHERS_FLOOR)
        self._max_wait = max(0.0, max_wait_seconds)
        self._retry_after = max(1, retry_after_seconds)
        self._admitted = 0
        self._admitted_unreserved = 0
        self._running = 0
        # Dos colas: los ingresos pasan antes que el resto. Sin eso la reserva
        # daba un lugar para esperar pero no el turno, y un ingreso vencía
        # detrás de una fila de altas.
        self._login_waiters: deque[asyncio.Future[None]] = deque()
        self._waiters: deque[asyncio.Future[None]] = deque()
        # Turnos seguidos que se llevó el ingreso (hasta `LOGIN_BURST`).
        self._logins_in_a_row = 0
        self._last_busy_log = float("-inf")
        self._rejected_since_log = 0
        self._busy_summary_pending = False
        # Hilos propios: el pool por defecto de asyncio (`to_thread`) lo
        # comparten el envío de push y otros usos, y una tanda de hashes no
        # tiene que dejarlos sin hilo ni al revés.
        self._executor = ThreadPoolExecutor(
            max_workers=self._concurrency, thread_name_prefix="bcrypt"
        )

    # --- Admisión -----------------------------------------------------

    def _has_room(self, kind: HashWork) -> bool:
        if self._admitted >= self._capacity:
            return False
        if kind is HashWork.LOGIN:
            return self._admitted - self._admitted_unreserved < self._login_capacity
        return self._admitted_unreserved < self._unreserved_capacity

    def _reject(self, kind: HashWork, reason: str) -> ServerBusyError:
        self._rejected_since_log += 1
        since_last = time.monotonic() - self._last_busy_log
        if since_last >= BUSY_LOG_EVERY_SECONDS:
            self._log_busy(kind.value, reason)
        elif not self._busy_summary_pending:
            # Los rechazos del resto de la ventana se avisan al cerrarla,
            # aunque no llegue ningún otro: si no, la cuenta de una tanda
            # corta quedaba sin escribir.
            loop = _running_loop()
            if loop is not None:
                self._busy_summary_pending = True
                loop.call_later(BUSY_LOG_EVERY_SECONDS - since_last, self._log_busy_summary)
        return ServerBusyError(self._retry_after)

    def _log_busy(self, kind: str, reason: str) -> None:
        logger.warning(
            "password_hash.busy",
            extra={
                "kind": kind,
                "admitted": self._admitted,
                "reason": reason,
                "rejected": self._rejected_since_log,
            },
        )
        self._last_busy_log = time.monotonic()
        self._rejected_since_log = 0

    def _log_busy_summary(self) -> None:
        self._busy_summary_pending = False
        if self._rejected_since_log:
            self._log_busy("all", "summary")

    def ensure_room(self, kind: HashWork) -> None:
        """Lanza `ServerBusyError` si hoy no hay lugar, sin ocupar ninguno.

        Para mirar antes del límite de intentos y de Turnstile: un pedido que
        se va a rechazar por falta de lugar no le gasta a la persona un
        intento ni su comprobación anti-robots. No reserva nada: el lugar se
        toma después, con `turn`."""
        if not self._has_room(kind):
            raise self._reject(kind, "full")

    def turn(self, kind: HashWork) -> HashTurn:
        """Admite el pedido o lanza `ServerBusyError`. No espera nada."""
        if not self._has_room(kind):
            raise self._reject(kind, "full")
        self._admitted += 1
        if kind is not HashWork.LOGIN:
            self._admitted_unreserved += 1
        return HashTurn(self, kind)

    def _release_admission_if_idle(self, turn: HashTurn) -> None:
        if turn._released or not turn._closed or turn._in_flight > 0:
            return
        turn._released = True
        self._admitted -= 1
        if turn.kind is not HashWork.LOGIN:
            self._admitted_unreserved -= 1

    # --- CPU ----------------------------------------------------------

    async def _acquire_slot(self, turn: HashTurn) -> None:
        if self._running < self._concurrency and not self._login_waiters and not self._waiters:
            self._running += 1
            self._count_turn(login=turn.kind is HashWork.LOGIN)
            return
        waiter: asyncio.Future[None] = asyncio.get_running_loop().create_future()
        queue = self._login_waiters if turn.kind is HashWork.LOGIN else self._waiters
        queue.append(waiter)
        try:
            # `asyncio.timeout` y no `wait_for`: en Python 3.11 `wait_for` se
            # traga la cancelación si el lugar llegó en ese mismo instante.
            async with asyncio.timeout(self._max_wait):
                await waiter
        except BaseException as exc:
            if waiter.done() and not waiter.cancelled():
                # Le dieron el lugar en el mismo instante en que dejó de
                # esperar (venció o lo cancelaron): pasa al que sigue.
                self._release_slot()
            else:
                waiter.cancel()
                try:
                    queue.remove(waiter)
                except ValueError:
                    pass
            if isinstance(exc, TimeoutError):
                raise self._reject(turn.kind, "wait") from None
            raise

    def _count_turn(self, *, login: bool) -> None:
        self._logins_in_a_row = min(self._logins_in_a_row + 1, LOGIN_BURST) if login else 0

    def _release_slot(self) -> None:
        """Pasa el lugar de CPU al que sigue, o lo libera. Primero los
        ingresos, pero después de `LOGIN_BURST` seguidos le toca a otro pedido
        si hay alguno esperando; dentro de cada cola, por orden de llegada."""
        while self._login_waiters or self._waiters:
            others_turn = bool(self._waiters) and (
                not self._login_waiters or self._logins_in_a_row >= LOGIN_BURST
            )
            waiter = (self._waiters if others_turn else self._login_waiters).popleft()
            loop = waiter.get_loop()
            if waiter.done() or loop.is_closed():
                continue
            self._count_turn(login=not others_turn)
            if loop is _running_loop():
                waiter.set_result(None)
            else:
                # Sólo pasa si el hilo terminó con su loop ya cerrado y el que
                # espera es de otro (pruebas): se le avisa en el suyo.
                loop.call_soon_threadsafe(self._grant, waiter)
            return
        self._running -= 1

    def _grant(self, waiter: asyncio.Future[None]) -> None:
        if waiter.done():
            self._release_slot()
        else:
            waiter.set_result(None)

    async def _run(self, turn: HashTurn, fn: Callable[..., T], *args: Any) -> T:
        if turn._closed:
            raise RuntimeError("El turno de hash ya se cerró")
        await self._acquire_slot(turn)
        loop = asyncio.get_running_loop()
        turn._in_flight += 1
        try:
            work = self._executor.submit(fn, *args)
        except BaseException:
            self._thread_finished(turn)
            raise

        def _on_done(_work: object) -> None:
            # Corre en el hilo de bcrypt (o en el del loop si el trabajo se
            # canceló antes de empezar). El estado se toca en el loop.
            try:
                loop.call_soon_threadsafe(self._thread_finished, turn)
            except RuntimeError:
                # El loop ya cerró (apagado, o una prueba que terminó): nadie
                # va a correr la devolución ahí, se hace desde este hilo.
                self._thread_finished(turn)

        # Antes que `wrap_future`: así el lugar ya está devuelto cuando quien
        # esperaba el resultado retoma.
        work.add_done_callback(_on_done)
        return await asyncio.wrap_future(work, loop=loop)

    def _thread_finished(self, turn: HashTurn) -> None:
        turn._in_flight -= 1
        self._release_slot()
        self._release_admission_if_idle(turn)

    # --- Para las pruebas y el diagnóstico ----------------------------

    def snapshot(self) -> dict[str, int]:
        return {
            "admitted": self._admitted,
            "admitted_unreserved": self._admitted_unreserved,
            "running": self._running,
            "waiting": sum(
                1 for w in (*self._login_waiters, *self._waiters) if not w.done()
            ),
        }


def _running_loop() -> asyncio.AbstractEventLoop | None:
    try:
        return asyncio.get_running_loop()
    except RuntimeError:
        return None


def gate_from_settings() -> HashGate:
    return HashGate(
        concurrency=settings.password_hash_concurrency,
        queue=settings.password_hash_queue,
        max_wait_seconds=settings.password_hash_max_wait_seconds,
        login_reserve=settings.password_hash_login_reserve,
        retry_after_seconds=settings.password_hash_retry_after_seconds,
    )


# El tope del proceso: todo hash de contraseña del backend pasa por acá.
password_gate = gate_from_settings()
