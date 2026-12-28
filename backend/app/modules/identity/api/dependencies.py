"""Dependencias de FastAPI para el módulo de identidad.

Cablea las capas: sesión DB -> repositorio (adaptador) -> servicio (caso de uso),
y resuelve el usuario autenticado a partir de la cookie de la sesión o del
token Bearer (ADR-0035).
"""

import logging
from collections.abc import Callable
from functools import partial
from typing import Annotated
from uuid import UUID

from fastapi import Depends, HTTPException, Query, Request, WebSocket, WebSocketException, status
from fastapi.security import HTTPAuthorizationCredentials, HTTPBearer
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.config import settings as app_settings
from app.core.database import get_session, release_connection
from app.core.edge import client_ip
from app.core.rate_limit import network_key
from app.core.origin import (
    METODOS_DE_LECTURA,
    carries_app_mark,
    connection_origin_allowed,
    require_app_origin,
)
from app.core.security import GatedPasswordHasher
from app.core.ws_manager import ws_manager
from app.modules.identity.api.session_cookies import ACCESS_COOKIE_NAME
from app.modules.identity.application.dtos import AuthenticatedSession
from app.modules.identity.application.ports import LiveConnectionCloser
from app.modules.identity.application.services import GUEST_ACCOUNT_EMAILS, IdentityService
from app.modules.identity.application.two_factor import TwoFactorService
from app.modules.identity.domain.entities import User
from app.modules.identity.domain.exceptions import (
    InactiveUserError,
    InvalidTokenError,
    UserNotFoundError,
)
from app.modules.identity.domain.google_verifier import GoogleTokenVerifier
from app.modules.identity.domain.two_factor import AdminGate
from app.modules.identity.domain.value_objects import UserRole
from app.modules.identity.infrastructure.fernet_secret_cipher import FernetSecretCipher
from app.modules.identity.infrastructure.google_token_verifier import GoogleLocalVerifier
from app.modules.identity.infrastructure.repositories import (
    SqlAlchemyEmailVerificationTokenRepository,
    SqlAlchemyPasswordResetTokenRepository,
    SqlAlchemyRefreshSessionRepository,
    SqlAlchemyTermsAcceptanceRepository,
    SqlAlchemyUserRepository,
)
from app.modules.identity.infrastructure.used_ticket_registry import used_ws_tickets
from app.modules.identity.infrastructure.two_factor_repositories import (
    SqlAlchemyTwoFactorChallengeRepository,
    SqlAlchemyTwoFactorRepository,
)
from app.modules.notification.api.dependencies import get_email_sender
from app.modules.notification.infrastructure.background_email_sender import (
    BackgroundEmailSender,
)
from app.modules.notification.domain.email_sender import EmailSender

# Sin `auto_error`: cuando no hay `Authorization` todavía puede estar la
# cookie de la sesión (`get_authenticated_session`).
_bearer_scheme = HTTPBearer(auto_error=False)
logger = logging.getLogger(__name__)


class _WsConnectionCloser(LiveConnectionCloser):
    """Adaptador del puerto sobre el administrador de WebSockets."""

    async def close_for_user(self, user_id: UUID) -> int:
        return await ws_manager.close_user_connections(user_id)


def get_google_verifier() -> GoogleTokenVerifier:
    return GoogleLocalVerifier(app_settings)


def get_two_factor_service(
    session: Annotated[AsyncSession, Depends(get_session)],
) -> TwoFactorService:
    return TwoFactorService(
        SqlAlchemyTwoFactorRepository(session),
        SqlAlchemyTwoFactorChallengeRepository(session),
        FernetSecretCipher(app_settings.two_factor_encryption_key),
    )


def get_identity_service_mailing_after_response(
    session: Annotated[AsyncSession, Depends(get_session)],
    email_sender: Annotated[EmailSender, Depends(get_email_sender)],
    google_verifier: Annotated[GoogleTokenVerifier, Depends(get_google_verifier)],
    two_factor: Annotated[TwoFactorService, Depends(get_two_factor_service)],
) -> IdentityService:
    """El mismo servicio, con los mails saliendo después de responder. Para
    las rutas que contestan igual exista o no la cuenta: que tampoco tarden
    distinto (`BackgroundEmailSender`)."""
    return get_identity_service(
        session, BackgroundEmailSender(email_sender), google_verifier, two_factor
    )


