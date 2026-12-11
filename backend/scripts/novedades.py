"""Avisos de novedades de la app («Sumamos puestos nuevos»), una sola vez por
persona.

Corre en el arranque del contenedor (`scripts/startup_seed.py`), después de
las migraciones, así el aviso sale solo con el deploy que trae la novedad: no
hace falta que nadie corra un comando en Render. También se puede correr a
mano:

    cd backend
    python -m scripts.novedades

**Es idempotente.** Cada novedad tiene un `link` propio (con `?novedad=`); a
quien ya tiene un aviso con ese link no se le manda otro, así que los deploys
siguientes no repiten nada. Pasada la fecha `hasta` la novedad deja de
mandarse: si la limpieza de avisos viejos borrara el primero, no vuelve a
salir meses después.

Le llega a las cuentas activas del rol (no a las suspendidas ni a admins). El
aviso queda en la campanita y, a quien tiene las notificaciones prendidas, le
llega como push (`add_many`, con la regla de `push_policy.py`).
"""

from __future__ import annotations

import asyncio
from dataclasses import dataclass
from datetime import date

from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession, async_sessionmaker

from app.core.tz import hoy_art
from app.modules.identity.domain.value_objects import UserRole, UserStatus
from app.modules.identity.infrastructure.models import UserModel
from app.modules.notification.domain.entities import Notification
from app.modules.notification.domain.value_objects import NotificationType
from app.modules.notification.infrastructure.models import NotificationModel
from app.modules.notification.infrastructure.push_tasks import drain_pending_pushes
from app.modules.notification.infrastructure.repositories import (
    SqlAlchemyNotificationRepository,
)

# De a cuántos se guardan los avisos (un INSERT y un COMMIT por tanda).
_TANDA = 200
# Cuánto se espera a que salgan los push antes de terminar el proceso.
_ESPERA_PUSH_SEGUNDOS = 30.0


@dataclass(frozen=True)
class Novedad:
    rol: UserRole
    titulo: str
    mensaje: str
    # Identifica la novedad: a quien ya tiene un aviso con este link no se le
    # manda otro. Lleva a la pantalla donde se usa lo nuevo.
    link: str
    # Último día (de Argentina) en que se manda.
    hasta: date


NOVEDADES: tuple[Novedad, ...] = (
    # Puestos nuevos (2026-12-11): de 10 a 20 (`WorkerSkill`). Quien trabaja
    # los tilda en su perfil para que le lleguen esos turnos; el comercio los
    # elige al publicar.
    Novedad(
        rol=UserRole.WORKER,
        titulo="Sumamos puestos nuevos",
        mensaje=(
            "Parrillero, pizzero, pastelero, bachero, sommelier y más. "
            "Tildalos en tu perfil para que te lleguen esos turnos."
        ),
        link="/profile/edit?novedad=puestos-2026-12",
        hasta=date(2027, 1, 15),
    ),
    Novedad(
        rol=UserRole.EMPLOYER,
        titulo="Ya podés pedir más puestos",
        mensaje=(
            "Parrillero, pizzero, pastelero, bachero, sommelier y más: "
            "elegilos al publicar un turno."
        ),
        link="/shifts/new?novedad=puestos-2026-12",
        hasta=date(2027, 1, 15),
    ),
)


async def _destinatarios(session: AsyncSession, novedad: Novedad) -> list:
    """Cuentas activas del rol que todavía no tienen este aviso."""
    ya_avisados = select(NotificationModel.user_id).where(
        NotificationModel.type == NotificationType.NEW_POSITIONS.value,
        NotificationModel.link == novedad.link,
    )
    return list(
        (
            await session.execute(
                select(UserModel.id).where(
                    UserModel.role == novedad.rol.value,
                    UserModel.status == UserStatus.ACTIVE.value,
                    UserModel.id.not_in(ya_avisados),
                )
            )
        )
        .scalars()
        .all()
    )


async def avisar(
    sessions: async_sessionmaker[AsyncSession],
    *,
    hoy: date | None = None,
    novedades: tuple[Novedad, ...] = NOVEDADES,
) -> int:
    """Manda las novedades vigentes a quien le falten. Devuelve cuántos
    avisos se crearon."""
    hoy = hoy or hoy_art()
    creados = 0
    for novedad in novedades:
        if hoy > novedad.hasta:
            continue
        async with sessions() as session:
            ids = await _destinatarios(session, novedad)
            repo = SqlAlchemyNotificationRepository(session)
            for i in range(0, len(ids), _TANDA):
                await repo.add_many(
                    [
                        Notification(
                            user_id=user_id,
                            type=NotificationType.NEW_POSITIONS,
                            title=novedad.titulo,
                            message=novedad.mensaje,
                            link=novedad.link,
                        )
                        for user_id in ids[i : i + _TANDA]
                    ]
                )
            creados += len(ids)
    # Los push salen en tareas de fondo: en un proceso que termina acá hay
    # que esperarlos, o se cortan a la mitad.
    await drain_pending_pushes(timeout=_ESPERA_PUSH_SEGUNDOS)
    return creados


def main() -> None:
    from app.core.database import AsyncSessionLocal, engine

    async def _correr() -> int:
        try:
            return await avisar(AsyncSessionLocal)
        finally:
            await engine.dispose()

    print(f"[novedades] {asyncio.run(_correr())} avisos nuevos")


if __name__ == "__main__":
    main()
