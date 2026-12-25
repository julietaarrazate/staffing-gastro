"""Adaptadores SQLAlchemy de `ClaimRepository` y de la cola de borrado.

Mapea el agregado `Claim` (con sus `Evidence`) a/desde las tablas
`identity_claims` / `identity_evidences`, y los archivos que una decisión
manda a borrar a `identity_evidence_file_deletions` (ADR-0021).
"""

import logging
from collections.abc import Sequence
from datetime import UTC, datetime
from uuid import UUID

from sqlalchemy import case, exists, func, or_, select, update
from sqlalchemy.exc import IntegrityError
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.chunks import chunks
from app.core.cloudinary import (
    delivery_url_cloud,
    is_image_upload_of,
    parse_cloudinary_url,
)
from app.core.config import settings
from app.core.row_state import unchanged_since_read
from app.modules.application.domain.value_objects import ApplicationStatus
from app.modules.application.infrastructure.models import ShiftApplicationModel
from app.modules.company.infrastructure.models import CompanyProfileModel
from app.modules.worker.infrastructure.models import WorkerProfileModel

from app.modules.verification.domain.entities import (
    Claim,
    Evidence,
    EvidenceFileDeletion,
)
from app.modules.verification.domain.exceptions import (
    ClaimAlreadyExistsError,
    ClaimChangedError,
)
from app.modules.verification.domain.repositories import (
    ClaimRepository,
    EvidenceFileDeletionRepository,
    PendingSummary,
)
from app.modules.verification.domain.value_objects import (
    ClaimStatus,
    ClaimType,
    ConfidenceLevel,
    EvidenceFile,
    EvidenceType,
    VerificationMethod,
)
from app.modules.verification.infrastructure.models import (
    EvidenceFileDeletionModel,
    IdentityClaimModel,
    IdentityEvidenceModel,
)

logger = logging.getLogger(__name__)


def _file_to_entity(model: IdentityEvidenceModel) -> EvidenceFile | None:
    if not model.file_public_id:
        return None
    return EvidenceFile(
        public_id=model.file_public_id,
        resource_type=model.file_resource_type or "image",
        format=model.file_format or "",
        delivery_type=model.file_delivery_type or "private",
    )


def _evidence_to_entity(model: IdentityEvidenceModel) -> Evidence:
    return Evidence(
        id=model.id,
        evidence_type=EvidenceType(model.evidence_type),
        method=VerificationMethod(model.method),
        data_url=model.data_url,
        file=_file_to_entity(model),
        data_purged=model.data_purged,
        created_at=model.created_at,
    )


def _persisted_state(status: str, submitted_at: datetime | None) -> dict:
    """La «versión» del claim: estado y envío (ver `Claim.persisted_state`)."""
    return {"status": status, "submitted_at": submitted_at}


def _to_entity(model: IdentityClaimModel) -> Claim:
    return Claim(
        id=model.id,
        user_id=model.user_id,
        claim_type=ClaimType(model.claim_type),
        status=ClaimStatus(model.status),
        confidence=ConfidenceLevel(model.confidence) if model.confidence else None,
        method=VerificationMethod(model.method) if model.method else None,
        evidences=[_evidence_to_entity(e) for e in model.evidences],
        submitted_at=model.submitted_at,
        decided_at=model.decided_at,
        reviewed_by=model.reviewed_by,
        rejection_reason=model.rejection_reason,
        expires_at=model.expires_at,
        verified_name=model.verified_name,
        created_at=model.created_at,
        updated_at=model.updated_at,
        persisted_state=_persisted_state(model.status, model.submitted_at),
    )


def _claim_values(claim: Claim) -> dict:
    return {
        "status": claim.status.value,
        "confidence": claim.confidence.value if claim.confidence else None,
        "method": claim.method.value if claim.method else None,
        "submitted_at": claim.submitted_at,
        "decided_at": claim.decided_at,
        "reviewed_by": claim.reviewed_by,
        "rejection_reason": claim.rejection_reason,
        "expires_at": claim.expires_at,
        "verified_name": claim.verified_name,
    }


