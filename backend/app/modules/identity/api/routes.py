"""Rutas HTTP del módulo de identidad (autenticación y perfil básico)."""

import logging
from typing import Annotated

from fastapi import APIRouter, Depends, HTTPException, Request, Response, status
from fastapi.responses import JSONResponse

from app.core.edge import client_ip
from app.core.origin import require_allowed_origin, require_app_request
from app.core import password_gate as gate_module
from app.core.password_gate import HashWork
from app.core.log_privacy import email_log_key
from app.core.rate_limit import RateLimiter, retry_after_headers
from app.core.security import WS_TICKET_TTL_SECONDS
from app.core.turnstile import require_turnstile
from app.modules.identity.api.dependencies import (
    get_current_session,
    get_current_user,
    get_current_user_allow_pending_terms,
    get_current_user_to_accept_terms,
    get_identity_service,
    get_identity_service_mailing_after_response,
    get_two_factor_service,
    get_ws_ticket_session,
    name_lock_reason,
    per_account_quota_key,
    two_factor_gate_error,
)
from app.modules.identity.api.schemas import (
    ForgotPasswordRequest,
    ForgotPasswordResponse,
    GoogleAuthRequest,
    GoogleRoleRequiredResponse,
    GuestAccessResponse,
    GuestLoginRequest,
    LoginRequest,
    MeResponse,
    RecoveryCodesResponse,
    RegisterRequest,
    ResendVerificationRequest,
    CorrectEmailRequest,
    CorrectEmailResponse,
    ResendMyVerificationResponse,
    ResendVerificationResponse,
    ResetPasswordRequest,
    SessionResponse,
    TwoFactorChallengeResponse,
    TwoFactorCodeRequest,
    TwoFactorConfirmResponse,
    TwoFactorSetupRequest,
    TwoFactorSetupResponse,
    TwoFactorStatusResponse,
    TwoFactorVerifyRequest,
    TwoFactorVerifyResponse,
    UpdateMeRequest,
    UserResponse,
    VerifyEmailRequest,
    WsTicketResponse,
)
from app.modules.identity.api.session_cookies import (
    REFRESH_COOKIE_NAME,
    clear_session_cookies,
    set_session_cookies,
)
from app.modules.identity.application.dtos import (
    AuthenticatedSession,
    GoogleLoginCommand,
    GoogleRoleRequired,
    LoginCommand,
    RegisterCommand,
    TokenPair,
)
from app.modules.identity.application.services import IdentityService
from app.modules.identity.application.two_factor import (
    TwoFactorChallengeIssued,
    TwoFactorService,
)
from app.modules.identity.domain.entities import User
from app.modules.identity.domain.exceptions import (
    BirthDateInvalidError,
    BirthDateRequiredError,
    EmailAlreadyConfirmedError,
    EmailAlreadyExistsError,
    EmailCorrectionLimitError,
    EmailCorrectionPasswordError,
    EmailUnchangedError,
    EmailVerificationTokenInvalidError,
    GoogleAuthNotConfiguredError,
    GoogleEmailNotVerifiedError,
    GoogleTokenInvalidError,
    GuestAccessDisabledError,
    InactiveUserError,
    InvalidCredentialsError,
    InvalidGuestPinError,
    InvalidTokenError,
    SessionsClosedError,
    PasswordResetTokenInvalidError,
    RefreshTokenRevokedError,
    TwoFactorChallengeInvalidError,
    TwoFactorCodeInvalidError,
    TwoFactorEnrollmentNotStartedError,
    TwoFactorNotAllowedError,
    TwoFactorNotConfiguredError,
    TwoFactorNotEnabledError,
    TwoFactorReauthRequiredError,
    TwoFactorTooManyAttemptsError,
    UnderageError,
    UserNotFoundError,
)
from app.modules.identity.domain.two_factor import AdminGate
from app.modules.identity.domain.value_objects import UserRole

router = APIRouter(prefix="/auth", tags=["identity"])
logger = logging.getLogger(__name__)

ServiceDep = Annotated[IdentityService, Depends(get_identity_service)]
MailLaterServiceDep = Annotated[
    IdentityService, Depends(get_identity_service_mailing_after_response)
]
TwoFactorDep = Annotated[TwoFactorService, Depends(get_two_factor_service)]

# Límite por IP para frenar fuerza bruta / abuso de alta de cuentas.
_login_rate_limit = RateLimiter(max_attempts=10, window_seconds=60, name="login")
# Además del límite por IP, uno por cuenta: rotando IPs se podía probar
# contraseñas sin límite contra un mismo email (revisión de seguridad
# 2026-10-20). Cuenta solo los intentos fallidos, y con el tope pasado no
# entra ni la contraseña correcta (revisión previa a la beta, 2026-12-16): ver
# `login`. Generoso para no trabar a quien se equivoca de verdad.
_login_per_email_rate_limit = RateLimiter(
    max_attempts=20, window_seconds=900, name="login_per_email"
)
def _require_hash_room(kind: HashWork):
    """Va PRIMERA entre las dependencias del alta y del ingreso: si el tope
    de hashes no tiene lugar (ADR-0040), el 503 sale antes de contar el
    intento en el límite por IP y antes de gastar la comprobación de
    Turnstile. Quien reintenta como le pide `Retry-After` no termina en un
    429 ni en «no pudimos comprobar que no seas un robot»."""

    def dependency() -> None:
        gate_module.password_gate.ensure_room(kind)

    return dependency


