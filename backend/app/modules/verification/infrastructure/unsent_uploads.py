"""Subidas de documento que nadie envió (`domain/unsent_uploads.py`), con los
adaptadores reales.

Tres entradas:

- `record_signed_upload`: la llama la ruta que firma (`upload/api/routes.py`)
  con lo que acaba de firmar. Si no se pudo anotar, la firma no sale: no hay
  subidas de documento sin seguir.
- `SqlAlchemyPendingUploadRepository`: lo que usa el envío a revisión para
  frenar una subida vencida y para dejar de seguir las que sí se enviaron.
- `run_unsent_upload_cleanup`: un chequeo del scheduler en proceso (inyectado
  desde `app/main.py`). Manda a la cola de borrado lo que cumplió su plazo sin
  enviarse y devuelve cuándo vence la próxima. Va antes del chequeo que vacía
  la cola, así la misma pasada borra el archivo.
"""

import logging
from collections.abc import Sequence
from datetime import UTC, datetime

from sqlalchemy import delete, func, select
from sqlalchemy.ext.asyncio import AsyncSession, async_sessionmaker

from app.core.database import AsyncSessionLocal
from app.core.dt import naive
from app.modules.verification.application.dtos import UnsentUploadReport
from app.modules.verification.application.services import UnsentUploadCleaner
from app.modules.verification.domain.repositories import PendingUploadRepository
from app.modules.verification.domain.unsent_uploads import PendingUpload, upload_name
from app.modules.verification.infrastructure.models import (
    EvidenceFileDeletionModel,
    IdentityEvidenceModel,
    IdentityPendingUploadModel,
)
from app.modules.verification.infrastructure.repositories import queue_file_deletions

logger = logging.getLogger(__name__)

# Todo lo que firma el servidor para un documento es una imagen para el
# storage: las fotos, y también la constancia en PDF.
_RESOURCE_TYPE = "image"


def _ahora() -> datetime:
    """El reloj de la anotación, aparte para que las pruebas lo muevan."""
    return datetime.now(UTC)


def _aware(value: datetime) -> datetime:
    return value if value.tzinfo else value.replace(tzinfo=UTC)


def _to_entity(model: IdentityPendingUploadModel) -> PendingUpload:
    return PendingUpload(
        name=model.name,
        folder=model.folder,
        resource_type=model.resource_type,
        delivery_type=model.delivery_type,
        signed_at=_aware(model.signed_at),
    )


class SqlAlchemyPendingUploadRepository(PendingUploadRepository):
    def __init__(self, session: AsyncSession) -> None:
        self._session = session

    async def add(self, upload: PendingUpload) -> None:
        self._session.add(
            IdentityPendingUploadModel(
                name=upload.name,
                folder=upload.folder,
                resource_type=upload.resource_type,
                delivery_type=upload.delivery_type,
                signed_at=upload.signed_at,
                delete_at=upload.delete_at,
            )
        )
        await self._session.commit()

    async def get_many(self, names: Sequence[str]) -> list[PendingUpload]:
        if not names:
            return []
        result = await self._session.execute(
            select(IdentityPendingUploadModel).where(
                IdentityPendingUploadModel.name.in_(names)
            )
        )
        return [_to_entity(m) for m in result.scalars().all()]

    async def discard(self, names: Sequence[str]) -> None:
        if not names:
            return
        await self._session.execute(
            delete(IdentityPendingUploadModel).where(
                IdentityPendingUploadModel.name.in_(names)
            )
        )
        await self._session.commit()

    async def already_released(self, public_ids: Sequence[str]) -> bool:
        # La cola guarda el archivo como lo trajo el envío (con la carpeta o
        # sin ella); lo que nadie envió entra de las dos formas.
        candidates = {*public_ids, *(upload_name(p) for p in public_ids)}
        if not candidates:
            return False
        stmt = select(EvidenceFileDeletionModel.id).where(
            EvidenceFileDeletionModel.public_id.in_(candidates)
        )
        return (await self._session.execute(stmt.limit(1))).first() is not None

    async def list_due(self, now: datetime, limit: int = 100) -> list[PendingUpload]:
        result = await self._session.execute(
            select(IdentityPendingUploadModel)
            .where(IdentityPendingUploadModel.delete_at <= now)
            .order_by(IdentityPendingUploadModel.delete_at)
            .limit(limit)
        )
        return [_to_entity(m) for m in result.scalars().all()]

    async def is_referenced(self, upload: PendingUpload) -> bool:
        stmt = select(IdentityEvidenceModel.id).where(
            IdentityEvidenceModel.file_public_id.in_(upload.public_ids())
        )
        return (await self._session.execute(stmt.limit(1))).first() is not None

    async def release(self, upload: PendingUpload, now: datetime) -> None:
        queue_file_deletions(self._session, upload.files(), now)
        await self._session.execute(
            delete(IdentityPendingUploadModel).where(
                IdentityPendingUploadModel.name == upload.name
            )
        )
        await self._session.commit()

    async def next_delete_at(self) -> datetime | None:
        result = await self._session.execute(
            select(func.min(IdentityPendingUploadModel.delete_at))
        )
        value = result.scalar_one_or_none()
        return _aware(value) if value else None


async def record_signed_upload(session: AsyncSession, signed: dict[str, str]) -> None:
    """Anota una subida de documento recién firmada (`sign_upload`): el
    nombre y la carpeta son los que viajan dentro de la firma."""
    await SqlAlchemyPendingUploadRepository(session).add(
        PendingUpload(
            name=signed["public_id"],
            folder=signed["folder"],
            resource_type=_RESOURCE_TYPE,
            delivery_type=signed["type"],
            signed_at=_ahora(),
        )
    )


async def run_unsent_upload_cleanup(
    sessions: async_sessionmaker[AsyncSession] | None = None,
    now: datetime | None = None,
) -> datetime | None:
    """Chequeo del scheduler. Devuelve cuándo vence la próxima subida sin
    enviar (naive UTC, como el resto de los chequeos) o `None` si no queda
    ninguna. Los parámetros son para los tests."""
    async with (sessions or AsyncSessionLocal)() as session:
        report: UnsentUploadReport = await UnsentUploadCleaner(
            SqlAlchemyPendingUploadRepository(session)
        ).run(now)
    if report.released or report.kept:
        logger.info(
            "verification.unsent_uploads_released",
            extra={"released": report.released, "kept": report.kept},
        )
    return naive(report.next_delete_at) if report.next_delete_at else None
