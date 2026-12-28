"""Idempotencia de mutaciones críticas vía header `Idempotency-Key`.

Spec T1 cerrado: `product/IDEMPOTENCIA_SPEC.md` (transferencia de robustez de
Cuadra — sync offline idempotente — a Oído). Público phone-first con datos
móviles inestables: un doble-tap o un reintento automático tras un timeout no
debe duplicar una acción (publicar turno, postularse, asignar, etc.).

Mecanismo: el cliente genera un UUID por INTENTO y lo manda en el header
`Idempotency-Key`. Un reintento del mismo intento reusa la key; una acción
nueva genera una key nueva. Backend:

1. Sin header en un endpoint que lo soporta → modo *grace*: loguea y deja
   ejecutar normal (no rompe clientes viejos). Documentado que a futuro puede
   volverse obligatorio.
2. Con header y la key ya tiene una respuesta guardada → se devuelve esa
   respuesta tal cual (mismo status+body), sin re-ejecutar el handler.
3. Con header, la key existe pero SIN respuesta (in-flight o crash previo)
   → 409 "operación en curso". Si el handler falla, la reserva se libera
   (desde 2026-10-10): sólo un éxito se replica; un error se reintenta.
   Salvo que el handler ya haya guardado lo suyo (`recorder.retener(...)`,
   2026-12-27): ahí la key no se libera, y el reintento recibe un 409
   `ya_guardado` en vez de repetir la acción.
4. Con header, la key existe pero el fingerprint del body no coincide con
   el guardado → 422 "misma clave, pedido distinto".
5. Key nueva → se reserva (insert + commit inmediato, visible para
   requests concurrentes), se ejecuta el handler, se guarda la respuesta
   (`recorder.save(...)`, llamado explícitamente al final de cada endpoint
   protegido). Patrón de dos fases (reserva y guardado en transacciones
   separadas de la misma sesión) en vez de una única transacción envolvente,
   para que la reserva sea visible de inmediato a un pedido concurrente con
   la misma key (ver `_find_existing` + `IntegrityError` abajo).

TTL: la limpieza de keys > 24h es perezosa: se borran oportunistamente cada
vez que se reserva una key nueva (`_lazy_cleanup`), no crítico para v1
(documentado en el spec). Cuando se escribió no había scheduler; hoy existe
(`shift/application/scheduler.py`, con su paso de retención), pero esta
limpieza no se movió ahí: la perezosa alcanza y no agrega despertares a Neon.
"""

import hashlib
import logging
import uuid
from collections.abc import AsyncIterator
from contextlib import asynccontextmanager
from datetime import datetime, timedelta, timezone
from typing import Annotated, Any

from fastapi import Depends, HTTPException, Request, status
from sqlalchemy import DateTime, ForeignKey, Index, Integer, String, delete, func, select, text
from sqlalchemy.exc import IntegrityError
from sqlalchemy.ext.asyncio import AsyncSession
from sqlalchemy.orm import Mapped, mapped_column
from sqlalchemy.types import JSON

from app.core.database import Base, get_session
from app.core.types import GUID
from app.modules.identity.api.dependencies import (
    get_current_user,
    get_current_user_allow_pending_terms,
)
from app.modules.identity.domain.entities import User

logger = logging.getLogger(__name__)

IDEMPOTENCY_KEY_HEADER = "Idempotency-Key"
_TTL = timedelta(hours=24)
# `detail.code` del 409 que recibe el reintento de un pedido que guardó lo suyo
# y falló antes de contestar. No dice «en curso»: la web lo lee como un «ya
# está», no como un «no se sabe» (`frontend/lib/idempotency.ts`).
YA_GUARDADO_CODE = "ya_guardado"


class IdempotencyKeyModel(Base):
    """Tabla `idempotency_keys`: un registro por (usuario, key) de intento de
    mutación crítica. `response_status`/`response_body` quedan `NULL` hasta
    que el handler termina; mientras tanto, la key está "in-flight"."""

    __tablename__ = "idempotency_keys"
    __table_args__ = (
        # Único parcial (spec): un mismo usuario no puede reservar la misma
        # key dos veces. `user_id` ya es NOT NULL (FK a un usuario
        # autenticado), pero se deja explícito el `WHERE` para blindar el
        # índice ante un futuro uso con `user_id` nullable (p. ej. acciones
        # de sistema), sin cambiar el shape de la tabla.
        Index(
            "ux_idempotency_keys_user_id_key",
            "user_id",
            "key",
            unique=True,
            postgresql_where=text("user_id IS NOT NULL"),
            sqlite_where=text("user_id IS NOT NULL"),
        ),
    )

    id: Mapped[uuid.UUID] = mapped_column(GUID(), primary_key=True, default=uuid.uuid4)
    user_id: Mapped[uuid.UUID] = mapped_column(
        GUID(), ForeignKey("users.id", ondelete="CASCADE"), nullable=False, index=True
    )
    key: Mapped[str] = mapped_column(String(255), nullable=False)
    method: Mapped[str] = mapped_column(String(10), nullable=False)
    path: Mapped[str] = mapped_column(String(500), nullable=False)
    request_fingerprint: Mapped[str] = mapped_column(String(64), nullable=False)
    response_status: Mapped[int | None] = mapped_column(Integer, nullable=True)
    response_body: Mapped[Any | None] = mapped_column(JSON, nullable=True)
    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), server_default=func.now(), nullable=False, index=True
    )