# 30 altas cada 10 minutos por red (antes 5 por minuto): desde un mismo wifi
# (un local que anota a su equipo, una charla) la sexta persona del minuto
# esperaba casi un minuto. Los robots los frena Turnstile, y la CPU, el tope
# de hashes (ADR-0040); este límite queda para el abuso sostenido.
VERIFIED_NAME_LOCKED_DETAIL = (
    "Tu identidad ya está verificada con este nombre. "
    "Si necesitás corregirlo, escribinos desde Ayuda."
)

NAME_UNDER_REVIEW_DETAIL = (
    "Estamos revisando tu identidad con este nombre. "
    "Vas a poder cambiarlo cuando termine la revisión."
)

_register_rate_limit = RateLimiter(
    max_attempts=30, window_seconds=600, name="register"
)
# Mismo criterio que login/register: frena abuso (spam de emails) por IP.
# El rate-limit "de negocio" (no reenviar si ya hay un token vigente hace
# <5 min) vive en `IdentityService.request_password_reset`.
_forgot_password_rate_limit = RateLimiter(
    max_attempts=5, window_seconds=60, name="forgot_password"
)
# Pedidos con token del mail: por red, con el límite amplio de un hogar o una
# oficina detrás de la misma IP.
_verify_email_rate_limit = RateLimiter(
    max_attempts=20, window_seconds=600, name="verify_email"
)
_reset_password_rate_limit = RateLimiter(
    max_attempts=10, window_seconds=600, name="reset_password"
)
# 100 pedidos cada 10 minutos por red (antes 10 por minuto). Un alta con
# Google son dos pedidos (el primero pregunta el rol), así que desde un mismo
# wifi entraban 5 cuentas nuevas por minuto y la sexta veía «Demasiados
# intentos»: lo que ya se había corregido en el alta con mail. Es el mismo
# total que antes, sin el corte por minuto. Acá no hay contraseña que
# calcular, y la firma del token se comprueba en este servidor con las claves
# públicas de Google, que quedan guardadas: la ráfaga no sale a la red.
_google_auth_rate_limit = RateLimiter(
    max_attempts=100, window_seconds=600, name="google_auth"
)
# Acceso de invitado por PIN: límite por IP para frenar la fuerza bruta del PIN.
_guest_rate_limit = RateLimiter(max_attempts=10, window_seconds=60, name="guest")
# PRODUCTION_HARDENING.md: antes sin límite — a diferencia de login/register,
# un refresh token robado se podía usar para renovar sin ningún throttle.
_refresh_rate_limit = RateLimiter(max_attempts=20, window_seconds=60, name="refresh")
# Mismo criterio que _forgot_password_rate_limit: frena spam de emails por
# IP; el rate-limit "de negocio" vive en `IdentityService.resend_verification_email`.
_resend_verification_rate_limit = RateLimiter(
    max_attempts=5, window_seconds=60, name="resend_verification"
)
# Corregir la dirección antes de confirmarla (auditoría antes de la beta, X1).
# Pide la contraseña: con una sesión robada no se la prueba sin fin. Por
# cuenta, no por IP.
_email_correction_attempts = RateLimiter(
    max_attempts=10, window_seconds=3_600, name="email_correction_attempts"
)
# Tres correcciones por cuenta por día: cada una manda un mail, y nadie
# escribe mal su dirección cuatro veces. El tope firme es el de enlaces del
# día, que vive en la base (`IdentityService.correct_unconfirmed_email`).
_email_correction_per_day = RateLimiter(
    max_attempts=3,
    window_seconds=86_400,
    name="email_correction_per_day",
    exceeded_message="Hoy ya corregiste tu dirección tres veces. Probá de nuevo mañana.",
)
# Verificación en dos pasos (ADR-0023): el paso del código del login, igual
# que el login por IP. Además del tope por desafío y por cuenta, que viven en
# la base (`TwoFactorService.verify_challenge`) y no dependen de la IP.
_two_factor_verify_rate_limit = RateLimiter(
    max_attempts=10, window_seconds=60, name="two_factor_verify"
)
# Alta, cambio de celular y códigos nuevos (sesión admin ya abierta).
# Códigos errados por CUENTA al cambiar de celular, confirmar o regenerar los
# códigos de recuperación: el límite por IP de abajo se saltea rotando la
# dirección, y con un token robado alcanzaba para probar códigos de 6 dígitos
# (revisión previa a la beta, 2026-12-16). Mismo tope que el paso del ingreso.
_two_factor_manage_per_account = RateLimiter(
    max_attempts=10, window_seconds=900, name="2fa_manage_per_account"
)


def _two_factor_code_guard(user_id) -> str:
    """Frena antes de mirar el código si la cuenta ya erró demasiados.
    Devuelve la clave para anotar un fallo (`_two_factor_code_failed`)."""
    key = str(user_id)
    if _two_factor_manage_per_account.is_exceeded(key):
        _two_factor_manage_per_account.reject(key)
    return key


_two_factor_manage_rate_limit = RateLimiter(
    max_attempts=10, window_seconds=60, name="two_factor_manage"
)


# Un pase por cada (re)conexión de un socket. Por cuenta, no por IP: holgado
# para varias pestañas reconectando a la vez, y frena a quien los pida en
# cadena. Las invitadas son una cuenta para todos: ahí va cuenta + IP
# (`per_account_quota_key`).
_ws_ticket_rate_limit = RateLimiter(max_attempts=120, window_seconds=60, name="ws_ticket")


def _client_ip(request: Request) -> str:
    return client_ip(request)


