"""Partir una lista larga de ids en tandas, para los `IN (...)` de las
consultas: una cohorte grande no tiene que pasar de los parámetros que acepta
la base en una sola sentencia."""

from collections.abc import Iterator, Sequence
from typing import TypeVar

T = TypeVar("T")

CHUNK_SIZE = 1000


def chunks(items: Sequence[T], size: int = CHUNK_SIZE) -> Iterator[Sequence[T]]:
    for start in range(0, len(items), size):
        yield items[start : start + size]
