"""Casos de uso del módulo de identidad.

Orquesta dominio + puertos (repositorio) + utilidades de seguridad.
No conoce detalles de HTTP ni de SQLAlchemy.
"""

import hashlib
import logging
import secrets
from collections.abc import Callable
from dataclasses import dataclass, replace
from datetime import date, datetime, timedelta, timezone
from enum import Enum
from typing import NoReturn
from uuid import UUID, uuid4

import jwt

from app.core.config import settings
from app.core.dt import naive as _naive
from app.core.tz import hoy_art, now_art
from app.core.security import (
    ACCESS_TOKEN,
    REFRESH_TOKEN,
    WS_TICKET,
    GatedPasswordHasher,
    create_access_token,
    create_refresh_token,
    create_ws_ticket,
    decode_token,
    hash_password,
    password_needs_rehash,
)
from app.core.password_gate import HashWork
from app.modules.identity.application.email_confirmation import ConfirmationMailer
from app.modules.identity.application.dtos import (
    AuthenticatedSession,
    GoogleLoginCommand,
    GoogleLoginResult,
    GoogleRoleRequired,
    LoginCommand,
    RegisterCommand,
    TokenPair,
)
from app.modules.identity.application.ports import (
    LiveConnectionCloser,
    PasswordHasher,
    UsedTicketRegistry,
)
from app.modules.identity.application.two_factor import (
    TwoFactorChallengeIssued,
    TwoFactorLoginVerified,
    TwoFactorService,
)
from app.modules.identity.domain.edad import validar_fecha_nacimiento
from app.modules.identity.domain.entities import (
    PasswordResetToken,
    RefreshSession,
    TermsAcceptance,
    User,
)
from app.modules.identity.domain.exceptions import (
    EmailAlreadyConfirmedError,
    EmailAlreadyExistsError,
    EmailCorrectionLimitError,
    EmailCorrectionPasswordError,
    EmailUnchangedError,
    EmailVerificationTokenInvalidError,
    GoogleEmailNotVerifiedError,
    GoogleTokenInvalidError,
    GuestAccessDisabledError,
    InactiveUserError,
    InvalidCredentialsError,
    InvalidGuestPinError,
    InvalidTokenError,
    PasswordResetTokenInvalidError,
    RefreshTokenRevokedError,
    SessionsClosedError,
    TwoFactorChallengeInvalidError,
    TwoFactorEnrollmentNotStartedError,
    TwoFactorNotEnabledError,
    UserNotFoundError,
)
from app.modules.identity.domain.device import (
    OpenSession,
    clean_user_agent,
    device_label,
    is_known_device,
)
from app.modules.identity.domain.google_verifier import GoogleTokenVerifier
from app.modules.identity.domain.origen_alta import OrigenAlta, origen_de_alta_publica
from app.modules.identity.domain.repositories import (
    EmailVerificationTokenRepository,
    PasswordResetTokenRepository,
    RefreshSessionRepository,
    TermsAcceptanceRepository,
    UserRepository,
)
from app.modules.identity.domain.two_factor import AdminGate, admin_gate
from app.modules.identity.domain.value_objects import (
    LEGAL_TERMS_VERSION,
    NO_PASSWORD_HASH,
    TermsAcceptanceChannel,
    UserRole,
)
from app.modules.notification.domain.email_sender import EmailPriority, EmailSender
from app.modules.notification.domain.email_templates import (
    render_google_claimed_account_email_html,
    render_new_admin_device_email_html,
    render_password_reset_email_html,
    render_welcome_employer_email_html,
    render_welcome_worker_email_html,
)

logger = logging.getLogger(__name__)

# Hash de una contraseña al azar, para `authenticate` con un email inexistente
# o con una cuenta sin contraseña propia (`NO_PASSWORD_HASH`).
_DUMMY_PASSWORD_HASH = hash_password(secrets.token_urlsafe(16))

# --- Acceso de invitado para la beta ("Explorar sin cuenta") --------------
# PIN pensado para que un grupo cerrado de testers entre a probar la app sin
# registrarse. Se configura con la env var `GUEST_ACCESS_PIN`
# (`settings.guest_access_pin`); vacía = acceso invitado apagado.
#
# Hasta 2026-10-10 era una constante en este archivo, a pedido de la
# operadora ("algo simple, sin variables"). Pero el repositorio es público:
# el PIN estaba a la vista de cualquiera, y con él se entraba como comercio
# al mapa de trabajadores. Ese valor quedó en la historia de git y no se
# reusa. El rate-limit por IP del endpoint (ver api/routes.py) frena la
# fuerza bruta; aun así conviene un PIN de 8+ dígitos (sólo dígitos: el
# campo del login abre el teclado numérico).

# Cuentas invitadas compartidas (una por rol), creadas on-demand la primera vez
# que alguien entra con el PIN. Son sandboxes COMPARTIDOS: todos los testers de
# un mismo rol usan la misma cuenta (suficiente para "que mis amigos prueben").
#
# Exportada sin `_` (antes privada) para que `scripts/seed_demo_data.py` pueda
# resolver email+nombre por rol sin duplicar estos datos a mano (riesgo real
# de drift si alguna vez cambia acá y no allá).
GUEST_ACCOUNTS: dict[UserRole, tuple[str, str]] = {
    UserRole.WORKER: ("invitado.trabajador@oido.beta", "Invitado · Trabajador"),
    UserRole.EMPLOYER: ("invitado.comercio@oido.beta", "Invitado · Comercio"),
}

# Emails de las cuentas invitado, expuestos para que otros módulos puedan
# excluirlas de resultados pensados para usuarios reales (p. ej. el trabajador
# invitado no debe aparecer en /matching/search ni en el mapa de un comercio
# real — pedido de Julieta tras verlo mezclado con trabajadores reales en QA).
# Su propia exploración de /search o /map no se ve afectada: ese filtro sólo
# saca la cuenta invitado de los RESULTADOS, no le cambia lo que ella ve.
GUEST_ACCOUNT_EMAILS: frozenset[str] = frozenset(
    email for email, _ in GUEST_ACCOUNTS.values()
)

# Cuentas de prueba del panel: una por rol, a las que la administradora
# entra con «Ver como» (las crea y las usa el módulo admin,
# `get_or_create_test_accounts`). Nadie conoce su contraseña y no son de
# ninguna persona. Se definen acá porque identity tiene que reconocerlas:
# como las invitadas, no tienen términos que aceptar.
TEST_ACCOUNTS: dict[UserRole, tuple[str, str]] = {
    UserRole.WORKER: ("prueba.trabajador@oido.beta", "Prueba · Trabajador"),
    UserRole.EMPLOYER: ("prueba.comercio@oido.beta", "Prueba · Comercio"),
}
TEST_ACCOUNT_EMAILS: frozenset[str] = frozenset(
    email for email, _ in TEST_ACCOUNTS.values()
)
# Las que no son de nadie: no hay quien acepte los términos por ellas.
SHARED_ACCOUNT_EMAILS: frozenset[str] = GUEST_ACCOUNT_EMAILS | TEST_ACCOUNT_EMAILS
# El dominio de esas cuentas es de la casa (no existe en internet): nadie se
# da de alta con él. Sin esto, quien registraba `prueba.comercio@oido.beta`
# antes de que la admin la creara se quedaba con «la cuenta de prueba» y veía
# lo que ella cargara al entrar con «Ver como» (revisión previa a la beta).
RESERVED_EMAIL_DOMAIN = "oido.beta"


def is_reserved_email(email: str) -> bool:
    return email.strip().lower().rpartition("@")[2] == RESERVED_EMAIL_DOMAIN

# Vigencia del token de recuperación de contraseña.
PASSWORD_RESET_TOKEN_TTL = timedelta(hours=1)
# Rate-limit silencioso de reenvío: si ya hay un token vigente creado hace
# menos de esta ventana, no se genera/manda otro (ver `request_password_reset`).
PASSWORD_RESET_RESEND_WINDOW = timedelta(minutes=5)
# Tope por cuenta: pedidos de recuperación que mandan mail en 24 horas. Cada
# uno gasta un mail urgente del cupo diario, que es de todos: agotado, ese día
# nadie confirma su cuenta ni cambia su clave. A quien de verdad se olvidó la
# contraseña le sobran.
PASSWORD_RESET_MAX_PER_DAY = 5
PASSWORD_RESET_DAY = timedelta(hours=24)

# La vigencia del token de verificación de email (`EMAIL_VERIFICATION_TOKEN_TTL`,
# en `email_confirmation.py`) es más larga que la de reset de contraseña
# (48hs, no 1h): a diferencia de un reset, nadie lo pide con urgencia, y no
# queremos que alguien que se registró y no revisó el mail enseguida tenga
# que reenviarse el link.
EMAIL_VERIFICATION_RESEND_WINDOW = timedelta(minutes=5)
# Tope por cuenta: enlaces de confirmación creados en 24 horas (el del alta,
# los reenvíos y los del seguimiento). Cada uno gasta un mail del cupo diario,
# que es de todos; mismo criterio que `PASSWORD_RESET_MAX_PER_DAY`.
EMAIL_VERIFICATION_MAX_PER_DAY = 5
EMAIL_VERIFICATION_DAY = timedelta(hours=24)


class ResendVerificationOutcome(str, Enum):
    """Qué pasó con un pedido de reenvío del mail de confirmación. Sólo se le
    cuenta a quien lo pide con su sesión (es su propia cuenta); la ruta sin
    sesión contesta siempre lo mismo.

    - `SENDING`: se creó un enlace nuevo y el mail está saliendo.
    - `TOO_SOON`: ya hay uno de hace menos de `EMAIL_VERIFICATION_RESEND_WINDOW`.
    - `DAILY_CAP`: se llegó a `EMAIL_VERIFICATION_MAX_PER_DAY` en 24 horas.
    - `ALREADY_VERIFIED`: la cuenta ya está confirmada.
    - `UNAVAILABLE`: no hay a quién mandarle (la cuenta no existe o su
      dirección es de la casa) o el servicio no tiene con qué.
    """

    SENDING = "sending"
    TOO_SOON = "too_soon"
    DAILY_CAP = "daily_cap"
    ALREADY_VERIFIED = "already_verified"
    UNAVAILABLE = "unavailable"