def _set_session_cookies(response: Response, tokens: TokenPair) -> None:
    """Toda respuesta que abre o renueva una sesión deja sus dos cookies
    (`session_cookies.py`). Los tokens viajan sólo ahí: el cuerpo
    (`SessionResponse`) no los lleva (ADR-0035)."""
    set_session_cookies(
        response, access_token=tokens.access_token, refresh_token=tokens.refresh_token
    )


async def _note_sign_in(
    service: IdentityService, request: Request, tokens: TokenPair, *, admin_login: bool = False
) -> None:
    """Todo ingreso anota desde qué navegador se abrió la sesión, para
    «Sesiones abiertas» (`IdentityService.note_sign_in`; nunca lanza)."""
    await service.note_sign_in(
        tokens, request.headers.get("user-agent"), admin_login=admin_login
    )


def _terms_not_accepted() -> HTTPException:
    return HTTPException(
        status_code=status.HTTP_422_UNPROCESSABLE_CONTENT,
        detail="Para crear la cuenta tenés que aceptar los términos y la política de privacidad",
    )


_BIRTH_DATE_MESSAGES: dict[type[Exception], str] = {
    BirthDateRequiredError: "Para crear la cuenta necesitamos tu fecha de nacimiento",
    BirthDateInvalidError: "Revisá tu fecha de nacimiento",
    UnderageError: "Oído es sólo para mayores de 18 años",
}


def _birth_date_rejected(exc: Exception) -> HTTPException:
    """U101: el alta sin fecha, con una fecha imposible o de un menor."""
    return HTTPException(
        status_code=status.HTTP_422_UNPROCESSABLE_CONTENT,
        detail=_BIRTH_DATE_MESSAGES[type(exc)],
    )


@router.post(
    "/register",
    response_model=SessionResponse,
    status_code=status.HTTP_201_CREATED,
    summary="Registrar un nuevo usuario y abrir su sesión",
    dependencies=[
        Depends(_require_hash_room(HashWork.SIGNUP)),
        Depends(_register_rate_limit),
        Depends(require_turnstile),
    ],
)
async def register(
    payload: RegisterRequest, service: ServiceDep, request: Request, response: Response
) -> SessionResponse:
    """Crea la cuenta y abre su sesión: deja las mismas cookies y contesta el
    mismo cuerpo que `POST /auth/login` (ADR-0040). Hasta el 2026-12-16
    devolvía sólo el usuario y la app llamaba enseguida al ingreso, que volvía
    a pasar la contraseña por bcrypt. Una app anterior que todavía haga ese
    ingreso sigue funcionando: ignora este cuerpo y el ingreso reemplaza las
    cookies."""
    if not payload.accepted_terms:
        raise _terms_not_accepted()
    try:
        tokens = await service.register_and_sign_in(
            RegisterCommand(
                email=payload.email,
                password=payload.password,
                full_name=payload.full_name,
                role=UserRole(payload.role.value),
                accepted_terms=True,
                birth_date=payload.birth_date,
                origen=payload.origen.to_domain() if payload.origen else None,
            )
        )
    except (BirthDateRequiredError, BirthDateInvalidError, UnderageError) as exc:
        raise _birth_date_rejected(exc) from exc
    except EmailAlreadyExistsError as exc:
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail="El email ya está registrado",
        ) from exc
    await _note_sign_in(service, request, tokens)
    _set_session_cookies(response, tokens)
    return SessionResponse(**tokens.__dict__)


ACCOUNT_SUSPENDED_CODE = "account_suspended"
ACCOUNT_SUSPENDED_MESSAGE = (
    "Tu cuenta está suspendida. Si creés que es un error, escribinos a hola@oido.com.ar"
)


def _sessions_closed() -> HTTPException:
    """401 de un ingreso ya validado cuya sesión no se pudo abrir porque las
    sesiones de la cuenta se cerraron justo en ese momento, más de una vez
    (ADR-0041). No quedó ninguna sesión: alcanza con reintentar."""
    return HTTPException(
        status_code=status.HTTP_401_UNAUTHORIZED,
        detail="No pudimos abrir tu sesión. Probá de nuevo.",
    )


def _account_suspended() -> HTTPException:
    """403 de una cuenta que no está activa (ADR-0024, punto 8), con el
    código que espera el frontend (`lib/api.ts`, `ACCOUNT_SUSPENDED_CODE`).
    Sólo sale con la contraseña (o la sesión, o Google) correcta: a quien no
    la sabe se le contesta lo de siempre. Nunca lleva el motivo de la admin."""
    return HTTPException(
        status_code=status.HTTP_403_FORBIDDEN,
        detail={"code": ACCOUNT_SUSPENDED_CODE, "message": ACCOUNT_SUSPENDED_MESSAGE},
    )


