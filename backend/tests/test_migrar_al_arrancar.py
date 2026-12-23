"""Volver a una versión anterior tiene que poder (auditoría previa a la beta,
punto 14).

Render levanta la imagen vieja tal como era. Si la versión nueva había migrado
la base, `alembic upgrade head` de la vieja cortaba con «Can't locate revision»
y la app no arrancaba."""

import asyncio
import os
import subprocess
import sys
from pathlib import Path

import pytest
from sqlalchemy import text
from sqlalchemy.ext.asyncio import create_async_engine

from scripts import migrar
from tests.conftest import solo_en_postgres

BACKEND = Path(__file__).resolve().parents[1]


@pytest.fixture
def upgrades(monkeypatch) -> list[str]:
    hechos: list[str] = []
    monkeypatch.setattr(migrar.command, "upgrade", lambda _config, hasta: hechos.append(hasta))
    return hechos


def _base_en(monkeypatch, *revisiones: str) -> None:
    async def en_la_base():
        return revisiones

    monkeypatch.setattr(migrar, "migraciones_de_la_base", en_la_base)


@pytest.mark.parametrize("en_la_base", [(), ("0079",)], ids=["base nueva", "atrasada"])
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
    """Los tres casos con el comando real y una base real."""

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
    finally:
        asyncio.run(ejecutar(f"update alembic_version set version_num = '{actual}'"))
