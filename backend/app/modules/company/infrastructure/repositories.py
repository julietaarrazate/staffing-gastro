"""Adaptador SQLAlchemy del CompanyProfileRepository."""

from collections.abc import Sequence
from uuid import UUID

from sqlalchemy import func, select
from sqlalchemy.exc import IntegrityError
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.chunks import chunks
from app.modules.company.domain.entities import CompanyProfile
from app.modules.company.domain.exceptions import CompanyProfileAlreadyExistsError
from app.modules.company.domain.repositories import (
    CompanyProfileBrief,
    CompanyProfileRepository,
)
from app.modules.company.domain.value_objects import CompanyCategory
from app.modules.company.infrastructure.models import CompanyProfileModel
from app.modules.identity.infrastructure.cuentas_de_prueba import fuera_de_los_numeros
from app.modules.identity.infrastructure.models import UserModel


def _to_entity(model: CompanyProfileModel) -> CompanyProfile:
    return CompanyProfile(
        id=model.id,
        user_id=model.user_id,
        name=model.name,
        logo_url=model.logo_url,
        cover_photo_url=model.cover_photo_url,
        category=CompanyCategory(model.category) if model.category else None,
        description=model.description,
        address=model.address,
        city=model.city,
        latitude=model.latitude,
        longitude=model.longitude,
        capacity=model.capacity,
        opening_hours=model.opening_hours,
        rating=model.rating,
        events_published=model.events_published,
        on_time_payment_rate=model.on_time_payment_rate,
        payments_recorded=model.payments_recorded,
        late_cancellations=model.late_cancellations,
        created_at=model.created_at,
        updated_at=model.updated_at,
    )


def _apply_editable_fields(model: CompanyProfileModel, profile: CompanyProfile) -> None:
    """Copia los campos editables del perfil al modelo (no toca métricas)."""
    model.name = profile.name
    model.logo_url = profile.logo_url
    model.cover_photo_url = profile.cover_photo_url
    model.category = profile.category.value if profile.category else None
    model.description = profile.description
    model.address = profile.address
    model.city = profile.city
    model.latitude = profile.latitude
    model.longitude = profile.longitude
    model.capacity = profile.capacity
    model.opening_hours = profile.opening_hours


