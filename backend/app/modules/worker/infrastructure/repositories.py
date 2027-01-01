"""Adaptador SQLAlchemy del WorkerProfileRepository."""

import json
from collections.abc import Sequence
from datetime import datetime
from uuid import UUID

from sqlalchemy import Float, String, case, cast, func, select, update
from sqlalchemy.exc import IntegrityError
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.chunks import chunks
from app.modules.identity.domain.value_objects import UserRole, UserStatus
from app.modules.identity.infrastructure.cuentas_de_prueba import (
    fuera_de_los_numeros,
    ids_de_cuentas_de_prueba,
)
from app.modules.identity.infrastructure.models import UserModel
from app.modules.worker.domain.avisos import usar_aviso
from app.modules.worker.domain.entities import WorkerProfile
from app.modules.worker.domain.exceptions import WorkerProfileAlreadyExistsError
from app.modules.worker.domain.repositories import (
    WorkerEngagementStats,
    WorkerProfileBrief,
    WorkerProfileRepository,
)
from app.modules.worker.domain.rules import compute_badges, compute_level
from app.modules.worker.domain.value_objects import (
    CV_PROTECTED_DELIVERY,
    CvFile,
    GamificationLevel,
    WorkerBadge,
    WorkerSkill,
)
from app.modules.worker.infrastructure.models import WorkerProfileModel


def _cv_file(model: WorkerProfileModel) -> CvFile | None:
    if not model.cv_public_id:
        return None
    return CvFile(
        public_id=model.cv_public_id,
        resource_type=model.cv_resource_type or "image",
        format=model.cv_format or "",
        delivery_type=model.cv_delivery_type or CV_PROTECTED_DELIVERY,
    )


def _to_entity(model: WorkerProfileModel) -> WorkerProfile:
    return WorkerProfile(
        id=model.id,
        user_id=model.user_id,
        photo_url=model.photo_url,
        birth_date=model.birth_date,
        city=model.city,
        bio=model.bio,
        latitude=model.latitude,
        longitude=model.longitude,
        skills=[WorkerSkill(s) for s in (model.skills or [])],
        years_experience=model.years_experience,
        languages=list(model.languages or []),
        certifications=list(model.certifications or []),
        cv_file=_cv_file(model),
        cv_url=model.cv_url,
        cv_filename=model.cv_filename,
        is_available=model.is_available,
        available_now_latitude=model.available_now_latitude,
        available_now_longitude=model.available_now_longitude,
        available_now_until=model.available_now_until,
        available_now_asked_at=model.available_now_asked_at,
        rating=model.rating,
        events_completed=model.events_completed,
        punctuality_rate=model.punctuality_rate,
        punctuality_samples=model.punctuality_samples or 0,
        cancellations=model.cancellations,
        notice_window_started_at=model.notice_window_started_at,
        notice_cancellations_used=model.notice_cancellations_used,
        no_shows=model.no_shows,
        arrival_reports=model.arrival_reports or 0,
        badges=[WorkerBadge(b) for b in (model.badges or [])],
        level=GamificationLevel(model.level),
        created_at=model.created_at,
        updated_at=model.updated_at,
    )


def _apply_editable_fields(model: WorkerProfileModel, profile: WorkerProfile) -> None:
    """Copia los campos editables del perfil al modelo (no toca métricas)."""
    model.photo_url = profile.photo_url
    model.birth_date = profile.birth_date
    model.city = profile.city
    model.bio = profile.bio
    model.latitude = profile.latitude
    model.longitude = profile.longitude
    model.skills = [s.value for s in profile.skills]
    model.years_experience = profile.years_experience
    model.languages = profile.languages
    model.certifications = profile.certifications
    model.cv_url = profile.cv_url
    model.cv_filename = profile.cv_filename
    cv_file = profile.cv_file
    model.cv_public_id = cv_file.public_id if cv_file else None
    model.cv_resource_type = cv_file.resource_type if cv_file else None
    model.cv_format = cv_file.format if cv_file else None
    model.cv_delivery_type = cv_file.delivery_type if cv_file else None
    model.is_available = profile.is_available
    # «Disponible ahora» no va acá: lo escriben `save_available_now` (la
    # persona) y `expire_available_now`/`claim_available_now_ask` (el reloj).
    # Guardando el perfil con una copia leída un instante antes, volvía una
    # posición que el reloj acababa de borrar o se perdía la pregunta anotada.


