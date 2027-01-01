"""DTOs de la capa de aplicación de verificación de identidad.

Separan lo que la app devuelve de las entidades de dominio y de los schemas
HTTP. En particular, `IdentitySummary` es lo que ve el propio usuario / un
comercio: nunca incluye punteros a evidencias (DNI/selfie)."""

from dataclasses import dataclass
from datetime import datetime
from uuid import UUID

from app.modules.verification.domain.value_objects import (
    AssuranceLevel,
    ClaimStatus,
    ClaimType,
    ConfidenceLevel,
    EvidenceType,
)


@dataclass
class ClaimSummary:
    claim_type: ClaimType
    status: ClaimStatus
    confidence: ConfidenceLevel | None
    decided_at: datetime | None
    rejection_reason: str | None
    # Sigue en revisión y ya pasó el plazo que se le dijo a la persona
    # (`domain/review_deadline.py`): la pantalla lo avisa en vez de repetir
    # «hasta 48 horas hábiles».
    review_overdue: bool = False


@dataclass
class IdentitySummary:
    """Estado de identidad de un sujeto. Sin datos sensibles: sólo el nivel de
    garantía agregado, el flag visible y el estado de cada claim."""

    user_id: UUID
    assurance_level: AssuranceLevel
    identidad_verificada: bool
    claims: list[ClaimSummary]


@dataclass
class PendingEvidenceItem:
    """Evidencia de la cola del admin. Sin URL (ADR-0021): el admin pide un
    link que vence con `evidence_id` (`VerificationService.evidence_link`)."""

    evidence_id: UUID
    evidence_type: EvidenceType
    available: bool


@dataclass
class EvidenceLink:
    """Link para ver una evidencia. `expires_at` es `None` sólo para las
    evidencias viejas todavía públicas (antes de correr la migración)."""

    url: str
    expires_at: datetime | None


@dataclass
class PendingClaimItem:
    claim_id: UUID
    user_id: UUID
    claim_type: ClaimType
    submitted_at: datetime | None
    evidences: list[PendingEvidenceItem]
    # Tiene una postulación esperando respuesta: va primero en la cola.
    waiting_application: bool = False
    # Plazo de revisión (`domain/review_deadline.py`): cuándo vence y si ya
    # venció.
    review_due_at: datetime | None = None
    overdue: bool = False


@dataclass
class FileCleanupReport:
    """Resultado de una pasada de `EvidenceFileCleaner` (ADR-0021).
    `next_attempt_at` es cuándo toca el próximo reintento, si queda algo."""

    deleted: int
    failed: int
    next_attempt_at: datetime | None


@dataclass
class UnsentUploadReport:
    """Resultado de una pasada de `UnsentUploadCleaner`: cuántas subidas sin
    enviar se mandaron a borrar, cuántas resultaron enviadas y cuándo vence
    la próxima."""

    released: int
    kept: int
    next_delete_at: datetime | None
