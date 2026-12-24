"""Helpers de los tests de avisos a quienes están cerca (ADR-0054).

Cuándo sale cada tanda depende de la hora argentina (de madrugada no sale
ninguna que pueda esperar). Con la hora real, un test pasaría o no según a qué
hora corra la suite: acá siempre son las 15 de mañana."""

from datetime import datetime, timedelta, timezone
from uuid import UUID

from app.core.tz import now_art
from app.modules.shift.application import tandas
from app.modules.shift.domain.tandas_de_avisos import ESPERA_SEGUNDA_TANDA
from app.modules.shift.infrastructure.models import ShiftModel

YA_TOCA_LA_SEGUNDA = ESPERA_SEGUNDA_TANDA + timedelta(minutes=1)


def a_las(hora: int, *, dia: int = 1) -> datetime:
    """Esa hora argentina, dentro de `dia` días, en UTC."""
    momento = (now_art() + timedelta(days=dia)).replace(hour=hora, minute=0, second=0)
    return momento.replace(microsecond=0).astimezone(timezone.utc)


def son(monkeypatch, ahora: datetime) -> datetime:
    """Pone en hora el reloj de los avisos."""
    monkeypatch.setattr(tandas, "_ahora", lambda: ahora)
    return ahora


async def lleva_buscando(
    session_factory,
    monkeypatch,
    *turnos: str,
    hace: timedelta = YA_TOCA_LA_SEGUNDA,
    empieza_en: timedelta = timedelta(days=2),
    ahora: datetime | None = None,
) -> datetime:
    """Hace de cuenta que los turnos llevan `hace` publicados y sin nadie, y que
    empiezan en `empieza_en`. Devuelve qué hora quedó en el reloj."""
    ahora = son(monkeypatch, ahora or a_las(15))
    async with session_factory() as session:
        for turno in turnos:
            model = await session.get(ShiftModel, UUID(turno))
            assert model is not None
            dura = model.end_at - model.start_at
            model.published_at = model.searching_since = ahora - hace
            if model.escalated_at is not None:
                # No había nadie en el círculo chico: la amplia salió al publicar.
                model.escalated_at = ahora - hace
            model.start_at = ahora + empieza_en
            model.end_at = model.start_at + dura
        await session.commit()
    return ahora
