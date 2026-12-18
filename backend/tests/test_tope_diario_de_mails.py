"""El tope propio de mails por día (ADR-0030, `email_quota.py`).

El plan gratis de Resend da 100 mails por día y rechaza el resto sin avisar.
Estas pruebas fijan lo que el tope promete: corta por prioridad, siempre deja
lugar para recuperar la contraseña, sobrevive a un reinicio (vive en la base),
avisa a la admin una sola vez por corte y nunca rompe el flujo que manda.
"""

import asyncio
import json
import logging
import os
from collections.abc import AsyncIterator
from datetime import date

import httpx
import pytest
import pytest_asyncio
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession, async_sessionmaker, create_async_engine

from app.core.database import Base

from app.core.config import Settings
from app.modules.notification.domain.email_sender import EmailPriority
from app.modules.notification.infrastructure import email_quota, resend_email_sender
from app.modules.notification.infrastructure.email_quota import EmailDailyQuota
from app.modules.notification.infrastructure.models import EmailDailyUsageModel
from app.modules.notification.infrastructure.resend_email_sender import ResendEmailSender

ADMIN = "admin@oido.test"


def _settings(**overrides) -> Settings:
    base = dict(
        resend_api_key="re_test",
        admin_emails=ADMIN,
        email_daily_limit_urgente=6,
        email_daily_limit_importante=4,
        email_daily_limit_resto=2,
    )
    base.update(overrides)
    return Settings(**base)


class _Resend:
    """Resend de mentira: guarda lo que recibió y contesta lo que se le pida."""

    def __init__(self) -> None:
        self.recibidos: list[dict] = []
        self.respuesta = httpx.Response(200, json={"id": "x"})
        self.error: Exception | None = None

    def handler(self, request: httpx.Request) -> httpx.Response:
        if self.error is not None:
            raise self.error
        self.recibidos.append(json.loads(request.content))
        return self.respuesta

    @property
    def destinatarios(self) -> list[str]:
        return [mail["to"][0] for mail in self.recibidos]

    def a_personas(self) -> list[str]:
        return [to for to in self.destinatarios if to != ADMIN]

    def a_la_admin(self) -> list[str]:
        return [mail["subject"] for mail in self.recibidos if mail["to"][0] == ADMIN]


@pytest.fixture
def resend(monkeypatch) -> _Resend:
    falso = _Resend()
    real = httpx.AsyncClient

    def cliente(**kwargs):
        return real(transport=httpx.MockTransport(falso.handler), **kwargs)

    monkeypatch.setattr(resend_email_sender.httpx, "AsyncClient", cliente)
    resend_email_sender.reset_logged_cuts()
    return falso


def _sender(session_factory, **overrides) -> ResendEmailSender:
    settings = _settings(**overrides)
    return ResendEmailSender(settings, EmailDailyQuota(settings, session_factory))


async def _mandar(sender, n: int, priority: EmailPriority, prefijo: str = "p") -> None:
    for i in range(n):
        await sender.send(f"{prefijo}{i}@x.test", "Asunto", "<p>hola</p>", priority=priority)


async def _fila(session_factory) -> EmailDailyUsageModel:
    async with session_factory() as session:
        return (await session.execute(select(EmailDailyUsageModel))).scalar_one()


async def test_cada_prioridad_se_corta_en_su_tope_y_lo_urgente_sale_ultimo(
    session_factory, resend
):
    sender = _sender(session_factory)

    await _mandar(sender, 5, EmailPriority.RESTO, "resto")
    assert resend.a_personas() == ["resto0@x.test", "resto1@x.test"]

    await _mandar(sender, 5, EmailPriority.IMPORTANTE, "imp")
    assert resend.a_personas()[2:] == ["imp0@x.test", "imp1@x.test"]

    await _mandar(sender, 5, EmailPriority.URGENTE, "urg")
    assert resend.a_personas()[4:] == ["urg0@x.test", "urg1@x.test"]

    assert (await _fila(session_factory)).sent == 6


async def test_con_el_resto_cortado_recuperar_la_contrasena_sigue_saliendo(
    session_factory, resend
):
    sender = _sender(session_factory)
    await _mandar(sender, 10, EmailPriority.RESTO)
    await _mandar(sender, 10, EmailPriority.IMPORTANTE)

    await sender.send("olvido@x.test", "Restablecé", "<p>x</p>", priority=EmailPriority.URGENTE)

    assert resend.a_personas()[-1] == "olvido@x.test"


