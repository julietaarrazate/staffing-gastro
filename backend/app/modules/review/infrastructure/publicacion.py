"""Publicación de las reseñas a las que les cerró el plazo (2026-12-29).

Una reseña espera sin publicarse a que la otra parte del turno califique
(`domain/plazo.py`). Si no lo hace, este chequeo la publica cuando cierra el
plazo: entra en el promedio de quien la recibió y se le avisa.

Es un chequeo del planificador (`shift/application/scheduler.py`), con su
mismo contrato: devuelve cuándo quiere volver a correr. Lo registra
`app/main.py`.
"""

from datetime import datetime

from sqlalchemy.ext.asyncio import AsyncSession, async_sessionmaker

from app.core.database import AsyncSessionLocal
from app.core.dt import naive
from app.modules.company.infrastructure.repositories import (
    SqlAlchemyCompanyProfileRepository,
)
from app.modules.notification.infrastructure.repositories import (
    SqlAlchemyNotificationRepository,
)
from app.modules.review.application.services import ReviewService
from app.modules.review.infrastructure.repositories import SqlAlchemyReviewRepository
from app.modules.shift.infrastructure.repositories import SqlAlchemyShiftRepository
from app.modules.worker.infrastructure.repositories import (
    SqlAlchemyWorkerProfileRepository,
)


async def run_review_publication(
    *,
    sessions: async_sessionmaker[AsyncSession] | None = None,
    now: datetime | None = None,
) -> datetime | None:
    """Una pasada. Devuelve el próximo cierre de plazo (naive UTC, como los
    demás chequeos), o `None` si no hay reseñas esperando."""
    async with (sessions or AsyncSessionLocal)() as session:
        service = ReviewService(
            reviews=SqlAlchemyReviewRepository(session),
            shifts=SqlAlchemyShiftRepository(session),
            workers=SqlAlchemyWorkerProfileRepository(session),
            companies=SqlAlchemyCompanyProfileRepository(session),
            notifications=SqlAlchemyNotificationRepository(session),
        )
        proximo = await service.publish_due(now=now)
    return naive(proximo) if proximo is not None else None
