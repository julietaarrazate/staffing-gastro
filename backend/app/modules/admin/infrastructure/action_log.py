"""Adaptador del registro de acciones de admin sobre la base."""

from datetime import datetime, timezone
from uuid import UUID

from sqlalchemy import func, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.modules.admin.application.ports import AdminAction, AdminActionLog
from app.modules.admin.infrastructure.models import AdminActionModel


class SqlAlchemyAdminActionLog(AdminActionLog):
    def __init__(self, session: AsyncSession) -> None:
        self._session = session

    async def record(
        self,
        admin_user_id: UUID,
        action: str,
        target_type: str,
        target_id: UUID,
        reason: str | None = None,
    ) -> None:
        self._session.add(
            AdminActionModel(
                admin_user_id=admin_user_id,
                action=action,
                target_type=target_type,
                target_id=target_id,
                reason=reason,
                # Con el reloj de acá y no el de la base: dos acciones seguidas
                # tienen que quedar en orden (SQLite guarda segundos enteros).
                created_at=datetime.now(timezone.utc),
            )
        )
        try:
            await self._session.commit()
        except Exception:
            # La sesión es la del pedido: se deja usable para quien sigue.
            await self._session.rollback()
            raise

    async def list(self, *, limit: int, offset: int) -> tuple[list[AdminAction], int]:
        total = await self._session.scalar(select(func.count()).select_from(AdminActionModel))
        rows = await self._session.scalars(
            select(AdminActionModel)
            .order_by(AdminActionModel.created_at.desc(), AdminActionModel.id.desc())
            .limit(limit)
            .offset(offset)
        )
        return (
            [
                AdminAction(
                    id=row.id,
                    admin_user_id=row.admin_user_id,
                    action=row.action,
                    target_type=row.target_type,
                    target_id=row.target_id,
                    reason=row.reason,
                    created_at=row.created_at,
                )
                for row in rows
            ],
            int(total or 0),
        )
