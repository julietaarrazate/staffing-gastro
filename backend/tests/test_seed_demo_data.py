"""Tests del script de siembra de datos demo (`scripts/seed_demo_data.py`).

Cubren: 1) que el seed sigue siendo idempotente (no duplica nada en una
segunda corrida) y 2) que esa segunda corrida —el caso real de cada arranque
con `SEED_DEMO_DATA=true` en producción, ver `scripts/startup_seed.py` y
`docs/audits/PERFORMANCE_REPORT.md` § "Seed en cada arranque"— es BARATA: una
consulta por lote (`WHERE email IN (...)`) en vez de un `exists_by_email`
secuencial por cada una de las 26 entradas demo (12 comercios + 14
trabajadores).
"""

from contextlib import contextmanager

import pytest
from sqlalchemy import event, func, select
from sqlalchemy.ext.asyncio import async_sessionmaker

from app.modules.identity.infrastructure.models import UserModel
from scripts import seed_demo_data

pytestmark = pytest.mark.asyncio


@contextmanager
def _count_queries(session_factory: async_sessionmaker):
    counter = {"n": 0}
    engine = session_factory.kw["bind"]

    def _on_execute(conn, cursor, statement, parameters, context, executemany):
        counter["n"] += 1

    event.listen(engine.sync_engine, "before_cursor_execute", _on_execute)
    try:
        yield counter
    finally:
        event.remove(engine.sync_engine, "before_cursor_execute", _on_execute)


async def _user_count(session_factory: async_sessionmaker) -> int:
    async with session_factory() as session:
        result = await session.execute(select(func.count()).select_from(UserModel))
        return result.scalar_one()


async def test_seed_is_idempotent(session_factory, monkeypatch):
    """Correr el seed dos veces no duplica usuarios (mismo comportamiento de
    siempre: `EmailAlreadyExistsError`/chequeo batch hacen que la segunda
    corrida no cree nada nuevo). Incluye las 4 cuentas compartidas (2
    invitado + 2 de prueba, `_seed_shared_account_photos`, 2026-08-16) además
    de los comercios/trabajadores ficticios."""
    monkeypatch.setattr(seed_demo_data, "AsyncSessionLocal", session_factory)

    await seed_demo_data.main()
    n_companies = len(seed_demo_data.COMPANIES)
    n_workers = len(seed_demo_data.WORKERS)
    n_shared = len(seed_demo_data._SHARED_ACCOUNTS)
    first_run_count = await _user_count(session_factory)
    assert first_run_count == n_companies + n_workers + n_shared

    await seed_demo_data.main()
    second_run_count = await _user_count(session_factory)
    assert second_run_count == first_run_count


async def test_second_seed_run_is_cheap_regardless_of_demo_size(session_factory, monkeypatch):
    """R-perf (docs/audits/PERFORMANCE_REPORT.md): la segunda corrida (el caso real
    de cada arranque con datos ya sembrados) hace un número de queries
    CONSTANTE — no una por cada una de las 26 entradas demo. Antes de este
    fix eran >= 26 (una `exists_by_email` secuencial por comercio/trabajador,
    todas antes de descartar el turno de siembra por completo)."""
    monkeypatch.setattr(seed_demo_data, "AsyncSessionLocal", session_factory)

    await seed_demo_data.main()  # primera corrida: siembra todo

    with _count_queries(session_factory) as counter:
        await seed_demo_data.main()  # segunda corrida: ya está todo sembrado

    n_demo_entries = len(seed_demo_data.COMPANIES) + len(seed_demo_data.WORKERS)
    assert n_demo_entries >= 26  # documenta el tamaño real del dataset demo

    # 2 queries batch (1 `_existing_emails` para comercios + 1 para
    # trabajadores) + 0 de turnos (el seed de turnos corta apenas ve que no
    # hay comercios nuevos) + 3 de `_seed_shared_account_photos` (2026-08-16:
    # 1 select de las 4 cuentas compartidas + 1 `photo_urls_by_user_ids` de
    # comercios + 1 de trabajadores) = 5 en el caso real medido. Se deja
    # margen (<=8, no ajustado al número exacto) para no acoplar el test a
    # detalles internos menores, pero bien lejos de 26+.
    assert counter["n"] <= 8, (
        f"se esperaban <=8 queries en la segunda corrida (constante, no una "
        f"por cada una de las {n_demo_entries} entradas demo), se hicieron "
        f"{counter['n']}"
    )


