"""Puertos (interfaces) del dominio de verificación de identidad.

Las capas de aplicación dependen de estas abstracciones; la infraestructura las
implementa con SQLAlchemy. El claim es la raíz del agregado: se persiste con
sus evidencias.
"""

from abc import ABC, abstractmethod
from collections.abc import Sequence
from dataclasses import dataclass
from datetime import datetime
from uuid import UUID

from app.modules.verification.domain.reminders import DueBusinessReminder
from app.modules.verification.domain.entities import Claim, EvidenceFileDeletion
from app.modules.verification.domain.unsent_uploads import PendingUpload
from app.modules.verification.domain.value_objects import ClaimType, EvidenceFile


@dataclass(frozen=True)
class PendingSummary:
    """La cola de revisión en números."""

    total: int
    waiting_application: int
    oldest_submitted_at: datetime | None
    # Cuántas pasaron el plazo de revisión (`domain/review_deadline.py`).
    overdue: int = 0


class BusinessReminderQueue(ABC):
    """A qué comercios les toca un recordatorio de la constancia (ADR-0065)."""

    @abstractmethod
    async def list_due(self, *, now: datetime, limit: int) -> list[DueBusinessReminder]:
        """Cuentas de comercio activas, con el perfil creado, sin negocio
        verificado y sin una constancia esperando revisión, a las que les
        toca el primero o el segundo. Los perfiles más viejos primero."""


class ClaimRepository(ABC):
    """Persistencia de claims (con sus evidencias como parte del agregado).

    `add` y `update` también guardan `claim.files_to_delete` en la cola de
    borrado, **en el mismo commit** que el claim: si se guarda la purga del
    puntero, se guarda el pedido de borrar el archivo (ADR-0021)."""

    @abstractmethod
    async def add(self, claim: Claim) -> Claim:
        """Crea el claim. Si el sujeto ya tiene uno de ese tipo (carrera entre
        dos envíos), deja la sesión usable y levanta `ClaimAlreadyExistsError`."""

    @abstractmethod
    async def update(self, claim: Claim) -> Claim: ...

    @abstractmethod
    async def get_by_id(self, claim_id: UUID) -> Claim | None: ...

    @abstractmethod
    async def get_for_user(
        self, user_id: UUID, claim_type: ClaimType
    ) -> Claim | None:
        """Devuelve el claim de ese tipo para el sujeto, o None si no existe."""

    @abstractmethod
    async def list_for_user(self, user_id: UUID) -> list[Claim]:
        """Todos los claims del sujeto (para calcular su nivel de garantía)."""

    @abstractmethod
    async def queue_file_deletions(self, files: list[EvidenceFile]) -> list[UUID]:
        """Manda a la cola de borrado archivos que ningún claim apunta (un
        envío que no se guardó) y devuelve los ids de los pedidos."""

    @abstractmethod
    async def get_by_evidence_id(self, evidence_id: UUID) -> Claim | None:
        """El claim dueño de esa evidencia, o None si no existe."""

    @abstractmethod
    async def list_pending(
        self,
        *,
        limit: int | None = None,
        offset: int = 0,
        claim_types: list[ClaimType] | None = None,
    ) -> list[Claim]:
        """Cola de revisión: claims en estado PENDIENTE (con sus evidencias).

        Primero quienes tienen una postulación esperando respuesta
        (`Claim.waiting_application`), y dentro de cada grupo el envío más
        viejo. `claim_types` acota a esos tipos."""

    @abstractmethod
    async def identity_holding_up_a_shift(self, user_id: UUID) -> Claim | None:
        """La identidad de esa persona si está en revisión y además tiene una
        postulación esperando respuesta: sin el sello el comercio no la puede
        elegir. `None` si no frena nada."""

    @abstractmethod
    async def pending_summary(
        self,
        claim_types: list[ClaimType] | None = None,
        *,
        overdue_before: datetime | None = None,
    ) -> "PendingSummary":
        """Tamaño de la cola, sin traerla. `claim_types` acota a esos tipos.
        Con `overdue_before`, cuenta además como vencidas las enviadas hasta
        ese instante."""

    @abstractmethod
    async def verified_user_ids(
        self, user_ids: list[UUID], claim_type: ClaimType
    ) -> set[UUID]:
        """De los `user_ids` dados, cuáles tienen un claim VERIFICADA de ese
        tipo. Consulta batch para que los consumidores (perfil público, cola
        de candidatos) no hagan N+1."""

    @abstractmethod
    async def submitted_user_ids(
        self, user_ids: Sequence[UUID], claim_type: ClaimType
    ) -> set[UUID]:
        """De los `user_ids` dados, cuáles alguna vez enviaron ese claim a
        revisión (tiene `submitted_at`), esté hoy pendiente, verificado,
        rechazado o vencido. Una consulta; es un paso del embudo de admin."""


