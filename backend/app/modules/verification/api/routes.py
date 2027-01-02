"""Rutas HTTP del dominio de verificación de identidad (ADR-0010).

Trabajador: enviar DNI+selfie a revisión, ver el estado de su identidad.
Admin: cola de revisión, aprobar/rechazar. Mapea las excepciones de dominio a
códigos HTTP; el estado propio no expone evidencias (no-disclosure).
"""

import logging
from datetime import datetime, timezone
from enum import Enum
from typing import Annotated
from uuid import UUID

from fastapi import APIRouter, Depends, HTTPException, Query, Response, status

from app.core.paginacion import OffsetDep
from app.core.cloudinary import CloudinaryNotConfiguredError
from app.core.config import settings
from app.modules.admin.api.dependencies import anotar_sin_frenar, get_admin_action_log
from app.modules.admin.application import ports as registro
from app.modules.admin.application.ports import AdminActionLog
from app.modules.identity.api.dependencies import get_current_user, require_roles
from app.modules.identity.domain.entities import User
from app.modules.identity.domain.repositories import UserRepository
from app.modules.identity.domain.value_objects import UserRole
from app.modules.notification.api.dependencies import (
    get_email_sender,
    get_notification_repository,
)
from app.modules.notification.domain.email_sender import EmailPriority, EmailSender
from app.modules.notification.domain.email_templates import (
    render_verification_decision_email_html,
)
from app.modules.notification.domain.entities import Notification
from app.modules.notification.domain.repositories import NotificationRepository
from app.modules.notification.domain.value_objects import NotificationType
from app.modules.company.api.dependencies import get_company_repository
from app.modules.company.domain.repositories import CompanyProfileRepository
from app.modules.verification.api.dependencies import (
    get_identity_reminder,
    get_verification_service,
)
from app.modules.verification.api.schemas import (
    ClaimSummaryResponse,
    DecideClaimInput,
    EvidenceLinkResponse,
    IdentitySummaryResponse,
    PendingClaimResponse,
    PendingSummaryResponse,
    PendingEvidenceResponse,
    ReminderSentResponse,
    RejectClaimInput,
    SubmitBusinessDocumentInput,
    SubmitIdentityDocumentInput,
)
from app.modules.verification.application.dtos import IdentitySummary
from app.modules.verification.application.reminders import (
    IdentityReminder,
    ReminderEmail,
)
from app.modules.verification.application.services import VerificationService
from app.modules.verification.domain.exceptions import (
    ClaimAlreadyVerifiedError,
    ClaimChangedError,
    ReviewedNameChangedError,
    ClaimNotFoundError,
    ClaimNotPendingError,
    EvidenceNotFoundError,
    EvidenceRequiredError,
    UploadExpiredError,
)
from app.modules.verification.domain.entities import Claim
from app.modules.verification.domain.reminders import (
    ReminderNotForRoleError,
    ReminderNotNeededError,
    ReminderTargetNotFoundError,
    ReminderTooSoonError,
)
from app.modules.verification.domain.value_objects import ClaimStatus, ClaimType
from app.modules.worker.api.dependencies import get_user_repository

logger = logging.getLogger(__name__)

# La persona volvió a mandar los documentos después de lo que el admin revisó
# (o mientras decidía): no se decide nada y la cola se vuelve a cargar (ESC-01).
CLAIM_RESUBMITTED_DETAIL = "La persona volvió a mandar los documentos. Revisalos de nuevo."
NAME_CHANGED_DETAIL = "La persona cambió su nombre mientras revisabas. Revisalo de nuevo."
# El envío perdió la carrera de guardado varias veces seguidas (otro envío o
# una decisión entraron en el medio): no se guardó nada.
SUBMIT_CONFLICT_DETAIL = "No pudimos guardar tu envío porque cambió mientras tanto. Probá de nuevo."

# Lo que se subió hace más de un día sin enviarse ya no está: la pantalla
# vacía los casilleros para que la persona suba de nuevo.
UPLOAD_EXPIRED_CODE = "subida_vencida"
# Ya se le recordó hace menos de 3 días: el detalle trae cuándo fue.
REMINDER_TOO_SOON_CODE = "recordatorio_reciente"

