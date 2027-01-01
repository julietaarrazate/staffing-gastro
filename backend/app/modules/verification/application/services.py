"""Casos de uso del dominio de verificación de identidad (ADR-0010).

Orquesta sobre el puerto `ClaimRepository`. En F1 el único método de
verificación es `admin_manual`: el trabajador presenta DNI + selfie
(`documento_verificado`) y un admin lo aprueba o rechaza. El nivel de garantía
resultante se calcula agregando los claims (dominio puro).

Al decidir, los archivos de la evidencia se borran del storage después de
responder (`EvidenceFileCleaner`, ADR-0021 «Borrado al decidir»).
"""

import logging
from collections.abc import Awaitable, Callable
from datetime import datetime, timedelta, timezone
from uuid import UUID

from app.core.dt import naive
from app.core.reloj import despertar_reloj
from app.core.tz import now_art

from app.modules.notification.domain.admin_alerts import AdminAlert, AdminAlertKind, AdminAlerts
from app.modules.verification.application.dtos import (
    ClaimSummary,
    EvidenceLink,
    FileCleanupReport,
    IdentitySummary,
    UnsentUploadReport,
    PendingClaimItem,
    PendingEvidenceItem,
)
from app.modules.verification.domain.entities import Claim, Evidence
from app.modules.verification.domain.exceptions import (
    ClaimAlreadyExistsError,
    ClaimAlreadyVerifiedError,
    ClaimChangedError,
    ReviewedNameChangedError,
    ClaimNotFoundError,
    ClaimNotPendingError,
    EvidenceNotFoundError,
    UploadExpiredError,
)
from app.modules.verification.domain.review_deadline import (
    is_review_overdue,
    review_due_at,
    review_overdue_cutoff,
)
from app.modules.verification.domain.repositories import (
    ClaimRepository,
    EvidenceFileDeletionRepository,
    EvidenceFileStorage,
    EvidenceLinkSigner,
    PendingSummary,
    PendingUploadRepository,
)
from app.modules.verification.domain.unsent_uploads import upload_name
from app.modules.verification.domain.services import (
    compute_assurance_level,
    has_verified_identity,
)
from app.modules.verification.domain.value_objects import (
    ClaimStatus,
    ClaimType,
    EvidenceFile,
    EvidenceType,
    VerificationMethod,
)

# Cuánto dura el link de una evidencia privada (ADR-0021).
EVIDENCE_LINK_TTL = timedelta(minutes=5)

# Cuántas veces un envío relee y se vuelve a aplicar si otro guardado le ganó
# (un envío simultáneo o una decisión del admin).
CLAIM_SUBMIT_ATTEMPTS = 3

# Desde cuántos intentos fallidos un borrado deja de ser un aviso y pasa a
# error (llega a Sentry): con los reintentos espaciados, unas 4 horas.
FILE_DELETION_ALERT_ATTEMPTS = 5

logger = logging.getLogger(__name__)


def _now() -> datetime:
    """Timestamp de auditoría en UTC (constancia de la decisión: las fechas de auditoría van en UTC a propósito, distinto de las de negocio)."""
    return datetime.now(timezone.utc)