@dataclass(frozen=True)
class EmailCorrection:
    """Cómo quedó una corrección de la dirección (`correct_unconfirmed_email`):
    la cuenta con la dirección nueva y si el mail de confirmación salió. Si no
    salió (cupo del día agotado, proveedor caído), la dirección igual quedó
    cambiada y la persona puede pedir el mail de nuevo."""

    user: User
    mail_sent: bool


@dataclass(frozen=True)
class ResendVerificationResult:
    outcome: ResendVerificationOutcome
    # Desde cuándo se puede pedir otro (sólo con `TOO_SOON` y `DAILY_CAP`).
    retry_at: datetime | None = None


def _desde(creado: datetime | None, espera: timedelta) -> datetime | None:
    """El instante en que se cumple `espera` desde `creado`, en UTC. SQLite
    devuelve las fechas sin zona: se toman como UTC (`app.core.dt`)."""
    if creado is None:
        return None
    if creado.tzinfo is None:
        creado = creado.replace(tzinfo=timezone.utc)
    return creado.astimezone(timezone.utc) + espera

# Claim de los tokens emitidos por un login que pasó por la verificación en
# dos pasos (o por su alta). Va en el access y en el refresh, así sobrevive a
# la rotación: una sesión verificada sigue verificada al renovarse, y una de
# antes de activar la verificación no se vuelve verificada sola (ADR-0023).
def _admin_que_mira(payload: dict) -> UUID | None:
    """Id de la admin de un token de «Ver como», o `None` si no lo es. Si la
    marca está pero no es un id, el token no vale: nunca se trata como una
    sesión común (falla cerrado)."""
    if IMPERSONATED_BY_CLAIM not in payload:
        return None
    try:
        return UUID(str(payload[IMPERSONATED_BY_CLAIM]))
    except ValueError as exc:
        raise InvalidTokenError() from exc


TWO_FACTOR_CLAIM = "mfa"
# Marca de un access token de «Ver como»: lleva el id de la admin que lo
# pidió. Una sesión así es de sólo lectura (PRI-09, `get_current_session`).
IMPERSONATED_BY_CLAIM = "imp"
# En el pase de un WebSocket: cuándo vence la sesión que lo pidió. El socket
# se corta solo en ese momento, igual que cuando se abría con el access token
# (PRI-04).
SESSION_EXPIRES_CLAIM = "sexp"

# La generación de sesiones de la cuenta cuando se validó la credencial que
# dio origen al token (ADR-0041). Va en el access, en el refresh y en el pase
# de los WebSocket. Un token de otra generación no vale: todas las sesiones
# de la suya se cerraron en bloque (contraseña nueva, reclamo con Google,
# suspensión, reuso de un token). La renovación conserva la del token que
# renueva: una generación sólo se alcanza validando la credencial de nuevo.
SESSION_GENERATION_CLAIM = "gen"
# En un token de «Ver como»: la generación de sesiones de la admin que mira.
# Si se cierran todas las sesiones de la admin, lo que estaba mirando se
# cierra con ellas.
IMPERSONATOR_GENERATION_CLAIM = "igen"


def _generation_of(payload: dict, claim: str = SESSION_GENERATION_CLAIM) -> int:
    """La generación de sesiones de un token ya validado. Los emitidos antes
    del ADR-0041 no la traen y valen como de la 0, que es donde quedaron
    todas las cuentas ese día: nadie perdió su sesión con el cambio."""
    generation = payload.get(claim, 0)
    if isinstance(generation, bool) or not isinstance(generation, int):
        raise InvalidTokenError()
    return generation


def _still_active(_: User) -> bool:
    """Para `_open_session`: la credencial no depende de lo guardado en la
    cuenta (Google, el PIN de invitado, un código de dos pasos recién
    aceptado), así que alcanza con que siga activa."""
    return True


# Quién ya aceptó la versión vigente de los términos, por (cuenta, versión).
# Una aceptación no se deshace, así que alcanza con recordarla en el proceso:
# el freno del servidor (`terms_pending`) consulta la base sólo por quien
# todavía no aceptó.
_TERMS_ACCEPTED: set[tuple[UUID, str]] = set()


def _remember_terms_accepted(user: User) -> None:
    """Se llama con la constancia a la vista: leída de la base, o recién
    escrita junto con la cuenta (si ese alta no se confirma, la cuenta
    tampoco existe). Al aceptar desde la app no: la constancia se lee de la
    base en el pedido siguiente."""
    _TERMS_ACCEPTED.add((user.id, LEGAL_TERMS_VERSION))