@router.post(
    "/login",
    summary="Iniciar sesión",
    dependencies=[
        Depends(_require_hash_room(HashWork.LOGIN)),
        Depends(_login_rate_limit),
        Depends(require_turnstile),
    ],
)
async def login(
    payload: LoginRequest, service: ServiceDep, request: Request, response: Response
) -> SessionResponse | TwoFactorChallengeResponse:
    """`SessionResponse` con la sesión, o `TwoFactorChallengeResponse` si la
    cuenta es admin con la verificación en dos pasos activa: la sesión sale
    de `POST /auth/2fa/verify` con el código (ADR-0023)."""
    # Límite por email: cuenta solo los intentos FALLIDOS, y con el tope
    # pasado se rechaza ANTES de mirar la contraseña. Antes se miraba primero
    # y la correcta entraba igual, para que un tercero no pudiera trabarle el
    # ingreso al dueño; pero así el tope no frenaba a quien adivina: mal daba
    # 429 y bien daba 200 (revisión previa a la beta, 2026-12-16). El dueño
    # trabado sale con «Olvidé mi contraseña», que limpia la cuenta
    # (`reset_password`), o esperando la ventana. Clave hasheada: el limitador
    # loguea la clave en cada 429.
    email_key = email_log_key(payload.email)
    if _login_per_email_rate_limit.is_exceeded(email_key):
        _login_per_email_rate_limit.reject(
            email_key, hint="O usá «Olvidé mi contraseña»."
        )
    try:
        tokens = await service.authenticate(
            LoginCommand(email=payload.email, password=payload.password)
        )
    except InvalidCredentialsError as exc:
        logger.warning("login fallido (credenciales inválidas) ip=%s", _client_ip(request))
        _login_per_email_rate_limit.record(email_key)
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Credenciales inválidas",
        ) from exc
    except InactiveUserError as exc:
        logger.warning("login rechazado (cuenta inactiva) ip=%s", _client_ip(request))
        raise _account_suspended() from exc
    if isinstance(tokens, TwoFactorChallengeIssued):
        return _challenge_response(tokens)
    # La sesión nueva reemplaza a la que traía el navegador, si era de la
    # misma cuenta: su cookie se pisa acá abajo y ya no sirve a nadie.
    await service.close_replaced_session(request.cookies.get(REFRESH_COOKIE_NAME), tokens)
    await _note_sign_in(service, request, tokens)
    _set_session_cookies(response, tokens)
    return SessionResponse(**tokens.__dict__)


def _challenge_response(issued: TwoFactorChallengeIssued) -> TwoFactorChallengeResponse:
    return TwoFactorChallengeResponse(
        challenge_token=issued.challenge_token, expires_in=issued.expires_in
    )


@router.get(
    "/guest",
    response_model=GuestAccessResponse,
    summary="Si el acceso de invitado (beta) está prendido",
)
async def guest_access() -> GuestAccessResponse:
    """Para que el ingreso muestre «Explorar sin cuenta» sólo cuando sirve:
    sin `GUEST_ACCESS_PIN` (la beta abierta, decisión 5) el recuadro no
    aparece, en vez de pedir un PIN que nadie tiene."""
    return GuestAccessResponse(enabled=IdentityService.guest_access_enabled())


@router.post(
    "/guest",
    response_model=SessionResponse,
    summary="Entrar como invitado (beta) con un PIN, sin registrarse",
    dependencies=[Depends(_guest_rate_limit)],
)
async def guest_login(
    payload: GuestLoginRequest, service: ServiceDep, request: Request, response: Response
) -> SessionResponse:
    """Acceso para testers de la beta: con el PIN correcto entra en una cuenta
    invitada compartida del rol elegido (trabajador o comercio), sin registro.
    El PIN se configura con la env var `GUEST_ACCESS_PIN`; sin ella, 404."""
    try:
        tokens = await service.guest_login(
            payload.pin, UserRole(payload.role.value)
        )
    except GuestAccessDisabledError as exc:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="El acceso de invitado no está disponible",
        ) from exc
    except InvalidGuestPinError as exc:
        logger.warning("guest login: PIN inválido ip=%s", _client_ip(request))
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED, detail="PIN incorrecto"
        ) from exc
    except InactiveUserError as exc:
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="La cuenta de invitado no está activa",
        ) from exc
    except SessionsClosedError as exc:
        raise _sessions_closed() from exc
    await _note_sign_in(service, request, tokens)
    _set_session_cookies(response, tokens)
    return SessionResponse(**tokens.__dict__)


@router.post(
    "/google",
    summary="Ingresar o registrarse con Google",
    dependencies=[Depends(_google_auth_rate_limit)],
)
async def google_auth(
    payload: GoogleAuthRequest, service: ServiceDep, request: Request, response: Response
) -> SessionResponse | GoogleRoleRequiredResponse | TwoFactorChallengeResponse:
    """Ver docs/reference/ACCESO_MODERNO.md. Devuelve `SessionResponse` (mismo contrato
    que `/auth/login`) si el email ya tiene cuenta o si se indicó `role` para
    crear una; devuelve `GoogleRoleRequiredResponse` si el email es nuevo y
    todavía no se eligió rol — el frontend debe preguntar y reintentar."""
    # `role` sólo viaja cuando se crea la cuenta, y crearla pide lo mismo que
    # el registro con email. Si la cuenta ya existe no se mira.
    if payload.role is not None and not payload.accepted_terms:
        raise _terms_not_accepted()
    try:
        result = await service.authenticate_google(
            GoogleLoginCommand(
                id_token=payload.id_token,
                role=UserRole(payload.role.value) if payload.role else None,
                accepted_terms=payload.accepted_terms,
                birth_date=payload.birth_date,
                origen=payload.origen.to_domain() if payload.origen else None,
            )
        )
    except (BirthDateRequiredError, BirthDateInvalidError, UnderageError) as exc:
        raise _birth_date_rejected(exc) from exc
    except GoogleAuthNotConfiguredError as exc:
        raise HTTPException(
            status_code=status.HTTP_503_SERVICE_UNAVAILABLE,
            detail="Google OAuth no está configurado en este servidor",
        ) from exc
    except GoogleTokenInvalidError as exc:
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Token de Google inválido o expirado",
        ) from exc
    except GoogleEmailNotVerifiedError as exc:
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Google no verificó este email",
        ) from exc
    except InactiveUserError as exc:
        raise _account_suspended() from exc
    except SessionsClosedError as exc:
        raise _sessions_closed() from exc

    if isinstance(result, GoogleRoleRequired):
        return GoogleRoleRequiredResponse(email=result.email, full_name=result.full_name)
    if isinstance(result, TwoFactorChallengeIssued):
        return _challenge_response(result)
    await _note_sign_in(service, request, result)
    _set_session_cookies(response, result)
    return SessionResponse(**result.__dict__)


