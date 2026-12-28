"""Pedir «más» turnos no repite ni saltea puestos (auditoría previa a la
beta, 2026-12-27).

Los puestos de un evento se crean juntos: comparten lugar, urgencia y hora de
creación (en Postgres, `now()` es la hora en que empezó la transacción). El
listado ordenaba por esas tres cosas y nada más, así que entre iguales el
orden lo decidía la base, y podía cambiar de un pedido al siguiente: con
`offset`, la segunda página repetía puestos de la primera y salteaba otros.

Ahora el `id` desempata. La prueba pide el orden por `id` entre iguales, que
es lo único que se puede comprobar sin depender del motor.
"""

from datetime import datetime, timedelta, timezone
from decimal import Decimal
from uuid import UUID

import pytest
from httpx import AsyncClient
from sqlalchemy.ext.asyncio import AsyncSession, async_sessionmaker

from app.modules.shift.domain.value_objects import ShiftStatus
from app.modules.shift.infrastructure.models import ShiftModel
from tests.test_cerca_es_cerca import PALERMO, _company_id, _employer, _feed, _north_of, _worker

pytestmark = pytest.mark.asyncio

PUESTOS = 7
POR_PAGINA = 3


async def _evento(
    session_factory: async_sessionmaker[AsyncSession],
    company_id: UUID,
    at: tuple[float, float],
) -> list[str]:
    """Los puestos de un evento, directo en la base: mismo lugar, misma
    urgencia y misma hora de creación. Devuelve sus ids, ordenados."""
    now = datetime.now(timezone.utc)
    creado = now - timedelta(minutes=30)
    async with session_factory() as session:
        puestos = [
            ShiftModel(
                company_id=company_id,
                position="mozo",
                quantity=1,
                start_at=now + timedelta(days=2),
                end_at=now + timedelta(days=2, hours=6),
                pay_amount=Decimal("70000.00"),
                urgent=False,
                city="Palermo",
                latitude=at[0],
                longitude=at[1],
                status=ShiftStatus.PUBLICADO.value,
                published_at=creado,
                created_at=creado,
            )
            for _ in range(PUESTOS)
        ]
        session.add_all(puestos)
        await session.commit()
        return sorted(str(p.id) for p in puestos)


async def _todas_las_paginas(client: AsyncClient, headers: dict, **params) -> list[str]:
    vistos: list[str] = []
    for offset in range(0, PUESTOS + POR_PAGINA, POR_PAGINA):
        pagina = await _feed(client, headers, limit=POR_PAGINA, offset=offset, **params)
        vistos += [s["id"] for s in pagina]
    return vistos


async def test_buscar_con_ubicacion_no_repite_ni_saltea_puestos_de_un_evento(
    client: AsyncClient, session_factory: async_sessionmaker[AsyncSession]
):
    bar = await _employer(client, "pagina_buscar_bar@staffya.com", city="Palermo", at=PALERMO)
    puestos = await _evento(session_factory, await _company_id(client, bar), _north_of(PALERMO, 1))
    worker = await _worker(client, "pagina_buscar_w@staffya.com", at=PALERMO, city="Palermo")

    assert await _todas_las_paginas(client, worker, scope="all") == puestos


async def test_buscar_sin_zona_en_el_perfil_no_repite_ni_saltea(
    client: AsyncClient, session_factory: async_sessionmaker[AsyncSession]
):
    bar = await _employer(client, "pagina_sinzona_bar@staffya.com", city="Palermo", at=PALERMO)
    puestos = await _evento(session_factory, await _company_id(client, bar), _north_of(PALERMO, 1))
    worker = await _worker(client, "pagina_sinzona_w@staffya.com")

    assert await _todas_las_paginas(client, worker, scope="all") == puestos


async def test_el_inicio_tampoco_repite_ni_saltea(
    client: AsyncClient, session_factory: async_sessionmaker[AsyncSession]
):
    """«Cerca tuyo» corta la página después de medir, sobre el listado sin
    tope: ese listado también tiene que salir siempre en el mismo orden."""
    bar = await _employer(client, "pagina_inicio_bar@staffya.com", city="Palermo", at=PALERMO)
    puestos = await _evento(session_factory, await _company_id(client, bar), _north_of(PALERMO, 1))
    worker = await _worker(client, "pagina_inicio_w@staffya.com", at=PALERMO, city="Palermo")

    assert await _todas_las_paginas(client, worker) == puestos
