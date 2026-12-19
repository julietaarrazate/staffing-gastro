"""«Descargar mis datos» y «Eliminar mi cuenta» (2026-12-19; ley 25.326,
derechos de acceso y de supresión).

Siempre sobre la cuenta de la sesión: ninguna ruta lleva un id. Se pueden
usar sin haber aceptado los términos vigentes (quien no los acepta tiene que
poder irse y llevarse lo suyo), y nunca desde «Ver como».
"""

import json
import logging
from typing import Annotated

from fastapi import APIRouter, Depends, HTTPException, Response, status

from app.core import password_gate as gate_module
from app.core.password_gate import HashWork
from app.core.rate_limit import RateLimiter
from app.core.tz import hoy_art
from app.modules.identity.api.account_dependencies import (
    get_account_deletion_service,
    get_account_export_service,
)
from app.modules.identity.api.dependencies import (
    get_current_session,
    get_current_user_allow_pending_terms,
)
from app.modules.identity.api.schemas import DeleteAccountCheckResponse, DeleteAccountRequest
from app.modules.identity.api.session_cookies import clear_session_cookies
from app.modules.identity.application.account_data import (
    AccountDeletionService,
    AccountExportService,
)
from app.modules.identity.application.dtos import AuthenticatedSession
from app.modules.identity.domain.entities import User
from app.modules.identity.domain.exceptions import (
    AccountDeletionBlockedError,
    DeletionConfirmationError,
    SharedAccountError,
)

router = APIRouter(prefix="/auth", tags=["identity"])
logger = logging.getLogger(__name__)

SHARED_ACCOUNT_MESSAGE = (
    "Esta es una cuenta compartida de prueba: no tiene datos de una persona "
    "para descargar ni se puede eliminar."
)
IMPERSONATION_MESSAGE = "Mirando una cuenta ajena no se pueden descargar ni eliminar sus datos."

# Tres descargas por cuenta por día: el archivo junta todo lo de la cuenta,
# y nadie necesita más (pedido de Julieta, 2026-12-19).
_export_rate_limit = RateLimiter(max_attempts=3, window_seconds=86_400, name="account_export")
# La baja pide la contraseña: con una sesión robada no se la prueba sin fin.
_delete_rate_limit = RateLimiter(max_attempts=10, window_seconds=3_600, name="account_delete")


async def _own_account(
    session: Annotated[AuthenticatedSession, Depends(get_current_session)],
    user: Annotated[User, Depends(get_current_user_allow_pending_terms)],
) -> User:
    """La cuenta de la sesión, si quien pide es su dueña. «Ver como» es para
    mirar las pantallas, no para llevarse el archivo entero de alguien."""
    if session.impersonated_by is not None:
        raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail=IMPERSONATION_MESSAGE)
    return user


OwnAccountDep = Annotated[User, Depends(_own_account)]


def _shared_account() -> HTTPException:
    return HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail=SHARED_ACCOUNT_MESSAGE)


@router.get(
    "/me/export",
    summary="Descargar mis datos (un archivo JSON con lo que la cuenta cargó o generó)",
    response_class=Response,
)
async def export_my_data(
    user: OwnAccountDep,
    service: Annotated[AccountExportService, Depends(get_account_export_service)],
) -> Response:
    try:
        # Antes de contar: a la cuenta compartida no se le gasta el cupo.
        if user.email in service.shared_emails:
            raise SharedAccountError()
        _export_rate_limit.check(str(user.id))
        document = await service.export(user)
    except SharedAccountError as exc:
        raise _shared_account() from exc
    return Response(
        content=json.dumps(document, ensure_ascii=False, indent=2),
        media_type="application/json; charset=utf-8",
        headers={
            "Content-Disposition": (
                f'attachment; filename="oido-mis-datos-{hoy_art().isoformat()}.json"'
            ),
            "Cache-Control": "no-store",
        },
    )


@router.get(
    "/me/delete",
    response_model=DeleteAccountCheckResponse,
    summary="Antes de eliminar la cuenta: cómo se confirma y si algo lo impide",
)
async def check_account_deletion(
    user: OwnAccountDep,
    service: Annotated[AccountDeletionService, Depends(get_account_deletion_service)],
) -> DeleteAccountCheckResponse:
    try:
        confirmation, reason = await service.check(user)
    except SharedAccountError as exc:
        raise _shared_account() from exc
    return DeleteAccountCheckResponse(confirmacion=confirmation, impedimento=reason)


def _require_hash_room() -> None:
    """Como en el ingreso (ADR-0040): si el tope de hashes no tiene lugar, el
    503 sale antes de contar el intento."""
    gate_module.password_gate.ensure_room(HashWork.LOGIN)


@router.post(
    "/me/delete",
    status_code=status.HTTP_204_NO_CONTENT,
    summary="Eliminar mi cuenta (no se puede deshacer)",
    dependencies=[Depends(_require_hash_room)],
)
async def delete_my_account(
    payload: DeleteAccountRequest,
    user: OwnAccountDep,
    service: Annotated[AccountDeletionService, Depends(get_account_deletion_service)],
    response: Response,
) -> None:
    _delete_rate_limit.check(str(user.id))
    try:
        await service.delete(
            user, password=payload.password, confirmation=payload.confirmacion
        )
    except SharedAccountError as exc:
        raise _shared_account() from exc
    except AccountDeletionBlockedError as exc:
        raise HTTPException(status_code=status.HTTP_409_CONFLICT, detail=exc.message) from exc
    except DeletionConfirmationError as exc:
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail=exc.message) from exc
    # Las cookies de la sesión se van con la cuenta: la página no puede
    # borrarlas (son `HttpOnly`).
    clear_session_cookies(response)
