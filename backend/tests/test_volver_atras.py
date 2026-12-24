"""Volver a una versión anterior tiene que poder (auditoría previa a la beta,
punto 14).

Render levanta la imagen vieja tal como era. Si la versión nueva había migrado
la base, `alembic upgrade head` de la vieja cortaba con «Can't locate revision»
y la app no arrancaba. Y una vez levantada tiene que poder leer lo que la
versión nueva alcanzó a guardar."""

import asyncio
import os
import subprocess
import sys
from pathlib import Path
from uuid import UUID

import pytest
from httpx import AsyncClient
from sqlalchemy import text, update
from sqlalchemy.ext.asyncio import create_async_engine

from app.modules.application.infrastructure.models import ShiftApplicationModel
from app.modules.notification.infrastructure.models import NotificationModel
from scripts import migrar
from tests.conftest import solo_en_postgres
from tests.test_cuentas_suspendidas import _apply, _assign, _employer, _published, _worker

BACKEND = Path(__file__).resolve().parents[1]


# --- La app arranca con la base de una versión más nueva -------------------------


@pytest.fixture
def upgrades(monkeypatch) -> list[str]:
    hechos: list[str] = []
    monkeypatch.setattr(migrar.command, "upgrade", lambda _config, hasta: hechos.append(hasta))
    return hechos


def _base_en(monkeypatch, *revisiones: str, falta: tuple[str, ...] = ()) -> None:
    async def en_la_base():
        return revisiones

    async def lo_que_falta():
        return list(falta)

    monkeypatch.setattr(migrar, "migraciones_de_la_base", en_la_base)
    monkeypatch.setattr(migrar, "lo_que_falta", lo_que_falta)


@pytest.mark.parametrize("en_la_base", [(), ("0079",)], ids=["vacia", "atrasada"])
def test_migra_como_siempre(monkeypatch, upgrades, en_la_base):
    _base_en(monkeypatch, *en_la_base)
    migrar.main()
    assert upgrades == ["head"]


def test_con_la_base_de_una_version_mas_nueva_no_migra_y_deja_arrancar(
    monkeypatch, upgrades, capsys
):
    _base_en(monkeypatch, "9999")
    migrar.main()
    assert upgrades == []
    aviso = capsys.readouterr().out
    assert "ALERTA" in aviso and "9999" in aviso


@pytest.mark.parametrize("en_la_base", ["9999", "0080"], ids=["desconocida", "conocida"])
def test_una_base_a_la_que_le_falta_algo_frena_el_arranque(monkeypatch, upgrades, en_la_base):
    """El «Revert» de un PR borra su migración. Con la 0081 aplicada y sin
    archivo, la 0082 que venga después no se aplica (desconocida); y si alguien
    reusa el número, Alembic la da por hecha (conocida)."""
    _base_en(monkeypatch, en_la_base, falta=("shifts.columna_nueva",))
    with pytest.raises(SystemExit) as corte:
        migrar.main()
    assert "shifts.columna_nueva" in str(corte.value.code)


def test_una_migracion_que_falla_frena_el_arranque(monkeypatch):
    _base_en(monkeypatch, "0079")

    def rompe(*_):
        raise RuntimeError("no se pudo migrar")

    monkeypatch.setattr(migrar.command, "upgrade", rompe)
    with pytest.raises(RuntimeError):
        migrar.main()


def test_el_contenedor_arranca_con_este_paso():
    arranque = [
        linea for linea in (BACKEND / "Dockerfile").read_text().splitlines()
        if linea.startswith("CMD")
    ]
    assert len(arranque) == 1
    assert arranque[0].startswith("CMD python -m scripts.migrar && ")
    assert "alembic upgrade" not in arranque[0]


@solo_en_postgres
def test_de_verdad_contra_postgres(postgres_del_proceso):
    """Los casos de arriba con el comando real y una base real."""

    async def ejecutar(sql: str) -> str | None:
        engine = create_async_engine(postgres_del_proceso)
        async with engine.begin() as conn:
            resultado = await conn.execute(text(sql))
            valor = resultado.scalar() if resultado.returns_rows else None
        await engine.dispose()
        return valor

    def arrancar() -> subprocess.CompletedProcess:
        return subprocess.run(
            [sys.executable, "-m", "scripts.migrar"],
            cwd=BACKEND,
            env={**os.environ, "DATABASE_URL": postgres_del_proceso},
            capture_output=True,
            text=True,
        )

    actual = asyncio.run(ejecutar("select version_num from alembic_version"))
    try:
        assert arrancar().returncode == 0
        asyncio.run(ejecutar("update alembic_version set version_num = '9999'"))
        vuelta = arrancar()
        assert vuelta.returncode == 0, vuelta.stderr[-1500:]
        assert "ALERTA" in vuelta.stdout
        assert asyncio.run(ejecutar("select version_num from alembic_version")) == "9999"

        # Además le falta una columna y una tabla de las que usa esta versión.
        asyncio.run(ejecutar("alter table notifications rename column link to link_x"))
        asyncio.run(ejecutar("alter table support_tickets rename to support_tickets_x"))
        incompleta = arrancar()
        assert incompleta.returncode == 1
        assert "usa notifications.link, support_tickets, y la base" in incompleta.stderr
    finally:
        asyncio.run(ejecutar("alter table if exists support_tickets_x rename to support_tickets"))
        if asyncio.run(
            ejecutar(
                "select count(*) from information_schema.columns "
                "where table_name = 'notifications' and column_name = 'link_x'"
            )
        ):
            asyncio.run(ejecutar("alter table notifications rename column link_x to link"))
        asyncio.run(ejecutar(f"update alembic_version set version_num = '{actual}'"))


# --- Y lee lo que esa versión guardó ----------------------------------------------


@pytest.mark.asyncio
async def test_un_aviso_de_un_tipo_que_no_conoce_se_ve_igual(client: AsyncClient, session_factory):
    comercio = await _employer(client, "atras_c1@staffya.com")
    turno = await _published(client, comercio)
    persona, _ = await _worker(client, "atras_w1@staffya.com", "Ana Moza")
    await _apply(client, turno, persona)
    async with session_factory() as session:
        await session.execute(update(NotificationModel).values(type="algo_de_una_version_nueva"))
        await session.commit()

    respuesta = await client.get("/api/v1/notifications", headers=comercio)

    assert respuesta.status_code == 200, respuesta.text
    aviso = respuesta.json()[0]
    assert aviso["type"] == "other"
    assert aviso["title"] and aviso["link"]


@pytest.mark.asyncio
async def test_un_motivo_que_no_conoce_no_rompe_las_listas(client: AsyncClient, session_factory):
    comercio = await _employer(client, "atras_c2@staffya.com")
    turno = await _published(client, comercio)
    persona, perfil = await _worker(client, "atras_w2@staffya.com", "Ana Moza")
    await _apply(client, turno, persona)
    assert (await _assign(client, turno, comercio, perfil)).status_code == 200
    async with session_factory() as session:
        await session.execute(
            update(ShiftApplicationModel)
            .where(ShiftApplicationModel.shift_id == UUID(turno))
            .values(status="desasignada", motivo="motivo_nuevo")
        )
        await session.commit()

    postulantes = await client.get(f"/api/v1/applications/shifts/{turno}", headers=comercio)
    assert postulantes.status_code == 200, postulantes.text
    assert [p["motivo"] for p in postulantes.json()] == ["otro"]
    mias = await client.get("/api/v1/applications/mine", headers=persona)
    assert mias.status_code == 200, mias.text
    assert mias.json()[0]["status"] == "desasignada"