def get_identity_service(
    session: Annotated[AsyncSession, Depends(get_session)],
    email_sender: Annotated[EmailSender, Depends(get_email_sender)],
    google_verifier: Annotated[GoogleTokenVerifier, Depends(get_google_verifier)],
    two_factor: Annotated[TwoFactorService, Depends(get_two_factor_service)],
) -> IdentityService:
    users = SqlAlchemyUserRepository(session)
    sessions = SqlAlchemyRefreshSessionRepository(session)
    password_reset_tokens = SqlAlchemyPasswordResetTokenRepository(session)
    email_verification_tokens = SqlAlchemyEmailVerificationTokenRepository(session)
    return IdentityService(
        users,
        sessions,
        password_reset_tokens,
        email_sender,
        google_verifier,
        email_verification_tokens,
        SqlAlchemyTermsAcceptanceRepository(session),
        two_factor,
        _WsConnectionCloser(),
        used_ws_tickets,
        # Antes de cada hash la sesión del pedido devuelve su conexión al
        # pool: ningún bcrypt corre con una tomada (ADR-0040).
        GatedPasswordHasher(before_hash=partial(release_connection, session)),
    )


# «Ver como» es sólo para mirar (PRI-09, decisión de Julieta del 2026-11-24):
# con el token de una cuenta ajena la admin no escribe, no se postula, no
# publica ni marca nada como visto. Se corta acá, en la única puerta por la
# que pasa todo pedido autenticado, así un endpoint nuevo queda cubierto solo.
IMPERSONATION_READ_ONLY_CODE = "impersonation_read_only"
# La pestaña dice de qué cuenta cree ser (`X-Oido-Cuenta`, su id, que no es
# un secreto). La cookie es una sola para todo el navegador: si otra pestaña
# ingresó con otra cuenta, los pedidos de ésta saldrían a nombre de la otra.
ACCOUNT_HEADER = "x-oido-cuenta"
SESSION_ACCOUNT_MISMATCH_CODE = "session_account_mismatch"
TERMS_REQUIRED_CODE = "terms_acceptance_required"


def _not_authenticated() -> HTTPException:
    """Pedido sin credenciales. Mismo cuerpo que daba `HTTPBearer`."""
    return HTTPException(
        status_code=status.HTTP_401_UNAUTHORIZED,
        detail="Not authenticated",
        headers={"WWW-Authenticate": "Bearer"},
    )


async def get_authenticated_session(
    request: Request,
    credentials: Annotated[HTTPAuthorizationCredentials | None, Depends(_bearer_scheme)],
    service: Annotated[IdentityService, Depends(get_identity_service)],
) -> AuthenticatedSession:
    """De quién es el pedido (ADR-0035). Dos caminos, nunca mezclados:

    - **`Authorization: Bearer`**: el token lo puso quien armó el pedido. Es
      el camino de «Ver como» (su token vive sólo en la memoria de la pestaña
      de la admin) y de lo que no es un navegador. Si el header viene, la
      cookie no se mira aunque esté: un header inválido es 401, nunca «probá
      con la cookie».
    - **La cookie de la sesión**: la adjunta el navegador, así que sola no
      alcanza. El pedido tiene que traer la marca de la app y un origen
      permitido (`app/core/origin.py`); sin la marca cuenta como un pedido
      sin credenciales.
    """
    from_cookie = False
    if credentials is not None:
        token = credentials.credentials
    elif "authorization" in request.headers:
        raise _not_authenticated()
    else:
        cookie = request.cookies.get(ACCESS_COOKIE_NAME) if carries_app_mark(request) else None
        if not cookie:
            raise _not_authenticated()
        require_app_origin(request)
        token = cookie
        from_cookie = True
    try:
        session = await service.resolve_session(token)
    except (InvalidTokenError, UserNotFoundError, InactiveUserError) as exc:
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="No autorizado",
            headers={"WWW-Authenticate": "Bearer"},
        ) from exc
    if from_cookie:
        expected = request.headers.get(ACCOUNT_HEADER)
        if expected is not None and expected != str(session.user.id):
            raise HTTPException(
                status_code=status.HTTP_409_CONFLICT,
                detail={
                    "code": SESSION_ACCOUNT_MISMATCH_CODE,
                    "message": "En este navegador se ingresó con otra cuenta. Recargá la página.",
                },
            )
    return session