router = APIRouter(prefix="/identity", tags=["identity-verification"])

ServiceDep = Annotated[VerificationService, Depends(get_verification_service)]
IdentityReminderDep = Annotated[IdentityReminder, Depends(get_identity_reminder)]
UsersDep = Annotated[UserRepository, Depends(get_user_repository)]
CurrentUserDep = Annotated[User, Depends(get_current_user)]
EmailSenderDep = Annotated[EmailSender, Depends(get_email_sender)]
NotificationsDep = Annotated[
    NotificationRepository, Depends(get_notification_repository)
]
AdminDep = Annotated[User, Depends(require_roles(UserRole.ADMIN))]
EmployerDep = Annotated[User, Depends(require_roles(UserRole.EMPLOYER))]
# Cruce a otro módulo por su PUERTO inyectado, nunca importando sus entrañas
# (PRINCIPLES.md) — mismo patrón que `WorkersDep` en las rutas de turno.
CompaniesDep = Annotated[CompanyProfileRepository, Depends(get_company_repository)]


def _to_summary_response(summary: IdentitySummary) -> IdentitySummaryResponse:
    return IdentitySummaryResponse(
        user_id=summary.user_id,
        assurance_level=summary.assurance_level,
        identidad_verificada=summary.identidad_verificada,
        claims=[
            ClaimSummaryResponse(
                claim_type=c.claim_type,
                status=c.status,
                confidence=c.confidence,
                decided_at=c.decided_at,
                rejection_reason=c.rejection_reason,
                review_overdue=c.review_overdue,
            )
            for c in summary.claims
        ],
    )


@router.get(
    "/me",
    response_model=IdentitySummaryResponse,
    summary="Estado de mi identidad (nivel de garantía + claims, sin datos sensibles)",
)
async def get_my_identity(current_user: CurrentUserDep, service: ServiceDep):
    summary = await service.get_identity_summary(current_user.id)
    return _to_summary_response(summary)


@router.post(
    "/me/document",
    response_model=IdentitySummaryResponse,
    summary="Enviar mi DNI + selfie a verificación",
)
async def submit_my_document(
    payload: SubmitIdentityDocumentInput,
    current_user: CurrentUserDep,
    service: ServiceDep,
):
    try:
        await service.submit_identity_document(
            current_user.id,
            payload.dni_frente.to_domain(),
            payload.selfie.to_domain(),
            payload.dni_dorso.to_domain() if payload.dni_dorso else None,
        )
    except ClaimAlreadyVerifiedError as exc:
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail="Tu identidad ya está verificada",
        ) from exc
    except ClaimChangedError as exc:
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT, detail=SUBMIT_CONFLICT_DETAIL
        ) from exc
    except UploadExpiredError as exc:
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail={
                "code": UPLOAD_EXPIRED_CODE,
                "message": (
                    "Las fotos que subiste ya vencieron: se borran solas si pasa "
                    "un día sin enviarlas. Subilas de nuevo."
                ),
            },
        ) from exc
    except EvidenceRequiredError as exc:
        raise HTTPException(
            status_code=status.HTTP_422_UNPROCESSABLE_CONTENT,
            detail="Necesitás subir el DNI y la selfie",
        ) from exc
    summary = await service.get_identity_summary(current_user.id)
    return _to_summary_response(summary)


