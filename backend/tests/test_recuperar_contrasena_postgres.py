"""El tope de enlaces de recuperación con dos pedidos a la vez.

Es el mismo hueco que tenía el reenvío de la confirmación
(`tests/test_reenvio_de_confirmacion_postgres.py`): en Postgres dos pedidos
simultáneos de una misma cuenta contaban los mismos enlaces y pasaban los
dos el tope por día. Acá cada pedido pasa además por el control de robot,
así que cuesta más aprovecharlo, pero el tope tiene que ser un tope.

Corre sólo con `TEST_POSTGRES_URL` (`tests/conftest.py`), que es como corre CI.
"""

import asyncio
from datetime import timedelta
from uuid import UUID

import pytest
from httpx import AsyncClient
from sqlalchemy import func, select
from sqlalchemy.ext.asyncio import AsyncSession, async_sessionmaker

from app.modules.identity.application import services as identity_services
from app.modules.identity.domain.entities import PasswordResetToken
from app.modules.identity.infrastructure.models import PasswordResetTokenModel
from app.modules.identity.infrastructure.repositories import (
    SqlAlchemyPasswordResetTokenRepository,
)
from app.modules.notification.infrastructure.fake_email_sender import FakeEmailSender
from tests.conftest import register_user, solo_en_postgres
from tests.test_password_reset import (  # noqa: F401  (la fixture se usa por nombre)
    _envejecer_tokens,
    fake_email_sender,
)

pytestmark = [pytest.mark.asyncio, solo_en_postgres]

EMAIL = "carrera_clave@staffya.com"


async def test_dos_pedidos_a_la_vez_no_pasan_el_tope(
    client: AsyncClient,
    fake_email_sender: FakeEmailSender,  # noqa: F811
    session_factory: async_sessionmaker[AsyncSession],
    monkeypatch: pytest.MonkeyPatch,
):
    tope = identity_services.PASSWORD_RESET_MAX_PER_DAY

    def pedir():
        return client.post("/api/v1/auth/forgot-password", json={"email": EMAIL})

    # La cuenta queda a un enlace del tope, con el último fuera de la espera
    # de 5 minutos: hay lugar para uno solo.
    await register_user(client, email=EMAIL)
    for _ in range(tope - 1):
        assert (await pedir()).status_code == 202
        await _envejecer_tokens(session_factory, timedelta(minutes=10))
    # El alta mandó la confirmación; el resto son los de recuperación.
    assert len(fake_email_sender.sent) == 1 + (tope - 1)

    # El que termina de contar espera al otro (medio segundo como mucho): así
    # los dos tienen el conteo viejo en la mano antes de que alguno guarde.
    contaron = 0
    los_dos = asyncio.Event()
    contar = SqlAlchemyPasswordResetTokenRepository.list_latest_for_user

    async def contar_y_esperar_al_otro(
        self: SqlAlchemyPasswordResetTokenRepository, user_id: UUID, limit: int
    ) -> list[PasswordResetToken]:
        nonlocal contaron
        enlaces = await contar(self, user_id, limit)
        contaron += 1
        if contaron == 2:
            los_dos.set()
        try:
            await asyncio.wait_for(los_dos.wait(), timeout=0.5)
        except asyncio.TimeoutError:
            pass
        return enlaces

    monkeypatch.setattr(
        SqlAlchemyPasswordResetTokenRepository,
        "list_latest_for_user",
        contar_y_esperar_al_otro,
    )

    respuestas = await asyncio.gather(pedir(), pedir())

    # Los dos contestan igual (no revelan nada) y sale un solo mail.
    assert [r.status_code for r in respuestas] == [202, 202]
    assert len(fake_email_sender.sent) == 1 + tope
    async with session_factory() as session:
        guardados = await session.scalar(
            select(func.count()).select_from(PasswordResetTokenModel)
        )
    assert guardados == tope
