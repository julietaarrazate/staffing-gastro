"""Puertos del módulo admin hacia otras capas."""

from abc import ABC, abstractmethod
from dataclasses import dataclass
from datetime import datetime
from uuid import UUID


class LiveConnectionCloser(ABC):
    """Puerto: cortar las conexiones en vivo (avisos por WebSocket) abiertas de
    una cuenta que se acaba de suspender (ADR-0024)."""

    @abstractmethod
    async def close_for_user(self, user_id: UUID) -> int:
        """Cierra lo que esa persona tenga abierto. Devuelve cuántas conexiones."""


class AccountDeviceRemover(ABC):
    """Puerto: borrar los dispositivos registrados para los avisos push de una
    cuenta que se acaba de suspender (ADR-0024). Reactivarla no los restaura:
    cada dispositivo se vuelve a registrar solo en el próximo ingreso."""

    @abstractmethod
    async def remove_for_user(self, user_id: UUID) -> int:
        """Borra todos los dispositivos de esa cuenta. Devuelve cuántos eran."""


@dataclass(frozen=True)
class AdminAction:
    """Una acción de admin ya registrada."""

    id: UUID
    admin_user_id: UUID
    action: str
    target_type: str
    target_id: UUID
    reason: str | None
    created_at: datetime


# Los nombres que se guardan en `admin_actions.action`. Si se agrega uno, va
# también su texto en `frontend/app/admin/registro/page.tsx`.
ACTION_SUSPEND = "suspender"
ACTION_ACTIVATE = "reactivar"
ACTION_VERIFY = "verificar_email"
ACTION_PROMOTE = "promover_a_admin"
ACTION_DEMOTE = "quitar_admin"
ACTION_IMPERSONATE = "ver_como"
ACTION_RENAME = "corregir_nombre"
# «Recordarle» que verifique su identidad (ADR-0065).
ACTION_REMIND_IDENTITY = "recordar_identidad"
ACTION_CLOSE_SHIFT = "cerrar_turno"
# «Hubo un problema» (ADR-0057): la admin cerró el aviso con un resultado.
ACTION_RESOLVE_PROBLEM = "resolver_problema"
# Llegada avisada sin ubicación (ADR-0061): la admin dijo si la persona llegó.
ACTION_RESOLVE_ARRIVAL = "resolver_llegada"
ACTION_SET_COMMITMENT = "registrar_compromiso"
ACTION_CLEAR_COMMITMENT = "borrar_compromiso"
# La admin cerró sus demás sesiones desde Ajustes (`POST /auth/sessions/revoke-others`).
ACTION_CLOSE_OTHER_SESSIONS = "cerrar_otras_sesiones"
# Cuentas de prueba (ADR-0049).
ACTION_MARK_TEST_ACCOUNT = "marcar_cuenta_de_prueba"
ACTION_UNMARK_TEST_ACCOUNT = "desmarcar_cuenta_de_prueba"
ACTION_VERIFY_TEST_IDENTITY = "verificar_identidad_de_prueba"
ACTION_REVOKE_TEST_IDENTITY = "revocar_identidad_de_prueba"
# Moderación de reseñas: sobre quien escribió el comentario.
ACTION_HIDE_COMMENT = "ocultar_comentario"
ACTION_SHOW_COMMENT = "mostrar_comentario"
TARGET_USER = "usuario"
TARGET_SHIFT = "turno"
ACTION_CLEAR_SURVEY_CONTACT = "borrar_contacto_encuesta"
TARGET_SURVEY = "encuesta"
ACTION_ADD_EXPIRATION = "cargar_vencimiento"
ACTION_EDIT_EXPIRATION = "editar_vencimiento"
ACTION_DELETE_EXPIRATION = "borrar_vencimiento"
TARGET_EXPIRATION = "vencimiento"


class AdminActionLog(ABC):
    """Puerto: el registro de lo que hace cada admin (quién, qué, sobre quién,
    cuándo y, donde se pide, por qué)."""

    @abstractmethod
    async def record(
        self,
        admin_user_id: UUID,
        action: str,
        target_type: str,
        target_id: UUID,
        reason: str | None = None,
    ) -> None:
        """Guarda una acción que ya se hizo."""

    @abstractmethod
    async def list(self, *, limit: int, offset: int) -> tuple[list[AdminAction], int]:
        """Las más nuevas primero, y cuántas hay en total."""