async def get_current_session(
    request: Request,
    session: Annotated[AuthenticatedSession, Depends(get_authenticated_session)],
) -> AuthenticatedSession:
    if session.impersonated_by is not None and request.method not in METODOS_DE_LECTURA:
        logger.warning(
            "403 ver como, sólo lectura: admin=%s target=%s %s %s",
            session.impersonated_by,
            session.user.id,
            request.method,
            request.url.path,
        )
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail={
                "code": IMPERSONATION_READ_ONLY_CODE,
                "message": "Estás viendo esta cuenta en sólo lectura: no se puede cambiar nada.",
            },
        )
    return session


# Mensajes del 403 de una sesión admin sin la verificación en dos pasos. El
# `code` es el que mira el frontend (`lib/api.ts`) para llevar a la pantalla
# de alta o de vuelta al login.
TWO_FACTOR_GATE_MESSAGES: dict[AdminGate, str] = {
    AdminGate.SETUP_REQUIRED: "Activá la verificación en dos pasos para usar el panel de admin.",
    AdminGate.VERIFICATION_REQUIRED: "Volvé a ingresar con el código de tu app autenticadora.",
}


def two_factor_gate_error(gate: AdminGate) -> HTTPException:
    return HTTPException(
        status_code=status.HTTP_403_FORBIDDEN,
        detail={"code": gate.value, "message": TWO_FACTOR_GATE_MESSAGES[gate]},
    )


def _require_two_factor(session: AuthenticatedSession) -> None:
    """Una sesión admin sin la verificación en dos pasos (sin activar, o de
    antes de activarla) recibe 403 con un `code` (ADR-0023)."""
    gate = session.gate
    if gate is not AdminGate.GRANTED:
        logger.warning(
            "403 admin sin verificación en dos pasos: user_id=%s code=%s",
            session.user.id,
            gate.value,
        )
        raise two_factor_gate_error(gate)


async def _terms_block(session: AuthenticatedSession, service: IdentityService) -> bool:
    """Si a esta sesión la frenan los términos sin aceptar."""
    return await service.terms_pending(session)


async def _require_current_terms(session: AuthenticatedSession, service: IdentityService) -> None:
    """Quien no aceptó los términos vigentes no opera (ADR-0035): el cartel
    de la app sólo lo muestra, el que frena es el servidor."""
    if await _terms_block(session, service):
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail={
                "code": TERMS_REQUIRED_CODE,
                "message": "Para seguir usando Oído tenés que aceptar los términos vigentes.",
            },
        )


async def get_current_user(
    session: Annotated[AuthenticatedSession, Depends(get_current_session)],
    service: Annotated[IdentityService, Depends(get_identity_service)],
) -> User:
    """Usuario autenticado, para todos los endpoints.

    Una sesión admin sin la verificación en dos pasos (sin activar, o de
    antes de activarla) recibe 403 con un `code` en TODO endpoint que use
    esta dependencia, no sólo en `/admin`: el rol admin también abre cosas en
    endpoints compartidos (tickets ajenos, el CV de un trabajador, el mapa de
    trabajadores, el WebSocket), y un endpoint nuevo queda cubierto solo
    (falla cerrado). Las únicas excepciones dependen de `get_current_session`
    directo: `/auth/me` y el alta (ADR-0023).

    Lo mismo quien todavía no aceptó los términos vigentes: 403 con
    `terms_acceptance_required` en todo, salvo ver su cuenta (`/auth/me`),
    salir y lo que usa `get_current_user_allow_pending_terms`."""
    _require_two_factor(session)
    await _require_current_terms(session, service)
    return session.user


# Publicar y postularse piden el email confirmado (decisión de producto,
# 2026-12-19). El `code` es el que mira el frontend (`lib/api.ts`) para
# mostrar el aviso con «Reenviar mail» en vez de un error cualquiera.
EMAIL_NOT_CONFIRMED_CODE = "email_not_confirmed"
EMAIL_NOT_CONFIRMED_MESSAGE = (
    "Confirmá tu email para seguir. Te mandamos un mail con el enlace; "
    "si no lo encontrás, pedilo de nuevo."
)


async def require_confirmed_email(
    current_user: Annotated[User, Depends(get_current_user)],
) -> User:
    """Para las acciones que comprometen a otra persona: publicar un turno o
    un evento y postularse. Entrar, completar el perfil y mirar no pasan por
    acá. No frena a quien nunca se le pudo mandar el mail de confirmación
    (`User.email_confirmation_required`): nadie queda trabado por un cupo
    agotado o un proveedor caído."""
    if current_user.email_confirmation_required:
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail={"code": EMAIL_NOT_CONFIRMED_CODE, "message": EMAIL_NOT_CONFIRMED_MESSAGE},
        )
    return current_user


