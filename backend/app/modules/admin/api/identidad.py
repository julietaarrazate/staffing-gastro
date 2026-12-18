"""El estado de la identidad de una persona, para su ficha de admin.

`AdminService` lo recibe como una función (`identity_status`): este es el
adaptador que la arma sobre el repositorio de verificación.
"""

from collections.abc import Awaitable, Callable
from uuid import UUID

from sqlalchemy.ext.asyncio import AsyncSession

from app.modules.identity.domain.value_objects import UserRole
from app.modules.verification.domain.value_objects import ClaimStatus, ClaimType
from app.modules.verification.infrastructure.repositories import SqlAlchemyClaimRepository

# Qué claim es «la identidad» de cada rol: el documento de la persona o la
# constancia del negocio.
_CLAIM_DEL_ROL = {
    UserRole.WORKER: ClaimType.DOCUMENTO_VERIFICADO,
    UserRole.EMPLOYER: ClaimType.NEGOCIO_VERIFICADO,
}


def nombre_verificado_con(
    session: AsyncSession,
) -> Callable[[UUID, str], Awaitable[None]]:
    """Asienta el nombre corregido por la admin en la identidad verificada."""

    async def asentar(user_id: UUID, full_name: str) -> None:
        await SqlAlchemyClaimRepository(session).set_verified_name(user_id, full_name)

    return asentar


def estado_de_identidad_con(
    session: AsyncSession,
) -> Callable[[UUID, UserRole], Awaitable[str]]:
    async def estado(user_id: UUID, role: UserRole) -> str:
        claim_type = _CLAIM_DEL_ROL.get(role)
        claims = await SqlAlchemyClaimRepository(session).list_for_user(user_id)
        for claim in claims:
            if claim.claim_type == claim_type:
                return claim.status.value
        return ClaimStatus.NO_PRESENTADA.value

    return estado
