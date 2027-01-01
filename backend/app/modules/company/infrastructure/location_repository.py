"""Adaptador SQLAlchemy del CompanyLocationRepository (ADR-0063)."""

from uuid import UUID

from sqlalchemy import delete, func, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.modules.company.domain.locations import CompanyLocation, LocationStatus
from app.modules.company.domain.repositories import CompanyLocationRepository
from app.modules.company.infrastructure.models import CompanyLocationModel


def _to_entity(model: CompanyLocationModel) -> CompanyLocation:
    return CompanyLocation(
        id=model.id,
        company_id=model.company_id,
        name=model.name,
        address=model.address,
        city=model.city,
        latitude=model.latitude,
        longitude=model.longitude,
        is_main=model.is_main,
        status=LocationStatus(model.status),
        rejection_reason=model.rejection_reason,
        reviewed_at=model.reviewed_at,
        reviewed_by=model.reviewed_by,
        created_at=model.created_at,
        updated_at=model.updated_at,
    )


def _apply(model: CompanyLocationModel, location: CompanyLocation) -> None:
    model.name = location.name
    model.address = location.address
    model.city = location.city
    model.latitude = location.latitude
    model.longitude = location.longitude
    model.is_main = location.is_main
    model.status = location.status.value
    model.rejection_reason = location.rejection_reason
    model.reviewed_at = location.reviewed_at
    model.reviewed_by = location.reviewed_by


class SqlAlchemyCompanyLocationRepository(CompanyLocationRepository):
    def __init__(self, session: AsyncSession) -> None:
        self._session = session

    async def add(self, location: CompanyLocation) -> CompanyLocation:
        model = CompanyLocationModel(id=location.id, company_id=location.company_id)
        _apply(model, location)
        self._session.add(model)
        await self._session.commit()
        await self._session.refresh(model)
        return _to_entity(model)

    async def update(self, location: CompanyLocation) -> CompanyLocation:
        model = await self._session.get(CompanyLocationModel, location.id)
        if model is None:
            raise ValueError("El local no existe")
        _apply(model, location)
        await self._session.commit()
        await self._session.refresh(model)
        return _to_entity(model)

    async def delete(self, location_id: UUID) -> None:
        await self._session.execute(
            delete(CompanyLocationModel).where(CompanyLocationModel.id == location_id)
        )
        await self._session.commit()

    async def get(self, location_id: UUID) -> CompanyLocation | None:
        model = await self._session.get(CompanyLocationModel, location_id)
        return _to_entity(model) if model else None

    async def list_by_company(self, company_id: UUID) -> list[CompanyLocation]:
        stmt = (
            select(CompanyLocationModel)
            .where(CompanyLocationModel.company_id == company_id)
            .order_by(
                CompanyLocationModel.is_main.desc(),
                CompanyLocationModel.created_at,
                CompanyLocationModel.id,
            )
        )
        result = await self._session.execute(stmt)
        return [_to_entity(model) for model in result.scalars().all()]

    async def list_by_status(
        self, status: LocationStatus, *, limit: int = 200
    ) -> list[CompanyLocation]:
        stmt = (
            select(CompanyLocationModel)
            .where(CompanyLocationModel.status == status.value)
            .order_by(CompanyLocationModel.updated_at, CompanyLocationModel.id)
            .limit(limit)
        )
        result = await self._session.execute(stmt)
        return [_to_entity(model) for model in result.scalars().all()]

    async def count_by_status(self, status: LocationStatus) -> int:
        stmt = select(func.count(CompanyLocationModel.id)).where(
            CompanyLocationModel.status == status.value
        )
        result = await self._session.execute(stmt)
        return int(result.scalar_one())