async def test_un_mail_sin_prioridad_declarada_cuenta_como_resto(session_factory, resend):
    sender = _sender(session_factory)
    for i in range(4):
        await sender.send(f"s{i}@x.test", "Asunto", "<p>x</p>")
    assert len(resend.a_personas()) == 2


async def test_la_cuenta_sobrevive_a_un_reinicio(session_factory, resend):
    await _mandar(_sender(session_factory), 2, EmailPriority.RESTO)

    # Proceso nuevo: otro adaptador y otra cuenta sobre la misma base.
    await _mandar(_sender(session_factory), 3, EmailPriority.RESTO, "despues")

    assert resend.a_personas() == ["p0@x.test", "p1@x.test"]


async def test_al_cambiar_el_dia_la_cuenta_arranca_de_cero(
    session_factory, resend, monkeypatch
):
    sender = _sender(session_factory)
    monkeypatch.setattr(email_quota, "_hoy_utc", lambda: date(2026, 12, 18))
    await _mandar(sender, 3, EmailPriority.RESTO, "hoy")
    monkeypatch.setattr(email_quota, "_hoy_utc", lambda: date(2026, 12, 19))
    await _mandar(sender, 3, EmailPriority.RESTO, "maniana")

    assert resend.a_personas() == [
        "hoy0@x.test",
        "hoy1@x.test",
        "maniana0@x.test",
        "maniana1@x.test",
    ]


async def test_la_admin_recibe_un_solo_aviso_por_corte(session_factory, resend):
    sender = _sender(session_factory)

    await _mandar(sender, 1, EmailPriority.RESTO)
    assert resend.a_la_admin() == []

    await _mandar(sender, 4, EmailPriority.RESTO)
    assert resend.a_la_admin() == ["Oído: se están recortando los mails de hoy"]

    await _mandar(sender, 10, EmailPriority.URGENTE)
    await _mandar(sender, 10, EmailPriority.URGENTE)
    assert resend.a_la_admin() == [
        "Oído: se están recortando los mails de hoy",
        "Oído: se agotó el cupo de mails de hoy",
    ]
    # Los avisos no ocupan lugar de la cuenta.
    assert (await _fila(session_factory)).sent == 6


async def test_un_corte_deja_una_sola_linea_en_el_registro(session_factory, resend, caplog):
    sender = _sender(session_factory)
    with caplog.at_level(logging.WARNING):
        await _mandar(sender, 12, EmailPriority.RESTO)
    cortes = [r for r in caplog.records if "tope diario alcanzado" in r.getMessage()]
    assert len(cortes) == 1
    assert not [r for r in caplog.records if r.levelno >= logging.ERROR]


async def test_si_resend_dice_cupo_agotado_se_deja_de_intentar_y_no_es_un_error(
    session_factory, resend, caplog
):
    sender = _sender(session_factory, admin_emails="")
    await _mandar(sender, 1, EmailPriority.URGENTE)
    resend.respuesta = httpx.Response(
        429, json={"name": "daily_quota_exceeded", "message": "..."}
    )
    with caplog.at_level(logging.WARNING):
        await sender.send("a@x.test", "Asunto", "<p>x</p>", priority=EmailPriority.URGENTE)
        recibidos = len(resend.recibidos)
        await _mandar(sender, 5, EmailPriority.URGENTE)

    assert len(resend.recibidos) == recibidos  # no se volvió a llamar a Resend
    assert not [r for r in caplog.records if r.levelno >= logging.ERROR]


async def test_un_429_por_ritmo_no_agota_el_dia(session_factory, resend):
    sender = _sender(session_factory)
    resend.respuesta = httpx.Response(429, json={"name": "rate_limit_exceeded"})
    await sender.send("a@x.test", "Asunto", "<p>x</p>", priority=EmailPriority.URGENTE)
    resend.respuesta = httpx.Response(200, json={"id": "x"})
    await sender.send("b@x.test", "Asunto", "<p>x</p>", priority=EmailPriority.URGENTE)
    assert resend.a_personas()[-1] == "b@x.test"


async def test_nunca_rompe_el_flujo_que_manda(session_factory, resend):
    sender = _sender(session_factory)
    resend.error = httpx.ConnectError("sin red")
    await sender.send("a@x.test", "Asunto", "<p>x</p>", priority=EmailPriority.URGENTE)