async def get_current_user_allow_pending_terms(
    session: Annotated[AuthenticatedSession, Depends(get_current_session)],
    service: Annotated[IdentityService, Depends(get_identity_service)],
) -> User:
    """Como `get_current_user` pero sin el freno de los términos. Sólo para
    lo que una persona tiene que poder hacer aunque no acepte el texto nuevo
    (decisión de Julieta, 2026-12-11; ADR-0035, punto 6): aceptarlos, ver su
    plan, darlo de baja, arrepentirse de la compra y escribir a soporte
    (que es también por donde se pide borrar la cuenta). Desde el 2026-12-27,
    también pedir de nuevo el mail de confirmación: la banda se ve en esas
    pantallas abiertas. Cada endpoint que se sume acá es una excepción al
    freno: va con su prueba en `tests/test_freno_terminos_excepciones.py`.

    La excepción es para quien reclama por lo suyo, no para quien atiende:
    a la admin el freno se le aplica igual, porque en las rutas compartidas
    de soporte su rol abre los tickets de los demás. Aceptar los términos no
    pasa por acá sino por `get_current_user_to_accept_terms`: con el freno
    de la admin puesto, la admin no podía aceptar."""
    _require_two_factor(session)
    if session.user.role == UserRole.ADMIN:
        await _require_current_terms(session, service)
    return session.user


async def get_current_user_to_accept_terms(
    session: Annotated[AuthenticatedSession, Depends(get_current_session)],
) -> User:
    """Sólo para `POST /auth/terms/accept`: la sesión, con la verificación en
    dos pasos de la admin y sin el freno de los términos, para cualquier rol.

    Aceptar es la única salida del freno. Hasta el 2026-12-14 este endpoint
    usaba `get_current_user_allow_pending_terms`, que a la admin le aplica el
    freno igual (para que no atienda tickets ajenos sin aceptar): una admin
    con los términos pendientes recibía 403 al tocar «Acepto» y no podía
    salir del cartel. No se usa en ningún otro endpoint: no abre nada más
    que dejar constancia de la aceptación de quien está en la sesión."""
    _require_two_factor(session)
    return session.user


async def get_ws_ticket_session(
    session: Annotated[AuthenticatedSession, Depends(get_authenticated_session)],
    service: Annotated[IdentityService, Depends(get_identity_service)],
) -> AuthenticatedSession:
    """La sesión que pide un pase de WebSocket: los mismos frenos que
    `get_current_user`, menos el de sólo lectura de «Ver como». Pedir el pase
    es un POST, pero no cambia nada de la cuenta, y la admin que mira
    necesita el chat y los avisos de esa persona (que el socket sólo
    entrega)."""
    _require_two_factor(session)
    await _require_current_terms(session, service)
    return session


async def get_current_ws_session(
    websocket: WebSocket,
    service: Annotated[IdentityService, Depends(get_identity_service)],
    session: Annotated[AsyncSession, Depends(get_session)],
    ticket: Annotated[str | None, Query()] = None,
) -> AuthenticatedSession:
    """Resuelve la sesión autenticada en un handshake WebSocket, con su
    vencimiento (`token_expires_at`): el socket autoriza sólo al conectarse,
    así que cada ruta se corta sola al vencer (PRI-04, ver
    `app/core/ws_vigencia.py`).

    Un WebSocket del navegador no puede llevar headers, así que la sesión
    viaja en la dirección. Lo que viaja es un **pase de un solo uso**
    (`?ticket=`, `POST /auth/ws-ticket`) que vence en segundos (ADR-0035).
    Es lo único que abre un socket: el access token en `?token=` dejó de
    aceptarse (quedaba en historiales y registros).

    El handshake no pasa por CORS: si el navegador dice de dónde viene, tiene
    que ser un origen permitido.

    Cierra la sesión de DB explícitamente apenas termina de autenticar. Una
    dependencia `Depends(get_session)` en una ruta WebSocket queda "abierta"
    (según FastAPI) durante toda la conexión (acá, potencialmente horas —
    ver el loop de `notifications_stream`), no sólo el handshake. Sin este
    cierre temprano, la conexión de Neon quedaba reservada del pool sin
    usarse hasta que el WS se desconectaba; para entonces el pooler ya la
    había cortado por inactividad, y el cierre normal de la sesión intentaba
    hacer rollback sobre esa conexión muerta (`InterfaceError: cannot call
    Transaction.rollback(): the underlying connection is closed`, visto en
    Sentry). Cerrando acá mismo, la conexión vuelve al pool mientras todavía
    está viva, y el cierre que hace FastAPI al desconectarse el WS encuentra
    una sesión ya cerrada (no-op).
    """
    try:
        if not connection_origin_allowed(websocket) or ticket is None:
            raise WebSocketException(code=status.WS_1008_POLICY_VIOLATION)
        try:
            auth = await service.resolve_ws_ticket(ticket)
            terms_pending = await _terms_block(auth, service)
        except (InvalidTokenError, UserNotFoundError, InactiveUserError) as exc:
            raise WebSocketException(code=status.WS_1008_POLICY_VIOLATION) from exc
    finally:
        await session.close()
    # Mismos frenos que `get_current_user` (ADR-0023, ADR-0035).
    if auth.gate is not AdminGate.GRANTED or terms_pending:
        raise WebSocketException(code=status.WS_1008_POLICY_VIOLATION)
    return auth


