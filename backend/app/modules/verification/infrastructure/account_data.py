"""La verificación de identidad en la exportación de datos y en la baja de
una cuenta (2026-12-19).

Exportar: sólo el estado y las fechas de cada pedido. Nunca las imágenes
del documento ni un link a ellas (ADR-0021: son privadas y se borran al
decidir).

Baja: los archivos que todavía existan entran a la cola de borrado del
ADR-0021 (con sus reintentos) y los pedidos y sus evidencias se borran, todo
en la misma transacción.
"""

from typing import Any

from sqlalchemy import delete, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.modules.identity.application.account_data import (
    AccountDataEraser,
    AccountDataSection,
    iso,
)
from app.modules.identity.domain.entities import User
from app.modules.verification.domain.value_objects import EvidenceFile
from app.modules.verification.infrastructure.models import (
    IdentityClaimModel,
    IdentityEvidenceModel,
)
from app.modules.verification.infrastructure.repositories import (
    queue_file_deletions,
    queue_image_url_deletions,
)


class VerificationAccountData(AccountDataSection, AccountDataEraser):
    def __init__(self, session: AsyncSession) -> None:
        self._session = session

    async def export(self, user: User) -> dict[str, Any]:
        claims = (
            await self._session.execute(
                select(
                    IdentityClaimModel.claim_type,
                    IdentityClaimModel.status,
                    IdentityClaimModel.submitted_at,
                    IdentityClaimModel.decided_at,
                    IdentityClaimModel.expires_at,
                    IdentityClaimModel.rejection_reason,
                    IdentityClaimModel.verified_name,
                )
                .where(IdentityClaimModel.user_id == user.id)
                .order_by(IdentityClaimModel.created_at)
            )
        ).all()
        if not claims:
            return {}
        return {
            "verificacion_de_identidad": [
                {
                    "tipo": claim_type,
                    "estado": status,
                    "enviada_el": iso(submitted_at),
                    "resuelta_el": iso(decided_at),
                    "vence_el": iso(expires_at),
                    "motivo_del_rechazo": rejection_reason,
                    "nombre_verificado": verified_name,
                }
                for (
                    claim_type,
                    status,
                    submitted_at,
                    decided_at,
                    expires_at,
                    rejection_reason,
                    verified_name,
                ) in claims
            ]
        }

    async def erase(self, user: User) -> None:
        claim_ids = (
            select(IdentityClaimModel.id)
            .where(IdentityClaimModel.user_id == user.id)
            .scalar_subquery()
        )
        evidences = (
            await self._session.execute(
                select(
                    IdentityEvidenceModel.file_public_id,
                    IdentityEvidenceModel.file_resource_type,
                    IdentityEvidenceModel.file_format,
                    IdentityEvidenceModel.file_delivery_type,
                    IdentityEvidenceModel.data_url,
                ).where(IdentityEvidenceModel.claim_id.in_(claim_ids))
            )
        ).all()
        files = [
            EvidenceFile(
                public_id=public_id,
                resource_type=resource_type or "image",
                format=file_format or "",
                delivery_type=delivery_type or "authenticated",
            )
            for public_id, resource_type, file_format, delivery_type, _ in evidences
            if public_id
        ]
        if files:
            queue_file_deletions(self._session, files)
        # Las de antes del ADR-0021 guardaban una URL en vez de la referencia
        # privada: si alguna quedó sin migrar, también se manda a borrar.
        await queue_image_url_deletions(
            self._session,
            user.id,
            [data_url for public_id, *_, data_url in evidences if not public_id],
        )
        await self._session.execute(
            delete(IdentityEvidenceModel)
            .where(IdentityEvidenceModel.claim_id.in_(claim_ids))
            .execution_options(synchronize_session=False)
        )
        await self._session.execute(
            delete(IdentityClaimModel)
            .where(IdentityClaimModel.user_id == user.id)
            .execution_options(synchronize_session=False)
        )
