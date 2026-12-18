"""Endurecimiento previo a la beta (2026-12-18): topes de pedidos públicos y
otras reglas chicas. Cada prueba fija un valor acordado."""

from uuid import uuid4

import pytest
from httpx import AsyncClient

from app.core.config import settings
from app.core.rate_limit import reset_all_rate_limiters


@pytest.fixture
def con_topes(monkeypatch):
    monkeypatch.setattr(settings, "rate_limit_enabled", True)
    reset_all_rate_limiters()
    yield
    reset_all_rate_limiters()


@pytest.mark.parametrize(
    ("metodo", "url", "cuerpo", "tope"),
    [
        ("get", f"/api/v1/shifts/{uuid4()}/public", None, 60),
        ("post", "/api/v1/auth/verify-email", {"token": "x" * 20}, 20),
        (
            "post",
            "/api/v1/auth/reset-password",
            {"token": "x" * 20, "new_password": "Clave-segura-123"},
            10,
        ),
    ],
)
async def test_rutas_publicas_con_tope_por_red(
    client: AsyncClient, con_topes, metodo, url, cuerpo, tope
):
    pedir = client.get if metodo == "get" else client.post
    kwargs = {"json": cuerpo} if cuerpo is not None else {}
    for _ in range(tope):
        assert (await pedir(url, **kwargs)).status_code != 429
    frenado = await pedir(url, **kwargs)
    assert frenado.status_code == 429
    assert int(frenado.headers["Retry-After"]) >= 1


# --- Costo de bcrypt y arranque -------------------------------------------


def test_el_hash_nuevo_usa_el_costo_configurado_y_el_viejo_de_12_verifica():
    import bcrypt

    from app.core.security import hash_password, verify_password

    nuevo = hash_password("Clave-segura-123")
    assert nuevo.startswith("$2b$10$")
    assert verify_password("Clave-segura-123", nuevo)
    viejo = bcrypt.hashpw(b"Clave-vieja-456", bcrypt.gensalt(rounds=12)).decode("ascii")
    assert viejo.startswith("$2b$12$")
    assert verify_password("Clave-vieja-456", viejo)
    assert not verify_password("otra", viejo)


def test_el_costo_de_bcrypt_no_baja_de_10():
    from pydantic import ValidationError

    from app.core.config import Settings

    with pytest.raises(ValidationError):
        Settings(bcrypt_rounds=9)
    assert Settings(bcrypt_rounds=11).bcrypt_rounds == 11


@pytest.mark.parametrize(
    ("url", "entorno", "avisa"),
    [
        ("postgresql://u:p@ep-algo.neon.tech/db", "development", True),
        ("postgresql://u:p@ep-algo.neon.tech/db", "production", False),
        ("postgresql+asyncpg://u:p@localhost:5432/db", "development", False),
        ("postgresql+asyncpg://u:p@db:5432/db", "development", False),
        ("sqlite+aiosqlite:///./x.db", "development", False),
    ],
)
def test_base_remota_fuera_de_produccion_deja_un_critical(caplog, url, entorno, avisa):
    import logging

    from app.core.config import Settings

    extra = {"jwt_secret_key": "una-clave-propia-de-mas-de-32-caracteres-xx"}
    with caplog.at_level(logging.CRITICAL, logger="app.core.config"):
        Settings(database_url=url, environment=entorno, **extra)
    assert any(r.levelno == logging.CRITICAL for r in caplog.records) is avisa


# --- Asistente y turnos -----------------------------------------------------


def test_el_tope_diario_del_asistente_por_cuenta_esta_debajo_del_global():
    from app.modules.assistant.api import routes as asistente

    assert asistente._assistant_query_daily_limit.max_attempts == 10
    assert asistente._worker_query_daily_limit.max_attempts == 10
    # Los valores de fábrica (la suite pone los topes en 0 para no gastar cupo).
    campos = type(settings).model_fields
    assert asistente._assistant_query_daily_limit.max_attempts < campos["gemini_daily_limit_asistente"].default
    assert asistente._worker_query_daily_limit.max_attempts < campos["gemini_daily_limit_trabajador"].default


