"""El candado de la generación de sesiones de una cuenta (ADR-0041).

Todo lo que depende de que las sesiones de una cuenta no se hayan cerrado
(guardar una sesión, rotarla, activar la verificación en dos pasos) lo
comprueba con esto, en la misma transacción en la que escribe.
"""

from uuid import UUID

from sqlalchemy import Select, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.modules.identity.infrastructure.models import UserModel


def generation_lock(user_id: UUID, generation: int) -> Select:
    """La fila de la cuenta, si sigue en la generación `generation`, tomada
    en modo compartido. Sin el `FOR SHARE` la comprobación no frena a un
    cierre en bloque que llega al mismo tiempo: hay una prueba que mira que
    la consulta lo lleve."""
    return (
        select(UserModel.id)
        .where(UserModel.id == user_id, UserModel.session_generation == generation)
        .with_for_update(read=True)
    )


async def generation_is_current(db: AsyncSession, user_id: UUID, generation: int) -> bool:
    """Si la cuenta sigue en la generación de sesiones `generation`, con su
    fila tomada hasta que la transacción termine.

    En Postgres es un `SELECT … FOR SHARE`: si un cierre en bloque ya subió
    la generación y todavía no confirmó, espera y después no encuentra la
    fila; si llega primero, el cierre espera a que esta transacción confirme
    y entonces ve lo que guardó. Dos pedidos que guardan sesión no se
    esperan entre sí. SQLite (los tests) ignora el `FOR SHARE`: ahí escribe
    uno por vez."""
    found = await db.execute(generation_lock(user_id, generation))
    return found.first() is not None