@router.post(
    "/refresh",
    response_model=SessionResponse,
    summary="Renovar tokens",
    dependencies=[Depends(require_app_request), Depends(_refresh_rate_limit)],
)
async def refresh(service: ServiceDep, request: Request, response: Response) -> SessionResponse:
    refresh_token = request.cookies.get(REFRESH_COOKIE_NAME)
    if refresh_token is None:
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Refresh token inválido",
        )
    try:
        tokens = await service.refresh(refresh_token, request.headers.get("user-agent"))
    except RefreshTokenRevokedError as exc:
        # jti reusado tras revocación = señal de robo (ver IdentityService.refresh,
        # que ya revoca todas las sesiones del usuario). Vale la pena distinguirlo
        # en el log de los simples "vencido"/"formato inválido" de abajo.
        logger.warning("refresh con jti revocado/reusado (posible robo) ip=%s", _client_ip(request))
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Refresh token inválido",
        ) from exc
    except (InvalidTokenError, UserNotFoundError) as exc:
        # No-disclosure: misma respuesta que el caso de arriba.
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Refresh token inválido",
        ) from exc
    except InactiveUserError as exc:
        raise _account_suspended() from exc
    _set_session_cookies(response, tokens)
    return SessionResponse(**tokens.__dict__)


@router.post(
    "/logout",
    status_code=status.HTTP_204_NO_CONTENT,
    # El 401 de una cookie que no vale se arma a mano (ver abajo).
    response_model=None,
    summary="Cerrar sesión (revoca el refresh token)",
    dependencies=[Depends(require_allowed_origin)],
)
async def logout(service: ServiceDep, request: Request, response: Response) -> Response | None:
    refresh_token = request.cookies.get(REFRESH_COOKIE_NAME)
    clear_session_cookies(response)
    # Sin cookie no hay nada que revocar: logout no-op, no un error (a
    # diferencia de una cookie presente pero inválida, que sí es 401 abajo).
    if refresh_token is None:
        return
    try:
        await service.logout(refresh_token)
    except InvalidTokenError:
        # Las cookies se borran igual: la página no puede borrarlas (son
        # `HttpOnly`), y la de acceso seguiría sirviendo hasta vencer. Una
        # `HTTPException` descartaría los `Set-Cookie` de `response`.
        rejected = JSONResponse(
            status_code=status.HTTP_401_UNAUTHORIZED,
            content={"detail": "Refresh token inválido"},
        )
        clear_session_cookies(rejected)
        return rejected


@router.get(
    "/me",
    response_model=MeResponse,
    summary="Datos del usuario autenticado",
)
async def me(
    session: Annotated[AuthenticatedSession, Depends(get_current_session)],
    service: ServiceDep,
) -> MeResponse:
    # También para un admin sin la verificación en dos pasos: el frontend
    # necesita saber quién es para llevarlo a activarla (ADR-0023), y si le
    # falta activarla, para no pedirle nada más que el alta.
    return MeResponse.model_validate(
        {
            **UserResponse.model_validate(session.user).model_dump(),
            "two_factor_setup_required": session.gate is AdminGate.SETUP_REQUIRED,
            "terms_acceptance_required": await service.terms_acceptance_required(
                session.user
            ),
        }
    )


@router.post(
    "/terms/accept",
    status_code=status.HTTP_204_NO_CONTENT,
    summary="Aceptar la versión vigente de los términos y la política de privacidad",
)
async def accept_terms(
    current_user: Annotated[User, Depends(get_current_user_to_accept_terms)],
    service: ServiceDep,
) -> None:
    await service.accept_current_terms(current_user)


@router.post(
    "/ws-ticket",
    response_model=WsTicketResponse,
    summary="Pase de un solo uso para abrir un WebSocket (avisos, chat)",
)
async def ws_ticket(
    session: Annotated[AuthenticatedSession, Depends(get_ws_ticket_session)],
    service: ServiceDep,
    request: Request,
    response: Response,
) -> WsTicketResponse:
    """Un WebSocket del navegador no puede llevar headers ni conviene que
    lleve la sesión en su dirección (queda en historiales y registros). La
    app pide este pase justo antes de conectarse y lo manda en `?ticket=`:
    vale una sola vez y vence en segundos (ADR-0035)."""
    _ws_ticket_rate_limit.check(per_account_quota_key(session.user, request))
    response.headers["Cache-Control"] = "no-store"
    return WsTicketResponse(
        ticket=service.issue_ws_ticket(session), expires_in=WS_TICKET_TTL_SECONDS
    )