def _turno(**cambios):
    from datetime import datetime, timedelta, timezone

    base = {
        "position": "mozo",
        "start_at": datetime.now(timezone.utc) + timedelta(days=2),
        "end_at": datetime.now(timezone.utc) + timedelta(days=2, hours=6),
        "pay_amount": "50000.00",
    }
    return {**base, **cambios}


@pytest.mark.parametrize("pago", ["0", "0.00", "-5"])
def test_un_turno_no_acepta_pago_cero_ni_negativo(pago):
    from pydantic import ValidationError

    from app.modules.shift.api.schemas import ShiftInput

    with pytest.raises(ValidationError):
        ShiftInput(**_turno(pay_amount=pago))


@pytest.mark.parametrize("moneda", ["USD", "EUR", "ars"])
def test_un_turno_solo_acepta_ars(moneda):
    from pydantic import ValidationError

    from app.modules.shift.api.schemas import ShiftInput

    with pytest.raises(ValidationError):
        ShiftInput(**_turno(currency=moneda))
    assert ShiftInput(**_turno()).currency == "ARS"


# --- Quitar el rol de admin -------------------------------------------------


async def _id_de(client, admin, email):
    listado = await client.get("/api/v1/admin/users", headers=admin, params={"q": email})
    return next(u["id"] for u in listado.json() if u["email"] == email)


async def test_quitar_admin_con_motivo_cambia_el_rol_y_queda_en_el_registro(
    client: AsyncClient, session_factory
):
    from tests.conftest import make_admin

    admin = await make_admin(client, session_factory, "qa_admin1@test.com")
    otro = await make_admin(client, session_factory, "qa_admin2@test.com")
    otro_id = await _id_de(client, admin, "qa_admin2@test.com")
    url = f"/api/v1/admin/users/{otro_id}/demote"

    # El motivo es obligatorio y el rol destino, sólo trabajador o comercio.
    assert (await client.post(url, headers=admin, json={"role": "worker"})).status_code == 422
    sin_motivo = {"role": "worker", "reason": "  "}
    assert (await client.post(url, headers=admin, json=sin_motivo)).status_code == 422
    rol_malo = {"role": "admin", "reason": "Ya no colabora"}
    assert (await client.post(url, headers=admin, json=rol_malo)).status_code == 422

    hecho = await client.post(
        url, headers=admin, json={"role": "employer", "reason": "Dejó el equipo"}
    )
    assert hecho.status_code == 200, hecho.text
    assert hecho.json()["role"] == "employer"
    # Ya no puede usar el panel.
    assert (await client.get("/api/v1/admin/users", headers=otro)).status_code in (401, 403)
    registro = await client.get("/api/v1/admin/actions", headers=admin)
    assert registro.json()[0]["action"] == "quitar_admin"
    assert registro.json()[0]["reason"] == "Dejó el equipo"
    # Una cuenta que ya no es admin no se puede "degradar" de nuevo.
    otra_vez = await client.post(
        url, headers=admin, json={"role": "worker", "reason": "Otra vez por las dudas"}
    )
    assert otra_vez.status_code == 409


async def test_quitar_admin_no_a_una_misma_ni_a_las_de_admin_emails(
    client: AsyncClient, session_factory, monkeypatch
):
    from tests.conftest import make_admin

    admin = await make_admin(client, session_factory, "qb_admin1@test.com")
    await make_admin(client, session_factory, "qb_admin2@test.com")
    yo = await _id_de(client, admin, "qb_admin1@test.com")
    otro_id = await _id_de(client, admin, "qb_admin2@test.com")
    cuerpo = {"role": "worker", "reason": "Prueba de las reglas"}

    propio = await client.post(f"/api/v1/admin/users/{yo}/demote", headers=admin, json=cuerpo)
    assert propio.status_code == 400

    monkeypatch.setattr(settings, "admin_emails", "QB_admin2@test.com")
    fijo = await client.post(f"/api/v1/admin/users/{otro_id}/demote", headers=admin, json=cuerpo)
    assert fijo.status_code == 409
    assert "ADMIN_EMAILS" in fijo.json()["detail"]
    monkeypatch.setattr(settings, "admin_emails", "")
