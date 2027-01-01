"""Dependencias de FastAPI para el módulo de administración."""

import logging
from typing import Annotated
from uuid import UUID

from fastapi import Depends
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.config import settings
from app.core.database import get_session
from app.core.ws_manager import ws_manager
from app.modules.admin.api.identidad import (
    estado_de_identidad_con,
    nombre_verificado_con,
    reputacion_con,
)
from app.modules.admin.application.ports import (
    AccountDeviceRemover,
    AdminActionLog,
    LiveConnectionCloser,
)
from app.modules.admin.application.services import AdminService
from app.modules.admin.application.servicios import ServiceUsageReader, ServiciosService
from app.modules.admin.domain.servicios import ROTULOS_DE_MEDICION, Medicion
from app.modules.admin.infrastructure.expirations import SqlAlchemyExpirationRepository
from app.modules.admin.infrastructure.action_log import SqlAlchemyAdminActionLog
from app.modules.application.infrastructure.repositories import (
    SqlAlchemyShiftApplicationRepository,
)
from app.modules.company.infrastructure.repositories import SqlAlchemyCompanyProfileRepository
from app.modules.identity.infrastructure.repositories import (
    SqlAlchemyRefreshSessionRepository,
    SqlAlchemyUserRepository,
)
from app.modules.matching.infrastructure.repositories import SqlAlchemyCandidateRepository
from app.modules.notification.application.services import PushService
from app.modules.notification.infrastructure.quota_watch import lecturas_para_panel
from app.modules.notification.infrastructure.repositories import (
    SqlAlchemyPushSubscriptionRepository,
)
from app.modules.shift.api.dependencies import get_shift_service
from app.modules.shift.application.services import ShiftService
from app.modules.shift.application.tandas import CERCA_TUYO_KM
from app.modules.shift.infrastructure.identidad import verificados_con
from app.modules.shift.infrastructure.repositories import SqlAlchemyShiftRepository
from app.modules.subscription.api.dependencies import get_billing_gateway
from app.modules.subscription.domain.billing_gateway import BillingGateway
from app.modules.subscription.infrastructure.repositories import (
    SqlAlchemySubscriptionRepository,
)
from app.modules.support.infrastructure.repositories import SqlAlchemySupportTicketRepository
from app.modules.verification.infrastructure.repositories import SqlAlchemyClaimRepository
from app.modules.worker.infrastructure.repositories import SqlAlchemyWorkerProfileRepository

logger = logging.getLogger(__name__)


class _WsConnectionCloser(LiveConnectionCloser):
    """Adaptador del puerto sobre el administrador de WebSockets."""

    async def close_for_user(self, user_id: UUID) -> int:
        return await ws_manager.close_user_connections(user_id)


class _PushDeviceRemover(AccountDeviceRemover):
    """Adaptador del puerto sobre el caso de uso de dispositivos push."""

    def __init__(self, push: PushService) -> None:
        self._push = push

    async def remove_for_user(self, user_id: UUID) -> int:
        return await self._push.remove_all_for_user(user_id)


def get_admin_service(
    session: Annotated[AsyncSession, Depends(get_session)],
    billing: Annotated[BillingGateway, Depends(get_billing_gateway)],
    # Misma sesión que el resto: FastAPI resuelve `get_session` una sola vez
    # por pedido.
    shift_service: Annotated[ShiftService, Depends(get_shift_service)],
) -> AdminService:
    return AdminService(
        SqlAlchemyUserRepository(session),
        SqlAlchemyShiftRepository(session),
        SqlAlchemyWorkerProfileRepository(session),
        SqlAlchemyCompanyProfileRepository(session),
        SqlAlchemyShiftApplicationRepository(session),
        SqlAlchemySubscriptionRepository(session),
        billing,
        SqlAlchemyRefreshSessionRepository(session),
        SqlAlchemySupportTicketRepository(session),
        # Puerto `AccountSuspensionEffects` (ADR-0024): lo implementa el caso
        # de uso de turnos.
        suspension_effects=shift_service,
        connection_closer=_WsConnectionCloser(),
        device_remover=_PushDeviceRemover(
            PushService(SqlAlchemyPushSubscriptionRepository(session))
        ),
        # Puerto `SuspendedAccountShiftCloser` (decisión 21): «Cerrar turno».
        shift_closer=shift_service,
        identity_status=estado_de_identidad_con(session),
        verified_name_setter=nombre_verificado_con(session),
        claims=SqlAlchemyClaimRepository(session),
        reputation_refresher=reputacion_con(session),
        candidates=SqlAlchemyCandidateRepository(session),
        # «Quién está activo ahora» de "Turnos en vivo": la identidad de las
        # personas, de a muchas, y qué es «cerca» de un turno (el mismo corte
        # que el aviso «cerca tuyo»).
        identity_verified=verificados_con(session),
        near_km=CERCA_TUYO_KM,
    )


def get_admin_action_log(
    session: Annotated[AsyncSession, Depends(get_session)],
) -> AdminActionLog:
    return SqlAlchemyAdminActionLog(session)


def get_user_names(
    session: Annotated[AsyncSession, Depends(get_session)],
):
    """Para mostrar el registro con nombres: se resuelven al leer."""
    return SqlAlchemyUserRepository(session).full_names_by_ids


async def anotar_sin_frenar(
    audit: AdminActionLog,
    admin_user_id: UUID,
    action: str,
    target_type: str,
    target_id: UUID,
    reason: str | None = None,
) -> None:
    """Anota una acción que YA se hizo. Si el registro falla, no se le
    responde «falló» a la admin (sería mentira: la reintentaría): queda el
    aviso en el log, con quién y sobre qué. Promover a admin y «Ver como» no
    usan esto: ahí no puede haber acción sin rastro."""
    try:
        await audit.record(admin_user_id, action, target_type, target_id, reason)
    except Exception:
        logger.exception(
            "admin.registro_fallido",
            extra={
                "admin_id": str(admin_user_id),
                "action": action,
                "target_id": str(target_id),
            },
        )


class _QuotaUsageReader(ServiceUsageReader):
    """Adaptador del puerto sobre los lectores de cupo (ADR-0030)."""

    async def read(self) -> list[Medicion]:
        return [
            Medicion(
                # `neon_espacio` y `neon_computo` son dos cupos de Neon.
                servicio=lectura.servicio.split("_")[0],
                nombre=lectura.nombre,
                porcentaje=lectura.porcentaje,
                detalle=lectura.detalle,
                al_tope=lectura.al_tope,
                rotulo=ROTULOS_DE_MEDICION.get(lectura.servicio),
            )
            for lectura in await lecturas_para_panel()
        ]


def get_service_usage_reader() -> ServiceUsageReader:
    return _QuotaUsageReader()


def get_servicios_service(
    session: Annotated[AsyncSession, Depends(get_session)],
    usage: Annotated[ServiceUsageReader, Depends(get_service_usage_reader)],
) -> ServiciosService:
    return ServiciosService(
        usage,
        SqlAlchemyExpirationRepository(session),
        aviso=settings.quota_alert_percent,
        critico=settings.quota_alert_percent_critical,
    )