class IdentityService:
    """Servicio de aplicación que agrupa los casos de uso de autenticación."""

    def __init__(
        self,
        users: UserRepository,
        sessions: RefreshSessionRepository,
        password_reset_tokens: PasswordResetTokenRepository,
        email_sender: EmailSender,
        google_verifier: GoogleTokenVerifier,
        email_verification_tokens: EmailVerificationTokenRepository | None = None,
        terms_acceptances: TermsAcceptanceRepository | None = None,
        two_factor: TwoFactorService | None = None,
        live_connections: LiveConnectionCloser | None = None,
        ws_tickets: UsedTicketRegistry | None = None,
        passwords: PasswordHasher | None = None,
    ) -> None:
        self._users = users
        self._sessions = sessions
        self._reset_tokens = password_reset_tokens
        self._email_sender = email_sender
        self._google_verifier = google_verifier
        self._verification_tokens = email_verification_tokens
        self._confirmation = (
            ConfirmationMailer(users, email_verification_tokens, email_sender)
            if email_verification_tokens is not None
            else None
        )
        self._terms_acceptances = terms_acceptances
        # Verificación en dos pasos de las cuentas admin (ADR-0023). Sin ella
        # (scripts que sólo registran usuarios) no se emiten desafíos, y un
        # admin queda sin acceso a lo de admin: falla cerrado.
        self._two_factor = two_factor
        # Cortar los sockets abiertos cuando se revocan todas las sesiones de
        # una cuenta (PRI-04). Sin él (scripts), sólo se revoca.
        self._live_connections = live_connections
        # Pases de WebSocket ya usados (ADR-0035). Sin él no se puede saber si
        # un pase es de primera mano: no se acepta ninguno (falla cerrado).
        self._ws_tickets = ws_tickets
        # El hash de contraseñas, con tope y sin conexión de la base tomada
        # (ADR-0040). Sin él (scripts), el tope del proceso sin más.
        self._passwords: PasswordHasher = passwords or GatedPasswordHasher()

    async def _revoke_everything(
        self, user_id: UUID, *, if_generation: int | None = None
    ) -> int | None:
        """Revoca todas las sesiones de la cuenta y corta lo que tenga abierto
        en vivo (avisos y chat): un socket autoriza sólo al conectarse, y
        sin esto seguiría entregando hasta que venza su token.

        Devuelve la generación de sesiones nueva. Con `if_generation`, sólo
        si la cuenta sigue en esa generación: si otro pedido ya la cerró no
        hace nada y devuelve `None`."""
        generation = await self._sessions.revoke_all_for_user(
            user_id, if_generation=if_generation
        )
        if generation is not None:
            await self._close_live_connections(user_id)
        return generation

    async def _close_live_connections(self, user_id: UUID) -> None:
        if self._live_connections is not None:
            await self._live_connections.close_for_user(user_id)

    async def register(self, command: RegisterCommand) -> User:
        """Registra un nuevo usuario. Falla si el email ya existe.

        Best-effort: si se cablearon `email_verification_tokens`, dispara el
        email de verificación (nunca bloquea el registro si el envío falla,
        mismo contrato que el resto de los emails transaccionales)."""
        created = await self._create_account(command)
        if self._verification_tokens is not None:
            await self._send_verification_email(created)
        return created

    async def register_and_sign_in(self, command: RegisterCommand) -> TokenPair:
        """El alta pública: crea la cuenta y abre su sesión, con un solo hash
        de contraseña. Antes la app llamaba al alta y enseguida al ingreso,
        que volvía a pasar la misma contraseña por bcrypt (ADR-0040).

        La sesión sale de `_open_session`, no del camino del ingreso con su
        desafío de dos pasos: una cuenta recién creada por acá nunca es
        admin, así que no hay segundo paso que saltear."""
        if command.role is UserRole.ADMIN:
            raise ValueError("El alta pública no crea cuentas admin")
        created = await self._create_account(command)
        if self._verification_tokens is not None:
            await self._send_verification_email(created)
        password_hash = created.hashed_password
        try:
            return await self._open_session(
                created, still_valid=lambda fresh: fresh.hashed_password == password_hash
            )
        except (SessionsClosedError, InactiveUserError) as exc:
            # Entre crear la cuenta y abrir su sesión, la dueña del email la
            # reclamó con Google: la cuenta existe y ya no es de este alta.
            raise EmailAlreadyExistsError(command.email) from exc

    async def _create_account(self, command: RegisterCommand) -> User:
        """La cuenta nueva con su constancia de términos. El turno de hash se
        pide antes de leer la base y se devuelve antes de escribirla."""
        birth_date = self._alta_birth_date(command.accepted_terms, command.birth_date)
        # Un email del dominio reservado se contesta como «ya registrado»: no
        # hace falta contarle a nadie que ese dominio es especial.
        if is_reserved_email(command.email):
            raise EmailAlreadyExistsError(command.email)
        async with self._passwords.turn(HashWork.SIGNUP) as turn:
            if await self._users.exists_by_email(command.email):
                raise EmailAlreadyExistsError(command.email)
            hashed_password = await turn.hash(command.password)

        user = User(
            email=command.email.lower(),
            hashed_password=hashed_password,
            full_name=command.full_name,
            role=command.role,
            birth_date=birth_date,
            signup_origin=self._alta_origin(command.accepted_terms, command.origen),
        )
        # Otra alta con el mismo email pudo ganar mientras se calculaba el
        # hash: `add` lo contesta como `EmailAlreadyExistsError`.
        created = await self._users.add(user)
        if command.accepted_terms:
            await self._record_terms_acceptance(created, TermsAcceptanceChannel.EMAIL)
            _remember_terms_accepted(created)
        return created

    async def authenticate(self, command: LoginCommand) -> TokenPair | TwoFactorChallengeIssued:
        """Valida credenciales y devuelve un par de tokens, o un desafío si
        la cuenta es admin con la verificación en dos pasos activa."""
        async with self._passwords.turn(HashWork.LOGIN) as turn:
            user = await self._users.get_by_email(command.email)
            if user is None or user.hashed_password == NO_PASSWORD_HASH:
                # Mismo trabajo de bcrypt que con una contraseña equivocada:
                # si no, la respuesta rápida delataba qué emails tienen cuenta
                # (revisión de seguridad 2026-10-20), o cuáles entran sólo con
                # Google. La marca nunca se le pasa a bcrypt.
                await turn.verify(command.password, _DUMMY_PASSWORD_HASH)
                raise InvalidCredentialsError()
            if not await turn.verify(command.password, user.hashed_password):
                raise InvalidCredentialsError()
            # Una cuenta de antes del cambio de costo (12 → 10): con la
            # contraseña recién comprobada se calcula el hash nuevo, dentro
            # del mismo turno del tope de hashes y sin conexión tomada.
            rehashed = (
                await turn.hash(command.password)
                if password_needs_rehash(user.hashed_password)
                else None
            )
        if rehashed is not None:
            await self._rehash_after_login(user, rehashed)
        if not user.is_active:
            raise InactiveUserError()
        # La contraseña se comprobó contra lo leído arriba, y el hash tarda:
        # si mientras tanto se cerraron las sesiones de la cuenta, vale sólo
        # si el hash guardado sigue siendo el mismo (ADR-0041).
        verified_hash = user.hashed_password
        try:
            return await self._issue_tokens_or_challenge(
                user, still_valid=lambda fresh: fresh.hashed_password == verified_hash
            )
        except SessionsClosedError as exc:
            raise InvalidCredentialsError() from exc

    async def _rehash_after_login(self, user: User, new_hash: str) -> None:
        """Guarda el hash de costo actual si el guardado no cambió mientras
        tanto (un cambio de contraseña no se pisa). Un fallo no corta el ingreso:
        queda para el próximo."""
        try:
            if await self._users.rehash_password(user.id, user.hashed_password, new_hash):
                user.hashed_password = new_hash
        except Exception:
            logger.exception("No se pudo actualizar el costo del hash user_id=%s", user.id)

    @staticmethod
    def guest_access_enabled() -> bool:
        """Si «Explorar sin cuenta» está prendido: hay `GUEST_ACCESS_PIN`.
        Al abrir la beta se vacía (decisión 5) y el ingreso deja de mostrarlo."""
        return bool(settings.guest_access_pin)

    async def guest_login(self, pin: str, role: UserRole) -> TokenPair:
        """Acceso de invitado (beta): valida el PIN de `GUEST_ACCESS_PIN` y
        entra en la cuenta invitada compartida del rol pedido, creándola la
        primera vez, marcada de prueba. El tester sólo pone el PIN — nunca se exponen
        credenciales, y la cuenta invitada tiene contraseña imposible (no se
        puede loguear por email/contraseña). Sin PIN configurado, el acceso
        invitado está apagado."""
        if not self.guest_access_enabled():
            raise GuestAccessDisabledError()
        expected_pin = settings.guest_access_pin
        if not secrets.compare_digest(pin.encode(), expected_pin.encode()):
            raise InvalidGuestPinError()

        email, name = GUEST_ACCOUNTS[role]
        user = await self._users.get_by_email(email)
        if user is None:
            try:
                user = await self._users.add(
                    User(
                        email=email,
                        hashed_password=NO_PASSWORD_HASH,
                        full_name=name,
                        role=role,
                        is_verified=True,
                        # No es de ninguna persona: nace en el arenero
                        # (ADR-0049). Sin la marca, lo que publicaba una
                        # invitada les llegaba a personas reales y entraba al
                        # mapa del sitio (prueba de Julieta, 2026-12-27).
                        is_test_account=True,
                    )
                )
            except EmailAlreadyExistsError:
                # Dos primeras entradas con el PIN a la vez: la otra la creó.
                user = await self._users.get_by_email(email)
                if user is None:
                    raise
        if not user.is_active:
            raise InactiveUserError()
        return await self._open_session(user, still_valid=_still_active)

    async def _enter_existing_with_google(
        self, user: User
    ) -> GoogleLoginResult | TwoFactorChallengeIssued:
        """Ingreso con Google a una cuenta que ya existe. Único camino: lo
        usan el ingreso normal y la carrera de dos altas a la vez."""
        if not user.is_active:
            raise InactiveUserError()
        if not user.is_verified:
            await self._claim_unverified_account(user)
        return await self._issue_tokens_or_challenge(user, still_valid=_still_active)

    async def authenticate_google(
        self, command: GoogleLoginCommand
    ) -> GoogleLoginResult | TwoFactorChallengeIssued:
        """Ingresa o registra un usuario a partir de un ID token de Google
        (Google Identity Services, ver docs/reference/ACCESO_MODERNO.md).

        - Email ya registrado -> sesión normal (mismos tokens JWT propios), o
          un desafío si es admin con la verificación en dos pasos activa.
        - Email nuevo y `command.role` ausente -> `GoogleRoleRequired`: el
          frontend debe preguntar "¿Buscás trabajo o buscás personal?" y
          reintentar con el rol elegido.
        - Email nuevo y `command.role` presente -> se registra la cuenta
          (sin contraseña propia, `NO_PASSWORD_HASH`) y se emiten tokens.
        """
        identity = await self._google_verifier.verify(command.id_token)
        if not identity.email_verified:
            raise GoogleEmailNotVerifiedError()

        email = identity.email.lower()
        user = await self._users.get_by_email(email)
        if user is not None:
            return await self._enter_existing_with_google(user)

        if command.role is None:
            return GoogleRoleRequired(email=email, full_name=identity.full_name)
        if is_reserved_email(email):
            raise GoogleTokenInvalidError()

        birth_date = self._alta_birth_date(command.accepted_terms, command.birth_date)
        user = User(
            email=email,
            hashed_password=NO_PASSWORD_HASH,
            full_name=identity.full_name,
            role=command.role,
            birth_date=birth_date,
            signup_origin=self._alta_origin(command.accepted_terms, command.origen),
            # Google ya verificó la propiedad del email: no hace falta el
            # flujo de verificación propio para estas cuentas.
            is_verified=True,
        )
        try:
            user = await self._users.add(user)
        except EmailAlreadyExistsError:
            # Doble toque en «Continuar con Google» (o dos pestañas): la otra
            # alta ganó y la cuenta ya existe. Se entra a esa en vez de
            # contestar un error interno; la bienvenida y la constancia de
            # términos las dejó la que la creó.
            existing = await self._users.get_by_email(email)
            if existing is None:
                raise
            # Mismo camino que cualquier cuenta que ya existía: si la que
            # ganó fue un alta con contraseña sin confirmar, hay que
            # reclamarla (anular esa contraseña y sus sesiones), no entrar
            # a una cuenta que otra persona sigue controlando.
            return await self._enter_existing_with_google(existing)
        if command.accepted_terms:
            await self._record_terms_acceptance(user, TermsAcceptanceChannel.GOOGLE)
            _remember_terms_accepted(user)
        # La bienvenida se manda cuando la cuenta queda activa. Con email eso
        # pasa al confirmarlo (`verify_email`); con Google la cuenta ya nace
        # confirmada, así que es acá. Antes estas cuentas no la recibían nunca.
        await self._send_welcome_email(user)
        return await self._open_session(user, still_valid=_still_active)

    @staticmethod
    def _alta_origin(accepted_terms: bool, origen: OrigenAlta | None) -> str | None:
        """Toda alta pública guarda de qué enlace llegó («directo» si no
        traía nada); las internas (seed, scripts) no llegaron por ninguno."""
        return origen_de_alta_publica(origen) if accepted_terms else None

    @staticmethod
    def _alta_birth_date(accepted_terms: bool, birth_date: date | None) -> date | None:
        """Toda alta pública (la que acepta términos, por email o por Google)
        trae una fecha de nacimiento de alguien mayor de 18 (U101). Las altas
        internas (seed, scripts) no aceptan nada y no la piden."""
        if not accepted_terms:
            return birth_date
        return validar_fecha_nacimiento(birth_date, hoy_art())

    async def _claim_unverified_account(self, user: User) -> None:
        """Google acaba de probar que quien entra es dueño del email; la cuenta
        que ya existía con ese email nunca lo probó (se registró con
        contraseña y no confirmó el mail). Puede ser de la misma persona... o
        de alguien que la creó primero con un email ajeno: antes, al entrar
        con Google, la dueña real compartía la cuenta con quien la había
        creado, que seguía entrando con su contraseña y veía todo lo que ella
        cargaba (DNI, chats, perfil).

        Ahora la cuenta queda de quien probó el email: se marca verificada, la
        contraseña anterior deja de servir y se cierran todas las sesiones
        abiertas. Si era la misma persona, pierde la contraseña que nunca
        confirmó y la recupera con "¿Olvidaste tu contraseña?". Desde 2026-11-17
        se avisa además por mail a la dirección de la cuenta (U039)."""
        user.verify()
        user.hashed_password = NO_PASSWORD_HASH
        # La contraseña vieja y las sesiones abiertas con ella se van juntas,
        # en una transacción: si quedara una sin la otra, quien creó la
        # cuenta seguiría adentro.
        claimed = await self._users.change_credentials(user, now=datetime.now(timezone.utc))
        if not claimed:
            # La cuenta corrigió su dirección entre que se la leyó y esta
            # escritura (`correct_unconfirmed_email`): Google probó la
            # dirección anterior, que ya no es la de la cuenta. No se
            # escribió nada y no se entra; un intento nuevo ya no encuentra
            # cuenta con esa dirección.
            logger.info("google.claim_lost_to_email_correction", extra={"user_id": str(user.id)})
            raise GoogleTokenInvalidError()
        await self._close_live_connections(user.id)
        logger.info("google.claimed_unverified_account", extra={"user_id": str(user.id)})
        await self._send_claimed_account_email(user)

    async def _send_claimed_account_email(self, user: User) -> None:
        """Avisa al mail de la cuenta que se la reclamó con Google (la
        contraseña dejó de servir y las sesiones se cerraron). Best-effort,
        mismo contrato que el resto: si el envío falla, el ingreso sigue. El
        mail no va a los logs, sólo el id."""
        html = render_google_claimed_account_email_html(
            user.full_name, f"{settings.frontend_url}/recuperar"
        )
        try:
            await self._email_sender.send(
                to=user.email,
                subject="Se entró a tu cuenta de Oído con Google",
                html=html,
                priority=EmailPriority.URGENTE,
            )
        except Exception:
            logger.exception(
                "No se pudo enviar el aviso de cuenta reclamada a %s", user.id
            )

    async def _record_terms_acceptance(
        self, user: User, channel: TermsAcceptanceChannel
    ) -> None:
        """Deja constancia de que `user` aceptó la versión vigente de términos
        y privacidad. La versión la pone el servidor, no el cliente: es la que
        se estaba publicando cuando se creó la cuenta."""
        if self._terms_acceptances is None:
            return
        await self._terms_acceptances.add(
            TermsAcceptance(user_id=user.id, version=LEGAL_TERMS_VERSION, channel=channel)
        )

    async def terms_acceptance_required(self, user: User) -> bool:
        """¿Esta persona tiene que aceptar los términos vigentes? Sí, si lo
        último que aceptó es otra versión (o no hay constancia de que haya
        aceptado alguna: cuentas anteriores al registro de aceptaciones).

        Las cuentas invitadas compartidas y las de prueba del panel no: no
        son de nadie."""
        if self._terms_acceptances is None or user.email in SHARED_ACCOUNT_EMAILS:
            return False
        aceptadas = await self._terms_acceptances.list_for_user(user.id)
        return not any(a.version == LEGAL_TERMS_VERSION for a in aceptadas)

    async def accept_current_terms(self, user: User) -> None:
        """Deja constancia de que `user` aceptó la versión vigente desde la
        app. La versión la pone el servidor. Si ya la había aceptado, no
        escribe otra fila."""
        if not await self.terms_acceptance_required(user):
            return
        await self._record_terms_acceptance(user, TermsAcceptanceChannel.APP)

    async def terms_pending(self, session: AuthenticatedSession) -> bool:
        """¿Esta sesión tiene frenado el uso de la app por no haber aceptado
        los términos vigentes? Es lo mismo que le muestra el cartel de la app
        (`terms_acceptance_required`), del lado del servidor (ADR-0035).

        Con «Ver como» no: aceptar es de la persona, y la admin sólo mira."""
        if session.impersonated_by is not None:
            return False
        key = (session.user.id, LEGAL_TERMS_VERSION)
        if key in _TERMS_ACCEPTED:
            return False
        if await self.terms_acceptance_required(session.user):
            return True
        # Sin repositorio de aceptaciones (scripts) no hay constancia que
        # recordar.
        if self._terms_acceptances is not None:
            _remember_terms_accepted(session.user)
        return False

    async def refresh(self, refresh_token: str, user_agent: str | None = None) -> TokenPair:
        """Emite un nuevo par de tokens a partir de un refresh token válido.

        Rotación (ADR-0002): el refresh usado queda revocado, con su sucesora
        anotada (`replaced_by`), y se emite uno nuevo. La rotación es un UPDATE
        condicional: de dos pedidos con el mismo token, uno solo la hace
        (CON-03); el otro se trata como reuso.

        Reuso: si el `jti` recibido ya estaba revocado, se interpreta como un
        token viejo que circuló fuera de control (posible robo): se revocan
        **todas** las sesiones del usuario y se rechaza la operación. Salvo
        (actualización 2026-11-19) que se haya rotado hace
        `REFRESH_ROTATION_GRACE` o menos, que la ventana siga sin usar y que la
        sucesora siga viva: eso es la segunda pestaña que salió con la misma
        cookie (CON-02) o el reintento de quien no recibió la respuesta
        (SES-01). Recibe un par nuevo una sola vez, y la sucesora que no le
        llegó se revoca; las demás sesiones no se tocan.

        La sesión nueva sigue siendo «la de ese dispositivo» (2026-12-19):
        hereda cuándo se entró, y el navegador es el de este pedido
        (`user_agent`) o, si no vino, el que ya tenía.
        """
        user_agent = clean_user_agent(user_agent)
        payload = self._decode_refresh(refresh_token)
        jti = payload["jti"]
        generation = _generation_of(payload)
        two_factor_verified = payload.get(TWO_FACTOR_CLAIM) is True

        session = await self._sessions.get_by_jti(jti)
        if session is None:
            raise InvalidTokenError()
        owner = await self._users.get_by_id(session.user_id)
        if owner is None:
            raise UserNotFoundError()
        if owner.session_generation != generation:
            self._reject_closed_generation(owner)
        if session.is_revoked:
            return await self._refresh_within_grace(
                session, generation, two_factor_verified, user_agent
            )

        user = await self._active_session_owner(session)
        successor = self._new_refresh_session(user, after=session, user_agent=user_agent)
        if await self._sessions.rotate(
            jti, datetime.now(timezone.utc), successor, generation=generation
        ):
            return self._token_pair(
                user, successor, generation=generation, two_factor_verified=two_factor_verified
            )
        # Otro pedido con el mismo token la rotó (o la revocó) entre la lectura
        # y acá, o se cerraron todas las sesiones de la cuenta: es un reuso,
        # con las mismas reglas.
        session = await self._sessions.get_by_jti(jti)
        if session is None:
            raise InvalidTokenError()
        return await self._refresh_within_grace(
            session, generation, two_factor_verified, user_agent
        )

    async def _refresh_within_grace(
        self,
        session: RefreshSession,
        generation: int,
        two_factor_verified: bool,
        user_agent: str | None = None,
    ) -> TokenPair:
        """Un refresh ya revocado: par nuevo por la ventana de gracia si
        corresponde (una vez, con la sucesora todavía viva), o robo."""
        now = datetime.now(timezone.utc)
        if not session.rotated_within_grace(now):
            await self._reject_reused_refresh(session, generation)
        user = await self._active_session_owner(session)
        successor = self._new_refresh_session(user, after=session, user_agent=user_agent)
        if not await self._sessions.use_rotation_grace(
            session, now, successor, generation=generation
        ):
            await self._reject_reused_refresh(session, generation)
        logger.info(
            "refresh con un token recién rotado: par nuevo por la ventana de gracia user_id=%s",
            user.id,
        )
        return self._token_pair(
            user, successor, generation=generation, two_factor_verified=two_factor_verified
        )

    @staticmethod
    def _reject_closed_generation(owner: User) -> NoReturn:
        """Un refresh de una generación que ya se cerró en bloque (contraseña
        nueva, reclamo, suspensión, robo): no vale, y nada más. Todo lo de
        su generación ya está revocado; lo que se abrió después salió de
        validar la credencial de nuevo y no es de quien trae este token, así
        que no se cierra (ADR-0041). Antes cada token así volvía a cerrar
        todas las sesiones de la cuenta, también las nuevas."""
        # Quien vuelve con la sesión de una cuenta suspendida tiene que
        # enterarse de eso, no de que la sesión venció (ADR-0024, punto 8).
        logger.info("refresh de una generación de sesiones ya cerrada user_id=%s", owner.id)
        if owner.is_deleted:
            # La cuenta se dio de baja: no está «suspendida», ya no existe.
            raise UserNotFoundError()
        if not owner.is_active:
            raise InactiveUserError()
        raise InvalidTokenError()

    async def _active_session_owner(self, session: RefreshSession) -> User:
        user = await self._users.get_by_id(session.user_id)
        if user is None or user.is_deleted:
            raise UserNotFoundError()
        if not user.is_active:
            raise InactiveUserError()
        return user

    async def _reject_reused_refresh(self, session: RefreshSession, generation: int) -> NoReturn:
        """Reuso de un refresh revocado fuera de la ventana de gracia: posible
        robo (ADR-0002). Corta todas las sesiones de la cuenta, y también lo
        que tenga abierto en vivo, y rechaza.

        Corta la generación del token, no «lo que haya»: si otro pedido ya la
        cerró mientras tanto (por eso falló la rotación o la ventana), no se
        cierra de nuevo lo que se abrió después (ADR-0041)."""
        closed = await self._revoke_everything(session.user_id, if_generation=generation)
        # Suspender revoca todas las sesiones (`AdminService.suspend_user`):
        # quien vuelve con la suya tiene que enterarse de que la cuenta está
        # suspendida, no de que la sesión venció (ADR-0024, punto 8). La
        # sesión ya era de esta persona: no se le revela nada nuevo.
        owner = await self._users.reload(session.user_id)
        if owner is not None and not owner.is_active:
            raise InactiveUserError()
        if closed is None:
            raise InvalidTokenError()
        raise RefreshTokenRevokedError()

    async def close_replaced_session(
        self, previous_refresh_token: str | None, tokens: TokenPair
    ) -> None:
        """Cierra la sesión que traía el navegador cuando un ingreso la
        reemplaza por otra de la MISMA cuenta.

        La cookie anterior se pisa con la nueva, así que esa sesión ya no la
        puede usar nadie; sin cerrarla quedaba viva hasta vencer sola. Pasa
        con la versión anterior de la app, que llama al alta (que ahora abre
        sesión, ADR-0040) y enseguida al ingreso. Una cookie de otra cuenta,
        vencida o que no se entiende se deja como está.

        Se cierra como una rotación, con la sesión nueva como sucesora
        (ADR-0041): si la respuesta de este ingreso no llega, el navegador
        se queda con la cookie anterior, y su próxima renovación entra por
        la ventana de gracia de 30 s (ADR-0002) en vez de tomarse por robo y
        cerrar la cuenta en todos los dispositivos.

        Si el cierre falla, el ingreso sigue: la contraseña era la correcta y
        la sesión nueva ya existe; la anterior vence sola, como antes."""
        if not previous_refresh_token:
            return
        try:
            previous = self._decode_refresh(previous_refresh_token)
            current = self._decode_refresh(tokens.refresh_token)
        except InvalidTokenError:
            return
        if previous.get("sub") != str(tokens.user.id) or previous["jti"] == current["jti"]:
            return
        try:
            await self._sessions.supersede(
                previous["jti"], datetime.now(timezone.utc), current["jti"]
            )
        except Exception:
            logger.exception(
                "No se pudo cerrar la sesión que el ingreso reemplazó user_id=%s",
                tokens.user.id,
            )

    async def logout(self, refresh_token: str) -> None:
        """Revoca la sesión asociada al refresh token dado (cierre de sesión)."""
        jti = self._decode_refresh(refresh_token)["jti"]
        session = await self._sessions.get_by_jti(jti)
        if session is None:
            raise InvalidTokenError()
        await self._sessions.revoke(jti)

    # --- Sesiones abiertas (2026-12-19) -----------------------------------

    async def note_sign_in(
        self, tokens: TokenPair, user_agent: str | None, *, admin_login: bool = False
    ) -> None:
        """Anota desde qué navegador se abrió la sesión de `tokens`, para
        «Sesiones abiertas».

        Con `admin_login` (el ingreso de admin ya pasó los dos pasos), si la
        cuenta es admin y el dispositivo no se le conocía, le avisa por mail.
        «Conocido»: mismo navegador y sistema (`device_label`) que alguna
        otra sesión de la cuenta, viva o cerrada, de los últimos
        `refresh_token_expire_days` días. No mira IP ni versión.

        Nunca frena el ingreso: la sesión ya está abierta y la credencial
        era la correcta. Si algo de esto falla, queda en el log."""
        try:
            jti = self._decode_refresh(tokens.refresh_token)["jti"]
            user = tokens.user
            cleaned = clean_user_agent(user_agent)
            is_new = False
            if admin_login and user.role == UserRole.ADMIN:
                since = datetime.now(timezone.utc) - timedelta(
                    days=settings.refresh_token_expire_days
                )
                seen = await self._sessions.user_agents_since(user.id, since, exclude_jti=jti)
                is_new = not is_known_device(cleaned, seen)
            if cleaned is not None:
                await self._sessions.set_user_agent(jti, cleaned)
            if is_new:
                await self._send_new_admin_device_email(user, device_label(cleaned))
        except Exception:
            logger.exception(
                "No se pudo anotar el dispositivo del ingreso user_id=%s", tokens.user.id
            )

    async def _send_new_admin_device_email(self, user: User, device: str) -> None:
        """Best-effort, como el resto de los mails: si no sale, el ingreso
        sigue. El mail no va a los logs, sólo el id."""
        html = render_new_admin_device_email_html(
            user.full_name,
            device,
            now_art().strftime("%d/%m/%Y a las %H:%M"),
            f"{settings.frontend_url}/profile/settings",
        )
        try:
            await self._email_sender.send(
                to=user.email,
                subject="Ingreso a tu cuenta de Oído desde un dispositivo nuevo",
                html=html,
                priority=EmailPriority.URGENTE,
            )
        except Exception:
            logger.exception(
                "No se pudo enviar el aviso de dispositivo nuevo a %s", user.id
            )

    def _own_refresh_jti(self, user: User, refresh_token: str | None) -> str | None:
        """El `jti` de la cookie de renovación, si es de esta cuenta."""
        if not refresh_token:
            return None
        try:
            payload = self._decode_refresh(refresh_token)
        except InvalidTokenError:
            return None
        return payload["jti"] if payload.get("sub") == str(user.id) else None

    async def list_sessions(self, user: User, refresh_token: str | None) -> list[OpenSession]:
        """Las sesiones abiertas de la cuenta, una por dispositivo. La de
        este navegador (la de `refresh_token`, su cookie) va primero y
        marcada; si la cookie no vino o no es de la cuenta, ninguna."""
        current_jti = self._own_refresh_jti(user, refresh_token)
        active = await self._sessions.list_active_for_user(user.id, datetime.now(timezone.utc))
        listed = [
            OpenSession(
                id=session.id,
                device=device_label(session.user_agent),
                started_at=session.started_at or session.created_at,
                last_used_at=session.created_at,
                current=session.jti == current_jti,
            )
            for session in active
        ]
        return sorted(listed, key=lambda item: not item.current)

    async def close_other_sessions(
        self, session: AuthenticatedSession, refresh_token: str | None, user_agent: str | None
    ) -> tuple[TokenPair, int]:
        """Cierra todas las sesiones de la cuenta y le abre una nueva a
        este navegador. Devuelve esa sesión y cuántas otras se cerraron.

        Se cierra la generación entera, igual que al activar la verificación
        en dos pasos (ADR-0041), y no sólo las filas de las demás: así sus
        tokens de acceso dejan de servir en el acto y no a los 15 minutos, y
        se cortan sus conexiones en vivo. La sesión nueva conserva lo que
        esta ya había probado (el código de los dos pasos) y cuándo se entró
        en este dispositivo."""
        user = session.user
        generation = user.session_generation
        current_jti = self._own_refresh_jti(user, refresh_token)
        active = await self._sessions.list_active_for_user(user.id, datetime.now(timezone.utc))
        current = next((item for item in active if item.jti == current_jti), None)
        if current is None:
            # Sin la cookie de sesión de este navegador no se cierra nada: un
            # token de acceso suelto (filtrado en un log, por ejemplo) no
            # alcanza para echar a la dueña y quedarse con una sesión nueva.
            raise InvalidTokenError()
        others = len(active) - 1

        closed = await self._revoke_everything(user.id, if_generation=generation)
        tokens = None
        if closed is not None:
            successor = self._new_refresh_session(
                user, after=current, user_agent=clean_user_agent(user_agent)
            )
            if await self._sessions.add(successor, generation=closed):
                tokens = self._token_pair(
                    user,
                    successor,
                    generation=closed,
                    two_factor_verified=session.two_factor_verified,
                )
        if tokens is None:
            # Las sesiones de la cuenta se cerraron mientras tanto: el token
            # de este pedido ya no vale y no abre una sesión nueva.
            await self._reject_if_sessions_closed(user)
            raise InvalidTokenError()
        return tokens, others

    async def get_current_user(self, access_token: str) -> User:
        """Resuelve el usuario a partir de un access token (para dependencias)."""
        return (await self.resolve_session(access_token)).user

    async def resolve_session(self, access_token: str) -> AuthenticatedSession:
        """Usuario del access token y el estado de su verificación en dos
        pasos. La API decide con `AuthenticatedSession.gate` qué puede hacer
        una sesión admin (ADR-0023)."""
        try:
            payload = decode_token(access_token)
        except jwt.PyJWTError as exc:
            raise InvalidTokenError() from exc

        if payload.get("type") != ACCESS_TOKEN:
            raise InvalidTokenError()
        return await self._session_from_claims(payload, expires_at=payload.get("exp"))

    def issue_ws_ticket(self, session: AuthenticatedSession) -> str:
        """Pase de un solo uso para abrir un WebSocket con esta sesión
        (ADR-0035). Lleva lo que el socket necesita saber de ella: si pasó
        por los dos pasos, si es un «Ver como» y cuándo vence."""
        claims: dict[str, object] = {
            SESSION_GENERATION_CLAIM: session.user.session_generation
        }
        if session.two_factor_verified:
            claims[TWO_FACTOR_CLAIM] = True
        if session.impersonated_by is not None:
            claims[IMPERSONATED_BY_CLAIM] = str(session.impersonated_by)
            claims[IMPERSONATOR_GENERATION_CLAIM] = session.impersonator_generation
        if session.token_expires_at is not None:
            claims[SESSION_EXPIRES_CLAIM] = session.token_expires_at
        return create_ws_ticket(str(session.user.id), jti=str(uuid4()), extra_claims=claims)

    async def resolve_ws_ticket(self, ticket: str) -> AuthenticatedSession:
        """La sesión de un pase de WebSocket. El pase se gasta acá: el
        segundo intento con el mismo no vale."""
        try:
            payload = decode_token(ticket)
        except jwt.PyJWTError as exc:
            raise InvalidTokenError() from exc
        if payload.get("type") != WS_TICKET:
            raise InvalidTokenError()
        jti, expires_at = payload.get("jti"), payload.get("exp")
        if not isinstance(jti, str) or not isinstance(expires_at, (int, float)):
            raise InvalidTokenError()
        if self._ws_tickets is None or not self._ws_tickets.consume(jti, float(expires_at)):
            raise InvalidTokenError()
        session_expires_at = payload.get(SESSION_EXPIRES_CLAIM)
        if not isinstance(session_expires_at, (int, float)):
            raise InvalidTokenError()
        return await self._session_from_claims(payload, expires_at=float(session_expires_at))

    async def _session_from_claims(
        self, payload: dict, *, expires_at: float | None
    ) -> AuthenticatedSession:
        """La sesión que describen los datos de un token ya validado."""
        user = await self._users.get_by_id(UUID(payload["sub"]))
        if user is None:
            raise UserNotFoundError()
        if not user.is_active:
            raise InactiveUserError()
        # La cuenta ya se lee en cada pedido: comparar la generación no suma
        # consultas. Al cerrarse todas las sesiones de una cuenta, sus
        # tokens de acceso dejan de servir en el acto, no a los 15 minutos
        # (ADR-0041; cambia el punto 5 del ADR-0002).
        if user.session_generation != _generation_of(payload):
            raise InvalidTokenError()
        impersonated_by = _admin_que_mira(payload)
        impersonator_generation = 0
        if impersonated_by is not None:
            impersonator_generation = await self._impersonator_generation(
                impersonated_by, payload
            )
        if not TwoFactorService.applies_to(user) or self._two_factor is None:
            return AuthenticatedSession(
                user=user,
                token_expires_at=expires_at,
                impersonated_by=impersonated_by,
                impersonator_generation=impersonator_generation,
            )
        # Se mira en cada pedido de un admin (una consulta por clave
        # primaria; hay un admin): si soporte desactiva la verificación, sus
        # tokens verificados dejan de servir para lo de admin en el acto.
        return AuthenticatedSession(
            user=user,
            two_factor_enabled=await self._two_factor.is_enabled(user.id),
            two_factor_verified=payload.get(TWO_FACTOR_CLAIM) is True,
            token_expires_at=expires_at,
            # No se puede mirar a un admin, pero si la cuenta mirada pasara a
            # serlo con el token vigente, la marca tiene que seguir.
            impersonated_by=impersonated_by,
            impersonator_generation=impersonator_generation,
        )

    async def _impersonator_generation(self, admin_id: UUID, payload: dict) -> int:
        """Un token de «Ver como» vale mientras valga la sesión de la admin
        que lo pidió: sigue activa, sigue siendo admin y no se cerraron sus
        sesiones desde entonces (ADR-0041). Una consulta más por pedido, sólo
        en estos tokens."""
        generation = _generation_of(payload, IMPERSONATOR_GENERATION_CLAIM)
        admin = await self._users.get_by_id(admin_id)
        if (
            admin is None
            or not admin.is_active
            or admin.role != UserRole.ADMIN
            or admin.session_generation != generation
        ):
            raise InvalidTokenError()
        return generation

    async def complete_two_factor_login(
        self, challenge_token: str, code: str
    ) -> tuple[TokenPair, TwoFactorLoginVerified]:
        """Segundo paso del login: canjea el desafío y el código por una
        sesión verificada."""
        if self._two_factor is None:
            raise TwoFactorNotEnabledError()
        verified = await self._two_factor.verify_challenge(challenge_token, code)
        user = await self._users.get_by_id(verified.user_id)
        if user is None:
            raise UserNotFoundError()
        if not user.is_active:
            raise InactiveUserError()
        # El primer paso (contraseña o Google) se validó en la generación
        # que guardó el desafío. Si desde entonces se cerraron las sesiones
        # de la cuenta, ese primer paso ya no alcanza: hay que repetirlo.
        tokens = await self._issue_tokens(
            user, generation=verified.session_generation, two_factor_verified=True
        )
        if tokens is None:
            raise TwoFactorChallengeInvalidError()
        return tokens, verified

    async def confirm_two_factor_enrollment(
        self, session: AuthenticatedSession, code: str
    ) -> tuple[TokenPair, list[str]]:
        """Confirma el alta (o el cambio de celular) y devuelve una sesión
        verificada más los códigos de recuperación nuevos.

        Cierra todas las demás sesiones de la cuenta: las abiertas antes de
        activar la verificación nunca pasaron por un código (incluida una que
        alguien pudiera tener con la contraseña robada)."""
        if self._two_factor is None:
            raise TwoFactorNotEnabledError()
        # La generación de sesiones con la que se validó el token de este
        # pedido. Todo lo que sigue vale sólo si la cuenta sigue en ella: la
        # activación (lo comprueba el repositorio, en su transacción), el
        # cierre de las demás sesiones y la sesión verificada (ADR-0041).
        generation = session.user.session_generation
        try:
            codes = await self._two_factor.confirm_enrollment(
                session.user, code, session_verified=session.two_factor_verified
            )
        except TwoFactorEnrollmentNotStartedError:
            await self._reject_if_sessions_closed(session.user)
            raise
        closed = await self._revoke_everything(session.user.id, if_generation=generation)
        tokens = (
            None
            if closed is None
            else await self._issue_tokens(
                session.user, generation=closed, two_factor_verified=True
            )
        )
        if tokens is None:
            # Las sesiones de la cuenta se cerraron mientras tanto: el token
            # de este pedido ya no vale y no abre una sesión nueva.
            await self._reject_if_sessions_closed(session.user)
            raise InvalidTokenError()
        return tokens, codes

    async def _reject_if_sessions_closed(self, seen: User) -> None:
        """Rechaza si la cuenta ya no está en la generación de sesiones con
        la que se la leyó al empezar el pedido."""
        fresh = await self._users.reload(seen.id)
        if fresh is None:
            raise InvalidTokenError()
        if not fresh.is_active:
            raise InactiveUserError()
        if fresh.session_generation != seen.session_generation:
            raise InvalidTokenError()

    async def update_full_name(self, user_id: UUID, full_name: str) -> User:
        """Cambia el nombre del usuario autenticado.

        Único dato de identidad editable desde el propio perfil: hoy tanto
        el registro por email como el acceso con Google lo dejan fijo (el que
        cargó al registrarse, o el que vino de la cuenta de Google), sin
        forma de corregirlo (Julieta, 2026-07-30)."""
        user = await self._users.get_by_id(user_id)
        if user is None:
            raise UserNotFoundError()
        user.full_name = full_name.strip()
        return await self._users.update(user)

    async def request_password_reset(self, email: str) -> None:
        """Inicia la recuperación de contraseña (anti-enumeración).

        Nunca revela si el email existe: si no hay usuario, no hace nada. La
        capa de API siempre responde 202 con el mismo body genérico, exista o
        no la cuenta (ver `identity/api/routes.py::forgot_password`). Si el
        usuario ya tiene un token vigente sin usar creado hace menos de
        `PASSWORD_RESET_RESEND_WINDOW`, tampoco genera ni manda uno nuevo
        (rate-limit silencioso de reenvío). Con `PASSWORD_RESET_MAX_PER_DAY`
        pedidos en las últimas 24 horas, tampoco (los pedidos de una misma
        cuenta pasan de a uno, así dos a la vez no cuentan lo mismo). Y a una cuenta de la casa
        (`is_reserved_email`: invitadas y de prueba) no se le manda nada: no
        es de nadie y su dirección no existe."""
        if is_reserved_email(email):
            return
        user = await self._users.get_by_email(email)
        if user is None:
            return

        # Los pedidos simultáneos de una misma cuenta pasan de a uno: sin el
        # turno contaban los mismos enlaces y pasaban los dos el tope (igual
        # que `resend_verification_email`). El turno se suelta al guardar el
        # enlace, antes de mandar el mail.
        await self._reset_tokens.tomar_turno(user.id)
        try:
            now = datetime.now(timezone.utc)
            # La espera y el tope del día cuentan los enlaces que salieron a la
            # dirección de hoy. Los que salieron a una dirección que después
            # se corrigió ya no sirven (`email_version`) y fueron a otra
            # casilla: si contaran, quien corrige se quedaría sin poder
            # recuperar la contraseña por culpa de un mail que nunca le llegó.
            latest = await self._reset_tokens.get_latest_unused_for_user(user.id)
            if (
                latest is not None
                and latest.email_version == user.email_version
                and latest.created_within(PASSWORD_RESET_RESEND_WINDOW, now)
            ):
                return
            recientes = [
                t
                for t in await self._reset_tokens.list_latest_for_user(
                    user.id, PASSWORD_RESET_MAX_PER_DAY
                )
                if t.email_version == user.email_version
            ]
            if len(recientes) >= PASSWORD_RESET_MAX_PER_DAY and all(
                t.created_within(PASSWORD_RESET_DAY, now) for t in recientes
            ):
                logger.warning("password_reset.tope_diario user_id=%s", user.id)
                return

            raw_token = secrets.token_urlsafe(32)
            await self._reset_tokens.add(
                PasswordResetToken(
                    user_id=user.id,
                    token_hash=_hash_token(raw_token),
                    expires_at=now + PASSWORD_RESET_TOKEN_TTL,
                    # El enlace vale para la dirección a la que sale: la que
                    # se leyó arriba, que es adonde va el mail. Si la cuenta
                    # la corrige, este enlace deja de servir.
                    email_version=user.email_version,
                )
            )
        finally:
            await self._reset_tokens.soltar_turno()

        link = f"{settings.frontend_url}/restablecer?token={raw_token}"
        # El TTL sale de la constante que de verdad vence el token, no de un
        # "1 hora" escrito a mano en el copy (que era lo que había antes y
        # habría quedado mintiendo al primer cambio de `PASSWORD_RESET_TOKEN_TTL`).
        html = render_password_reset_email_html(
            user.full_name,
            link,
            int(PASSWORD_RESET_TOKEN_TTL.total_seconds() // 3600),
        )
        try:
            await self._email_sender.send(
                to=user.email,
                subject="Restablecé tu contraseña de Oído",
                html=html,
                priority=EmailPriority.URGENTE,
            )
        except Exception:
            # El envío es best-effort: nunca debe romper el flujo (el token ya
            # quedó guardado, así que el usuario puede reintentar el pedido).
            logger.exception(
                "No se pudo enviar el email de recuperación de contraseña a %s",
                user.id,
            )

    async def reset_password(self, token: str, new_password: str) -> str:
        """Valida el token de recuperación y establece la nueva contraseña.
        Devuelve el email de la cuenta.

        Error genérico (`PasswordResetTokenInvalidError`) tanto si el token no
        existe, expiró o ya se usó — no-disclosure (la API la mapea siempre al
        mismo 400 "Enlace inválido o vencido")."""
        async with self._passwords.turn(HashWork.OTHER) as turn:
            reset_token = await self._reset_tokens.get_by_token_hash(_hash_token(token))
            if reset_token is None or not reset_token.is_valid(datetime.now(timezone.utc)):
                raise PasswordResetTokenInvalidError()

            user = await self._users.get_by_id(reset_token.user_id)
            if user is None:
                raise PasswordResetTokenInvalidError()
            # El enlace salió a una dirección que la cuenta después corrigió
            # (`correct_unconfirmed_email`): llegó a una casilla que no es la
            # suya, y quien lo tenga no se queda con la cuenta ni confirma la
            # dirección nueva. Mismo error que un enlace vencido.
            if reset_token.email_version != user.email_version:
                raise PasswordResetTokenInvalidError()

            hashed_password = await turn.hash(new_password)

        # El hash se calculó sin transacción abierta. Lo que sigue es una
        # sola: el token se gasta sólo si nadie lo gastó mientras tanto, y
        # con él cambian la contraseña y se revocan todas las sesiones de
        # refresh activas (OWASP: una sesión robada no sobrevive al reset).
        # Si el token ya no servía no se escribe nada.
        user.hashed_password = hashed_password
        # El enlace llegó a su casilla y lo usó: el mail es suyo. Queda
        # confirmado en la misma escritura (entrar con Google hace lo mismo);
        # sin esto, quien nunca abrió el mail de confirmación seguía viendo
        # «confirmá tu email» después de haberlo demostrado.
        confirma_el_mail = not user.is_verified
        if confirma_el_mail:
            user.verify()
        changed = await self._users.change_credentials(
            user,
            now=datetime.now(timezone.utc),
            consuming_reset_token=reset_token.id,
        )
        if not changed:
            raise PasswordResetTokenInvalidError()
        await self._close_live_connections(user.id)
        if confirma_el_mail:
            # La bienvenida sale una sola vez, al confirmar (`verify_email`).
            await self._send_welcome_email(user)
        return user.email

    async def _send_verification_email(self, user: User) -> None:
        """Genera un token nuevo y manda el email de verificación —
        best-effort, nunca rompe el flujo que la llama (registro o reenvío),
        mismo contrato que `request_password_reset`. Si el mail salió, queda
        anotado en la cuenta (`ConfirmationMailer.send_confirmation`)."""
        await self._confirmation.send_confirmation(user)

    async def _send_welcome_email(self, user: User) -> None:
        """Bienvenida con próximos pasos — se manda una sola vez, cuando la
        cuenta queda activa: al confirmar el email por primera vez (ver
        `verify_email`) o al crearla con Google (ver `authenticate_google`).
        No al registrarse con email: dos mails (confirmación + bienvenida) en
        el mismo instante se sienten a spam. Best-effort, mismo contrato que
        el resto."""
        if user.role == UserRole.EMPLOYER:
            subject = "¡Bienvenido/a a Oído! Estos son tus próximos pasos"
            html = render_welcome_employer_email_html(
                user.full_name, f"{settings.frontend_url}/shifts/new"
            )
        else:
            subject = "Ya estás en Oído: 3 cosas para que te lleguen turnos"
            html = render_welcome_worker_email_html(
                user.full_name,
                f"{settings.frontend_url}/feed",
                verificacion_obligatoria=settings.verificacion_obligatoria,
            )
        try:
            await self._email_sender.send(
                to=user.email,
                subject=subject,
                html=html,
            )
        except Exception:
            logger.exception(
                "No se pudo enviar el email de bienvenida a %s", user.id
            )

    async def resend_verification_email(self, email: str) -> ResendVerificationResult:
        """Reenvía el email de verificación y devuelve qué pasó. Respeta dos
        frenos: la espera de `EMAIL_VERIFICATION_RESEND_WINDOW` desde el
        último enlace y el tope de `EMAIL_VERIFICATION_MAX_PER_DAY` enlaces
        en 24 horas (los dos, con los pedidos de una misma cuenta en fila:
        `tomar_turno`). A una cuenta de la casa (`is_reserved_email`) no se
        le manda nada: su dirección no existe.

        El resultado es para quien pide con su sesión. La ruta sin sesión no
        lo muestra (anti-enumeración, igual que `request_password_reset`):
        nunca revela si el email existe, si ya estaba verificado ni cuándo
        se le mandó un mail."""
        if self._verification_tokens is None or is_reserved_email(email):
            return ResendVerificationResult(ResendVerificationOutcome.UNAVAILABLE)
        user = await self._users.get_by_email(email)
        if user is None:
            return ResendVerificationResult(ResendVerificationOutcome.UNAVAILABLE)
        if user.is_verified:
            return ResendVerificationResult(ResendVerificationOutcome.ALREADY_VERIFIED)

        # De a un pedido por cuenta: dos a la vez contaban los mismos enlaces
        # y pasaban los dos. El turno se suelta solo cuando el enlace nuevo
        # queda guardado; si no se guarda ninguno, al salir.
        await self._verification_tokens.tomar_turno(user.id)
        try:
            now = datetime.now(timezone.utc)
            # El tope del día se mira antes que la espera: con el quinto
            # enlace recién salido, contestar «muy pronto» prometía otro
            # mail en cinco minutos, y a esa hora lo iba a frenar el tope.
            recientes = await self._verification_tokens.list_latest_for_user(
                user.id, EMAIL_VERIFICATION_MAX_PER_DAY
            )
            if len(recientes) >= EMAIL_VERIFICATION_MAX_PER_DAY and all(
                t.created_within(EMAIL_VERIFICATION_DAY, now) for t in recientes
            ):
                logger.warning("email_verification.tope_diario user_id=%s", user.id)
                # Hay lugar de nuevo cuando el más viejo de la cuenta cumple un día.
                mas_viejo = min(
                    (t.created_at for t in recientes if t.created_at is not None),
                    key=_naive,
                    default=None,
                )
                vuelve = _desde(mas_viejo, EMAIL_VERIFICATION_DAY)
                # Si para entonces el último todavía no cumplió su espera,
                # manda esa hora: prometer la del tope era prometer un
                # momento en que el pedido iba a contestar «muy pronto».
                ultimo = await self._verification_tokens.get_latest_unused_for_user(user.id)
                espera = (
                    _desde(ultimo.created_at, EMAIL_VERIFICATION_RESEND_WINDOW)
                    if ultimo is not None
                    else None
                )
                if vuelve is not None and espera is not None and espera > vuelve:
                    vuelve = espera
                return ResendVerificationResult(ResendVerificationOutcome.DAILY_CAP, vuelve)
            latest = await self._verification_tokens.get_latest_unused_for_user(user.id)
            if latest is not None and latest.created_within(
                EMAIL_VERIFICATION_RESEND_WINDOW, now
            ):
                return ResendVerificationResult(
                    ResendVerificationOutcome.TOO_SOON,
                    _desde(latest.created_at, EMAIL_VERIFICATION_RESEND_WINDOW),
                )
            await self._send_verification_email(user)
            return ResendVerificationResult(ResendVerificationOutcome.SENDING)
        finally:
            await self._verification_tokens.soltar_turno()

    async def verify_email(self, token: str) -> None:
        """Valida el token de verificación y marca al usuario como
        verificado. Mismo no-disclosure que `reset_password`: un error
        genérico tanto si el token no existe, expiró o ya se usó.

        Una excepción: el enlace vencido o ya usado de una cuenta que ya
        está confirmada no da error ni hace nada. Es quien tocó el enlace
        dos veces, o a quien un filtro de correo se lo abrió antes: veía
        «inválido o venció» y pedía otro mail, que a una cuenta confirmada
        no se le manda. El enlace sigue siendo de un solo uso (gastado, no
        confirma una cuenta sin confirmar) y esta ruta no abre sesión."""
        if self._verification_tokens is None:
            raise EmailVerificationTokenInvalidError()
        verification_token = await self._verification_tokens.get_by_token_hash(
            _hash_token(token)
        )
        if verification_token is None:
            raise EmailVerificationTokenInvalidError()

        user = await self._users.get_by_id(verification_token.user_id)
        if user is None:
            raise EmailVerificationTokenInvalidError()

        # Un enlace que salió a una dirección que la persona después corrigió
        # (`correct_unconfirmed_email`) ya no vale: confirmaría la dirección
        # nueva quien recibió el mail en la equivocada. Se contesta igual que
        # el vencido.
        de_otra_direccion = verification_token.email_version != user.email_version
        if de_otra_direccion or not verification_token.is_valid(
            datetime.now(timezone.utc)
        ):
            if user.is_verified:
                return
            raise EmailVerificationTokenInvalidError()

        if not user.is_verified:
            # La escritura lleva la versión del enlace: si la dirección se
            # corrige entre la lectura de arriba y esta línea, no confirma.
            if await self._users.confirm_email(user.id, verification_token.email_version):
                user.verify()
                # Recién ahora la cuenta está activa de verdad — es el momento
                # natural para la bienvenida con próximos pasos, no el registro
                # (ver `_send_welcome_email`). `confirm_email` devuelve `True`
                # una única vez por cuenta.
                await self._send_welcome_email(user)
            else:
                fresh = await self._users.get_by_id(user.id)
                if fresh is None or not fresh.is_verified:
                    raise EmailVerificationTokenInvalidError()
        await self._verification_tokens.mark_used(verification_token.id)

    async def correct_unconfirmed_email(
        self, user_id: UUID, *, new_email: str, password: str
    ) -> EmailCorrection:
        """Corrige la dirección de una cuenta que todavía no la confirmó (quien
        la escribió mal al registrarse no tenía cómo arreglarlo: el mail de
        confirmación salía a una dirección que no era suya) y manda la
        confirmación a la nueva. Devuelve la cuenta como quedó y si el mail
        salió.

        - Pide la contraseña: con una sesión abierta en un teléfono ajeno no
          alcanza para llevarse la cuenta a otra dirección. Se comprueba antes
          de mirar si la dirección nueva existe, así no sirve para averiguar
          qué mails tienen cuenta.
        - Sólo mientras está sin confirmar. Una dirección confirmada no se
          cambia por acá, y las cuentas de administración y las compartidas
          tampoco.
        - Los enlaces que salieron a la dirección anterior dejan de confirmar
          la cuenta (`email_version`).
        - Cada corrección manda un mail: entra en el tope de enlaces del día
          (`EMAIL_VERIFICATION_MAX_PER_DAY`), sin la espera entre reenvíos,
          porque lo normal es corregir segundos después del alta."""
        user = await self._users.get_by_id(user_id)
        if user is None or not user.is_active:
            raise UserNotFoundError(str(user_id))
        if (
            user.is_verified
            or not user.has_password
            or user.role == UserRole.ADMIN
            or user.email in SHARED_ACCOUNT_EMAILS
            or self._verification_tokens is None
            or self._confirmation is None
        ):
            raise EmailAlreadyConfirmedError()
        async with self._passwords.turn(HashWork.LOGIN) as turn:
            if not await turn.verify(password, user.hashed_password):
                raise EmailCorrectionPasswordError()

        new_email = new_email.strip().lower()
        if new_email == user.email.lower():
            raise EmailUnchangedError()
        # Igual que en el alta: una dirección del dominio reservado se
        # contesta como «ya registrada», y el chequeo previo ahorra el choque
        # contra el índice único (que igual se traduce, por si otra alta gana).
        if is_reserved_email(new_email) or await self._users.exists_by_email(new_email):
            raise EmailAlreadyExistsError(new_email)

        # De a un pedido por cuenta, como el reenvío: dos correcciones a la
        # vez contaban los mismos enlaces y pasaban las dos.
        await self._verification_tokens.tomar_turno(user.id)
        try:
            now = datetime.now(timezone.utc)
            recientes = await self._verification_tokens.list_latest_for_user(
                user.id, EMAIL_VERIFICATION_MAX_PER_DAY
            )
            if len(recientes) >= EMAIL_VERIFICATION_MAX_PER_DAY and all(
                t.created_within(EMAIL_VERIFICATION_DAY, now) for t in recientes
            ):
                logger.warning("email_correction.tope_diario user_id=%s", user.id)
                mas_viejo = min(
                    (t.created_at for t in recientes if t.created_at is not None),
                    key=_naive,
                    default=None,
                )
                raise EmailCorrectionLimitError(_desde(mas_viejo, EMAIL_VERIFICATION_DAY))
            updated = await self._users.change_unconfirmed_email(user, new_email)
            logger.info("email_correction.hecha user_id=%s", user.id)
            # `change_unconfirmed_email` ya confirmó la escritura y soltó el
            # turno: el mail sale sin la fila de la cuenta tomada.
            sent = await self._confirmation.send_confirmation(updated)
            return EmailCorrection(user=updated, mail_sent=sent)
        finally:
            await self._verification_tokens.soltar_turno()

    async def _issue_tokens_or_challenge(
        self, user: User, *, still_valid: Callable[[User], bool]
    ) -> TokenPair | TwoFactorChallengeIssued:
        """Login ya validado (contraseña o Google): un admin con la
        verificación activa recibe un desafío en vez de la sesión. Un admin
        sin activarla entra igual, con una sesión que sólo le deja activarla
        (ver `resolve_session`): así nadie queda afuera al prenderla.

        `still_valid`: ver `_open_session`. Si las sesiones de la cuenta se
        cerraron mientras tanto, con la cuenta releída se decide todo de
        nuevo, también si corresponde el desafío: activar la verificación
        cierra las sesiones, y el ingreso que venía en camino no tiene que
        saltearse el código. El desafío guarda la generación de sesiones de
        la cuenta y se comprueba al canjearlo."""
        result = await self._tokens_or_challenge(user)
        if result is None:
            fresh = await self._reread_after_close(user, still_valid)
            result = await self._tokens_or_challenge(fresh)
        if result is None:
            raise SessionsClosedError()
        return result

    async def _tokens_or_challenge(
        self, user: User
    ) -> TokenPair | TwoFactorChallengeIssued | None:
        """Un intento de `_issue_tokens_or_challenge` con la cuenta tal como
        se la leyó. `None` si ya no está en esa generación de sesiones."""
        enabled = (
            self._two_factor is not None
            and TwoFactorService.applies_to(user)
            and await self._two_factor.is_enabled(user.id)
        )
        if enabled and self._two_factor is not None:
            return await self._two_factor.issue_challenge(user)
        pair = await self._issue_tokens(user, generation=user.session_generation)
        if pair is None:
            return None
        # La regla de qué puede hacer una sesión admin vive en `admin_gate`: un
        # admin sin la verificación activada recibe una sesión que sólo sirve
        # para activarla, y el frontend lo sabe desde el login.
        if (
            self._two_factor is not None
            and admin_gate(user, enabled=enabled, session_verified=False)
            is AdminGate.SETUP_REQUIRED
        ):
            return replace(pair, two_factor_setup_required=True)
        return pair

    async def _open_session(
        self, user: User, *, still_valid: Callable[[User], bool]
    ) -> TokenPair:
        """Abre una sesión para `user`, cuya credencial ya se validó contra
        lo que se leyó de la base en ese momento (ADR-0041).

        La sesión se guarda sólo si la cuenta sigue en la generación de
        sesiones de esa lectura. Si mientras tanto se cerraron todas (una
        contraseña nueva, un reclamo con Google, una suspensión, un reuso),
        se relee la cuenta una vez y la sesión se abre en la generación
        nueva sólo si sigue activa y `still_valid(cuenta releída)`: que la
        credencial validada siga siendo la vigente. Si no,
        `SessionsClosedError` (o `InactiveUserError`), y no queda sesión."""
        tokens = await self._issue_tokens(user, generation=user.session_generation)
        if tokens is None:
            fresh = await self._reread_after_close(user, still_valid)
            tokens = await self._issue_tokens(fresh, generation=fresh.session_generation)
        if tokens is None:
            # Otro cierre más, en el mismo instante: que la persona reintente.
            raise SessionsClosedError()
        return tokens

    async def _reread_after_close(
        self, user: User, still_valid: Callable[[User], bool]
    ) -> User:
        """La cuenta, releída después de que se cerraron sus sesiones, si la
        credencial que se validó contra la lectura anterior sigue valiendo."""
        fresh = await self._users.reload(user.id)
        if fresh is None:
            raise SessionsClosedError()
        if not fresh.is_active:
            raise InactiveUserError()
        if not still_valid(fresh):
            raise SessionsClosedError()
        return fresh

    async def _issue_tokens(
        self, user: User, *, generation: int, two_factor_verified: bool = False
    ) -> TokenPair | None:
        """Emite un par de tokens y persiste la sesión del refresh (ADR-0002),
        si la cuenta sigue en la generación de sesiones `generation`. `None`,
        sin haber guardado nada, si ya no."""
        session = self._new_refresh_session(user)
        if not await self._sessions.add(session, generation=generation):
            return None
        return self._token_pair(
            user, session, generation=generation, two_factor_verified=two_factor_verified
        )

    @staticmethod
    def _new_refresh_session(
        user: User, *, after: RefreshSession | None = None, user_agent: str | None = None
    ) -> RefreshSession:
        """Sesión de refresh nueva, todavía sin guardar. Con `after`, es la
        continuación de esa en el mismo dispositivo: hereda cuándo se entró
        y, si no viene uno nuevo, el navegador."""
        now = datetime.now(timezone.utc)
        started_at = now
        if after is not None:
            started_at = after.started_at or after.created_at or now
            user_agent = user_agent or after.user_agent
        return RefreshSession(
            user_id=user.id,
            jti=str(uuid4()),
            expires_at=now + timedelta(days=settings.refresh_token_expire_days),
            user_agent=user_agent,
            started_at=started_at,
        )

    @staticmethod
    def _token_pair(
        user: User, session: RefreshSession, *, generation: int, two_factor_verified: bool
    ) -> TokenPair:
        """El par de tokens de una sesión de refresh ya guardada, con la
        generación de sesiones en la que se guardó."""
        jti = session.jti
        claims: dict[str, object] = {
            "role": user.role.value,
            SESSION_GENERATION_CLAIM: generation,
        }
        refresh_claims: dict[str, object] = {SESSION_GENERATION_CLAIM: generation}
        if two_factor_verified:
            claims[TWO_FACTOR_CLAIM] = True
            refresh_claims[TWO_FACTOR_CLAIM] = True
        return TokenPair(
            access_token=create_access_token(str(user.id), extra_claims=claims),
            refresh_token=create_refresh_token(
                str(user.id), jti=jti, extra_claims=refresh_claims
            ),
            user=user,
        )

    @staticmethod
    def _decode_refresh(refresh_token: str) -> dict:
        """Decodifica un refresh token y devuelve su payload (con `jti`), o
        lanza InvalidTokenError."""
        try:
            payload = decode_token(refresh_token)
        except jwt.PyJWTError as exc:
            raise InvalidTokenError() from exc

        if payload.get("type") != REFRESH_TOKEN:
            raise InvalidTokenError()

        if not payload.get("jti"):
            raise InvalidTokenError()
        return payload


def _hash_token(raw_token: str) -> str:
    """sha256 de un token de un solo uso (recuperación de contraseña o
    verificación de email): nunca se persiste ni se busca por el valor en
    claro (sólo viaja en el link del email)."""
    return hashlib.sha256(raw_token.encode("utf-8")).hexdigest()
