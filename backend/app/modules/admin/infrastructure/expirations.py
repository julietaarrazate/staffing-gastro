"""Adaptador de los vencimientos de servicios sobre la base."""

from uuid import UUID

from sqlalchemy import delete, func, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.modules.admin.application.servicios import ExpirationRepository
from app.modules.admin.domain.servicios import Vencimiento
from app.modules.admin.infrastructure.models import ServiceExpirationModel


def _a_dominio(row: ServiceExpirationModel) -> Vencimiento:
    return Vencimiento(
        id=row.id,
        servicio=row.service,
        concepto=row.concept,
        vence=row.expires_on,
        nota=row.note,
        importe=row.amount,
        # La base acota estos dos con un CHECK.
        moneda=row.currency,
        repite=row.repeats,
    )


class SqlAlchemyExpirationRepository(ExpirationRepository):
    def __init__(self, session: AsyncSession) -> None:
        self._session = session

    async def list(self) -> list[Vencimiento]:
        rows = await self._session.scalars(
            select(ServiceExpirationModel).order_by(
                ServiceExpirationModel.expires_on, ServiceExpirationModel.id
            )
        )
        return [_a_dominio(row) for row in rows]

    async def get(self, vencimiento_id: UUID) -> Vencimiento | None:
        row = await self._session.get(ServiceExpirationModel, vencimiento_id)
        return _a_dominio(row) if row is not None else None

    async def count(self) -> int:
        total = await self._session.scalar(
            select(func.count()).select_from(ServiceExpirationModel)
        )
        return int(total or 0)

    async def add(self, vencimiento: Vencimiento) -> None:
        self._session.add(
            ServiceExpirationModel(
                id=vencimiento.id,
                service=vencimiento.servicio,
                concept=vencimiento.concepto,
                expires_on=vencimiento.vence,
                note=vencimiento.nota,
                amount=vencimiento.importe,
                currency=vencimiento.moneda,
                repeats=vencimiento.repite,
            )
        )
        await self._session.commit()

    async def update(self, vencimiento: Vencimiento) -> None:
        row = await self._session.get(ServiceExpirationModel, vencimiento.id)
        if row is None:
            return
        row.service = vencimiento.servicio
        row.concept = vencimiento.concepto
        row.expires_on = vencimiento.vence
        row.note = vencimiento.nota
        row.amount = vencimiento.importe
        row.currency = vencimiento.moneda
        row.repeats = vencimiento.repite
        await self._session.commit()

    async def delete(self, vencimiento_id: UUID) -> None:
        await self._session.execute(
            delete(ServiceExpirationModel).where(ServiceExpirationModel.id == vencimiento_id)
        )
        await self._session.commit()