@router.post(
    "/me/business",
    response_model=IdentitySummaryResponse,
    summary="Enviar la constancia de AFIP de mi comercio a verificación",
)
async def submit_my_business_document(
    payload: SubmitBusinessDocumentInput,
    current_user: EmployerDep,
    service: ServiceDep,
):
    """Contraparte de `/me/document` para el comercio (ADR-0013).

    Acotado al rol `employer`: el claim `negocio_verificado` afirma que hay un
    negocio registrado atrás, así que sólo tiene sentido para quien tiene uno.
    Un trabajador que llame acá recibe 403."""
    try:
        await service.submit_business_document(
            current_user.id, payload.constancia.to_domain()
        )
    except ClaimAlreadyVerifiedError as exc:
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail="Tu comercio ya está verificado",
        ) from exc
    except ClaimChangedError as exc:
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT, detail=SUBMIT_CONFLICT_DETAIL
        ) from exc
    except UploadExpiredError as exc:
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail={
                "code": UPLOAD_EXPIRED_CODE,
                "message": (
                    "La constancia que subiste ya venció: se borra sola si pasa "
                    "un día sin enviarla. Subila de nuevo."
                ),
            },
        ) from exc
    except EvidenceRequiredError as exc:
        raise HTTPException(
            status_code=status.HTTP_422_UNPROCESSABLE_CONTENT,
            detail="Necesitás subir la constancia de inscripción",
        ) from exc
    summary = await service.get_identity_summary(current_user.id)
    return _to_summary_response(summary)


class PendingKind(str, Enum):
    PERSONAS = "personas"
    COMERCIOS = "comercios"


def _claim_types_of(kind: "PendingKind | None") -> list[ClaimType] | None:
    """Qué tipos de claim deja pasar el filtro de la cola (`None`: todos)."""
    if kind is PendingKind.COMERCIOS:
        return [ClaimType.NEGOCIO_VERIFICADO]
    if kind is PendingKind.PERSONAS:
        return [t for t in ClaimType if t is not ClaimType.NEGOCIO_VERIFICADO]
    return None


@router.get(
    "/claims/pending/summary",
    response_model=PendingSummaryResponse,
    summary="Tamaño de la cola de revisión (admin)",
)
async def pending_claims_summary(
    _current_user: AdminDep,
    service: ServiceDep,
    kind: Annotated[PendingKind | None, Query()] = None,
):
    summary = await service.pending_summary(_claim_types_of(kind))
    return PendingSummaryResponse(
        total=summary.total,
        waiting_application=summary.waiting_application,
        oldest_submitted_at=summary.oldest_submitted_at,
        overdue=summary.overdue,
    )


@router.get(
    "/claims/pending",
    response_model=list[PendingClaimResponse],
    summary="Cola de claims de identidad pendientes de revisión (admin)",
)
async def list_pending_claims(
    _current_user: AdminDep,
    service: ServiceDep,
    users: UsersDep,
    companies: CompaniesDep,
    response: Response,
    limit: Annotated[int, Query(ge=1, le=100)] = 50,
    offset: OffsetDep = 0,
    kind: Annotated[PendingKind | None, Query()] = None,
):
    """Por páginas: primero quien tiene una postulación esperando, después
    por orden de llegada. `kind` deja sólo personas o sólo comercios. Cuántos
    hay en total con ese filtro va en `X-Total-Count`."""
    claim_types = _claim_types_of(kind)
    items = await service.list_pending(limit=limit, offset=offset, claim_types=claim_types)
    response.headers["X-Total-Count"] = str(
        (await service.pending_summary(claim_types)).total
    )
    # Nombre del comercio SÓLO para los claims de negocio, y en una sola
    # consulta para todos ellos (ADR-0013) — no una por fila, mismo criterio
    # que `list_by_ids`/`verified_business_user_ids` en el feed.
    business_user_ids = [
        item.user_id
        for item in items
        if item.claim_type == ClaimType.NEGOCIO_VERIFICADO
    ]
    company_names = await companies.names_by_user_ids(business_user_ids)
    # Los nombres, en una sola consulta para toda la página.
    full_names = await users.full_names_by_ids([item.user_id for item in items])
    responses: list[PendingClaimResponse] = []
    for item in items:
        responses.append(
            PendingClaimResponse(
                claim_id=item.claim_id,
                user_id=item.user_id,
                claim_type=item.claim_type,
                full_name=full_names.get(item.user_id),
                company_name=company_names.get(item.user_id),
                submitted_at=item.submitted_at,
                waiting_application=item.waiting_application,
                review_due_at=item.review_due_at,
                overdue=item.overdue,
                evidences=[
                    PendingEvidenceResponse(
                        evidence_id=e.evidence_id,
                        evidence_type=e.evidence_type,
                        available=e.available,
                    )
                    for e in item.evidences
                ],
            )
        )
    return responses


