"""Dependencias de FastAPI del módulo application."""

from typing import Annotated

from fastapi import Depends
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.config import settings
from app.core.database import get_session
from app.modules.application.application.services import ApplicationService
from app.modules.application.infrastructure.identity_gateway import VerificationReviewNudge
from app.modules.application.infrastructure.repositories import (
    SqlAlchemyShiftApplicationRepository,
)
from app.modules.company.infrastructure.repositories import (
    SqlAlchemyCompanyProfileRepository,
)
from app.modules.identity.infrastructure.repositories import SqlAlchemyUserRepository
from app.modules.notification.api.dependencies import get_admin_alerts
from app.modules.notification.domain.admin_alerts import AdminAlerts
from app.modules.notification.infrastructure.repositories import (
    SqlAlchemyNotificationRepository,
)
from app.modules.shift.infrastructure.repositories import SqlAlchemyShiftRepository
from app.modules.worker.infrastructure.repositories import (
    SqlAlchemyWorkerProfileRepository,
)


def get_application_service(
    session: Annotated[AsyncSession, Depends(get_session)],
    admin_alerts: Annotated[AdminAlerts, Depends(get_admin_alerts)],
) -> ApplicationService:
    return ApplicationService(
        applications=SqlAlchemyShiftApplicationRepository(session),
        shifts=SqlAlchemyShiftRepository(session),
        companies=SqlAlchemyCompanyProfileRepository(session),
        notifications=SqlAlchemyNotificationRepository(session),
        workers=SqlAlchemyWorkerProfileRepository(session),
        users=SqlAlchemyUserRepository(session),
        urgente_directo=settings.urgente_directo,
        # Sólo frena a alguien si el sello hace falta para que la elijan.
        identity_review=(
            VerificationReviewNudge(session, admin_alerts)
            if settings.verificacion_obligatoria
            else None
        ),
    )