def _sync_evidences(model: IdentityClaimModel, claim: Claim) -> None:
    """Reemplaza las evidencias del modelo por las de la entidad (delete-orphan
    se encarga de borrar las que ya no están: p. ej. un reenvío)."""
    model.evidences = [
        IdentityEvidenceModel(
            id=evidence.id,
            claim_id=claim.id,
            evidence_type=evidence.evidence_type.value,
            method=evidence.method.value,
            data_url=evidence.data_url,
            file_public_id=evidence.file.public_id if evidence.file else None,
            file_resource_type=evidence.file.resource_type if evidence.file else None,
            file_format=evidence.file.format if evidence.file else None,
            file_delivery_type=evidence.file.delivery_type if evidence.file else None,
            data_purged=evidence.data_purged,
        )
        for evidence in claim.evidences
    ]


def _deletion_to_model(deletion: EvidenceFileDeletion) -> EvidenceFileDeletionModel:
    return EvidenceFileDeletionModel(
        id=deletion.id,
        public_id=deletion.file.public_id,
        resource_type=deletion.file.resource_type,
        file_format=deletion.file.format,
        delivery_type=deletion.file.delivery_type,
        requested_at=deletion.requested_at,
        next_attempt_at=deletion.next_attempt_at,
        attempts=deletion.attempts,
        last_error=deletion.last_error,
    )


def _deletion_to_entity(model: EvidenceFileDeletionModel) -> EvidenceFileDeletion:
    return EvidenceFileDeletion(
        id=model.id,
        file=EvidenceFile(
            public_id=model.public_id,
            resource_type=model.resource_type,
            format=model.file_format,
            delivery_type=model.delivery_type,
        ),
        requested_at=model.requested_at,
        next_attempt_at=model.next_attempt_at,
        attempts=model.attempts,
        last_error=model.last_error,
    )


def _waiting_application():
    """¿La persona del claim tiene una postulación esperando respuesta? Sin el
    sello el comercio no la puede elegir (verificación obligatoria): esos
    pedidos son los que frenan un turno."""
    return exists(
        select(ShiftApplicationModel.id)
        .join(
            WorkerProfileModel,
            WorkerProfileModel.id == ShiftApplicationModel.worker_profile_id,
        )
        .where(
            WorkerProfileModel.user_id == IdentityClaimModel.user_id,
            ShiftApplicationModel.status == ApplicationStatus.PENDIENTE.value,
        )
    )


