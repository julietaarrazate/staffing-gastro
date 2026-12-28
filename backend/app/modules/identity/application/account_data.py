"""Exportación de los datos de una cuenta y baja de la cuenta (2026-12-19;
ley 25.326, derechos de acceso y de supresión).

Los datos de una persona están repartidos entre los módulos (perfil, turnos,
chat, reseñas…). Identity no los conoce: cada módulo aporta un adaptador de
los puertos de acá (`AccountDataSection` para exportar, `AccountDataEraser`
para borrar) y la capa de API los enchufa.

La baja corre en UNA transacción: todos los adaptadores escriben sobre la
sesión del pedido sin confirmar, y confirma `AccountCloser` al final. Si algo
falla, no queda nada a medias.
"""

import logging
from abc import ABC, abstractmethod
from collections.abc import Sequence
from datetime import datetime, timezone
from typing import Any
from uuid import UUID

from app.core.password_gate import HashWork
from app.core.reloj import despertar_reloj
from app.core.tz import now_art
from app.modules.identity.application.ports import LiveConnectionCloser, PasswordHasher
from app.modules.identity.domain.entities import User
from app.modules.identity.domain.exceptions import (
    AccountDeletionBlockedError,
    DeletionConfirmationError,
    SharedAccountError,
)
from app.modules.identity.domain.value_objects import (
    DELETE_CONFIRMATION_WORD,
    UserRole,
    UserStatus,
)
from app.modules.notification.domain.email_sender import EmailPriority, EmailSender
from app.modules.notification.domain.email_templates import (
    render_account_deleted_email_html,
)

logger = logging.getLogger(__name__)

# Versión del formato del archivo de «Descargar mis datos». Sube si cambian
# las claves, para que quien lo procese sepa qué está leyendo.
EXPORT_FORMAT_VERSION = 1

EXPORT_NOTE = (
    "Estos son los datos que cargaste o generaste en Oído. De otras personas "
    "sólo figura lo que ya ves en la app (el nombre del comercio o de la "
    "persona en un turno tuyo). No incluye contraseñas ni las imágenes de tu "
    "documento."
)

BLOCKED_ADMIN = (
    "Una cuenta de administración no se elimina desde acá. Primero hay que "
    "quitarle el rol de administración."
)
BLOCKED_SUSPENDED = (
    "Tu cuenta está suspendida y no se puede eliminar desde acá. "
    "Escribinos a hola@oido.com.ar y lo vemos."
)
BLOCKED_CHANGED = (
    "Tu cuenta cambió mientras la eliminábamos. Volvé a intentar."
)
WRONG_PASSWORD = "La contraseña no es correcta."
WRONG_WORD = f"Para confirmar, escribí {DELETE_CONFIRMATION_WORD}."


def iso(value: Any) -> str | None:
    """Una fecha (o fecha y hora) como texto, para el archivo."""
    return value.isoformat() if value is not None else None


class AccountDataSection(ABC):
    """Puerto: lo que un módulo guarda de una cuenta, para «Descargar mis
    datos». Devuelve claves de primer nivel del archivo (en español). Nunca
    hashes, tokens, claves ni links a archivos; de otras personas, sólo el
    nombre que la cuenta ya ve en la app."""

    @abstractmethod
    async def export(self, user: User) -> dict[str, Any]:
        """Las claves que este módulo aporta al archivo."""


class AccountDataEraser(ABC):
    """Puerto: borrar o anonimizar lo que un módulo guarda de una cuenta que
    se da de baja. Escribe sobre la sesión del pedido SIN confirmar: confirma
    `AccountCloser.commit`, una sola vez, con todo adentro."""

    @abstractmethod
    async def erase(self, user: User) -> None:
        """Borra lo que es sólo de esa cuenta y saca sus datos de lo que
        comparte con otra persona."""


class AccountDeletionBlockers(ABC):
    """Puerto: lo que la cuenta tiene que resolver antes de irse (turnos en
    curso)."""

    @abstractmethod
    async def reason_for(self, user: User) -> str | None:
        """El mensaje para la persona, o `None` si nada lo impide."""


class AccountCloser(ABC):
    """Puerto: la fila de la cuenta y la transacción de la baja."""

    @abstractmethod
    async def close(self, user: User, now: datetime) -> bool:
        """Deja la fila sin datos personales, con el estado `DELETED`, y
        cierra todas sus sesiones (ADR-0041). Sin confirmar. `False` sin
        escribir nada si la cuenta ya no está como se leyó (otro pedido la
        suspendió, le cambió la contraseña o ya la eliminó)."""

    @abstractmethod
    async def commit(self) -> None:
        """Confirma todo lo que la baja escribió."""

    @abstractmethod
    async def rollback(self) -> None:
        """Descarta todo lo que la baja escribió."""


class AccountLooseEnds(ABC):
    """Puerto: después de confirmar la baja, soltar lo que haya quedado
    tomado en el instante entre la comprobación y el cierre (alguien asignó
    un turno justo entonces). Idempotente."""

    @abstractmethod
    async def settle(self, user_id: UUID) -> None:
        """Reabre o cancela, con sus avisos, lo que haya quedado tomado."""


class DeletionConfirmation:
    """Cómo confirma la baja cada cuenta: con su contraseña o, si no tiene
    (alta con Google), escribiendo la palabra."""

    PASSWORD = "contrasena"
    WORD = "palabra"

    @staticmethod
    def of(user: User) -> str:
        return DeletionConfirmation.PASSWORD if user.has_password else DeletionConfirmation.WORD


def _reject_shared(user: User, shared_emails: frozenset[str]) -> None:
    if user.email in shared_emails:
        raise SharedAccountError()


