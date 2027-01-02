"""Dependencias de FastAPI del módulo de verificación de identidad."""

from typing import Annotated
from uuid import UUID

from fastapi import BackgroundTasks, Depends
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.config import settings
from app.core.database import get_session, sessions_like
from app.modules.identity.application.services import SHARED_ACCOUNT_EMAILS
from app.modules.identity.infrastructure.repositories import SqlAlchemyUserRepository
from app.modules.notification.api.dependencies import (
    get_admin_alerts,
    get_email_sender,
    get_notification_repository,
)
from app.modules.notification.domain.admin_alerts import AdminAlerts
from app.modules.notification.domain.email_sender import EmailSender
from app.modules.notification.domain.repositories import NotificationRepository
from app.modules.verification.application.reminders import IdentityReminder
from app.modules.verification.application.services import VerificationService
from app.modules.verification.domain.repositories import EvidenceFileStorage
from app.modules.verification.infrastructure.evidence_file_storage import (
    CloudinaryEvidenceFileStorage,
)
from app.modules.verification.infrastructure.evidence_link_signer import (
    CloudinaryEvidenceLinkSigner,
)
from app.modules.verification.infrastructure.file_cleanup_job import (
    delete_released_files,
)
from app.modules.verification.infrastructure.repositories import (
    SqlAlchemyClaimRepository,
)
from app.modules.verification.infrastructure.unsent_uploads import (
    SqlAlchemyPendingUploadRepository,
)


def get_evidence_file_storage() -> EvidenceFileStorage:
    """Dónde se borran los archivos de las evidencias. Los tests la pisan
    con un doble (`tests/conftest.py`): nunca llaman a Cloudinary."""
    return CloudinaryEvidenceFileStorage()


def get_verification_service(
    session: Annotated[AsyncSession, Depends(get_session)],
    background_tasks: BackgroundTasks,
    storage: Annotated[EvidenceFileStorage, Depends(get_evidence_file_storage)],
    admin_alerts: Annotated[AdminAlerts, Depends(get_admin_alerts)],
) -> VerificationService:
    sessions = sessions_like(session)

    def delete_files_later(ids: list[UUID]) -> None:
        # Después de responder, con sesión propia (ADR-0021, «Borrado al
        # decidir»): la decisión del admin no espera a Cloudinary.
        background_tasks.add_task(delete_released_files, sessions, storage, ids)

    return VerificationService(
        SqlAlchemyClaimRepository(session),
        CloudinaryEvidenceLinkSigner(),
        delete_files_later,
        # Sólo frena un turno si el sello hace falta para que la elijan.
        admin_alerts if settings.verificacion_obligatoria else None,
        SqlAlchemyPendingUploadRepository(session),
    )


def get_identity_reminder(
    session: Annotated[AsyncSession, Depends(get_session)],
    notifications: Annotated[NotificationRepository, Depends(get_notification_repository)],
    email_sender: Annotated[EmailSender, Depends(get_email_sender)],
) -> IdentityReminder:
    return IdentityReminder(
        SqlAlchemyUserRepository(session),
        SqlAlchemyClaimRepository(session),
        notifications,
        email_sender,
        shared_emails=SHARED_ACCOUNT_EMAILS,
    )
