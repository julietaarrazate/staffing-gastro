"""«Sesiones abiertas» en Ajustes (2026-12-19): ver en qué dispositivos está
abierta la cuenta y cerrar las demás.

Siempre sobre la cuenta de la sesión: ninguna ruta lleva un id. Nunca desde
«Ver como», y no para las cuentas compartidas (las invitadas y las de
prueba son una para todos: sus «sesiones» son las de otras personas).

Lo que se muestra de cada sesión es el navegador y el sistema, y dos
fechas. No se guarda ni se muestra la IP, y de acá no sale ningún token.
"""

import logging
from typing import Annotated

from fastapi import APIRouter, Depends, HTTPException, Request, Response, status

from app.core.rate_limit import RateLimiter
from app.modules.admin.api.dependencies import anotar_sin_frenar, get_admin_action_log
from app.modules.admin.application import ports as registro
from app.modules.admin.application.ports import AdminActionLog
from app.modules.identity.api.dependencies import (
    get_current_session,
    get_current_user,
    get_identity_service,
)
from app.modules.identity.api.schemas import (
    OpenSessionResponse,
    OpenSessionsResponse,
    OtherSessionsClosedResponse,
)
from app.modules.identity.api.session_cookies import REFRESH_COOKIE_NAME, set_session_cookies
from app.modules.identity.application.dtos import AuthenticatedSession
from app.modules.identity.application.services import SHARED_ACCOUNT_EMAILS, IdentityService
from app.modules.identity.domain.device import OpenSession
from app.modules.identity.domain.entities import User
from app.modules.identity.domain.exceptions import InactiveUserError, InvalidTokenError
from app.modules.identity.domain.value_objects import UserRole

router = APIRouter(prefix="/auth", tags=["identity"])
logger = logging.getLogger(__name__)

IMPERSONATION_MESSAGE = "Mirando una cuenta ajena no se ven ni se cierran sus sesiones."
SHARED_ACCOUNT_MESSAGE = (
    "Esta es una cuenta compartida de prueba: sus sesiones son de varias personas."
)

# Cerrar las demás es una acción de emergencia, no algo que se repite: cinco
# por cuenta por hora alcanzan, y con una sesión robada no se le puede cortar
# el acceso a la dueña una y otra vez.
_revoke_others_rate_limit = RateLimiter(
    max_attempts=5, window_seconds=3_600, name="sessions_revoke_others"
)


async def _own_session(
    session: Annotated[AuthenticatedSession, Depends(get_current_session)],
    # Con todo lo que pide cualquier endpoint: para un admin, los dos pasos.
    user: Annotated[User, Depends(get_current_user)],
) -> AuthenticatedSession:
    if session.impersonated_by is not None:
        raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail=IMPERSONATION_MESSAGE)
    if user.email in SHARED_ACCOUNT_EMAILS:
        raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail=SHARED_ACCOUNT_MESSAGE)
    return session


OwnSessionDep = Annotated[AuthenticatedSession, Depends(_own_session)]
ServiceDep = Annotated[IdentityService, Depends(get_identity_service)]


def _listed(sessions: list[OpenSession]) -> list[OpenSessionResponse]:
    return [
        OpenSessionResponse(
            id=item.id,
            device=item.device,
            started_at=item.started_at,
            last_used_at=item.last_used_at,
            current=item.current,
        )
        for item in sessions
    ]


@router.get(
    "/sessions",
    response_model=OpenSessionsResponse,
    summary="Las sesiones abiertas de mi cuenta, una por dispositivo",
)
async def list_my_sessions(
    session: OwnSessionDep, service: ServiceDep, request: Request, response: Response
) -> OpenSessionsResponse:
    response.headers["Cache-Control"] = "no-store"
    sessions = await service.list_sessions(
        session.user, request.cookies.get(REFRESH_COOKIE_NAME)
    )
    return OpenSessionsResponse(sessions=_listed(sessions))


@router.post(
    "/sessions/revoke-others",
    response_model=OtherSessionsClosedResponse,
    summary="Cerrar mi cuenta en todos los demás dispositivos",
)
async def revoke_other_sessions(
    session: OwnSessionDep,
    service: ServiceDep,
    audit: Annotated[AdminActionLog, Depends(get_admin_action_log)],
    request: Request,
    response: Response,
) -> OtherSessionsClosedResponse:
    """Cierra todas las sesiones de la cuenta y le deja una nueva a este
    navegador (sus dos cookies salen en esta respuesta)."""
    user = session.user
    _revoke_others_rate_limit.check(str(user.id))
    try:
        tokens, closed = await service.close_other_sessions(
            session,
            request.cookies.get(REFRESH_COOKIE_NAME),
            request.headers.get("user-agent"),
        )
    except (InvalidTokenError, InactiveUserError) as exc:
        # Las sesiones de la cuenta se cerraron mientras llegaba este pedido:
        # la sesión que lo trajo ya no vale.
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="No autorizado",
            headers={"WWW-Authenticate": "Bearer"},
        ) from exc
    logger.info("sesiones: se cerraron las demás user_id=%s cerradas=%s", user.id, closed)
    if user.role == UserRole.ADMIN:
        await anotar_sin_frenar(
            audit, user.id, registro.ACTION_CLOSE_OTHER_SESSIONS, registro.TARGET_USER, user.id
        )
    set_session_cookies(
        response, access_token=tokens.access_token, refresh_token=tokens.refresh_token
    )
    sessions = await service.list_sessions(user, tokens.refresh_token)
    return OtherSessionsClosedResponse(closed=closed, sessions=_listed(sessions))