class AccountExportService:
    """«Descargar mis datos»: arma el archivo con lo de cada módulo."""

    def __init__(
        self, sections: Sequence[AccountDataSection], *, shared_emails: frozenset[str]
    ) -> None:
        self._sections = sections
        self._shared_emails = shared_emails

    @property
    def shared_emails(self) -> frozenset[str]:
        return self._shared_emails

    async def export(self, user: User) -> dict[str, Any]:
        _reject_shared(user, self._shared_emails)
        document: dict[str, Any] = {
            "version": EXPORT_FORMAT_VERSION,
            "generado_el": now_art().isoformat(timespec="seconds"),
            "aviso": EXPORT_NOTE,
        }
        for section in self._sections:
            for key, value in (await section.export(user)).items():
                if key in document:
                    raise ValueError(f"Dos secciones exportan la clave «{key}»")
                document[key] = value
        logger.info("account.exported", extra={"user_id": str(user.id)})
        return document


class AccountDeletionService:
    """«Eliminar mi cuenta»."""

    def __init__(
        self,
        closer: AccountCloser,
        blockers: AccountDeletionBlockers,
        erasers: Sequence[AccountDataEraser],
        passwords: PasswordHasher,
        email_sender: EmailSender,
        *,
        shared_emails: frozenset[str],
        live_connections: LiveConnectionCloser | None = None,
        loose_ends: AccountLooseEnds | None = None,
    ) -> None:
        self._closer = closer
        self._blockers = blockers
        self._erasers = erasers
        self._passwords = passwords
        self._email_sender = email_sender
        self._shared_emails = shared_emails
        self._live_connections = live_connections
        self._loose_ends = loose_ends

    def _account_reason(self, user: User) -> str | None:
        """Lo que impide la baja por cómo es la cuenta, sin mirar turnos."""
        if user.role == UserRole.ADMIN:
            return BLOCKED_ADMIN
        if user.status != UserStatus.ACTIVE:
            # Una baja no sirve para esquivar una suspensión.
            return BLOCKED_SUSPENDED
        return None

    async def check(self, user: User) -> tuple[str, str | None]:
        """Antes de pedir nada: cómo confirma esta cuenta y, si hoy no se
        puede eliminar, por qué. No cambia nada."""
        _reject_shared(user, self._shared_emails)
        reason = self._account_reason(user) or await self._blockers.reason_for(user)
        return DeletionConfirmation.of(user), reason

    async def delete(
        self, user: User, *, password: str | None, confirmation: str | None
    ) -> None:
        """Da de baja la cuenta de `user`. Lanza `SharedAccountError`,
        `AccountDeletionBlockedError` (con el mensaje para la persona) o
        `DeletionConfirmationError`. Si vuelve, la cuenta ya no existe."""
        _reject_shared(user, self._shared_emails)
        reason = self._account_reason(user)
        if reason is not None:
            raise AccountDeletionBlockedError(reason)
        await self._confirm(user, password, confirmation)
        reason = await self._blockers.reason_for(user)
        if reason is not None:
            raise AccountDeletionBlockedError(reason)

        original_email = user.email
        try:
            if not await self._closer.close(user, datetime.now(timezone.utc)):
                raise AccountDeletionBlockedError(BLOCKED_CHANGED)
            # Otra vez, ya con la cuenta cerrada y dentro de la transacción:
            # mientras se comprobaba la contraseña alguien pudo asignarle un
            # turno. Desde acá ya no se le puede asignar nada más.
            reason = await self._blockers.reason_for(user)
            if reason is not None:
                raise AccountDeletionBlockedError(reason)
            for eraser in self._erasers:
                await eraser.erase(user)
            await self._closer.commit()
        except BaseException:
            await self._closer.rollback()
            raise

        # Sólo el id: ni el mail ni el nombre van al log.
        logger.info("account.deleted", extra={"user_id": str(user.id)})
        await self._after_commit(user.id, original_email)

    async def _confirm(
        self, user: User, password: str | None, confirmation: str | None
    ) -> None:
        if not user.has_password:
            if (confirmation or "").strip().upper() != DELETE_CONFIRMATION_WORD:
                raise DeletionConfirmationError(WRONG_WORD)
            return
        if not password:
            raise DeletionConfirmationError(WRONG_PASSWORD)
        async with self._passwords.turn(HashWork.LOGIN) as turn:
            if not await turn.verify(password, user.hashed_password):
                raise DeletionConfirmationError(WRONG_PASSWORD)

    async def _after_commit(self, user_id: UUID, original_email: str) -> None:
        """Lo que no entra en la transacción. La baja ya está hecha: nada de
        esto la deshace ni le devuelve un error a la persona."""
        # Los archivos de la cuenta (DNI, CV, fotos) quedaron en la cola de
        # borrado: el reloj los borra en su pasada, y si duerme no se entera.
        despertar_reloj()
        if self._live_connections is not None:
            try:
                await self._live_connections.close_for_user(user_id)
            except Exception:
                logger.exception("account.deleted.sockets_failed", extra={"user_id": str(user_id)})
        if self._loose_ends is not None:
            try:
                await self._loose_ends.settle(user_id)
            except Exception:
                logger.exception(
                    "account.deleted.loose_ends_failed", extra={"user_id": str(user_id)}
                )
        try:
            await self._email_sender.send(
                to=original_email,
                subject="Tu cuenta de Oído fue eliminada",
                html=render_account_deleted_email_html(),
                priority=EmailPriority.IMPORTANTE,
            )
        except Exception:
            logger.exception("account.deleted.mail_failed", extra={"user_id": str(user_id)})
