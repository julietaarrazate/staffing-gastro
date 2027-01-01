"""El perfil del comercio en la exportación de datos y en la baja de la
cuenta (2026-12-19).

En la baja la fila del perfil no se borra: de ella cuelgan los turnos del
comercio (`shifts.company_id`, con borrado en cascada), y los que alguien
trabajó siguen siendo historia de esa persona. Queda a nombre de «Cuenta
eliminada», sin ningún otro dato, y su logo y la foto del local entran a la
cola de borrado de archivos del ADR-0021 en la misma transacción.

Los locales del comercio (ADR-0063) sí se borran: son direcciones. Los turnos
que salieron de ahí conservan la suya, como cualquier turno.
"""

from typing import Any

from sqlalchemy import delete, select, update
from sqlalchemy.ext.asyncio import AsyncSession

from app.modules.company.infrastructure.models import CompanyLocationModel, CompanyProfileModel
from app.modules.identity.application.account_data import (
    AccountDataEraser,
    AccountDataSection,
    iso,
)
from app.modules.identity.domain.entities import User
from app.modules.identity.domain.value_objects import DELETED_ACCOUNT_NAME, UserRole
from app.modules.identity.infrastructure.models import UserModel
from app.modules.verification.infrastructure.repositories import queue_image_url_deletions


class CompanyAccountData(AccountDataSection, AccountDataEraser):
    def __init__(self, session: AsyncSession) -> None:
        self._session = session

    async def _profile(self, user: User) -> CompanyProfileModel | None:
        return (
            await self._session.execute(
                select(CompanyProfileModel).where(CompanyProfileModel.user_id == user.id)
            )
        ).scalar_one_or_none()

    async def _locations(self, company_id: Any) -> list[CompanyLocationModel]:
        result = await self._session.execute(
            select(CompanyLocationModel)
            .where(CompanyLocationModel.company_id == company_id)
            .order_by(CompanyLocationModel.is_main.desc(), CompanyLocationModel.created_at)
        )
        return list(result.scalars().all())

    async def export(self, user: User) -> dict[str, Any]:
        p = await self._profile(user)
        if p is None:
            return {}
        return {
            "perfil_del_comercio": {
                "nombre": p.name,
                "logo": p.logo_url,
                "foto_del_local": p.cover_photo_url,
                "rubro": p.category,
                "descripcion": p.description,
                "direccion": p.address,
                "ciudad": p.city,
                "ubicacion": (
                    {"latitud": p.latitude, "longitud": p.longitude}
                    if p.latitude is not None and p.longitude is not None
                    else None
                ),
                "capacidad": p.capacity,
                "horarios": p.opening_hours,
                "reputacion": {
                    "puntaje": p.rating,
                    "turnos_publicados": p.events_published,
                    "pago_a_tiempo": p.on_time_payment_rate,
                    "pagos_registrados": p.payments_recorded,
                    "cancelaciones_tardias": p.late_cancellations,
                },
                "creado_el": iso(p.created_at),
                "ultimo_cambio_el": iso(p.updated_at),
            },
            "locales_del_comercio": [
                {
                    "nombre": local.name,
                    "direccion": local.address,
                    "ciudad": local.city,
                    "ubicacion": {"latitud": local.latitude, "longitud": local.longitude},
                    "principal": local.is_main,
                    "estado": local.status,
                    "motivo_del_rechazo": local.rejection_reason,
                    "revisado_el": iso(local.reviewed_at),
                    "creado_el": iso(local.created_at),
                    "ultimo_cambio_el": iso(local.updated_at),
                }
                for local in await self._locations(p.id)
            ],
        }

    async def erase(self, user: User) -> None:
        p = await self._profile(user)
        if p is None:
            return
        await queue_image_url_deletions(self._session, user.id, [p.logo_url, p.cover_photo_url])
        await self._session.execute(
            delete(CompanyLocationModel)
            .where(CompanyLocationModel.company_id == p.id)
            .execution_options(synchronize_session=False)
        )
        await self._session.execute(
            update(CompanyProfileModel)
            .where(CompanyProfileModel.id == p.id)
            .values(
                name=DELETED_ACCOUNT_NAME,
                logo_url=None,
                cover_photo_url=None,
                category=None,
                description=None,
                address=None,
                city=None,
                latitude=None,
                longitude=None,
                capacity=None,
                opening_hours=None,
                rating=0.0,
                events_published=0,
                on_time_payment_rate=0.0,
                payments_recorded=0,
                late_cancellations=0,
            )
            .execution_options(synchronize_session=False)
        )
        # La copia que la sesión tiene en memoria vuelve a leerse: lo que
        # corra después en este pedido no ve los datos de antes.
        await self._session.refresh(p)


async def visible_names(session: AsyncSession, user_ids: set[Any]) -> dict[Any, str]:
    """Con qué nombre ve la app a cada cuenta, para el archivo de «Descargar
    mis datos»: un comercio figura con el nombre del local (el de su titular
    es el de una persona y no se muestra); quien trabaja, con su nombre; la
    administración, como «Soporte de Oído». Nunca un email."""
    if not user_ids:
        return {}
    rows = await session.execute(
        select(UserModel.id, UserModel.role, UserModel.full_name, CompanyProfileModel.name)
        .outerjoin(CompanyProfileModel, CompanyProfileModel.user_id == UserModel.id)
        .where(UserModel.id.in_(list(user_ids)))
    )
    names: dict[Any, str] = {}
    for user_id, role, full_name, company_name in rows.all():
        if role == UserRole.ADMIN.value:
            names[user_id] = "Soporte de Oído"
        elif role == UserRole.EMPLOYER.value:
            names[user_id] = company_name or "Un comercio"
        else:
            names[user_id] = full_name
    return names