class SqlAlchemyClaimRepository(ClaimRepository):
    def __init__(self, session: AsyncSession) -> None:
        self._session = session

    def _stage_file_deletions(self, claim: Claim) -> None:
        """Los archivos que la operación mandó a borrar entran a la cola en el
        mismo commit que la purga del puntero (ADR-0021), por la misma puerta
        que el resto (`add_pending`)."""
        SqlAlchemyEvidenceFileDeletionRepository(self._session).add_pending(
            claim.files_to_delete
        )

    async def _exists(self, user_id: UUID, claim_type: ClaimType) -> bool:
        stmt = select(IdentityClaimModel.id).where(
            IdentityClaimModel.user_id == user_id,
            IdentityClaimModel.claim_type == claim_type.value,
        )
        return (await self._session.execute(stmt)).first() is not None

    async def add(self, claim: Claim) -> Claim:
        model = IdentityClaimModel(
            id=claim.id,
            user_id=claim.user_id,
            claim_type=claim.claim_type.value,
            **_claim_values(claim),
        )
        _sync_evidences(model, claim)
        self._session.add(model)
        self._stage_file_deletions(claim)
        try:
            await self._session.commit()
        except IntegrityError:
            await self._session.rollback()
            # Sólo el choque de `uq_identity_claim_user_type` es un error del
            # dominio; cualquier otra violación (p. ej. un usuario inexistente)
            # sigue subiendo tal cual.
            if not await self._exists(claim.user_id, claim.claim_type):
                raise
            raise ClaimAlreadyExistsError(str(claim.user_id)) from None
        await self._session.refresh(model)
        return _to_entity(model)

    async def update(self, claim: Claim) -> Claim:
        """Guarda el claim sólo si en la base sigue como se leyó (estado y
        envío, `Claim.persisted_state`): `UPDATE … WHERE status = <leído> AND
        submitted_at = <leído>`. Si afectó 0 filas, otro guardado entró en el
        medio (un reenvío, otra decisión): no se guarda nada y
        `ClaimChangedError` (ESC-01).

        La fila del claim va primero: en Postgres queda bloqueada hasta el
        commit, así que un reenvío simultáneo espera, vuelve a evaluar su
        propia condición y pierde; nunca se mezclan las evidencias de los
        dos. Recién después se reemplazan las evidencias y se encola el
        borrado de archivos, en el mismo commit."""
        if claim.persisted_state is None:
            raise ValueError("El claim no se leyó de la base")
        result = await self._session.execute(
            update(IdentityClaimModel)
            .where(
                IdentityClaimModel.id == claim.id,
                *unchanged_since_read(IdentityClaimModel, claim.persisted_state),
            )
            .values(**_claim_values(claim))
            .execution_options(synchronize_session=False)
        )
        if result.rowcount != 1:
            await self._session.rollback()
            raise ClaimChangedError(str(claim.id))
        model = await self._session.get(
            IdentityClaimModel, claim.id, populate_existing=True
        )
        _sync_evidences(model, claim)
        self._stage_file_deletions(claim)
        await self._session.commit()
        await self._session.refresh(model)
        claim.persisted_state = _persisted_state(model.status, model.submitted_at)
        return _to_entity(model)

    async def get_by_id(self, claim_id: UUID) -> Claim | None:
        # Siempre de la base: la copia del identity map puede ser de antes de
        # un reenvío (ADR-0016 vio lo mismo con el turno).
        model = await self._session.get(
            IdentityClaimModel, claim_id, populate_existing=True
        )
        return _to_entity(model) if model else None

    async def get_for_user(
        self, user_id: UUID, claim_type: ClaimType
    ) -> Claim | None:
        stmt = select(IdentityClaimModel).where(
            IdentityClaimModel.user_id == user_id,
            IdentityClaimModel.claim_type == claim_type.value,
        )
        result = await self._session.execute(stmt)
        model = result.scalar_one_or_none()
        return _to_entity(model) if model else None

    async def list_for_user(self, user_id: UUID) -> list[Claim]:
        stmt = select(IdentityClaimModel).where(IdentityClaimModel.user_id == user_id)
        result = await self._session.execute(stmt)
        return [_to_entity(m) for m in result.scalars().all()]

    async def queue_file_deletions(self, files: list[EvidenceFile]) -> list[UUID]:
        # La misma puerta que el CV (`queue_file_deletions`, sin commit); acá
        # confirma porque el envío que se descarta no guarda nada más.
        ids = queue_file_deletions(self._session, files)
        await self._session.commit()
        return ids

    async def get_by_evidence_id(self, evidence_id: UUID) -> Claim | None:
        stmt = select(IdentityEvidenceModel.claim_id).where(
            IdentityEvidenceModel.id == evidence_id
        )
        claim_id = (await self._session.execute(stmt)).scalar_one_or_none()
        return await self.get_by_id(claim_id) if claim_id else None

    async def list_pending(
        self,
        *,
        limit: int | None = None,
        offset: int = 0,
        claim_types: list[ClaimType] | None = None,
    ) -> list[Claim]:
        waiting = _waiting_application()
        stmt = (
            select(IdentityClaimModel, waiting.label("waiting"))
            .where(IdentityClaimModel.status == ClaimStatus.PENDIENTE.value)
            # Primero quien tiene una postulación esperando; después, por
            # orden de llegada. El id desempata para que las páginas no se
            # pisen cuando dos envíos tienen la misma fecha.
            .order_by(
                case((waiting, 0), else_=1),
                IdentityClaimModel.submitted_at,
                IdentityClaimModel.id,
            )
        )
        if claim_types is not None:
            stmt = stmt.where(
                IdentityClaimModel.claim_type.in_([t.value for t in claim_types])
            )
        if limit is not None:
            stmt = stmt.limit(limit).offset(offset)
        claims = []
        for model, is_waiting in (await self._session.execute(stmt)).all():
            claim = _to_entity(model)
            claim.waiting_application = bool(is_waiting)
            claims.append(claim)
        return claims

    async def identity_holding_up_a_shift(self, user_id: UUID) -> Claim | None:
        model = await self._session.scalar(
            select(IdentityClaimModel).where(
                IdentityClaimModel.user_id == user_id,
                IdentityClaimModel.claim_type == ClaimType.DOCUMENTO_VERIFICADO.value,
                IdentityClaimModel.status == ClaimStatus.PENDIENTE.value,
                _waiting_application(),
            )
        )
        return _to_entity(model) if model is not None else None

    async def pending_summary(
        self,
        claim_types: list[ClaimType] | None = None,
        *,
        overdue_before: datetime | None = None,
    ) -> PendingSummary:
        pending = IdentityClaimModel.status == ClaimStatus.PENDIENTE.value
        if claim_types is not None:
            pending = pending & IdentityClaimModel.claim_type.in_(
                [t.value for t in claim_types]
            )
        total, oldest = (
            await self._session.execute(
                select(func.count(), func.min(IdentityClaimModel.submitted_at)).where(pending)
            )
        ).one()
        waiting = await self._session.scalar(
            select(func.count())
            .select_from(IdentityClaimModel)
            .where(pending, _waiting_application())
        )
        overdue = 0
        if overdue_before is not None:
            overdue = await self._session.scalar(
                select(func.count())
                .select_from(IdentityClaimModel)
                .where(pending, IdentityClaimModel.submitted_at <= overdue_before)
            )
        return PendingSummary(
            total=total or 0,
            waiting_application=waiting or 0,
            oldest_submitted_at=oldest,
            overdue=overdue or 0,
        )

    async def verified_user_ids(
        self, user_ids: list[UUID], claim_type: ClaimType
    ) -> set[UUID]:
        found: set[UUID] = set()
        for chunk in chunks(user_ids):
            stmt = select(IdentityClaimModel.user_id).where(
                IdentityClaimModel.user_id.in_(chunk),
                IdentityClaimModel.claim_type == claim_type.value,
                IdentityClaimModel.status == ClaimStatus.VERIFICADA.value,
            )
            found |= {row[0] for row in (await self._session.execute(stmt)).all()}
        return found

    async def submitted_user_ids(
        self, user_ids: Sequence[UUID], claim_type: ClaimType
    ) -> set[UUID]:
        found: set[UUID] = set()
        for chunk in chunks(user_ids):
            result = await self._session.execute(
                select(IdentityClaimModel.user_id).where(
                    IdentityClaimModel.user_id.in_(chunk),
                    IdentityClaimModel.claim_type == claim_type.value,
                    IdentityClaimModel.submitted_at.is_not(None),
                )
            )
            found |= {row[0] for row in result.all()}
        return found

    async def set_verified_name(self, user_id: UUID, full_name: str) -> None:
        """La admin corrigió el nombre de una persona ya verificada: el nombre
        asentado en sus claims de persona aprobados lo acompaña."""
        await self._session.execute(
            update(IdentityClaimModel)
            .where(
                IdentityClaimModel.user_id == user_id,
                IdentityClaimModel.status == ClaimStatus.VERIFICADA.value,
                IdentityClaimModel.claim_type != ClaimType.NEGOCIO_VERIFICADO.value,
            )
            .values(verified_name=full_name)
        )
        await self._session.commit()