class VerificationService:
    def __init__(
        self,
        claims: ClaimRepository,
        link_signer: EvidenceLinkSigner | None = None,
        delete_files_later: Callable[[list[UUID]], None] | None = None,
        admin_alerts: AdminAlerts | None = None,
        uploads: PendingUploadRepository | None = None,
    ) -> None:
        """`delete_files_later` recibe los ids de la cola de borrado que dejó
        una decisión o un reenvío, y los borra después de responder
        (`EvidenceFileCleaner.run`, con su propia sesión). Sin él quedan en
        la cola y los borra el scheduler. `admin_alerts`: le avisa a la
        administración de una identidad que frena un turno. `uploads`: las
        subidas que todavía nadie envió (`domain/unsent_uploads.py`)."""
        self._admin_alerts = admin_alerts
        self._uploads = uploads
        self._claims = claims
        self._link_signer = link_signer
        self._delete_files_later = delete_files_later

    async def _save(self, claim: Claim, *, is_new: bool = False) -> Claim:
        """Guarda el claim (con su cola de borrado, en el mismo commit) y deja
        el borrado de los archivos para después de responder: la persona no
        espera al storage, y si el storage falla el claim igual se guarda."""
        saved = await (self._claims.add(claim) if is_new else self._claims.update(claim))
        if claim.files_to_delete and self._delete_files_later is not None:
            self._delete_files_later([d.id for d in claim.files_to_delete])
        return saved

    async def _submit(
        self, user_id: UUID, claim_type: ClaimType, evidences: list[Evidence]
    ) -> Claim:
        """Presenta (o reenvía) evidencia sobre el claim del sujeto, creándolo
        si no existe. Seguro ante repetición: si dos envíos casi simultáneos
        leen «no hay claim» y el segundo alta choca con la restricción única,
        se relee el claim que ganó y se reenvía sobre él por el camino normal
        (a la cola de borrado van sólo los archivos que el envío nuevo
        reemplaza, no los que sigue usando). Lo mismo si otro guardado cambió
        el claim entre la lectura y este (`ClaimChangedError`): se relee y se
        reenvía sobre lo nuevo. Hasta `CLAIM_SUBMIT_ATTEMPTS` intentos.

        Si el claim ya está verificado (también si la aprobación entró en el
        medio), el envío no corresponde: sus archivos ya están subidos y nada
        los apunta, así que van a la cola de borrado (ADR-0021) antes de
        `ClaimAlreadyVerifiedError`.

        Antes que nada, los archivos tienen que seguir existiendo: una subida
        que nadie envió se borra sola al día (`UploadExpiredError`)."""
        await self._ensure_uploads_can_be_sent(evidences)
        for attempt in range(CLAIM_SUBMIT_ATTEMPTS):
            claim = await self._claims.get_for_user(user_id, claim_type)
            is_new = claim is None
            if claim is None:
                claim = Claim(user_id=user_id, claim_type=claim_type)
            try:
                claim.submit(evidences, VerificationMethod.ADMIN_MANUAL, _now())
            except ClaimAlreadyVerifiedError:
                await self._discard_files(evidences)
                raise
            try:
                saved = await self._save(claim, is_new=is_new)
            except (ClaimAlreadyExistsError, ClaimChangedError):
                if attempt == CLAIM_SUBMIT_ATTEMPTS - 1:
                    raise
                continue
            await self._stop_following(evidences)
            return saved
        raise AssertionError("inalcanzable")  # pragma: no cover

    async def _ensure_uploads_can_be_sent(self, evidences: list[Evidence]) -> None:
        """Frena el envío si alguno de sus archivos ya se mandó a borrar, o
        está por borrarse por no haberse enviado a tiempo. Un archivo que
        este servidor no tiene anotado (subido antes de que se anotaran)
        pasa, como siempre."""
        files = [e.file for e in evidences if e.file is not None]
        if self._uploads is None or not files:
            return
        now = _now()
        pending = await self._uploads.get_many([upload_name(f.public_id) for f in files])
        if any(not upload.can_still_be_sent(now) for upload in pending):
            raise UploadExpiredError()
        if await self._uploads.already_released([f.public_id for f in files]):
            raise UploadExpiredError()

    async def _stop_following(self, evidences: list[Evidence]) -> None:
        """Los archivos ya son de un envío guardado (o ya están en la cola de
        borrado): dejan de contar como subidas sin enviar. Si esto falla no
        se pierde nada: antes de borrar, la pasada mira si alguna evidencia
        apunta al archivo."""
        files = [e.file for e in evidences if e.file is not None]
        if self._uploads is None or not files:
            return
        try:
            await self._uploads.discard([upload_name(f.public_id) for f in files])
        except Exception:
            logger.exception(
                "No se pudo dejar de seguir las subidas de un envío guardado; "
                "la pasada las resuelve mirando las evidencias"
            )

    async def _discard_files(self, evidences: list[Evidence]) -> None:
        """Manda a la cola de borrado los archivos de un envío que no se
        guardó (ADR-0021): ya están en el storage y ningún claim los apunta."""
        files = [e.file for e in evidences if e.file is not None]
        if not files:
            return
        ids = await self._claims.queue_file_deletions(files)
        await self._stop_following(evidences)
        if self._delete_files_later is not None:
            self._delete_files_later(ids)
        # Quien llama corta con un error (409), y lo agendado para después de
        # responder no corre cuando el pedido termina así: los archivos quedan
        # en la cola y los borra el reloj. Dormido, no se entera.
        despertar_reloj()

    async def submit_identity_document(
        self,
        user_id: UUID,
        dni_frente: EvidenceFile,
        selfie: EvidenceFile,
        dni_dorso: EvidenceFile | None = None,
    ) -> Claim:
        """El trabajador presenta (o reenvía) su DNI + selfie a revisión.

        Modela un claim `documento_verificado` respaldado por las evidencias
        DNI (frente, y dorso opcional) + selfie. Idempotente sobre el tipo de
        claim: si ya existe uno para el usuario, se reenvía sobre él."""
        evidences = [
            Evidence(
                evidence_type=EvidenceType.DNI_FRENTE,
                method=VerificationMethod.ADMIN_MANUAL,
                file=dni_frente,
            ),
            Evidence(
                evidence_type=EvidenceType.SELFIE,
                method=VerificationMethod.ADMIN_MANUAL,
                file=selfie,
            ),
        ]
        if dni_dorso:
            evidences.insert(
                1,
                Evidence(
                    evidence_type=EvidenceType.DNI_DORSO,
                    method=VerificationMethod.ADMIN_MANUAL,
                    file=dni_dorso,
                ),
            )

        claim = await self._submit(
            user_id, ClaimType.DOCUMENTO_VERIFICADO, evidences
        )
        await self.avisar_si_frena_un_turno(user_id)
        return claim

    async def avisar_si_frena_un_turno(self, user_id: UUID) -> None:
        """Le avisa a la administración que esta identidad no puede esperar: la
        persona ya se postuló y el comercio no la puede elegir sin el sello. Se
        mira en los dos órdenes, al mandar el documento y al postularse, y sale
        una sola vez por envío. Nunca rompe lo que la persona estaba haciendo."""
        if self._admin_alerts is None:
            return
        try:
            claim = await self._claims.identity_holding_up_a_shift(user_id)
        except Exception:
            logger.exception("identidad.aviso_de_postulacion.fallo")
            return
        if claim is None or claim.submitted_at is None:
            return
        await self._admin_alerts.send(
            AdminAlert(
                kind=AdminAlertKind.IDENTIDAD,
                title="Una identidad frena un turno",
                message=(
                    "La persona ya se postuló y el comercio no puede elegirla "
                    "hasta que revises su documento."
                ),
                link="/admin/verificacion",
                about_user_id=user_id,
                once=(
                    f"identidad:{claim.id.hex}:{naive(claim.submitted_at):%Y%m%d%H%M%S}",
                    claim.submitted_at.date(),
                ),
            )
        )

    async def submit_business_document(
        self, user_id: UUID, constancia: EvidenceFile
    ) -> Claim:
        """El comercio presenta (o reenvía) su constancia de AFIP a revisión
        (ADR-0013).

        Es el mismo caso de uso que `submit_identity_document` con otro tipo
        de claim y otra evidencia — el agregado `Claim` ya es genérico por
        `claim_type`, así que no hay nada que redominar: el sujeto sigue
        siendo un `User` (el dueño del comercio), y la máquina de estados,
        la purga de evidencia y la cola del admin se reusan tal cual.

        `user_id` es `CompanyProfile.user_id`, no el id del perfil: el claim
        cuelga del usuario dueño. Es la parte que más fácil se hace mal (ver
        ADR-0013 §4)."""
        evidences = [
            Evidence(
                evidence_type=EvidenceType.CONSTANCIA_CUIT,
                method=VerificationMethod.ADMIN_MANUAL,
                file=constancia,
            )
        ]

        return await self._submit(user_id, ClaimType.NEGOCIO_VERIFICADO, evidences)

    async def approve_claim(
        self,
        claim_id: UUID,
        admin_id: UUID,
        reviewed_submission: datetime | None = None,
        *,
        name_of: Callable[[UUID], Awaitable[str | None]] | None = None,
        reviewed_name: str | None = None,
    ) -> Claim:
        """Un admin aprueba un claim pendiente (purga la evidencia sensible y
        borra sus archivos después de responder). `reviewed_submission` es
        el `submitted_at` del envío que revisó: si la persona reenvió
        después, `ClaimChangedError` y no se decide nada (ESC-01).

        `name_of` devuelve el nombre de la cuenta: en los claims de una
        persona queda guardado con la aprobación (`Claim.verified_name`), que
        es lo único que queda de con qué se comparó el documento."""
        verified_name: str | None = None
        if name_of is not None:
            current = await self._claims.get_by_id(claim_id)
            if current is not None and current.claim_type is not ClaimType.NEGOCIO_VERIFICADO:
                verified_name = await name_of(current.user_id)
                # `reviewed_name` es el nombre que la admin tenía en pantalla:
                # si la persona lo cambió mientras tanto, no se aprueba.
                if reviewed_name is not None and (verified_name or "").strip() != (
                    reviewed_name.strip()
                ):
                    raise ReviewedNameChangedError()
        return await self._decide(
            claim_id,
            lambda claim: claim.approve(
                admin_id,
                _now(),
                reviewed_submission=reviewed_submission,
                verified_name=verified_name,
            ),
        )

    async def reject_claim(
        self,
        claim_id: UUID,
        admin_id: UUID,
        reason: str | None,
        reviewed_submission: datetime | None = None,
    ) -> Claim:
        """Un admin rechaza un claim pendiente (purga la evidencia sensible y
        borra sus archivos después de responder). Igual que `approve_claim`
        con `reviewed_submission`."""
        return await self._decide(
            claim_id,
            lambda claim: claim.reject(
                admin_id, reason, _now(), reviewed_submission=reviewed_submission
            ),
        )

    async def _decide(self, claim_id: UUID, decide: Callable[[Claim], None]) -> Claim:
        """Lee el claim, aplica la decisión del dominio y la guarda sólo si
        nadie lo cambió en el medio. Si perdió la carrera, relee para decir
        por qué: otra decisión (ya no está pendiente) o un reenvío (hay que
        revisarlo de nuevo)."""
        claim = await self._claims.get_by_id(claim_id)
        if claim is None:
            raise ClaimNotFoundError(str(claim_id))
        decide(claim)
        try:
            return await self._save(claim)
        except ClaimChangedError:
            current = await self._claims.get_by_id(claim_id)
            if current is None:
                raise ClaimNotFoundError(str(claim_id)) from None
            if not current.is_pending:
                raise ClaimNotPendingError(str(current.claim_type)) from None
            raise

    async def pending_summary(
        self, claim_types: list[ClaimType] | None = None, now: datetime | None = None
    ) -> PendingSummary:
        """La cola de revisión en números (para el contador del panel),
        incluidas las que ya pasaron el plazo de revisión."""
        return await self._claims.pending_summary(
            claim_types,
            overdue_before=review_overdue_cutoff(now or now_art()).astimezone(timezone.utc),
        )

    async def list_pending(
        self,
        *,
        limit: int | None = None,
        offset: int = 0,
        claim_types: list[ClaimType] | None = None,
        now: datetime | None = None,
    ) -> list[PendingClaimItem]:
        """Cola de revisión del admin, por páginas: primero quien tiene una
        postulación esperando, después por orden de llegada. Dice qué
        evidencias hay, pero no dónde están: para verlas, `evidence_link`
        (ADR-0021)."""
        claims = await self._claims.list_pending(
            limit=limit, offset=offset, claim_types=claim_types
        )
        now = now or now_art()
        return [
            PendingClaimItem(
                claim_id=claim.id,
                user_id=claim.user_id,
                claim_type=claim.claim_type,
                submitted_at=claim.submitted_at,
                waiting_application=claim.waiting_application,
                review_due_at=(
                    review_due_at(claim.submitted_at) if claim.submitted_at else None
                ),
                overdue=is_review_overdue(claim.submitted_at, now),
                evidences=[
                    PendingEvidenceItem(
                        evidence_id=e.id,
                        evidence_type=e.evidence_type,
                        available=e.has_data,
                    )
                    for e in claim.evidences
                ],
            )
            for claim in claims
        ]

    async def evidence_link(
        self, evidence_id: UUID, now: datetime | None = None
    ) -> EvidenceLink:
        """Link para que el admin vea una evidencia mientras revisa (ADR-0021).

        Sólo para claims PENDIENTES con el dato todavía cargado: una vez
        decidido el claim, la evidencia ya cumplió su finalidad y no se
        vuelve a mirar. Ajena, inexistente o purgada responden igual
        (`EvidenceNotFoundError`), para no revelar qué existe.

        Archivo privado → link firmado que vence en `EVIDENCE_LINK_TTL`.
        Evidencia vieja todavía pública (antes de correr la migración) → su
        URL tal cual, para que el admin no quede ciego entre el deploy y la
        migración."""
        claim = await self._claims.get_by_evidence_id(evidence_id)
        if claim is None or not claim.is_pending:
            raise EvidenceNotFoundError(str(evidence_id))
        evidence = next((e for e in claim.evidences if e.id == evidence_id), None)
        if evidence is None or not evidence.has_data:
            raise EvidenceNotFoundError(str(evidence_id))
        if evidence.file is None:
            return EvidenceLink(url=str(evidence.data_url), expires_at=None)
        if self._link_signer is None:
            raise RuntimeError("VerificationService sin EvidenceLinkSigner")
        expires_at = (now or _now()) + EVIDENCE_LINK_TTL
        return EvidenceLink(
            url=self._link_signer.link_for(evidence.file, expires_at),
            expires_at=expires_at,
        )

    async def verified_user_ids(self, user_ids: list[UUID]) -> set[UUID]:
        """De los `user_ids` dados, cuáles tienen la identidad verificada
        (documento verificado = L2+). Para que perfil público y cola de
        candidatos muestren "Identidad verificada" sin exponer evidencias."""
        return await self._claims.verified_user_ids(
            user_ids, ClaimType.DOCUMENTO_VERIFICADO
        )

    async def verified_business_user_ids(self, user_ids: list[UUID]) -> set[UUID]:
        """Igual que `verified_user_ids` pero para el claim de NEGOCIO — sujeto
        distinto (`CompanyProfile.user_id`, no un trabajador). Para que el feed
        del trabajador pueda mostrar "Comercio verificado" (ADR-0011) sin
        mezclar el claim de negocio con el de persona."""
        return await self._claims.verified_user_ids(
            user_ids, ClaimType.NEGOCIO_VERIFICADO
        )

    async def get_identity_summary(
        self, user_id: UUID, *, now: datetime | None = None
    ) -> IdentitySummary:
        """Estado de identidad del sujeto (sin datos sensibles): nivel de
        garantía + flag visible + estado de cada claim."""
        claims = await self._claims.list_for_user(user_id)
        now = now or now_art()
        return IdentitySummary(
            user_id=user_id,
            assurance_level=compute_assurance_level(claims),
            identidad_verificada=has_verified_identity(claims),
            claims=[
                ClaimSummary(
                    claim_type=c.claim_type,
                    status=c.status,
                    confidence=c.confidence,
                    decided_at=c.decided_at,
                    rejection_reason=c.rejection_reason,
                    review_overdue=c.status == ClaimStatus.PENDIENTE
                    and is_review_overdue(c.submitted_at, now),
                )
                for c in claims
            ],
        )