class SqlAlchemyWorkerProfileRepository(WorkerProfileRepository):
    def __init__(self, session: AsyncSession) -> None:
        self._session = session

    async def add(self, profile: WorkerProfile) -> WorkerProfile:
        model = WorkerProfileModel(id=profile.id, user_id=profile.user_id)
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
                raise WorkerProfileAlreadyExistsError(str(profile.user_id)) from exc
            raise
        await self._session.refresh(model)
        return _to_entity(model)

    async def update(self, profile: WorkerProfile) -> WorkerProfile:
        model = await self._session.get(WorkerProfileModel, profile.id)
        if model is None:
            raise ValueError("El perfil no existe")
        _apply_editable_fields(model, profile)
        await self._session.commit()
        await self._session.refresh(model)
        return _to_entity(model)

    async def get_by_id(self, profile_id: UUID) -> WorkerProfile | None:
        model = await self._session.get(WorkerProfileModel, profile_id)
        return _to_entity(model) if model else None

    async def get_by_user_id(self, user_id: UUID) -> WorkerProfile | None:
        stmt = select(WorkerProfileModel).where(WorkerProfileModel.user_id == user_id)
        result = await self._session.execute(stmt)
        model = result.scalar_one_or_none()
        return _to_entity(model) if model else None

    async def exists_by_user_id(self, user_id: UUID) -> bool:
        stmt = select(WorkerProfileModel.id).where(WorkerProfileModel.user_id == user_id)
        result = await self._session.execute(stmt)
        return result.first() is not None

    async def briefs_by_user_ids(self, user_ids: list[UUID]) -> dict[UUID, WorkerProfileBrief]:
        if not user_ids:
            return {}
        stmt = select(
            WorkerProfileModel.user_id,
            WorkerProfileModel.photo_url,
            WorkerProfileModel.skills,
            WorkerProfileModel.city,
        ).where(WorkerProfileModel.user_id.in_(user_ids))
        result = await self._session.execute(stmt)
        return {
            user_id: WorkerProfileBrief(photo_url=photo_url, skills=tuple(skills or ()), city=city)
            for user_id, photo_url, skills, city in result.all()
        }

    async def count_by_main_skill(
        self, *, exclude_emails: frozenset[str] = frozenset()
    ) -> dict[str | None, int]:
        # `skills` es una lista en una columna JSON: el primero no se puede
        # sacar igual en Postgres y en SQLite, y `json` no se agrupa. Se
        # agrupa su texto (como `count_people` de matching) y el primero se
        # lee acá: vienen tantas filas como combinaciones de oficios haya, no
        # una por persona. Se parte de `users` para contar también a quien no
        # cargó el perfil.
        skills = cast(WorkerProfileModel.skills, String)
        stmt = (
            select(skills, func.count())
            .select_from(UserModel)
            .outerjoin(WorkerProfileModel, WorkerProfileModel.user_id == UserModel.id)
            .where(
                UserModel.role == UserRole.WORKER.value,
                UserModel.status == UserStatus.ACTIVE.value,
                ~fuera_de_los_numeros(exclude_emails),
            )
            .group_by(skills)
        )
        counts: dict[str | None, int] = {}
        for text, people in (await self._session.execute(stmt)).all():
            listed = json.loads(text) if text else None
            main = listed[0] if listed else None
            counts[main] = counts.get(main, 0) + people
        return counts

    async def names_by_profile_ids(self, profile_ids: list[UUID]) -> dict[UUID, str]:
        if not profile_ids:
            return {}
        stmt = (
            select(WorkerProfileModel.id, UserModel.full_name)
            .join(UserModel, UserModel.id == WorkerProfileModel.user_id)
            .where(WorkerProfileModel.id.in_(profile_ids))
        )
        result = await self._session.execute(stmt)
        return {row[0]: row[1] for row in result.all()}

    async def update_rating(self, profile_id: UUID, rating: float) -> None:
        model = await self._session.get(WorkerProfileModel, profile_id)
        if model is None:
            return
        model.rating = rating
        await self._session.commit()

    async def record_completed_shift(
        self, profile_id: UUID, *, punctual: bool | None
    ) -> None:
        # `punctual=None`: el turno no cuenta para la puntualidad (sin llegada
        # marcada, o lo tomó ya empezado, U080). Suma como completado y la
        # puntualidad queda como estaba (ADR-0047).
        muestra = 0 if punctual is None else 1
        a_horario = 1 if punctual else 0
        await self._sumar(
            profile_id,
            completados=1,
            muestras=muestra,
            a_horario=a_horario,
        )

    async def record_punctuality(
        self, profile_id: UUID, *, punctual: bool, previous: bool | None = None
    ) -> None:
        # Corregir no duplica: si el turno ya contaba (`previous` no es None)
        # se cambia su «a horario» sin sumar otra muestra.
        await self._sumar(
            profile_id,
            muestras=1 if previous is None else 0,
            a_horario=(1 if punctual else 0) - (1 if previous else 0),
        )

    async def _sumar(
        self,
        profile_id: UUID,
        *,
        completados: int = 0,
        muestras: int = 0,
        a_horario: int = 0,
    ) -> None:
        """Suma en la base (`x = x + n`), sin leer y reescribir: dos cierres o
        respuestas a la vez de la misma persona cuentan los dos. La tasa es la
        cuenta exacta de turnos a horario sobre los que cuentan (ADR-0047), no
        un promedio que se pisa; sin ninguno que cuente queda como estaba."""
        m = WorkerProfileModel
        nuevas_muestras = m.punctuality_samples + muestras
        nuevos_a_horario = m.punctuality_on_time + a_horario
        result = await self._session.execute(
            update(m)
            .where(m.id == profile_id)
            .values(
                events_completed=m.events_completed + completados,
                punctuality_samples=nuevas_muestras,
                punctuality_on_time=nuevos_a_horario,
                punctuality_rate=case(
                    (
                        nuevas_muestras > 0,
                        cast(nuevos_a_horario, Float) / nuevas_muestras,
                    ),
                    else_=m.punctuality_rate,
                ),
            )
            .execution_options(synchronize_session=False)
        )
        if result.rowcount != 1:
            await self._session.commit()
            return
        # Insignias y nivel salen de las métricas ya sumadas.
        model = await self._session.get(WorkerProfileModel, profile_id)
        if model is not None:
            await self._session.refresh(model)
            self._recompute_badges_and_level(model)
        await self._session.commit()

    async def record_cancellation(self, profile_id: UUID) -> None:
        model = await self._session.get(WorkerProfileModel, profile_id)
        if model is None:
            return
        model.cancellations += 1
        self._recompute_badges_and_level(model)
        await self._session.commit()

    async def use_notice_allowance(self, profile_id: UUID, ahora: datetime) -> bool:
        model = await self._session.get(WorkerProfileModel, profile_id, with_for_update=True)
        if model is None:
            return True
        sin_peso, desde, usados = usar_aviso(
            model.notice_window_started_at, model.notice_cancellations_used, ahora
        )
        if sin_peso:
            model.notice_window_started_at = desde
            model.notice_cancellations_used = usados
            await self._session.commit()
        return sin_peso

    async def lock_agenda(self, profile_id: UUID) -> None:
        # `FOR NO KEY UPDATE` choca con sí mismo pero no con el KEY SHARE que
        # toman los turnos al apuntar a este perfil: sólo serializa a quienes
        # piden esta agenda. En SQLite no emite nada (la base escribe de a
        # uno), así que ahí no protege ni molesta.
        await self._session.execute(
            select(WorkerProfileModel.id)
            .where(WorkerProfileModel.id == profile_id)
            .with_for_update(key_share=True)
        )

    async def record_no_show(self, profile_id: UUID) -> None:
        model = await self._session.get(WorkerProfileModel, profile_id)
        if model is None:
            return
        model.no_shows += 1
        self._recompute_badges_and_level(model)
        await self._session.commit()

    async def record_arrival_report(self, profile_id: UUID) -> None:
        # UPDATE atómico: dos avisos a la vez (dos turnos) suman los dos.
        await self._session.execute(
            update(WorkerProfileModel)
            .where(WorkerProfileModel.id == profile_id)
            .values(arrival_reports=WorkerProfileModel.arrival_reports + 1)
        )
        await self._session.commit()

    async def claim_available_now_ask(
        self, profile_id: UUID, until: datetime, asked_at: datetime
    ) -> bool:
        # UPDATE con condición: si la persona lo apagó o eligió seguir entre
        # que la pasada la listó y este momento, `until` ya no coincide y no
        # se le pregunta; y dos pasadas a la vez preguntan una sola vez.
        result = await self._session.execute(
            update(WorkerProfileModel)
            .where(
                WorkerProfileModel.id == profile_id,
                WorkerProfileModel.available_now_until == until,
                WorkerProfileModel.available_now_asked_at.is_(None),
            )
            .values(available_now_asked_at=asked_at)
        )
        await self._session.commit()
        return result.rowcount == 1

    async def save_available_now(self, profile: WorkerProfile) -> WorkerProfile:
        # UPDATE explícito y no `update(profile)`: guardando el modelo, un dato
        # que quedó igual a como se leyó no se escribe, y la pregunta que el
        # reloj anotó mientras tanto sobrevivía en la ventana nueva.
        await self._session.execute(
            update(WorkerProfileModel)
            .where(WorkerProfileModel.id == profile.id)
            .values(
                available_now_latitude=profile.available_now_latitude,
                available_now_longitude=profile.available_now_longitude,
                available_now_until=profile.available_now_until,
                available_now_asked_at=profile.available_now_asked_at,
            )
        )
        await self._session.commit()
        model = await self._session.get(
            WorkerProfileModel, profile.id, populate_existing=True
        )
        if model is None:
            raise ValueError("El perfil no existe")
        return _to_entity(model)

    async def expire_available_now(self, profile_id: UUID, until: datetime) -> bool:
        result = await self._session.execute(
            update(WorkerProfileModel)
            .where(
                WorkerProfileModel.id == profile_id,
                WorkerProfileModel.available_now_until == until,
            )
            .values(
                available_now_latitude=None,
                available_now_longitude=None,
                available_now_until=None,
                available_now_asked_at=None,
            )
        )
        await self._session.commit()
        return result.rowcount == 1

    async def list_with_available_now_set(self) -> list[WorkerProfile]:
        stmt = select(WorkerProfileModel).where(
            WorkerProfileModel.available_now_until.is_not(None)
        )
        result = await self._session.execute(stmt)
        return [_to_entity(model) for model in result.scalars().all()]

    async def count_engagement_stats(self) -> WorkerEngagementStats:
        # Una sola query con SUM/CASE (mismo patrón que
        # `UserRepository.count_stats`), no traer filas y contar en Python.
        stmt = select(
            func.sum(WorkerProfileModel.events_completed).label("completed_total"),
            func.sum(WorkerProfileModel.cancellations).label("cancellations_total"),
            func.sum(WorkerProfileModel.no_shows).label("no_shows_total"),
            func.sum(case((WorkerProfileModel.events_completed >= 1, 1), else_=0)).label(
                "workers_1plus"
            ),
            func.sum(case((WorkerProfileModel.events_completed >= 2, 1), else_=0)).label(
                "workers_2plus"
            ),
        ).where(
            # Las cuentas de prueba no cuentan en los números (ADR-0049).
            WorkerProfileModel.user_id.not_in(ids_de_cuentas_de_prueba())
        )
        row = (await self._session.execute(stmt)).one()
        return WorkerEngagementStats(
            completed_total=row.completed_total or 0,
            cancellations_total=row.cancellations_total or 0,
            no_shows_total=row.no_shows_total or 0,
            workers_with_1plus_events=row.workers_1plus or 0,
            workers_with_2plus_events=row.workers_2plus or 0,
        )

    async def user_ids_with_complete_profile(self, user_ids: Sequence[UUID]) -> set[UUID]:
        found: set[UUID] = set()
        for chunk in chunks(user_ids):
            rows = await self._session.execute(
                select(WorkerProfileModel.user_id, WorkerProfileModel.skills).where(
                    WorkerProfileModel.user_id.in_(chunk),
                    WorkerProfileModel.latitude.is_not(None),
                    WorkerProfileModel.longitude.is_not(None),
                )
            )
            found |= {user_id for user_id, skills in rows.all() if skills}
        return found

    @staticmethod
    def _recompute_badges_and_level(model: WorkerProfileModel) -> None:
        """Recalcula `badges`/`level` a partir de las métricas ya actualizadas
        del modelo (ADR-0004), usando las funciones puras de dominio."""
        profile = _to_entity(model)
        badges = compute_badges(profile)
        # Orden estable (el del catálogo `WorkerBadge`), no el de iteración de un set.
        model.badges = [b.value for b in WorkerBadge if b in badges]
        model.level = compute_level(profile).value