def queue_file_deletions(
    session: AsyncSession, files: list[EvidenceFile], now: datetime | None = None
) -> list[UUID]:
    """La puerta de la cola de borrado para archivos sueltos: el CV que se
    cambió o se sacó, o los archivos de un envío de verificación que no se
    guardó. Los pedidos entran pendientes (`deleted_at` vacío) en la sesión
    de quien llama y se confirman con su commit; devuelve los ids para
    `delete_released_files` después de responder. Las decisiones sobre un
    claim usan `add_pending` directo, con los pedidos que ya armó el dominio."""
    now = now or datetime.now(UTC)
    deletions = [EvidenceFileDeletion.request(file, now) for file in files]
    SqlAlchemyEvidenceFileDeletionRepository(session).add_pending(deletions)
    return [deletion.id for deletion in deletions]


async def _used_by_another_account(
    session: AsyncSession, public_id: str, owner_id: UUID
) -> bool:
    """¿El perfil de otra cuenta muestra esta imagen? Se compara el archivo y
    no la dirección entera: la misma imagen puede estar guardada con otra
    versión (`v123`) o con otra extensión."""
    name = f"/{public_id}"
    for model, columns in (
        (WorkerProfileModel, (WorkerProfileModel.photo_url,)),
        (CompanyProfileModel, (CompanyProfileModel.logo_url, CompanyProfileModel.cover_photo_url)),
    ):
        shown = or_(
            *(column.contains(f"{name}.", autoescape=True) for column in columns),
            *(column.endswith(name, autoescape=True) for column in columns),
        )
        found = await session.execute(
            select(model.id).where(model.user_id != owner_id, shown).limit(1)
        )
        if found.first() is not None:
            return True
    return False


