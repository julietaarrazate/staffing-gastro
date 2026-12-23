"""Pone la base al día antes de levantar la app: el primer paso del `CMD`.

Hace lo mismo que `alembic upgrade head`, con una diferencia: si la base está
en una migración que esta versión no conoce, no la toca y deja arrancar.

Eso pasa al volver atrás. Render guarda la imagen de cada deploy y «Rollback»
la levanta tal como era, con este paso adentro; si la versión de la que se
vuelve había migrado la base, `alembic upgrade head` cortaba con «Can't locate
revision» y la app no arrancaba, justo cuando hacía falta volver. La versión
anterior anda con la base nueva porque las migraciones sólo suman (la regla
está en docs/reference/DATABASE.md y la cuida `tests/test_cadena_migraciones.py`).

Una migración que falla sigue frenando el arranque: Render deja atendiendo a la
versión que ya estaba.
"""

import asyncio
from collections.abc import Iterable
from pathlib import Path

from alembic import command
from alembic.config import Config
from alembic.runtime.migration import MigrationContext
from alembic.script import ScriptDirectory
from sqlalchemy.ext.asyncio import create_async_engine

from app.core.config import settings

BACKEND = Path(__file__).resolve().parents[1]


def configuracion() -> Config:
    config = Config(str(BACKEND / "alembic.ini"))
    config.set_main_option("script_location", str(BACKEND / "alembic"))
    return config


async def migraciones_de_la_base() -> tuple[str, ...]:
    """En qué migración está la base; vacío si es nueva."""
    engine = create_async_engine(settings.database_url)
    try:
        async with engine.connect() as connection:
            return await connection.run_sync(
                lambda sync: MigrationContext.configure(sync).get_current_heads()
            )
    finally:
        await engine.dispose()


def desconocidas(en_la_base: Iterable[str], config: Config) -> list[str]:
    """Las migraciones de la base que esta versión no tiene."""
    propias = {r.revision for r in ScriptDirectory.from_config(config).walk_revisions()}
    return sorted(set(en_la_base) - propias)


def main() -> None:
    config = configuracion()
    ajenas = desconocidas(asyncio.run(migraciones_de_la_base()), config)
    if ajenas:
        print(
            f"[migrar] ALERTA: la base está en la migración {', '.join(ajenas)}, que esta "
            "versión no conoce. Es lo esperado al volver a una versión anterior: no se "
            "migra nada y la app arranca igual."
        )
        return
    command.upgrade(config, "head")


if __name__ == "__main__":
    main()