async def get_current_user_ws(
    auth: Annotated[AuthenticatedSession, Depends(get_current_ws_session)],
) -> User:
    """Sólo el usuario de `get_current_ws_session`."""
    return auth.user


def per_account_quota_key(user: User, request: Request, account_key: str | None = None) -> str:
    """Clave de un límite "por cuenta" (p. ej. los límites cortos y los topes diarios de la IA).
    `account_key` es lo que identifica a la cuenta (default: el id del
    usuario; el asistente del comercio usa el id del comercio).

    Las cuentas invitadas de la beta son UNA por rol, compartida por todos
    los que entran con el PIN: por cuenta sola, entre todos agotaban el tope
    y la IA quedaba en 429 para todos (revisión 2026-10-21). Para ellas la
    clave es cuenta + IP real del cliente (`client_ip`, la de Cloudflare)."""
    key = account_key or str(user.id)
    if user.email in GUEST_ACCOUNT_EMAILS:
        return f"{key}:{network_key(client_ip(request))}"
    return key


def require_roles(
    *roles: UserRole, allow_pending_terms: bool = False
) -> Callable[[User], User]:
    """Factory de dependencia que exige que el usuario tenga uno de los roles dados.

    `allow_pending_terms=True` sólo para las excepciones al freno de los
    términos (ver `get_current_user_allow_pending_terms`)."""
    user_dependency = (
        get_current_user_allow_pending_terms if allow_pending_terms else get_current_user
    )

    async def _checker(
        current_user: Annotated[User, Depends(user_dependency)],
    ) -> User:
        if current_user.role not in roles:
            # PRODUCTION_HARDENING.md: se loguea el id (no el email, para no
            # dejar PII en logs) — alcanza para correlacionar abuso repetido
            # de una misma cuenta sin exponer datos personales.
            logger.warning(
                "403 permisos insuficientes: user_id=%s rol=%s roles_requeridos=%s",
                current_user.id,
                current_user.role.value,
                [r.value for r in roles],
            )
            raise HTTPException(
                status_code=status.HTTP_403_FORBIDDEN,
                detail="Permisos insuficientes",
            )
        return current_user

    return _checker


async def name_lock_reason(
    current_user: Annotated[User, Depends(get_current_user)],
    session: Annotated[AsyncSession, Depends(get_session)],
) -> str | None:
    """Por qué la persona no puede cambiar su nombre sola, o `None` si puede:
    `"verificada"` con el documento aprobado, `"pendiente"` mientras la admin
    lo revisa (si lo cambiara en ese rato, se aprobaría un nombre que nadie
    comparó con el documento). El import va adentro: `verification` ya
    depende de este módulo."""
    from app.modules.verification.domain.value_objects import ClaimStatus, ClaimType
    from app.modules.verification.infrastructure.repositories import (
        SqlAlchemyClaimRepository,
    )

    claim = await SqlAlchemyClaimRepository(session).get_for_user(
        current_user.id, ClaimType.DOCUMENTO_VERIFICADO
    )
    if claim is None:
        return None
    if claim.status in (ClaimStatus.VERIFICADA, ClaimStatus.PENDIENTE):
        return claim.status.value
    return None