@router.patch(
    "/me",
    response_model=UserResponse,
    summary="Editar el nombre del usuario autenticado",
)
async def update_me(
    payload: UpdateMeRequest,
    current_user: Annotated[User, Depends(get_current_user)],
    service: ServiceDep,
    name_lock: Annotated[str | None, Depends(name_lock_reason)],
) -> User:
    # Con la identidad verificada el nombre queda fijo: el sello dice «esta
    # persona es quien dice ser» y el DNI con el que se comparó ya se borró
    # (ADR-0021). Si pudiera cambiarlo, el sello pasaría a otro nombre
    # (revisión previa a la beta, 2026-12-16). Lo corrige la admin, con motivo.
    # Mientras la admin revisa el documento tampoco: aprobaría un nombre
    # distinto del que vio.
    if name_lock and payload.full_name.strip() != current_user.full_name:
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail=(
                VERIFIED_NAME_LOCKED_DETAIL
                if name_lock == "verificada"
                else NAME_UNDER_REVIEW_DETAIL
            ),
        )
    return await service.update_full_name(current_user.id, payload.full_name)


@router.post(
    "/forgot-password",
    response_model=ForgotPasswordResponse,
    status_code=status.HTTP_202_ACCEPTED,
    summary="Pedir recuperación de contraseña",
    # El control de robot va como en ingreso y registro: este pedido manda un
    # mail urgente y el cupo diario es de todos.
    dependencies=[Depends(_forgot_password_rate_limit), Depends(require_turnstile)],
)
async def forgot_password(
    payload: ForgotPasswordRequest, service: MailLaterServiceDep
) -> ForgotPasswordResponse:
    """Siempre responde 202 con el mismo body, exista o no el usuario
    (anti-enumeración): el caso de uso decide en silencio si corresponde
    generar y mandar un token nuevo. El mail sale después de responder, para
    que la demora del envío (segundos) no delate que la cuenta existe; queda
    la diferencia chica de guardar el token."""
    await service.request_password_reset(payload.email)
    return ForgotPasswordResponse()


@router.post(
    "/reset-password",
    status_code=status.HTTP_204_NO_CONTENT,
    summary="Restablecer contraseña con el token del email",
    dependencies=[Depends(_reset_password_rate_limit)],
)
async def reset_password(payload: ResetPasswordRequest, service: ServiceDep) -> None:
    try:
        email = await service.reset_password(payload.token, payload.new_password)
    except PasswordResetTokenInvalidError as exc:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Enlace inválido o vencido",
        ) from exc
    # Quien probó contraseñas contra esta cuenta no la deja trabada: el dueño
    # acaba de demostrar que tiene el mail y puede entrar ya con la nueva.
    _login_per_email_rate_limit.forget(email_log_key(email))


@router.post(
    "/verify-email",
    status_code=status.HTTP_204_NO_CONTENT,
    summary="Confirmar el email con el token enviado por correo",
    dependencies=[Depends(_verify_email_rate_limit)],
)
async def verify_email(payload: VerifyEmailRequest, service: ServiceDep) -> None:
    try:
        await service.verify_email(payload.token)
    except EmailVerificationTokenInvalidError as exc:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Enlace inválido o vencido",
        ) from exc


@router.post(
    "/resend-verification",
    response_model=ResendVerificationResponse,
    status_code=status.HTTP_202_ACCEPTED,
    summary="Reenviar el email de verificación",
    dependencies=[Depends(_resend_verification_rate_limit), Depends(require_turnstile)],
)
async def resend_verification(
    payload: ResendVerificationRequest, service: MailLaterServiceDep
) -> ResendVerificationResponse:
    """Siempre responde 202 con el mismo body, exista o no el usuario y esté
    o no ya verificado (anti-enumeración, mismo criterio que
    `forgot_password`). No pide sesión (lo usa el formulario de
    `/verificar-email`), así que pide el control de robot, como
    `forgot_password`: sin él, un programa le hacía mandar mails a cualquier
    dirección con una cuenta sin confirmar."""
    await service.resend_verification_email(payload.email)
    return ResendVerificationResponse()


@router.post(
    "/me/resend-verification",
    response_model=ResendMyVerificationResponse,
    status_code=status.HTTP_202_ACCEPTED,
    summary="Reenviar el email de verificación de la cuenta que entró",
    dependencies=[Depends(_resend_verification_rate_limit)],
)
async def resend_my_verification(
    current_user: Annotated[User, Depends(get_current_user_allow_pending_terms)],
    service: MailLaterServiceDep,
) -> ResendMyVerificationResponse:
    """El mismo reenvío para quien ya entró (la banda de adentro de la app y
    la bienvenida): va a la dirección de la sesión y a ninguna otra, así que
    no pide el control de robot. Mismos frenos por cuenta que
    `resend_verification`, pero acá se contesta qué pasó: es la cuenta
    propia, y decir «lo pedimos» cuando un freno no dejó salir nada dejaba a
    la persona esperando un mail que no iba a llegar. Anda con los términos
    pendientes: la banda se ve también en las pantallas que el freno deja
    abiertas, y confirmar el mail es poner la cuenta en regla, no usar el
    servicio."""
    result = await service.resend_verification_email(current_user.email)
    return ResendMyVerificationResponse(
        outcome=result.outcome.value, retry_at=result.retry_at
    )


EMAIL_CORRECTION_NOT_ALLOWED_DETAIL = (
    "Tu email ya está confirmado. Si necesitás cambiarlo, escribinos a hola@oido.com.ar"
)
EMAIL_CORRECTION_WRONG_PASSWORD_DETAIL = "La contraseña no es correcta."
EMAIL_CORRECTION_SAME_DETAIL = "Esa es la dirección que ya tenías."
EMAIL_CORRECTION_TAKEN_DETAIL = "Esa dirección ya tiene una cuenta."
EMAIL_CORRECTION_DAILY_CAP_CODE = "email_correction_daily_cap"
EMAIL_CORRECTION_DAILY_CAP_MESSAGE = (
    "Hoy ya te mandamos varios mails de confirmación. Probá de nuevo más tarde."
)