class SqlAlchemyCompanyProfileRepository(CompanyProfileRepository):
    def __init__(self, session: AsyncSession) -> None:
        self._session = session

    async def add(self, profile: CompanyProfile) -> CompanyProfile:
        model = CompanyProfileModel(id=profile.id, user_id=profile.user_id, name=profile.name)
        _apply_editable_fields(model, profile)
        self._session.add(model)
        try:
            await self._session.commit()
        except IntegrityError as exc:
            # Dos altas a la vez (doble toque en «Guardar», dos pestañas): las
            # dos miraron antes de que alguna guardara, y ésta chocó contra el
            # perfil de la otra. Es «ya existe», no un error del servidor.
            await self._session.rollback()
            if await self.exists_by_user_id(profile.user_id):
                raise CompanyProfileAlreadyExistsError(str(profile.user_id)) from exc
            raise
        await self._session.refresh(model)
        return _to_entity(model)

    async def update(self, profile: CompanyProfile) -> CompanyProfile:
        model = await self._session.get(CompanyProfileModel, profile.id)
        if model is None:
            raise ValueError("El perfil no existe")
        _apply_editable_fields(model, profile)
        await self._session.commit()
        await self._session.refresh(model)
        return _to_entity(model)

    async def get_by_id(self, profile_id: UUID) -> CompanyProfile | None:
        model = await self._session.get(CompanyProfileModel, profile_id)
        return _to_entity(model) if model else None

    async def list_by_ids(self, profile_ids: list[UUID]) -> dict[UUID, CompanyProfile]:
        if not profile_ids:
            return {}
        # Único `SELECT ... WHERE id IN (...)` (P3, docs/audits/PERFORMANCE_REPORT.md):
        # reemplaza el `get_by_id` repetido por comercio distinto en un
        # listado (feed/mis-turnos asignados).
        stmt = select(CompanyProfileModel).where(CompanyProfileModel.id.in_(profile_ids))
        result = await self._session.execute(stmt)
        return {model.id: _to_entity(model) for model in result.scalars().all()}

    async def get_by_user_id(self, user_id: UUID) -> CompanyProfile | None:
        stmt = select(CompanyProfileModel).where(CompanyProfileModel.user_id == user_id)
        result = await self._session.execute(stmt)
        model = result.scalar_one_or_none()
        return _to_entity(model) if model else None

    async def exists_by_user_id(self, user_id: UUID) -> bool:
        stmt = select(CompanyProfileModel.id).where(CompanyProfileModel.user_id == user_id)
        result = await self._session.execute(stmt)
        return result.first() is not None

    async def briefs_by_user_ids(self, user_ids: list[UUID]) -> dict[UUID, CompanyProfileBrief]:
        if not user_ids:
            return {}
        stmt = select(
            CompanyProfileModel.user_id,
            CompanyProfileModel.logo_url,
            CompanyProfileModel.name,
            CompanyProfileModel.category,
            CompanyProfileModel.city,
        ).where(CompanyProfileModel.user_id.in_(user_ids))
        result = await self._session.execute(stmt)
        return {
            user_id: CompanyProfileBrief(
                photo_url=logo_url,
                name=name,
                category=CompanyCategory(category) if category else None,
                city=city,
            )
            for user_id, logo_url, name, category, city in result.all()
        }

    async def user_ids_by_name_search(self, search: str, *, limit: int = 200) -> list[UUID]:
        escaped = search.replace("\\", "\\\\").replace("%", "\\%").replace("_", "\\_")
        stmt = (
            select(CompanyProfileModel.user_id)
            .where(func.lower(CompanyProfileModel.name).like(f"%{escaped.lower()}%", escape="\\"))
            .limit(limit)
        )
        result = await self._session.execute(stmt)
        return [row[0] for row in result.all()]

    async def names_by_user_ids(self, user_ids: list[UUID]) -> dict[UUID, str]:
        if not user_ids:
            return {}
        stmt = select(CompanyProfileModel.user_id, CompanyProfileModel.name).where(
            CompanyProfileModel.user_id.in_(user_ids)
        )
        result = await self._session.execute(stmt)
        return {row[0]: row[1] for row in result.all()}

    async def update_rating(self, profile_id: UUID, rating: float) -> None:
        model = await self._session.get(CompanyProfileModel, profile_id)
        if model is None:
            return
        model.rating = rating
        await self._session.commit()

    async def record_late_cancellation(self, profile_id: UUID) -> None:
        model = await self._session.get(CompanyProfileModel, profile_id)
        if model is None:
            return
        model.late_cancellations += 1
        await self._session.commit()

    async def record_published_shift(self, profile_id: UUID, count: int = 1) -> None:
        model = await self._session.get(CompanyProfileModel, profile_id)
        if model is None:
            return
        model.events_published += count
        await self._session.commit()

    async def record_payment(self, profile_id: UUID, *, on_time: bool) -> None:
        model = await self._session.get(CompanyProfileModel, profile_id)
        if model is None:
            return
        # Promedio móvil simple, mismo patrón que
        # `WorkerProfileRepository.record_completed_shift`: `payments_recorded`
        # todavía no se incrementó en este punto, así que representa los
        # pagos previos.
        previous_payments = model.payments_recorded
        new_payments = previous_payments + 1
        model.on_time_payment_rate = (
            model.on_time_payment_rate * previous_payments + (1.0 if on_time else 0.0)
        ) / new_payments
        model.payments_recorded = new_payments
        await self._session.commit()

    async def user_ids_with_profile(self, user_ids: Sequence[UUID]) -> set[UUID]:
        found: set[UUID] = set()
        for chunk in chunks(user_ids):
            rows = await self._session.execute(
                select(CompanyProfileModel.user_id).where(CompanyProfileModel.user_id.in_(chunk))
            )
            found |= {row[0] for row in rows.all()}
        return found

    async def count_total(self, *, exclude_user_emails: frozenset[str] = frozenset()) -> int:
        stmt = select(func.count()).select_from(CompanyProfileModel)
        excluded = select(UserModel.id).where(fuera_de_los_numeros(exclude_user_emails))
        stmt = stmt.where(CompanyProfileModel.user_id.not_in(excluded))
        result = await self._session.execute(stmt)
        return result.scalar_one() or 0