async def test_demo_always_has_open_future_shifts(session_factory, monkeypatch):
    """La demo tiene que verse poblada SIEMPRE que `SEED_DEMO_DATA` esté
    prendido, no sólo el día que se crearon los comercios: antes los turnos
    se sembraban una única vez y al día siguiente ya habían pasado. Si un
    comercio demo se queda sin turnos vigentes, el próximo arranque le repone;
    si todavía tiene, no le duplica."""
    from sqlalchemy import update

    from app.modules.shift.infrastructure.models import ShiftModel

    monkeypatch.setattr(seed_demo_data, "AsyncSessionLocal", session_factory)
    await seed_demo_data.main()

    async def open_count() -> int:
        async with session_factory() as session:
            result = await session.execute(
                select(func.count())
                .select_from(ShiftModel)
                .where(ShiftModel.status.in_(["publicado", "buscando_personal"]))
            )
            return result.scalar_one()

    first = await open_count()
    assert first == len(seed_demo_data.SHIFTS)

    # Segunda corrida con todo vigente: no duplica.
    await seed_demo_data.main()
    assert await open_count() == first

    # Pasa el tiempo: los turnos se resuelven como no cubiertos (ADR-0015).
    async with session_factory() as session:
        await session.execute(update(ShiftModel).values(status="no_cubierto"))
        await session.commit()
    assert await open_count() == 0

    await seed_demo_data.main()
    assert await open_count() == len(seed_demo_data.SHIFTS)


def test_demo_shift_starts_at_a_plausible_hour():
    """Un turno demo arranca a la hora típica de su puesto (hora de
    Argentina) y nunca en menos de 2 h."""
    from datetime import UTC, datetime, timedelta

    from app.modules.worker.domain.value_objects import WorkerSkill

    now = datetime(2026, 9, 22, 23, 30, tzinfo=UTC)  # 20:30 en Argentina
    start = seed_demo_data._next_demo_start(WorkerSkill.BARISTA, 0, now)
    assert (start - timedelta(hours=3)).hour == 8  # 8 de la mañana en AR
    assert start - now >= timedelta(hours=2)

    start = seed_demo_data._next_demo_start(WorkerSkill.BARTENDER, 0, now)
    assert (start - timedelta(hours=3)).hour == 21
    assert start - now >= timedelta(hours=2)


async def test_el_arranque_quita_las_fotos_de_demostracion_de_las_cuentas_del_seed(
    session_factory, monkeypatch
):
    """Las imágenes de pravatar.cc y loremflickr.com que se sembraron hasta
    2026-12-18 quedan en null en las cuentas del seed (invitado, prueba y
    demo), sin tocar otras cuentas ni otros hosts; la segunda pasada no hace
    nada más."""
    from sqlalchemy import update

    from app.modules.company.infrastructure.models import CompanyProfileModel
    from app.modules.worker.infrastructure.models import WorkerProfileModel

    monkeypatch.setattr(seed_demo_data, "AsyncSessionLocal", session_factory)
    await seed_demo_data.main()

    async with session_factory() as session:
        ids = {
            row.email: row.id
            for row in (await session.execute(select(UserModel.id, UserModel.email))).all()
        }
        w_demo = ids[seed_demo_data.WORKERS[0]["email"]]
        c_demo = ids[seed_demo_data.COMPANIES[0]["email"]]
        c_guest = ids[seed_demo_data.COMPANIES[1]["email"]]
        await session.execute(
            update(WorkerProfileModel)
            .where(WorkerProfileModel.user_id == w_demo)
            .values(photo_url="https://i.pravatar.cc/300?img=12")
        )
        await session.execute(
            update(CompanyProfileModel)
            .where(CompanyProfileModel.user_id == c_demo)
            .values(
                logo_url="https://loremflickr.com/600/400/bar?lock=1",
                cover_photo_url="https://loremflickr.com/600/400/bar?lock=2",
            )
        )
        # Un host que NO es de demostración, en una cuenta del seed: se queda.
        await session.execute(
            update(CompanyProfileModel)
            .where(CompanyProfileModel.user_id == c_guest)
            .values(logo_url="https://res.cloudinary.com/x/image/upload/v1/oido/perfiles/a.jpg")
        )
        await session.commit()

    await seed_demo_data.seed_shared_account_photos()
    await seed_demo_data.main()

    async with session_factory() as session:
        w = (
            await session.execute(
                select(WorkerProfileModel.photo_url).where(WorkerProfileModel.user_id == w_demo)
            )
        ).scalar_one()
        c = (
            await session.execute(
                select(CompanyProfileModel.logo_url, CompanyProfileModel.cover_photo_url).where(
                    CompanyProfileModel.user_id == c_demo
                )
            )
        ).one()
        g = (
            await session.execute(
                select(CompanyProfileModel.logo_url).where(CompanyProfileModel.user_id == c_guest)
            )
        ).scalar_one()
    assert w is None
    assert tuple(c) == (None, None)
    assert g and "cloudinary" in g