@router.post(
    "/me/email",
    response_model=CorrectEmailResponse,
    summary="Corregir la dirección de una cuenta que todavía no la confirmó",
    dependencies=[Depends(_require_hash_room(HashWork.LOGIN))],
)
async def correct_my_email(
    payload: CorrectEmailRequest,
    current_user: Annotated[User, Depends(get_current_user_allow_pending_terms)],
    service: ServiceDep,
) -> CorrectEmailResponse:
    """Quien escribió mal su dirección al registrarse la corrige acá, con su
    contraseña, y el mail de confirmación sale a la nueva. Sólo mientras la
    cuenta está sin confirmar. El enlace que salió a la dirección anterior
    deja de servir. Anda con los términos pendientes, igual que el reenvío:
    es poner la cuenta en regla."""
    key = str(current_user.id)
    if _email_correction_per_day.is_exceeded(key):
        _email_correction_per_day.reject(key)
    _email_correction_attempts.check(key)
    try:
        result = await service.correct_unconfirmed_email(
            current_user.id, new_email=payload.email, password=payload.password
        )
    except EmailCorrectionPasswordError as exc:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail=EMAIL_CORRECTION_WRONG_PASSWORD_DETAIL,
        ) from exc
    except EmailUnchangedError as exc:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST, detail=EMAIL_CORRECTION_SAME_DETAIL
        ) from exc
    except EmailAlreadyExistsError as exc:
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT, detail=EMAIL_CORRECTION_TAKEN_DETAIL
        ) from exc
    except (EmailAlreadyConfirmedError, UserNotFoundError) as exc:
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT, detail=EMAIL_CORRECTION_NOT_ALLOWED_DETAIL
        ) from exc
    except EmailCorrectionLimitError as exc:
        raise HTTPException(
            status_code=status.HTTP_429_TOO_MANY_REQUESTS,
            detail={
                "code": EMAIL_CORRECTION_DAILY_CAP_CODE,
                "message": EMAIL_CORRECTION_DAILY_CAP_MESSAGE,
                "retry_at": exc.retry_at.isoformat() if exc.retry_at else None,
            },
        ) from exc
    _email_correction_per_day.record(key)
    return CorrectEmailResponse(email=result.user.email, mail_sent=result.mail_sent)


# --- Verificación en dos pasos de las cuentas admin (ADR-0023) ---------------


def _two_factor_http_error(exc: Exception) -> HTTPException:
    """Traduce las excepciones de la verificación a HTTP. Las que el
    frontend tiene que distinguir llevan `code`."""
    if isinstance(exc, TwoFactorNotConfiguredError):
        logger.error("2FA sin TWO_FACTOR_ENCRYPTION_KEY válida: no se puede activar ni verificar")
        return HTTPException(
            status_code=status.HTTP_503_SERVICE_UNAVAILABLE,
            detail={
                "code": "two_factor_not_configured",
                "message": "La verificación en dos pasos no está configurada en el servidor.",
            },
        )
    if isinstance(exc, TwoFactorNotAllowedError):
        return HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail="Permisos insuficientes")
    if isinstance(exc, TwoFactorReauthRequiredError):
        return two_factor_gate_error(AdminGate.VERIFICATION_REQUIRED)
    if isinstance(exc, TwoFactorEnrollmentNotStartedError):
        return HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail="La activación se reinició. Escaneá el código QR nuevo.",
        )
    if isinstance(exc, TwoFactorNotEnabledError):
        return HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail="La verificación en dos pasos no está activa.",
        )
    if isinstance(exc, TwoFactorCodeInvalidError):
        return HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST, detail="El código no es válido."
        )
    raise exc


async def _admin_allow_pending_2fa(
    session: Annotated[AuthenticatedSession, Depends(get_current_session)],
) -> AuthenticatedSession:
    """Admin, con o sin la verificación: lo que puede usar mientras la
    activa. Otro rol, 403 como el resto de lo de admin."""
    if session.user.role != UserRole.ADMIN:
        raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail="Permisos insuficientes")
    return session


AdminPendingDep = Annotated[AuthenticatedSession, Depends(_admin_allow_pending_2fa)]


@router.get(
    "/2fa",
    response_model=TwoFactorStatusResponse,
    summary="Estado de la verificación en dos pasos (admin)",
)
async def two_factor_status(
    session: AdminPendingDep, two_factor: TwoFactorDep
) -> TwoFactorStatusResponse:
    status_ = await two_factor.status(session.user)
    return TwoFactorStatusResponse(**status_.__dict__)


@router.post(
    "/2fa/setup",
    response_model=TwoFactorSetupResponse,
    summary="Empezar la activación (o el cambio de celular) de la verificación en dos pasos",
    dependencies=[Depends(_two_factor_manage_rate_limit)],
)
async def two_factor_setup(
    payload: TwoFactorSetupRequest, session: AdminPendingDep, two_factor: TwoFactorDep
) -> TwoFactorSetupResponse:
    """Devuelve el secreto y el `otpauth://` del QR. Queda pendiente hasta
    `POST /auth/2fa/confirm`. Si ya está activa, pide una sesión verificada
    y un código actual (`code`)."""
    code_key = _two_factor_code_guard(session.user.id)
    try:
        enrollment = await two_factor.start_enrollment(
            session.user,
            session_verified=session.two_factor_verified,
            current_code=payload.code,
        )
    except TwoFactorCodeInvalidError as exc:
        _two_factor_manage_per_account.record(code_key)
        raise _two_factor_http_error(exc) from exc
    except (
        TwoFactorNotConfiguredError,
        TwoFactorNotAllowedError,
        TwoFactorReauthRequiredError,
        TwoFactorCodeInvalidError,
    ) as exc:
        raise _two_factor_http_error(exc) from exc
    return TwoFactorSetupResponse(**enrollment.__dict__)


