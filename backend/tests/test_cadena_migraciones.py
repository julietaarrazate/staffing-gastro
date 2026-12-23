"""Candado de la cadena de migraciones de Alembic.

Los tests arman el esquema con `create_all`, así que nunca recorren
`alembic/versions/`. Render sí: corre `alembic upgrade head` al deployar. Una
migración cuyo `down_revision` apunta a otra que no está en la rama, o dos
ramas que agregan la misma revisión, daban verde en CI y recién fallaban en el
deploy (pasó con 0041/0042 el 2026-10-23, en PRs paralelos).

Lee los archivos con `ScriptDirectory` (sin base de datos) y exige:

1. Todo `down_revision` existe (si no, Alembic no puede armar la cadena).
2. Una sola cabeza.
3. Un archivo por revisión, y el número del nombre coincide con su
   `revision` (dos ramas que crean "0042" chocan acá y no en el deploy).
4. Desde la 0062, la versión anterior de la app anda con la base ya migrada:
   una migración suma, no quita ni renombra, y lo que suma es opcional o trae
   un valor por defecto en la base. De eso depende poder volver atrás
   (`scripts/migrar.py`; la regla, en docs/reference/DATABASE.md).
"""

from __future__ import annotations

import re
from pathlib import Path
from unittest.mock import MagicMock

import pytest
import sqlalchemy as sa
from alembic.config import Config
from alembic.script import Script, ScriptDirectory
from alembic.util import CommandError

BACKEND = Path(__file__).resolve().parents[1]
VERSIONS = BACKEND / "alembic" / "versions"


def _script() -> ScriptDirectory:
    config = Config(str(BACKEND / "alembic.ini"))
    config.set_main_option("script_location", str(BACKEND / "alembic"))
    return ScriptDirectory.from_config(config)


def _revisions() -> list[Script]:
    try:
        return list(_script().walk_revisions())
    except (KeyError, CommandError) as exc:
        pytest.fail(f"Cadena de migraciones rota (¿down_revision que no existe?): {exc!r}")


def test_todo_down_revision_existe():
    assert _revisions()


def test_una_sola_cabeza():
    _revisions()
    heads = _script().get_heads()
    assert len(heads) == 1, f"Más de una cabeza de migraciones: {sorted(heads)}"


def test_un_archivo_por_revision_y_nombre_coincide():
    archivos = sorted(p.name for p in VERSIONS.glob("*.py") if p.name != "__init__.py")
    revisiones = _revisions()
    assert len(archivos) == len(revisiones), (
        f"Hay {len(archivos)} archivos y {len(revisiones)} revisiones: "
        "dos archivos declaran la misma revision"
    )
    distintos = [
        (Path(rev.path).name, rev.revision)
        for rev in revisiones
        if Path(rev.path).name.split("_", 1)[0] != rev.revision
    ]
    assert not distintos, f"Archivo y revision no coinciden: {distintos}"


# --- La versión anterior anda con la base ya migrada ----------------------------

# Una migración que quita algo que la versión anterior YA no usa puede pasar
# diciéndolo: `VUELTA_ATRAS_REVISADA = "por qué la versión anterior anda igual"`.
EXCEPCION = "VUELTA_ATRAS_REVISADA"
SQL_QUE_ROMPE = re.compile(r"drop\s+(column|table)|\brename\b|set\s+not\s+null", re.IGNORECASE)


def _rompe_la_version_anterior(modulo) -> list[str]:
    """Corre el `upgrade()` contra un `op` de mentira y devuelve lo que la
    versión anterior no podría manejar."""
    op = MagicMock()
    original, modulo.op = modulo.op, op
    try:
        modulo.upgrade()
    finally:
        modulo.op = original
    problemas = []
    for nombre, args, kwargs in op.mock_calls:
        if nombre in {"drop_column", "drop_table", "rename_table"}:
            problemas.append(f"{nombre}{args}")
        elif nombre == "alter_column" and (
            kwargs.get("new_column_name") or kwargs.get("nullable") is False
        ):
            problemas.append(f"alter_column{args} {kwargs}")
        elif nombre == "add_column":
            columna = args[1]
            if not columna.nullable and columna.server_default is None:
                problemas.append(f"{args[0]}.{columna.name} es obligatoria y sin valor por defecto")
        elif nombre == "execute" and SQL_QUE_ROMPE.search(str(args[0])):
            problemas.append(f"execute: {args[0]}")
    return problemas


@pytest.mark.parametrize(
    "revision", [r for r in _script().walk_revisions() if r.revision >= "0062"],
    ids=lambda r: r.revision,
)
def test_la_version_anterior_anda_con_la_base_migrada(revision: Script):
    if getattr(revision.module, EXCEPCION, None):
        pytest.skip(getattr(revision.module, EXCEPCION))
    problemas = _rompe_la_version_anterior(revision.module)
    assert not problemas, (
        f"La {revision.revision} no deja volver a la versión anterior: {problemas}. Sumá la "
        "columna opcional (o con server_default) y quitá la vieja en otro deploy; si la "
        f"versión anterior ya no la usa, explicalo en `{EXCEPCION}`."
    )


@pytest.mark.parametrize(
    ("cambio", "rompe"),
    [
        (lambda op: op.add_column("t", sa.Column("a", sa.Integer(), nullable=True)), False),
        (
            lambda op: op.add_column(
                "t", sa.Column("a", sa.Integer(), nullable=False, server_default="0")
            ),
            False,
        ),
        (lambda op: op.create_table("t", sa.Column("a", sa.Integer(), nullable=False)), False),
        (lambda op: op.add_column("t", sa.Column("a", sa.Integer(), nullable=False)), True),
        (lambda op: op.drop_column("t", "a"), True),
        (lambda op: op.drop_table("t"), True),
        (lambda op: op.alter_column("t", "a", new_column_name="b"), True),
        (lambda op: op.alter_column("t", "a", nullable=False), True),
        (lambda op: op.execute("ALTER TABLE t RENAME COLUMN a TO b"), True),
    ],
)
def test_el_control_reconoce_lo_que_rompe(cambio, rompe):
    class Migracion:
        op = None

        @classmethod
        def upgrade(cls):
            cambio(cls.op)

    assert bool(_rompe_la_version_anterior(Migracion)) is rompe
