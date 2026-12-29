"""Adaptador SQLAlchemy del CandidateRepository.

Lee directamente de `worker_profiles` (módulo worker) y mapea a los DTOs
livianos del dominio de matching, sin depender de sus entidades.
"""

import json
from datetime import datetime, timezone

from sqlalchemy import ColumnElement, String, and_, cast, exists, func, or_, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.dt import naive as _naive
from app.core.geo import bounding_box
from app.modules.identity.application.services import GUEST_ACCOUNT_EMAILS
from app.modules.identity.domain.value_objects import UserRole, UserStatus
from app.modules.identity.infrastructure.cuentas_de_prueba import del_arenero
from app.modules.identity.infrastructure.models import RefreshSessionModel, UserModel
from app.modules.matching.domain.entities import CandidateProfile
from app.modules.matching.domain.repositories import (
    CandidateRepository,
    NearArea,
    PeopleGroup,
)
from app.modules.matching.domain.value_objects import SIN_ABRIR_LA_APP
from app.modules.notification.infrastructure.models import PushSubscriptionModel
from app.modules.worker.domain.entities import AVAILABLE_NOW_TTL
from app.modules.worker.domain.value_objects import GamificationLevel, WorkerBadge, WorkerSkill
from app.modules.worker.infrastructure.models import WorkerProfileModel


def _resolve_position(
    model: WorkerProfileModel,
) -> tuple[float | None, float | None, bool, datetime | None]:
    """ADR-0014: mientras "Disponible ahora" está vigente, esa posición
    reemplaza a la del perfil para TODO lo que mida distancia (matching y
    mapa) — un solo punto de resolución para que el resto del dominio no
    tenga que conocer las dos fuentes posibles.

    `position_updated_at` (cuándo se prendió) se deriva de `available_now_until
    - AVAILABLE_NOW_TTL` en vez de guardar un cuarto campo "since": el TTL es
    una constante del sistema, no algo que el usuario elige, así que alcanza
    con recalcularlo."""
    if model.available_now_until is not None and _naive(
        datetime.now(timezone.utc)
    ) < _naive(model.available_now_until):
        since = model.available_now_until - AVAILABLE_NOW_TTL
        return model.available_now_latitude, model.available_now_longitude, True, since
    return model.latitude, model.longitude, False, None


def _abrio_la_app(ahora: datetime) -> ColumnElement[bool]:
    """¿La persona abrió la app en los últimos `SIN_ABRIR_LA_APP`? (ADR-0059,
    `worker_profiles` junto con `users`).

    No se guarda una «última vez activa»: se lee de lo que el ingreso ya
    escribe. Cada vez que alguien entra, o vuelve después de un rato (el pase
    de acceso dura 15 minutos y se renueva solo al usar la app), nace una fila
    en `refresh_sessions`. Cerrar sesión la revoca pero no la borra, y las
    vencidas se limpian recién a los 30 días, así que para este plazo la fila
    más nueva siempre está.

    Registrarse también es haber estado: una cuenta de menos de ese plazo
    cuenta aunque no tenga ninguna sesión guardada."""
    desde = ahora - SIN_ABRIR_LA_APP
    entro = exists().where(
        RefreshSessionModel.user_id == UserModel.id,
        RefreshSessionModel.created_at >= desde,
    )
    return or_(UserModel.created_at >= desde, entro)


def _to_candidate(
    model: WorkerProfileModel, full_name: str, activa: bool = True
) -> CandidateProfile:
    latitude, longitude, is_live, updated_at = _resolve_position(model)
    return CandidateProfile(
        profile_id=model.id,
        user_id=model.user_id,
        full_name=full_name,
        photo_url=model.photo_url,
        skills=tuple(WorkerSkill(s) for s in (model.skills or [])),
        years_experience=model.years_experience,
        rating=model.rating,
        punctuality_rate=model.punctuality_rate,
        punctuality_samples=model.punctuality_samples or 0,
        events_completed=model.events_completed,
        cancellations=model.cancellations,
        no_shows=model.no_shows,
        is_available=model.is_available,
        latitude=latitude,
        longitude=longitude,
        is_live_position=is_live,
        position_updated_at=updated_at,
        badges=tuple(WorkerBadge(b) for b in (model.badges or [])),
        level=GamificationLevel(model.level),
        city=model.city,
        activa=activa,
    )


def _es_candidato(arenero: bool | None) -> list[ColumnElement[bool]]:
    """A quién se le puede avisar de un turno o mostrar a un comercio
    (`worker_profiles` junto con `users`)."""
    # La cuenta invitado del trabajador (`GUEST_ACCESS_PIN`, "Explorar sin
    # cuenta") es un sandbox compartido, no un trabajador real: no debe
    # aparecer para un comercio/admin buscando a quién contratar.
    # Tener un `worker_profile` no alcanza: sólo cuentas con rol
    # trabajador y activas. Un admin con un perfil viejo de pruebas
    # recibía los avisos de "turno cerca tuyo" (86 sin leer en la cuenta
    # de Julieta, 2026-10-30) y podía salir como candidato; un suspendido
    # no puede entrar, así que avisarle o recomendarlo no sirve.
    condiciones = [
        WorkerProfileModel.is_available.is_(True),
        UserModel.role == UserRole.WORKER.value,
        UserModel.status == UserStatus.ACTIVE.value,
        UserModel.email.notin_(GUEST_ACCOUNT_EMAILS),
    ]
    # Arenero (ADR-0049): un comercio de prueba sólo encuentra, recomienda
    # y avisa a trabajadores de prueba, y uno real sólo a reales.
    condicion = del_arenero(arenero)
    if condicion is not None:
        condiciones.append(condicion)
    return condiciones


