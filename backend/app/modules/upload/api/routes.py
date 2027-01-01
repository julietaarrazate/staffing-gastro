"""Rutas HTTP del módulo upload.

Sin domain/application/infrastructure: no hay persistencia ni entidad de
negocio acá — es un endpoint chico que traduce una firma criptográfica
(`app/core/cloudinary.py`) a HTTP, misma categoría que `idempotency.py`/
`rate_limit.py` en `app/core/`, sólo que necesita ser alcanzable por HTTP
(C.2(b), auditoría de producto 2026-08-10).

Lo único que guarda es la anotación de cada subida de documento que firma
(DNI, selfie y constancia): si nadie la envía a revisión, al día se borra
sola (`verification/domain/unsent_uploads.py`).

Cada firma tiene un tope por cuenta (por hora y por día; fotos, identidad, CV y
constancia cuentan por separado): una firma no cuesta nada, pero cada una habilita una
subida a Cloudinary, que sí tiene cupo. El tope se cuenta después del control
de rol (un 403 no gasta cupo) y antes de firmar.
"""

from enum import StrEnum
from typing import Annotated

from fastapi import APIRouter, Depends, HTTPException, Request, status
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.cloudinary import (
    CloudinaryNotConfiguredError,
    sign_business_document_upload,
    sign_cv_upload,
    sign_image_upload,
)
from app.core.database import get_session
from app.core.rate_limit import RateLimiter
from app.modules.identity.api.dependencies import (
    get_current_user,
    per_account_quota_key,
    require_roles,
)
from app.modules.identity.domain.entities import User
from app.modules.identity.domain.value_objects import UserRole
from app.modules.upload.api.schemas import SignedUploadResponse
from app.modules.verification.infrastructure.unsent_uploads import record_signed_upload

router = APIRouter(prefix="/uploads", tags=["uploads"])

# Por cuenta, no por IP (la cuenta invitada compartida cuenta por IP, ver
# `per_account_quota_key`). Perfil, logo y portada comparten un contador; la
# identidad (DNI y selfie) tiene el suyo. Un CV o una foto no se cambian seguido
# (endurecimiento previo a la beta, 2026-12-18).
_sign_image_hourly_limit = RateLimiter(max_attempts=4, window_seconds=3_600, name="sign-image")
_sign_image_daily_limit = RateLimiter(
    max_attempts=8, window_seconds=86_400, name="sign-image-daily"
)
_sign_identity_hourly_limit = RateLimiter(
    max_attempts=9, window_seconds=3_600, name="sign-identity"
)
_sign_identity_daily_limit = RateLimiter(
    max_attempts=18, window_seconds=86_400, name="sign-identity-daily"
)
_sign_cv_hourly_limit = RateLimiter(max_attempts=2, window_seconds=3_600, name="sign-cv")
_sign_cv_daily_limit = RateLimiter(max_attempts=4, window_seconds=86_400, name="sign-cv-daily")
_sign_business_document_hourly_limit = RateLimiter(
    max_attempts=2, window_seconds=3_600, name="sign-business-document"
)
_sign_business_document_daily_limit = RateLimiter(
    max_attempts=4, window_seconds=86_400, name="sign-business-document-daily"
)

WorkerDep = Annotated[User, Depends(require_roles(UserRole.WORKER))]
EmployerDep = Annotated[User, Depends(require_roles(UserRole.EMPLOYER))]
UserDep = Annotated[User, Depends(get_current_user)]
SessionDep = Annotated[AsyncSession, Depends(get_session)]


class ImageKind(StrEnum):
    PROFILE = "profile"
    COVER = "cover"
    IDENTITY = "identity"


# Quién puede pedir cada tipo de firma: la portada es del comercio; el DNI y
# la selfie, del trabajador; la foto de perfil (o el logo), de cualquiera.
_IMAGE_ROLES = {
    ImageKind.PROFILE: {UserRole.WORKER, UserRole.EMPLOYER, UserRole.ADMIN},
    ImageKind.COVER: {UserRole.EMPLOYER},
    ImageKind.IDENTITY: {UserRole.WORKER},
}


@router.post(
    "/sign-cv",
    response_model=SignedUploadResponse,
    summary="Firma para subir un CV directo a Cloudinary (subida firmada, no preset unsigned)",
)
async def sign_cv(current_user: WorkerDep, request: Request):
    """Privado (ADR-0021, actualización 2026-11-19), y con el nombre marcado
    para esta cuenta: el perfil sólo acepta un CV que subió la misma persona."""
    clave = per_account_quota_key(current_user, request)
    _sign_cv_hourly_limit.check(clave)
    _sign_cv_daily_limit.check(clave)
    try:
        return sign_cv_upload(current_user.id)
    except CloudinaryNotConfiguredError as exc:
        raise HTTPException(
            status_code=status.HTTP_503_SERVICE_UNAVAILABLE,
            detail="La subida firmada de CV no está configurada en este servidor",
        ) from exc


@router.post(
    "/sign-business-document",
    response_model=SignedUploadResponse,
    summary="Firma para subir la constancia de AFIP del comercio (ADR-0013)",
)
async def sign_business_document(
    current_user: EmployerDep, request: Request, session: SessionDep
):
    """Acotado al rol `employer`: el que sube una constancia de negocio es el
    dueño del comercio. Un trabajador que llame acá recibe 403 — no porque la
    firma sea secreta, sino porque cada rol usa la subida de su propio flujo
    y mezclarlas sólo amplía la superficie sin ganar nada."""
    clave = per_account_quota_key(current_user, request)
    _sign_business_document_hourly_limit.check(clave)
    _sign_business_document_daily_limit.check(clave)
    try:
        signed = sign_business_document_upload()
    except CloudinaryNotConfiguredError as exc:
        raise HTTPException(
            status_code=status.HTTP_503_SERVICE_UNAVAILABLE,
            detail=(
                "La subida firmada de documentos no está configurada en este servidor"
            ),
        ) from exc
    # Se anota antes de entregar la firma: si nadie envía la constancia a
    # revisión, al día se borra sola.
    await record_signed_upload(session, signed)
    return signed


@router.post(
    "/sign-image",
    response_model=SignedUploadResponse,
    summary="Firma para subir una foto (perfil, portada o identidad) a Cloudinary",
)
async def sign_image(
    kind: ImageKind, current_user: UserDep, request: Request, session: SessionDep
):
    """Reemplaza al preset unsigned que viajaba en el código del navegador
    (auditoría de seguridad 2026-10-14). La foto, el logo y la portada llevan
    el nombre marcado para esta cuenta: el perfil sólo guarda las propias."""
    if current_user.role not in _IMAGE_ROLES[kind]:
        raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail="No autorizado")
    clave = per_account_quota_key(current_user, request)
    if kind is ImageKind.IDENTITY:
        _sign_identity_hourly_limit.check(clave)
        _sign_identity_daily_limit.check(clave)
    else:
        _sign_image_hourly_limit.check(clave)
        _sign_image_daily_limit.check(clave)
    try:
        signed = sign_image_upload(kind.value, current_user.id)
    except CloudinaryNotConfiguredError as exc:
        raise HTTPException(
            status_code=status.HTTP_503_SERVICE_UNAVAILABLE,
            detail="La subida de fotos no está configurada en este servidor",
        ) from exc
    if kind is ImageKind.IDENTITY:
        # El DNI y la selfie se anotan antes de entregar la firma: si nadie
        # los envía a revisión, al día se borran solos.
        await record_signed_upload(session, signed)
    return signed
