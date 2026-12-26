"""Paginación de los listados: el salto (`offset`) que comparten todas las rutas.

Con sólo `ge=0`, un `offset` enorme pasaba la validación y la base lo
rechazaba: error 500 en vez de un 422 que diga qué está mal. Ningún listado
tiene, ni de lejos, un millón de filas para una sola cuenta.
"""

from typing import Annotated

from fastapi import Query

MAX_OFFSET = 1_000_000

OffsetDep = Annotated[int, Query(ge=0, le=MAX_OFFSET)]