@router.get(
    "/evidences/{evidence_id}/link",
    response_model=EvidenceLinkResponse,
    summary="Link que vence para ver una evidencia pendiente (admin, ADR-0021)",
)
async def get_evidence_link(
    evidence_id: UUID,
    _current_user: AdminDep,
    service: ServiceDep,
):
    """Sólo admin (otro rol → 403, como el resto de la cola). Inexistente,
    ya purgada o de un claim ya decidido → 404 igual para todas: no se
    revela qué existe. El dueño del documento tampoco lo puede volver a
    bajar: ve el estado de su claim en `/identity/me`, nada más."""
    try:
        link = await service.evidence_link(evidence_id)
    except EvidenceNotFoundError as exc:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND, detail="Evidencia no encontrada"
        ) from exc
    except CloudinaryNotConfiguredError as exc:
        raise HTTPException(
            status_code=status.HTTP_503_SERVICE_UNAVAILABLE,
            detail="Ver documentos privados no está configurado en este servidor",
        ) from exc
    return EvidenceLinkResponse(url=link.url, expires_at=link.expires_at)


# Qué se verificó, dicho como lo entiende la persona ("Revisamos tu ...").
_DECISION_SUBJECT = {
    ClaimType.DOCUMENTO_VERIFICADO: "identidad",
    ClaimType.NEGOCIO_VERIFICADO: "constancia de AFIP",
}


def _name_reader(users: UserRepository):
    """El nombre de la cuenta, para dejarlo guardado con la aprobación."""

    async def name_of(user_id: UUID) -> str | None:
        user = await users.get_by_id(user_id)
        return user.full_name if user else None

    return name_of


async def _notify_decision(
    claim: Claim,
    users: UserRepository,
    notifications: NotificationRepository,
    email_sender: EmailSender,
) -> None:
    """Le avisa a la persona que su verificación se aprobó o se rechazó, en
    la app (con push, si lo tiene activado) y por mail.

    Antes no se avisaba nada: el mail de invitación promete "te avisamos por
    acá apenas quede lista" y la promesa no se cumplía. Best-effort: la
    decisión ya quedó guardada y un aviso que falla no la deshace."""
    what = _DECISION_SUBJECT.get(claim.claim_type, "verificación")
    approved = claim.status == ClaimStatus.VERIFICADA
    if approved:
        title = "Verificación aprobada"
        message = f"Revisamos tu {what} y quedó aprobada. El sello ya se ve en tu perfil."
    else:
        title = "Revisá tu verificación"
        message = f"No pudimos aprobar tu {what}."
        if claim.rejection_reason:
            message += f" Motivo: {claim.rejection_reason}"
    try:
        await notifications.add(
            Notification(
                user_id=claim.user_id,
                type=NotificationType.VERIFICATION_DECIDED,
                title=title,
                message=message,
                link="/profile",
            )
        )
        user = await users.get_by_id(claim.user_id)
        if user is None:
            return
        await email_sender.send(
            to=user.email,
            subject=f"{title} en Oído",
            html=render_verification_decision_email_html(
                user.full_name,
                approved=approved,
                what=what,
                reason=claim.rejection_reason,
                link=f"{settings.frontend_url}/profile",
            ),
            priority=EmailPriority.IMPORTANTE,
        )
    except Exception:
        logger.exception("No se pudo avisar la decisión del claim %s", claim.id)


