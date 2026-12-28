"""El tope de enlaces de confirmación con dos pedidos a la vez.

SQLite escribe de a uno: ahí dos pedidos nunca cuentan los enlaces en el
mismo instante. En Postgres sí, y sin tomar la fila de la cuenta los dos
leían el mismo conteo y pasaban los dos: con una ráfaga, una sola cuenta
sacaba muchos más mails que su tope por día.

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
from app.modules.identity.domain.entities import EmailVerificationToken
from app.modules.identity.infrastructure.models import EmailVerificationTokenModel
from app.modules.identity.infrastructure.repositories import (
    SqlAlchemyEmailVerificationTokenRepository,
)
from app.modules.notification.infrastructure.fake_email_sender import FakeEmailSender
from tests.conftest import register_user, solo_en_postgres
from tests.test_email_verification import (  # noqa: F401  (la fixture se usa por nombre)
    _envejecer_enlaces,
    fake_email_sender,
)

pytestmark = [pytest.mark.asyncio, solo_en_postgres]

EMAIL = "carrera_conf@staffya.com"


async def test_dos_pedidos_a_la_vez_no_pasan_el_tope(
    client: AsyncClient,
    fake_email_sender: FakeEmailSender,  # noqa: F811
    session_factory: async_sessionmaker[AsyncSession],
    monkeypatch: pytest.MonkeyPatch,
):
    tope = identity_services.EMAIL_VERIFICATION_MAX_PER_DAY

    def pedir():
        return client.post("/api/v1/auth/resend-verification", json={"email": EMAIL})

    # La cuenta queda a un enlace del tope, con el último fuera de la espera
    # de 5 minutos: hay lugar para uno solo.
    await register_user(client, email=EMAIL)
    for _ in range(tope - 2):
        await _envejecer_enlaces(session_factory, timedelta(minutes=10))
        assert (await pedir()).status_code == 202
    await _envejecer_enlaces(session_factory, timedelta(minutes=10))
    assert len(fake_email_sender.sent) == tope - 1

    # El que termina de contar espera al otro (medio segundo como mucho): así
    # los dos tienen el conteo viejo en la mano antes de que alguno guarde.
    contaron = 0
    los_dos = asyncio.Event()
    contar = SqlAlchemyEmailVerificationTokenRepository.list_latest_for_user

    async def contar_y_esperar_al_otro(
        self: SqlAlchemyEmailVerificationTokenRepository, user_id: UUID, limit: int
    ) -> list[EmailVerificationToken]:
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
        SqlAlchemyEmailVerificationTokenRepository,
        "list_latest_for_user",
        contar_y_esperar_al_otro,
    )

    respuestas = await asyncio.gather(pedir(), pedir())

    # Los dos contestan igual (no revelan nada) y sale un solo mail.
    assert [r.status_code for r in respuestas] == [202, 202]
    assert len(fake_email_sender.sent) == tope
    async with session_factory() as session:
        guardados = await session.scalar(
            select(func.count()).select_from(EmailVerificationTokenModel)
        )
    assert guardados == tope
