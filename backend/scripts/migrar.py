"""Pone la base al día antes de levantar la app: el primer paso del `CMD`.

Hace lo mismo que `alembic upgrade head`, con dos diferencias:

1. Si la base está en una migración que esta versión no conoce, no la toca y
   deja arrancar. Eso pasa al volver atrás. Render guarda la imagen de cada
   deploy y «Rollback» la levanta tal como era, con este paso adentro; si la
   versión de la que se vuelve había migrado la base, `alembic upgrade head`
   cortaba con «Can't locate revision» y la app no arrancaba, justo cuando
   hacía falta volver. La versión anterior anda con la base nueva porque las
   migraciones sólo suman (la regla está en docs/reference/DATABASE.md y la
   cuida `tests/test_cadena_migraciones.py`).
2. Antes de seguir mira que la base tenga todo lo que esta versión usa. Si se
   borró el archivo de una migración ya aplicada (el «Revert» de un PR lo
   hace), las que vengan después no se aplican, y sin este control la app
   arrancaría igual y daría error en cada pantalla que las necesita.

Una migración que falla, o una base a la que le falta algo, frena el arranque:
Render deja atendiendo a la versión que ya estaba.
"""

import asyncio
import sys
from collections.abc import Callable, Iterable
from importlib import import_module
from pathlib import Path
from typing import TypeVar

from alembic import command
from alembic.config import Config
from alembic.runtime.migration import MigrationContext
from alembic.script import ScriptDirectory
from sqlalchemy import Connection, inspect
from sqlalchemy.ext.asyncio import create_async_engine

from app.core.config import settings
from app.core.database import Base

BACKEND = Path(__file__).resolve().parents[1]

T = TypeVar("T")


def configuracion() -> Config:
    config = Config(str(BACKEND / "alembic.ini"))
    config.set_main_option("script_location", str(BACKEND / "alembic"))
    return config


async def _preguntar_a_la_base(pregunta: Callable[[Connection], T]) -> T:
    engine = create_async_engine(settings.database_url)
    try:
        async with engine.connect() as connection:
            return await connection.run_sync(pregunta)
    finally:
        await engine.dispose()


async def migraciones_de_la_base() -> tuple[str, ...]:
    """En qué migración está la base; vacío si es nueva."""
    return await _preguntar_a_la_base(
        lambda connection: MigrationContext.configure(connection).get_current_heads()
    )


def desconocidas(en_la_base: Iterable[str], config: Config) -> list[str]:
    """Las migraciones de la base que esta versión no tiene."""
    propias = {r.revision for r in ScriptDirectory.from_config(config).walk_revisions()}
    return sorted(set(en_la_base) - propias)


def _registrar_las_tablas() -> None:
    """Importa todo lo que define una tabla, para que esté en `Base.metadata`."""
    import_module("app.core.idempotency")
    for archivo in sorted((BACKEND / "app" / "modules").glob("*/infrastructure/models.py")):
        import_module(".".join(archivo.relative_to(BACKEND).with_suffix("").parts))


async def lo_que_falta() -> list[str]:
    """Las tablas y columnas que usa esta versión y la base no tiene."""
    _registrar_las_tablas()
    en_la_base = await _preguntar_a_la_base(
        lambda connection: {
            tabla: {columna["name"] for columna in columnas}
            for (_, tabla), columnas in inspect(connection).get_multi_columns().items()
        }
    )
    faltan: list[str] = []
    for nombre, tabla in sorted(Base.metadata.tables.items()):
        if nombre not in en_la_base:
            faltan.append(nombre)
        else:
            faltan += sorted(
                f"{nombre}.{columna.name}"
                for columna in tabla.columns
                if columna.name not in en_la_base[nombre]
            )
    return faltan


def main() -> None:
    config = configuracion()
    en_la_base = asyncio.run(migraciones_de_la_base())
    ajenas = desconocidas(en_la_base, config)
    if ajenas:
        print(
            f"[migrar] ALERTA: la base está en la migración {', '.join(ajenas)}, que esta "
            "versión no conoce. Es lo esperado al volver a una versión anterior: no se "
            "migra nada."
        )
    else:
        command.upgrade(config, "head")
    if faltan := asyncio.run(lo_que_falta()):
        sys.exit(
            f"[migrar] ERROR: esta versión usa {', '.join(faltan)}, y la base no lo tiene. "
            "La app no arranca y queda atendiendo la versión que ya estaba. Suele ser que "
            "se borró el archivo de una migración ya aplicada, por ejemplo al revertir su "
            "PR: hay que devolverlo (docs/reference/INCIDENTES.md, §3)."
        )


if __name__ == "__main__":
    main()