class IdempotencyReplay(Exception):
    """Ya existe una respuesta guardada para esta key: se debe devolver tal
    cual (mismo status+body), sin ejecutar el handler de nuevo. Capturada por
    un exception handler de nivel app — ver `app/main.py`."""

    def __init__(self, status_code: int, body: Any) -> None:
        self.status_code = status_code
        self.body = body


class IdempotencyRecorder:
    """Devuelto por la dependencia `idempotent`. Si el cliente mandó una key
    válida, `save(...)` persiste la respuesta al terminar el handler. Sin key
    (modo grace) es un no-op: el endpoint sigue funcionando igual que antes
    de esta feature."""

    def __init__(self, session: AsyncSession | None, row_id: uuid.UUID | None) -> None:
        self._session = session
        self._row_id = row_id
        self._saved = False
        self._retenida: str | None = None

    @property
    def active(self) -> bool:
        return self._row_id is not None

    async def save(self, status_code: int, body: Any) -> None:
        if not self.active:
            return
        assert self._session is not None
        await self._session.execute(
            IdempotencyKeyModel.__table__.update()
            .where(IdempotencyKeyModel.id == self._row_id)
            .values(response_status=status_code, response_body=body)
        )
        await self._session.commit()
        self._saved = True

    def retener(self, mensaje: str) -> None:
        """Lo que este pedido crea ya quedó guardado: desde acá la key no se
        libera. Si el handler falla antes de `save` (la base se corta al
        anotar algo secundario, o al armar la respuesta), el reintento recibe
        un 409 `ya_guardado` con este mensaje en vez de crear lo mismo otra
        vez. No toca la base, así que no puede fallar: se llama apenas vuelve
        la escritura que no se puede repetir."""
        self._retenida = mensaje

    async def release(self, *, after_error: bool) -> None:
        """Libera una reserva que terminó sin respuesta guardada (el handler
        falló, o devolvió sin llamar a `save`). Antes quedaba "en curso" 24 h
        y el reintento con la misma key —que el frontend reusa hasta un
        éxito— daba 409 aunque el problema ya no existiera (marcar "Llegué"
        antes de la ventana y volver a probar más tarde). Liberada, el
        reintento se ejecuta de nuevo, igual que un pedido sin key."""
        if not self.active or self._saved:
            return
        assert self._session is not None
        if after_error:
            # La sesión puede haber quedado en una transacción fallida.
            await self._session.rollback()
        if self._retenida is not None:
            # Ya se guardó: la key se queda, con la respuesta que le toca al
            # reintento. Si esta escritura falla, la key sigue «en curso»
            # (`_release_quietly`), que tampoco repite nada.
            await self.save(
                status.HTTP_409_CONFLICT,
                {"detail": {"code": YA_GUARDADO_CODE, "message": self._retenida}},
            )
            return
        await self._session.execute(
            delete(IdempotencyKeyModel).where(IdempotencyKeyModel.id == self._row_id)
        )
        await self._session.commit()


def _fingerprint(method: str, path: str, body: bytes) -> str:
    return hashlib.sha256(f"{method}:{path}:".encode() + body).hexdigest()


async def _find_existing(
    session: AsyncSession, user_id: uuid.UUID, key: str
) -> IdempotencyKeyModel | None:
    return await session.scalar(
        select(IdempotencyKeyModel).where(
            IdempotencyKeyModel.user_id == user_id,
            IdempotencyKeyModel.key == key,
        )
    )


def _resolve_existing(existing: IdempotencyKeyModel, fingerprint: str) -> None:
    """Lanza la excepción correspondiente para una key ya reservada. Nunca
    retorna normalmente: o hay 422/409, o `IdempotencyReplay` con la
    respuesta guardada."""
    if existing.request_fingerprint != fingerprint:
        raise HTTPException(
            status_code=status.HTTP_422_UNPROCESSABLE_CONTENT,
            detail="Esta Idempotency-Key ya se usó con un pedido distinto",
        )
    if existing.response_status is not None:
        raise IdempotencyReplay(existing.response_status, existing.response_body)
    raise HTTPException(
        status_code=status.HTTP_409_CONFLICT,
        detail="Esta operación ya está en curso, reintentá en unos segundos",
    )