class EvidenceLinkSigner(ABC):
    """Arma un link para ver el archivo privado de una evidencia, que deja de
    andar en `expires_at` (ADR-0021). El adaptador es Cloudinary; el dominio
    sólo sabe que existe un link que vence."""

    @abstractmethod
    def link_for(self, file: EvidenceFile, expires_at: datetime) -> str: ...


class EvidenceFileDeletionRepository(ABC):
    """Cola de archivos de evidencia que hay que borrar del storage
    (ADR-0021). La llenan las decisiones (vía `ClaimRepository`); la vacía
    `EvidenceFileCleaner`."""

    @abstractmethod
    async def list_due(
        self, now: datetime, ids: list[UUID] | None = None, limit: int = 100
    ) -> list[EvidenceFileDeletion]:
        """Los pendientes cuyo `next_attempt_at` ya llegó (sólo esos `ids`,
        si se pasan), los más viejos primero."""

    @abstractmethod
    async def next_attempt_at(self) -> datetime | None:
        """El `next_attempt_at` más temprano de los pendientes, o None si no
        queda ninguno."""

    @abstractmethod
    async def mark_deleted(self, deletion_id: UUID, now: datetime) -> None:
        """El storage confirmó el borrado: el pedido sale de la cola, pero la
        fila queda como constancia (`deleted_at`). Así se sabe que ese
        archivo ya se mandó a borrar y nadie lo puede volver a poner (un
        formulario viejo con un CV que la persona ya cambió, 2026-11-19)."""

    @abstractmethod
    async def was_requested(self, public_id: str) -> bool:
        """¿Ese archivo ya se mandó a borrar (pendiente o ya borrado)?"""

    @abstractmethod
    async def save_failure(self, deletion: EvidenceFileDeletion) -> None:
        """Guarda el intento fallido (`attempts`, `last_error`,
        `next_attempt_at`)."""


class PendingUploadRepository(ABC):
    """Las subidas que el servidor firmó y todavía nadie envió
    (`domain/unsent_uploads.py`). Una fila vive como mucho un día: sale
    cuando la subida se envía a revisión o cuando se manda a borrar."""

    @abstractmethod
    async def add(self, upload: PendingUpload) -> None:
        """Anota una subida recién firmada."""

    @abstractmethod
    async def get_many(self, names: Sequence[str]) -> list[PendingUpload]:
        """Las que siguen anotadas, de esos nombres."""

    @abstractmethod
    async def discard(self, names: Sequence[str]) -> None:
        """Ya forman parte de un envío (o ya no hay nada que cuidar): se
        dejan de seguir. No borra ningún archivo."""

    @abstractmethod
    async def already_released(self, public_ids: Sequence[str]) -> bool:
        """¿Alguno de esos archivos ya se mandó a borrar?"""

    @abstractmethod
    async def list_due(self, now: datetime, limit: int = 100) -> list[PendingUpload]:
        """Las que ya cumplieron su plazo sin enviarse, las más viejas primero."""

    @abstractmethod
    async def is_referenced(self, upload: PendingUpload) -> bool:
        """¿Alguna evidencia guardada apunta a ese archivo? Si es así se
        envió, aunque la fila haya quedado."""

    @abstractmethod
    async def release(self, upload: PendingUpload, now: datetime) -> None:
        """Manda el archivo a la cola de borrado y deja de seguirlo, en el
        mismo commit."""

    @abstractmethod
    async def next_delete_at(self) -> datetime | None:
        """Cuándo vence la próxima, o None si no queda ninguna."""


class EvidenceFileStorage(ABC):
    """Donde viven los archivos de las evidencias. El adaptador es
    Cloudinary; el dominio sólo sabe que se pueden borrar."""

    @abstractmethod
    async def delete(self, file: EvidenceFile) -> None:
        """Borra el archivo. Que ya no exista cuenta como borrado (no lanza).
        Lanza si no se pudo (red, credenciales, error del storage)."""