class EvidenceFileCleaner:
    """Vacía la cola de borrado: borra cada archivo del storage y, recién
    cuando el storage confirma (o dice que ya no existe), lo marca como
    borrado (ADR-0021 «Borrado al decidir»; la fila queda como constancia).

    Corre después de responder la decisión (sólo los ids que dejó esa
    decisión) y en el scheduler (todos los que ya toca reintentar). Que dos
    pasadas se crucen no rompe nada: borrar dos veces da "no existe", que
    cuenta como borrado."""

    def __init__(
        self, deletions: EvidenceFileDeletionRepository, storage: EvidenceFileStorage
    ) -> None:
        self._deletions = deletions
        self._storage = storage

    async def run(
        self, ids: list[UUID] | None = None, now: datetime | None = None
    ) -> FileCleanupReport:
        now = now or _now()
        deleted = failed = 0
        for deletion in await self._deletions.list_due(now, ids):
            try:
                await self._storage.delete(deletion.file)
            except Exception as exc:  # cualquier falla del storage: se reintenta
                deletion.record_failure(f"{type(exc).__name__}: {exc}", now)
                await self._deletions.save_failure(deletion)
                failed += 1
                log = (
                    logger.error
                    if deletion.attempts >= FILE_DELETION_ALERT_ATTEMPTS
                    else logger.warning
                )
                log(
                    "No se pudo borrar un archivo de evidencia (intento %d, "
                    "se reintenta %s): %s",
                    deletion.attempts,
                    deletion.next_attempt_at.isoformat(),
                    deletion.last_error,
                )
                continue
            await self._deletions.mark_deleted(deletion.id, now)
            deleted += 1
        return FileCleanupReport(
            deleted=deleted,
            failed=failed,
            next_attempt_at=await self._deletions.next_attempt_at(),
        )


class UnsentUploadCleaner:
    """Manda a la cola de borrado las subidas que cumplieron su plazo sin
    enviarse a revisión (`domain/unsent_uploads.py`). No borra nada del
    storage: eso lo hace `EvidenceFileCleaner`, con sus reintentos.

    Antes de soltar un archivo mira si alguna evidencia guardada lo apunta:
    si es así se envió (la fila quedó por un corte entre guardar el envío y
    dejar de seguirlo) y sólo se deja de seguir."""

    def __init__(self, uploads: PendingUploadRepository) -> None:
        self._uploads = uploads

    async def run(self, now: datetime | None = None) -> UnsentUploadReport:
        now = now or _now()
        released = kept = 0
        for upload in await self._uploads.list_due(now):
            if await self._uploads.is_referenced(upload):
                await self._uploads.discard([upload.name])
                kept += 1
                continue
            await self._uploads.release(upload, now)
            released += 1
        return UnsentUploadReport(
            released=released,
            kept=kept,
            next_delete_at=await self._uploads.next_delete_at(),
        )