async def _lazy_cleanup(session: AsyncSession) -> None:
    """Borra keys vencidas (> 24h) de forma perezosa, sin scheduler. Se
    ejecuta sólo cuando se reserva una key nueva, para no pagar el costo en
    cada request protegido (no crítico para v1, spec §TTL)."""
    cutoff = datetime.now(timezone.utc) - _TTL
    await session.execute(delete(IdempotencyKeyModel).where(IdempotencyKeyModel.created_at < cutoff))


@asynccontextmanager
async def _reserva(
    request: Request, current_user: User, session: AsyncSession
) -> AsyncIterator[IdempotencyRecorder]:
    """La reserva de la key, igual para las dos dependencias de abajo (que
    sólo difieren en cómo resuelven la sesión)."""
    key = request.headers.get(IDEMPOTENCY_KEY_HEADER)
    if not key:
        logger.info(
            "idempotency.missing_header path=%s method=%s user_id=%s",
            request.url.path,
            request.method,
            current_user.id,
        )
        yield IdempotencyRecorder(None, None)
        return

    body = await request.body()
    fingerprint = _fingerprint(request.method, request.url.path, body)

    existing = await _find_existing(session, current_user.id, key)
    if existing is not None:
        _resolve_existing(existing, fingerprint)

    await _lazy_cleanup(session)

    row = IdempotencyKeyModel(
        user_id=current_user.id,
        key=key,
        method=request.method,
        path=request.url.path,
        request_fingerprint=fingerprint,
    )
    session.add(row)
    try:
        await session.commit()
    except IntegrityError:
        # Carrera: otra request con la misma key ganó la reserva primero.
        await session.rollback()
        existing = await _find_existing(session, current_user.id, key)
        if existing is None:
            # No debería pasar (el índice único sólo puede fallar si ya hay
            # una fila con este user_id+key), pero ante una carrera muy
            # ajustada donde todavía no la vemos, no tiene sentido tirar un
            # 500: es la misma situación que "operación en curso".
            raise HTTPException(
                status_code=status.HTTP_409_CONFLICT,
                detail="Esta operación ya está en curso, reintentá en unos segundos",
            )
        _resolve_existing(existing, fingerprint)
    # `row.id` ya está poblado por el default de Python (`uuid.uuid4`) desde
    # antes del flush del commit; no hace falta `session.refresh(row)` (que
    # además puede fallar espurioso bajo alta concurrencia).
    recorder = IdempotencyRecorder(session, row.id)
    try:
        yield recorder
    except Exception:
        await _release_quietly(recorder, after_error=True)
        raise
    await _release_quietly(recorder, after_error=False)


async def idempotent(
    request: Request,
    current_user: Annotated[User, Depends(get_current_user)],
    session: Annotated[AsyncSession, Depends(get_session)],
) -> AsyncIterator[IdempotencyRecorder]:
    """Dependencia de FastAPI para proteger una mutación crítica.

    Se declara como el ÚLTIMO parámetro de dependencia del endpoint (después
    de la resolución de rol/perfil, p. ej. `company_id`/`worker_profile_id`)
    para que un 403 de rol falle antes de reservar la key.

    Es una dependencia con `yield` para poder liberar la reserva si el
    handler termina sin guardar respuesta (ver `IdempotencyRecorder.release`):
    sólo un éxito queda registrado; un error no "quema" la key.
    """
    async with _reserva(request, current_user, session) as recorder:
        yield recorder


async def idempotent_allow_pending_terms(
    request: Request,
    current_user: Annotated[User, Depends(get_current_user_allow_pending_terms)],
    session: Annotated[AsyncSession, Depends(get_session)],
) -> AsyncIterator[IdempotencyRecorder]:
    """Igual que `idempotent`, para las pocas rutas que atienden a quien
    todavía no aceptó los términos vigentes (escribir a soporte, ADR-0035).

    Hace falta porque `idempotent` resuelve la sesión con `get_current_user`,
    que aplica el freno: con ella, una ruta exceptuada del freno se frenaría
    igual por acá.
    """
    async with _reserva(request, current_user, session) as recorder:
        yield recorder


async def _release_quietly(recorder: IdempotencyRecorder, *, after_error: bool) -> None:
    """Si liberar falla, se loguea y nada más: no debe tapar el error
    original del handler (lo peor que pasa es la key "en curso" hasta su TTL,
    que es el comportamiento de antes)."""
    try:
        await recorder.release(after_error=after_error)
    except Exception:
        logger.exception("idempotency.release_failed")