async def queue_image_url_deletions(
    session: AsyncSession, owner_id: UUID, urls: list[str | None]
) -> list[UUID]:
    """Manda a la cola de borrado las imágenes del perfil de `owner_id`, que se
    da de baja (foto, logo, foto del local), a partir de su URL. Sin commit,
    como `queue_file_deletions`.

    Sólo las que están en el Cloudinary de Oído (una URL de otro lado, como un
    avatar de Google o una imagen de ejemplo, no es nuestra para borrar) y son
    suyas: las que llevan su marca (`is_image_upload_of`). Las subidas antes
    del 2026-12-24 no tienen marca; ésas se borran si ninguna otra cuenta las
    muestra. Si alguna la muestra, queda en el registro para mirarla a mano."""
    files: list[EvidenceFile] = []
    for url in urls:
        if not url or not settings.cloudinary_cloud_name:
            continue
        if delivery_url_cloud(url) != settings.cloudinary_cloud_name:
            continue
        parsed = parse_cloudinary_url(url)
        if parsed is None:
            continue
        if not is_image_upload_of(parsed.public_id, owner_id) and await _used_by_another_account(
            session, parsed.public_id, owner_id
        ):
            logger.warning("baja: otra cuenta muestra la imagen %s, no se borra", parsed.public_id)
            continue
        files.append(
            EvidenceFile(
                public_id=parsed.public_id,
                resource_type=parsed.resource_type,
                format=parsed.format,
                delivery_type=parsed.type,
            )
        )
    return queue_file_deletions(session, files) if files else []


class SqlAlchemyEvidenceFileDeletionRepository(EvidenceFileDeletionRepository):
    def __init__(self, session: AsyncSession) -> None:
        self._session = session

    def add_pending(self, deletions: list[EvidenceFileDeletion]) -> None:
        """Suma pedidos a la cola SIN commitear: entran con el próximo commit
        de la sesión, el de quien los pidió (el CV del trabajador, ADR-0021
        actualización 2026-11-19). Si eso no se guarda, no se borra nada."""
        self._session.add_all(_deletion_to_model(d) for d in deletions)

    async def list_due(
        self, now: datetime, ids: list[UUID] | None = None, limit: int = 100
    ) -> list[EvidenceFileDeletion]:
        if ids is not None and not ids:
            return []
        conditions = [
            EvidenceFileDeletionModel.deleted_at.is_(None),
            EvidenceFileDeletionModel.next_attempt_at <= now,
        ]
        if ids is not None:
            conditions.append(EvidenceFileDeletionModel.id.in_(ids))
        stmt = (
            select(EvidenceFileDeletionModel)
            .where(*conditions)
            .order_by(EvidenceFileDeletionModel.requested_at)
            .limit(limit)
        )
        result = await self._session.execute(stmt)
        return [_deletion_to_entity(m) for m in result.scalars().all()]

    async def next_attempt_at(self) -> datetime | None:
        result = await self._session.execute(
            select(func.min(EvidenceFileDeletionModel.next_attempt_at)).where(
                EvidenceFileDeletionModel.deleted_at.is_(None)
            )
        )
        return result.scalar_one_or_none()

    async def mark_deleted(self, deletion_id: UUID, now: datetime) -> None:
        await self._session.execute(
            update(EvidenceFileDeletionModel)
            .where(EvidenceFileDeletionModel.id == deletion_id)
            .values(deleted_at=now, last_error=None)
        )
        await self._session.commit()

    async def was_requested(self, public_id: str) -> bool:
        stmt = select(EvidenceFileDeletionModel.id).where(
            EvidenceFileDeletionModel.public_id == public_id
        )
        return (await self._session.execute(stmt.limit(1))).first() is not None

    async def save_failure(self, deletion: EvidenceFileDeletion) -> None:
        model = await self._session.get(EvidenceFileDeletionModel, deletion.id)
        # Otra pasada (después de responder o el scheduler) ya confirmó el
        # borrado y lo marcó con `deleted_at`: el fallo de ésta no lo vuelve a
        # poner pendiente ni le deja un error. (`None` ya no pasa: las filas
        # no se borran, salvo a mano.)
        if model is None or model.deleted_at is not None:
            return
        model.attempts = deletion.attempts
        model.last_error = deletion.last_error
        model.next_attempt_at = deletion.next_attempt_at
        await self._session.commit()
