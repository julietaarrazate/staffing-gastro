"""DTOs internos de la capa de aplicación.

Separan los comandos/resultados de los casos de uso de los esquemas HTTP (API).
"""

from dataclasses import dataclass
from uuid import UUID
from datetime import date

from app.modules.identity.domain.entities import User
from app.modules.identity.domain.origen_alta import OrigenAlta
from app.modules.identity.domain.two_factor import AdminGate, admin_gate
from app.modules.identity.domain.value_objects import UserRole


@dataclass(frozen=True)
class RegisterCommand:
    email: str
    password: str
    full_name: str
    role: UserRole
    # Si la persona aceptó términos y privacidad en el formulario. La API
    # exige que sea True; los scripts internos (seed de demo) no lo pasan, y
    # entonces no queda constancia, porque nadie aceptó nada.
    accepted_terms: bool = False
    # Fecha de nacimiento (U101). Obligatoria y de un mayor de 18 cuando el
    # alta es pública (`accepted_terms`); los scripts internos no la pasan.
    birth_date: date | None = None
    # El enlace con el que llegó la persona (`?ref=`, `utm_*`). Sólo cuenta
    # en el alta pública; sin él queda «directo».
    origen: OrigenAlta | None = None


@dataclass(frozen=True)
class LoginCommand:
    email: str
    password: str


@dataclass(frozen=True)
class TokenPair:
    access_token: str
    refresh_token: str
    # Usuario ya resuelto al emitir los tokens (login/google/refresh ya lo
    # tienen en mano): se devuelve embebido para que el cliente no tenga que
    # encadenar un `GET /auth/me` tras entrar — un round-trip menos al backend
    # remoto en cada login y en cada arranque de la app (ver auth-context).
    user: User
    token_type: str = "bearer"
    # Admin que entra sin la verificación en dos pasos activada: la sesión sólo
    # le deja activarla (ADR-0023). Va en la respuesta para que el frontend lo
    # sepa al abrir la sesión, sin esperar al primer 403.
    two_factor_setup_required: bool = False


@dataclass(frozen=True)
class GoogleLoginCommand:
    """`role` sólo se usa si hay que dar de alta una cuenta nueva (ver
    `GoogleRoleRequired`); se ignora si el email ya tiene cuenta."""

    id_token: str
    role: UserRole | None = None
    # Igual que en `RegisterCommand`: sólo cuenta si se crea una cuenta nueva.
    accepted_terms: bool = False
    birth_date: date | None = None
    origen: OrigenAlta | None = None


@dataclass(frozen=True)
class GoogleRoleRequired:
    """El token de Google es válido pero el email no tiene cuenta todavía y
    no se indicó `role`: el frontend debe mostrar la pantalla "¿Buscás
    trabajo o buscás personal?" y reintentar `POST /auth/google` con el rol
    elegido (mismo `id_token`, todavía vigente)."""

    email: str
    full_name: str


GoogleLoginResult = TokenPair | GoogleRoleRequired


@dataclass(frozen=True)
class AuthenticatedSession:
    """Quién hace el pedido y qué tan verificada está su sesión (ADR-0023).

    `two_factor_verified`: el access token lo emitió un login que pasó por
    el código (o el alta de la verificación). Sólo importa para admin."""

    user: User
    two_factor_enabled: bool = False
    two_factor_verified: bool = False
    # Cuándo vence el access token con el que se autenticó (segundos UNIX).
    # Los sockets lo usan para cortarse solos al vencer (PRI-04).
    token_expires_at: float | None = None
    # «Ver como»: id de la admin que está mirando esta cuenta. Con esto
    # puesto, la sesión es de sólo lectura (PRI-09).
    impersonated_by: UUID | None = None
    # La generación de sesiones de esa admin cuando pidió el «Ver como»
    # (ADR-0041): viaja al pase de los WebSocket de esta sesión.
    impersonator_generation: int = 0

    @property
    def gate(self) -> AdminGate:
        return admin_gate(
            self.user,
            enabled=self.two_factor_enabled,
            session_verified=self.two_factor_verified,
        )
