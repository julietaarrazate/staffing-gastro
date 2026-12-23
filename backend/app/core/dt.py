"""Utilidad de comparación de datetimes entre dialectos de base de datos.

En SQLite (tests) los datetimes vuelven sin `tzinfo`; en Postgres las
columnas `TIMESTAMPTZ` sí lo preservan. `naive()` lleva los dos a la misma
forma antes de comparar: el mismo instante, en UTC y sin zona. Uno que ya
viene sin zona se toma como UTC. Antes vivía
duplicada (idéntica, cinco veces) en `identity/domain/entities.py`,
`subscription/domain/entities.py`, `shift/application/services.py`,
`shift/application/scheduler.py` y `admin/application/services.py`
(CLEANUP_REPORT.md).
"""

from datetime import UTC, datetime

from app.core.tz import ARG_TZ


def naive(dt: datetime) -> datetime:
    return dt if dt.tzinfo is None else dt.astimezone(UTC).replace(tzinfo=None)


def parse_iso_datetime(value: str | None) -> datetime | None:
    """Gemini puede devolver un horario mal formado (o directamente texto en
    vez de ISO-8601) pese al `responseSchema` — se descarta ese campo en vez
    de romper el endpoint entero; el usuario lo completa a mano. Antes vivía
    como `_safe_datetime`, sólo en `shift/api/routes.py`."""
    if not value:
        return None
    try:
        parsed = datetime.fromisoformat(value)
    except ValueError:
        return None
    # Sin zona (la IA se olvidó del offset): es hora argentina, no la del
    # celular de quien lo lea después.
    if parsed.tzinfo is None:
        parsed = parsed.replace(tzinfo=ARG_TZ)
    return parsed