class SqlAlchemyCandidateRepository(CandidateRepository):
    def __init__(self, session: AsyncSession) -> None:
        self._session = session

    async def list_available(
        self,
        skill: WorkerSkill | None = None,
        near: NearArea | None = None,
        arenero: bool | None = None,
        incluir_inactivas: bool = False,
        solo_en_vivo: bool = False,
    ) -> list[CandidateProfile]:
        # P3 (docs/audits/PERFORMANCE_REPORT.md): antes se traían TODOS los
        # `worker_profiles` disponibles y se filtraba por `skill` en Python
        # (full scan). Ahora is_available + skill se filtran en SQL; el
        # scoring ponderado (Haversine, experiencia, etc.) sigue en Python
        # sobre el subconjunto ya acotado, porque es lógica de dominio.
        #
        # `skills` es una columna JSON (lista de strings). SQLAlchemy no
        # tiene un operador "contiene" portable entre SQLite y Postgres para
        # el tipo genérico `JSON` (Postgres tendría `@>`/`?|` sobre JSONB,
        # SQLite no). En cambio, `CAST(skills AS TEXT) LIKE '%"mozo"%'` sí es
        # portable: ambos motores serializan el string como JSON entrecomillado
        # (`"mozo"`), y como buscamos el token completo entre comillas (no un
        # substring libre), no matchea skills que sólo comparten prefijo
        # (p. ej. filtrar por "mozo" no matchea un skill guardado como
        # "mozo_bar").
        ahora = datetime.now(timezone.utc)
        activa = _abrio_la_app(ahora)
        stmt = (
            select(WorkerProfileModel, UserModel.full_name, activa.label("activa"))
            .join(UserModel, UserModel.id == WorkerProfileModel.user_id)
            .where(*_es_candidato(arenero))
        )
        if solo_en_vivo:
            # El tablero de la administración mira sólo a quien tiene
            # «Disponible ahora» vigente, cada 30 segundos: se corta acá para
            # no traer todos los perfiles. Quién está en vivo lo sigue
            # diciendo `_resolve_position` al leer la fila.
            stmt = stmt.where(WorkerProfileModel.available_now_until > ahora)
        if not incluir_inactivas:
            # Al comercio no se le muestra a quien no abre la app hace rato
            # (ADR-0059). Los avisos sí la piden: le siguen llegando, y es lo
            # que la puede traer de vuelta.
            stmt = stmt.where(activa)
        if skill is not None:
            needle = f'%"{skill.value}"%'
            stmt = stmt.where(cast(WorkerProfileModel.skills, String).like(needle))
        if near is not None:
            # Con miles de altas, traer a todos los del puesto y medir en
            # Python frenaba al único proceso (0,6 s con 5.000; revisión
            # previa a la beta, 2026-12-16). La caja es un filtro grueso que
            # cualquier base resuelve; la distancia exacta se sigue midiendo
            # afuera. Entra quien tiene el domicilio o la posición de
            # «Disponible ahora» adentro (cuál vale se decide al leer la fila,
            # `_resolve_position`) y quien no cargó domicilio, que cuenta por
            # ciudad.
            lat_min, lat_max, lng_min, lng_max = bounding_box(
                near.latitude, near.longitude, near.radius_km
            )
            stmt = stmt.where(
                or_(
                    WorkerProfileModel.latitude.is_(None),
                    WorkerProfileModel.longitude.is_(None),
                    and_(
                        WorkerProfileModel.latitude.between(lat_min, lat_max),
                        WorkerProfileModel.longitude.between(lng_min, lng_max),
                    ),
                    and_(
                        WorkerProfileModel.available_now_latitude.between(lat_min, lat_max),
                        WorkerProfileModel.available_now_longitude.between(lng_min, lng_max),
                    ),
                )
            )
        result = await self._session.execute(stmt)
        rows = result.all()
        return [
            _to_candidate(model, full_name, bool(activa))
            for model, full_name, activa in rows
        ]

    async def count_people(self, arenero: bool | None = None) -> list[PeopleGroup]:
        # Una fila por persona aunque tenga los avisos en dos teléfonos.
        con_avisos = select(PushSubscriptionModel.user_id).distinct().subquery()
        # `json` no se puede agrupar en Postgres: se agrupa su texto.
        puestos = cast(WorkerProfileModel.skills, String)
        result = await self._session.execute(
            select(
                WorkerProfileModel.city,
                puestos,
                func.count(),
                func.count(con_avisos.c.user_id),
            )
            .join(UserModel, UserModel.id == WorkerProfileModel.user_id)
            .outerjoin(con_avisos, con_avisos.c.user_id == UserModel.id)
            .where(*_es_candidato(arenero))
            .group_by(WorkerProfileModel.city, puestos)
        )
        return [
            PeopleGroup(
                city=city,
                skills=tuple(json.loads(skills or "[]") or ()),
                people=people,
                with_push=with_push,
            )
            for city, skills, people, with_push in result.all()
        ]