@router.post(
    "/claims/{claim_id}/approve",
    response_model=ClaimSummaryResponse,
    summary="Aprobar un claim de identidad (admin)",
)
async def approve_claim(
    claim_id: UUID,
    current_user: AdminDep,
    service: ServiceDep,
    users: UsersDep,
    notifications: NotificationsDep,
    email_sender: EmailSenderDep,
    payload: DecideClaimInput | None = None,
):
    try:
        claim = await service.approve_claim(
            claim_id,
            current_user.id,
            payload.submitted_at if payload else None,
            name_of=_name_reader(users),
            reviewed_name=payload.full_name if payload else None,
        )
    except ClaimNotFoundError as exc:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND, detail="Claim no encontrado"
        ) from exc
    except ClaimNotPendingError as exc:
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail="El claim no está pendiente de revisión",
        ) from exc
    except ReviewedNameChangedError as exc:
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT, detail=NAME_CHANGED_DETAIL
        ) from exc
    except ClaimChangedError as exc:
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT, detail=CLAIM_RESUBMITTED_DETAIL
        ) from exc
    await _notify_decision(claim, users, notifications, email_sender)
    return ClaimSummaryResponse(
        claim_type=claim.claim_type,
        status=claim.status,
        confidence=claim.confidence,
        decided_at=claim.decided_at,
        rejection_reason=claim.rejection_reason,
    )


@router.post(
    "/claims/{claim_id}/reject",
    response_model=ClaimSummaryResponse,
    summary="Rechazar un claim de identidad (admin)",
)
async def reject_claim(
    claim_id: UUID,
    payload: RejectClaimInput,
    current_user: AdminDep,
    service: ServiceDep,
    users: UsersDep,
    notifications: NotificationsDep,
    email_sender: EmailSenderDep,
):
    try:
        claim = await service.reject_claim(
            claim_id, current_user.id, payload.reason, payload.submitted_at
        )
    except ClaimNotFoundError as exc:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND, detail="Claim no encontrado"
        ) from exc
    except ClaimNotPendingError as exc:
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail="El claim no está pendiente de revisión",
        ) from exc
    except ClaimChangedError as exc:
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT, detail=CLAIM_RESUBMITTED_DETAIL
        ) from exc
    await _notify_decision(claim, users, notifications, email_sender)
    return ClaimSummaryResponse(
        claim_type=claim.claim_type,
        status=claim.status,
        confidence=claim.confidence,
        decided_at=claim.decided_at,
        rejection_reason=claim.rejection_reason,
    )


@router.post(
    "/claims/document/{user_id}/remind",
    response_model=ReminderSentResponse,
    status_code=status.HTTP_202_ACCEPTED,
    summary="Recordarle a un trabajador que verifique su identidad (admin)",
)
async def remind_identity_verification(
    user_id: UUID,
    current_user: AdminDep,
    reminder: IdentityReminderDep,
    audit: Annotated[AdminActionLog, Depends(get_admin_action_log)],
):
    """El botón «Recordarle» de la ficha (ADR-0065): deja el aviso en la app
    y, si la persona tiene el mail confirmado y hay cupo, le manda el mail
    «Verificá tu identidad». No más de uno cada 3 días por persona. Para el
    documento no hay recordatorio automático: la app ya se lo pide a la
    persona al postularse."""
    try:
        result = await reminder.remind(user_id, now=datetime.now(timezone.utc))
    except ReminderTargetNotFoundError as exc:
        raise HTTPException(status_code=404, detail=str(exc)) from exc
    except ReminderNotForRoleError as exc:
        raise HTTPException(status_code=422, detail=str(exc)) from exc
    except ReminderNotNeededError as exc:
        raise HTTPException(status_code=409, detail=str(exc)) from exc
    except ReminderTooSoonError as exc:
        raise HTTPException(
            status_code=409,
            detail={
                "code": REMINDER_TOO_SOON_CODE,
                "message": str(exc),
                "last_sent_at": exc.last_sent_at.isoformat(),
                "next_allowed_at": exc.next_allowed_at.isoformat(),
            },
        ) from exc
    await anotar_sin_frenar(
        audit, current_user.id, registro.ACTION_REMIND_IDENTITY, registro.TARGET_USER, user_id
    )
    return ReminderSentResponse(
        sent=result.email is ReminderEmail.SENT,
        email=result.email,
        reminded_at=result.sent_at,
        next_allowed_at=result.next_allowed_at,
    )