async def test_si_falla_la_cuenta_el_mail_sale_igual(session_factory, resend):
    settings = _settings()

    class _CuentaRota(EmailDailyQuota):
        async def reserve(self, priority):
            raise RuntimeError("base caída")

    sender = ResendEmailSender(settings, _CuentaRota(settings, session_factory))
    await sender.send("a@x.test", "Asunto", "<p>x</p>", priority=EmailPriority.URGENTE)
    assert resend.a_personas() == ["a@x.test"]


async def test_que_falle_el_aviso_a_la_admin_no_frena_el_mail_de_la_persona(
    session_factory, resend
):
    sender = _sender(session_factory, email_daily_limit_resto=1)

    def handler(request: httpx.Request) -> httpx.Response:
        mail = json.loads(request.content)
        if mail["to"][0] == ADMIN:
            raise httpx.ConnectError("sin red")
        resend.recibidos.append(mail)
        return httpx.Response(200, json={"id": "x"})

    resend.handler = handler
    await sender.send("a@x.test", "Asunto", "<p>x</p>", priority=EmailPriority.RESTO)
    assert resend.a_personas() == ["a@x.test"]


async def test_con_los_topes_en_cero_no_hay_tope_ni_consultas(session_factory, resend):
    sender = _sender(
        session_factory,
        email_daily_limit_urgente=0,
        email_daily_limit_importante=0,
        email_daily_limit_resto=0,
    )
    await _mandar(sender, 8, EmailPriority.RESTO)
    assert len(resend.a_personas()) == 8
    async with session_factory() as session:
        assert (await session.execute(select(EmailDailyUsageModel))).first() is None


def test_los_topes_por_defecto_quedan_debajo_del_cupo_gratis_y_reservan_lo_urgente():
    s = Settings()
    cupo_gratis_de_resend = 100
    admins_que_caben = 2  # dos avisos por día a cada una
    assert s.email_daily_limit_urgente + 2 * admins_que_caben <= cupo_gratis_de_resend
    assert s.email_daily_limit_resto < s.email_daily_limit_importante
    assert s.email_daily_limit_importante + 20 <= s.email_daily_limit_urgente


# --- Dos pedidos a la vez: sólo existe en Postgres -----------------------------
#
# SQLite en memoria comparte una sola conexión entre todas las sesiones del
# test: no hay dos transacciones a la vez. Corre con `TEST_POSTGRES_URL`
# apuntando a una base vacía y descartable (se borran todas sus tablas), igual
# que `test_generacion_de_sesiones_postgres.py`. CI corre con SQLite y lo saltea.

POSTGRES_URL = os.environ.get("TEST_POSTGRES_URL")


@pytest_asyncio.fixture
async def postgres() -> AsyncIterator[async_sessionmaker[AsyncSession]]:
    engine = create_async_engine(POSTGRES_URL, pool_size=12)
    async with engine.begin() as conn:
        await conn.run_sync(Base.metadata.drop_all)
        await conn.run_sync(Base.metadata.create_all)
    try:
        yield async_sessionmaker(bind=engine, class_=AsyncSession, expire_on_commit=False)
    finally:
        async with engine.begin() as conn:
            await conn.run_sync(Base.metadata.drop_all)
        await engine.dispose()


@pytest.mark.skipif(not POSTGRES_URL, reason="la carrera sólo existe en Postgres")
@pytest.mark.parametrize("vuelta", range(5))
async def test_muchos_pedidos_a_la_vez_no_pasan_el_tope_ni_duplican_el_aviso(
    postgres, resend, vuelta
):
    sender = _sender(postgres)
    await asyncio.gather(
        *(
            sender.send(f"c{i}@x.test", "Asunto", "<p>x</p>", priority=EmailPriority.URGENTE)
            for i in range(30)
        )
    )
    assert len(resend.a_personas()) == 6
    assert (await _fila(postgres)).sent == 6
    assert sorted(resend.a_la_admin()) == [
        "Oído: se agotó el cupo de mails de hoy",
        "Oído: se están recortando los mails de hoy",
    ]


async def test_el_aviso_a_la_admin_sale_despues_del_mail_de_la_persona(session_factory, resend):
    sender = _sender(session_factory, email_daily_limit_resto=1)
    await sender.send("a@x.test", "Asunto", "<p>x</p>", priority=EmailPriority.RESTO)
    assert resend.destinatarios == ["a@x.test", ADMIN]
