"""Soltar la conexión a la base antes de esperar a un servicio de afuera.

Para las rutas que, después de leer, esperan algo que puede tardar (la IA:
hasta 20 segundos por intento, con reintentos). `await soltar()` justo antes
de esa espera devuelve la conexión al pool (`release_connection`, ADR-0040);
lo que la ruta lea o escriba después toma otra.

Sin esto cada pedido a la IA tenía tomada una de las 11 conexiones todo lo
que tardara Google: once pedidos juntos de una sola cuenta dejaban a todos
los demás esperando la base.

Sólo vale después de LEER (ver `release_connection`): se llama antes de
cualquier escritura del pedido.
"""

from typing import Annotated

from fastapi import Depends
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.database import get_session, release_connection


class ConnectionReleaser:
    def __init__(self, session: AsyncSession) -> None:
        self._session = session

    async def __call__(self) -> None:
        await release_connection(self._session)


def get_connection_releaser(
    session: Annotated[AsyncSession, Depends(get_session)],
) -> ConnectionReleaser:
    return ConnectionReleaser(session)


SoltarConexionDep = Annotated[ConnectionReleaser, Depends(get_connection_releaser)]