@router.post(
    "/2fa/confirm",
    response_model=TwoFactorConfirmResponse,
    summary="Confirmar la activación con un código de la app",
    dependencies=[Depends(_two_factor_manage_rate_limit)],
)
async def two_factor_confirm(
    payload: TwoFactorCodeRequest,
    session: AdminPendingDep,
    service: ServiceDep,
    request: Request,
    response: Response,
) -> TwoFactorConfirmResponse:
    """Activa la verificación, cierra las demás sesiones de la cuenta y
    devuelve una sesión verificada con los códigos de recuperación (se
    muestran esta única vez)."""
    code_key = _two_factor_code_guard(session.user.id)
    try:
        tokens, codes = await service.confirm_two_factor_enrollment(session, payload.code)
    except TwoFactorCodeInvalidError as exc:
        _two_factor_manage_per_account.record(code_key)
        raise _two_factor_http_error(exc) from exc
    except (
        TwoFactorNotConfiguredError,
        TwoFactorNotAllowedError,
        TwoFactorReauthRequiredError,
        TwoFactorEnrollmentNotStartedError,
        TwoFactorNotEnabledError,
        TwoFactorCodeInvalidError,
    ) as exc:
        raise _two_factor_http_error(exc) from exc
    except (InvalidTokenError, InactiveUserError) as exc:
        # Las sesiones de la cuenta se cerraron mientras llegaba este pedido:
        # la sesión que lo trajo ya no vale. Lo mismo que contesta
        # `get_current_session` a una sesión que no vale.
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="No autorizado",
            headers={"WWW-Authenticate": "Bearer"},
        ) from exc
    # Es el mismo navegador que ya tenía la sesión: se anota, sin aviso.
    await _note_sign_in(service, request, tokens)
    _set_session_cookies(response, tokens)
    return TwoFactorConfirmResponse(**tokens.__dict__, recovery_codes=codes)


@router.post(
    "/2fa/verify",
    response_model=TwoFactorVerifyResponse,
    summary="Segundo paso del login: el código de la app o uno de recuperación",
    dependencies=[Depends(_two_factor_verify_rate_limit)],
)
async def two_factor_verify(
    payload: TwoFactorVerifyRequest,
    service: MailLaterServiceDep,
    request: Request,
    response: Response,
) -> TwoFactorVerifyResponse:
    try:
        tokens, verified = await service.complete_two_factor_login(
            payload.challenge_token, payload.code
        )
    except TwoFactorCodeInvalidError as exc:
        logger.warning("2fa: código inválido ip=%s", _client_ip(request))
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED, detail="El código no es válido."
        ) from exc
    except (
        TwoFactorChallengeInvalidError,
        TwoFactorNotEnabledError,
        UserNotFoundError,
    ) as exc:
        # No-disclosure: vencido, usado, quemado o inexistente, todo igual.
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail={
                "code": "two_factor_challenge_invalid",
                "message": "El ingreso venció. Volvé a poner tu contraseña.",
            },
        ) from exc
    except TwoFactorTooManyAttemptsError as exc:
        raise HTTPException(
            status_code=status.HTTP_429_TOO_MANY_REQUESTS,
            detail="Demasiados códigos incorrectos. Esperá 15 minutos y volvé a probar.",
            headers=retry_after_headers(15 * 60),
        ) from exc
    except TwoFactorNotConfiguredError as exc:
        raise _two_factor_http_error(exc) from exc
    except InactiveUserError as exc:
        raise _account_suspended() from exc
    # El ingreso de admin ya pasó los dos pasos: si el dispositivo es nuevo
    # para la cuenta, se le avisa por mail, después de responder.
    await _note_sign_in(service, request, tokens, admin_login=True)
    _set_session_cookies(response, tokens)
    return TwoFactorVerifyResponse(
        **tokens.__dict__,
        used_recovery_code=verified.used_recovery_code,
        recovery_codes_left=verified.recovery_codes_left,
    )


@router.post(
    "/2fa/recovery-codes",
    response_model=RecoveryCodesResponse,
    summary="Generar códigos de recuperación nuevos (los anteriores dejan de servir)",
    dependencies=[Depends(_two_factor_manage_rate_limit)],
)
async def two_factor_recovery_codes(
    payload: TwoFactorCodeRequest,
    current_user: Annotated[User, Depends(get_current_user)],
    two_factor: TwoFactorDep,
) -> RecoveryCodesResponse:
    """Pide sesión verificada (`get_current_user`, el candado normal) y un
    código actual, de la app o de recuperación."""
    code_key = _two_factor_code_guard(current_user.id)
    try:
        codes = await two_factor.regenerate_recovery_codes(current_user, payload.code)
    except TwoFactorCodeInvalidError as exc:
        _two_factor_manage_per_account.record(code_key)
        raise _two_factor_http_error(exc) from exc
    except (
        TwoFactorNotConfiguredError,
        TwoFactorNotAllowedError,
        TwoFactorNotEnabledError,
        TwoFactorCodeInvalidError,
    ) as exc:
        raise _two_factor_http_error(exc) from exc
    return RecoveryCodesResponse(recovery_codes=codes)
