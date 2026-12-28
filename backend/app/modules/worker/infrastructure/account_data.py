"""El perfil de quien trabaja en la exportación de datos y en la baja de la
cuenta (2026-12-19).

En la baja la fila del perfil no se borra: de ella cuelgan los turnos que
esa persona hizo (`shifts.worker_profile_id`), que siguen siendo historia
del comercio. Queda vacía, sin ningún dato suyo, y su foto y su CV entran a
la cola de borrado de archivos del ADR-0021 en la misma transacción.
"""

from typing import Any

from sqlalchemy import select, update
from sqlalchemy.ext.asyncio import AsyncSession

from app.modules.identity.application.account_data import (
    AccountDataEraser,
    AccountDataSection,
    iso,
)
from app.modules.identity.domain.entities import User
from app.modules.verification.domain.value_objects import EvidenceFile
from app.modules.verification.infrastructure.repositories import (
    queue_file_deletions,
    queue_image_url_deletions,
)
from app.modules.worker.domain.value_objects import GamificationLevel
from app.modules.worker.infrastructure.models import WorkerProfileModel


class WorkerAccountData(AccountDataSection, AccountDataEraser):
    def __init__(self, session: AsyncSession) -> None:
        self._session = session

    async def _profile(self, user: User) -> WorkerProfileModel | None:
        return (
            await self._session.execute(
                select(WorkerProfileModel).where(WorkerProfileModel.user_id == user.id)
            )
        ).scalar_one_or_none()

    async def export(self, user: User) -> dict[str, Any]:
        p = await self._profile(user)
        if p is None:
            return {}
        return {
            "perfil_de_trabajo": {
                "foto": p.photo_url,
                "fecha_de_nacimiento": iso(p.birth_date),
                "ciudad": p.city,
                "sobre_mi": p.bio,
                "ubicacion": _punto(p.latitude, p.longitude),
                "puestos": list(p.skills or []),
                "anos_de_experiencia": p.years_experience,
                "idiomas": list(p.languages or []),
                "certificaciones": list(p.certifications or []),
                "cv_enlace": p.cv_url,
                "cv_archivo": p.cv_filename,
                "disponible": p.is_available,
                "disponible_ahora_hasta": iso(p.available_now_until),
                "disponible_ahora_ubicacion": _punto(
                    p.available_now_latitude, p.available_now_longitude
                ),
                "reputacion": {
                    "puntaje": p.rating,
                    "turnos_hechos": p.events_completed,
                    "puntualidad": p.punctuality_rate,
                    "turnos_que_cuentan_para_la_puntualidad": p.punctuality_samples,
                    "cancelaciones": p.cancellations,
                    "ausencias": p.no_shows,
                    "nivel": p.level,
                    "insignias": list(p.badges or []),
                },
                "creado_el": iso(p.created_at),
                "ultimo_cambio_el": iso(p.updated_at),
            }
        }

    async def erase(self, user: User) -> None:
        p = await self._profile(user)
        if p is None:
            return
        if p.cv_public_id:
            queue_file_deletions(
                self._session,
                [
                    EvidenceFile(
                        public_id=p.cv_public_id,
                        resource_type=p.cv_resource_type or "raw",
                        format=p.cv_format or "",
                        delivery_type=p.cv_delivery_type or "authenticated",
                    )
                ],
            )
        await queue_image_url_deletions(self._session, user.id, [p.photo_url])
        await self._session.execute(
            update(WorkerProfileModel)
            .where(WorkerProfileModel.id == p.id)
            .values(
                photo_url=None,
                birth_date=None,
                city=None,
                bio=None,
                latitude=None,
                longitude=None,
                skills=[],
                years_experience=0,
                languages=[],
                certifications=[],
                cv_url=None,
                cv_filename=None,
                cv_public_id=None,
                cv_resource_type=None,
                cv_format=None,
                cv_delivery_type=None,
                is_available=False,
                available_now_latitude=None,
                available_now_longitude=None,
                available_now_until=None,
                available_now_asked_at=None,
                rating=0.0,
                events_completed=0,
                punctuality_rate=0.0,
                punctuality_samples=0,
                punctuality_on_time=0,
                cancellations=0,
                notice_window_started_at=None,
                notice_cancellations_used=0,
                no_shows=0,
                badges=[],
                level=GamificationLevel.BRONCE.value,
            )
            .execution_options(synchronize_session=False)
        )
        # La copia que la sesión tiene en memoria vuelve a leerse: lo que
        # corra después en este pedido no ve los datos de antes.
        await self._session.refresh(p)


def _punto(latitude: float | None, longitude: float | None) -> dict[str, float] | None:
    if latitude is None or longitude is None:
        return None
    return {"latitud": latitude, "longitud": longitude}
