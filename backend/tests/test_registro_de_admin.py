"""Registro de acciones de admin y Sentry sin datos personales (revisión
previa a la beta, tanda 9)."""

import sys
import types

from httpx import AsyncClient
from sqlalchemy import select

from app.core import observability
from app.core.config import settings
from app.modules.admin.infrastructure.models import AdminActionModel
from tests.conftest import auth_headers, make_admin, register_user

API = "/api/v1"


async def _user_id(client: AsyncClient, admin: dict, email: str) -> str:
    listado = await client.get(f"{API}/admin/users", headers=admin, params={"q": email})
    assert listado.status_code == 200, listado.text
    return next(u["id"] for u in listado.json() if u["email"] == email)


async def test_cada_accion_queda_en_el_registro_con_quien_y_sobre_quien(
    client: AsyncClient, session_factory
):
    admin = await make_admin(client, session_factory, "reg_admin@test.com", "Ana Admin")
    await register_user(client, email="reg_persona@test.com", full_name="Pedro Persona")
    persona = await _user_id(client, admin, "reg_persona@test.com")

    for accion in ("suspend", "activate", "verify"):
        hecho = await client.post(f"{API}/admin/users/{persona}/{accion}", headers=admin)
        assert hecho.status_code == 200, hecho.text
    renombrado = await client.put(
        f"{API}/admin/users/{persona}/name",
        headers=admin,
        json={"full_name": "Pedro Pérez", "reason": "Lo pidió con el documento a la vista"},
    )
    assert renombrado.status_code == 200, renombrado.text

    registro = await client.get(f"{API}/admin/actions", headers=admin)
    assert registro.status_code == 200, registro.text
    assert registro.headers["X-Total-Count"] == "4"
    filas = registro.json()
    # Las más nuevas primero.
    assert [f["action"] for f in filas] == [
        "corregir_nombre",
        "verificar_email",
        "reactivar",
        "suspender",
    ]
    assert {f["admin_name"] for f in filas} == {"Ana Admin"}
    assert {f["target_id"] for f in filas} == {persona}
    assert filas[0]["target_name"] == "Pedro Pérez"
    assert filas[0]["reason"] == "Lo pidió con el documento a la vista"
    assert filas[1]["reason"] is None

    pagina = await client.get(
        f"{API}/admin/actions", headers=admin, params={"limit": 1, "offset": 3}
    )
    assert [f["action"] for f in pagina.json()] == ["suspender"]


async def test_una_accion_que_falla_no_se_anota(client: AsyncClient, session_factory):
    admin = await make_admin(client, session_factory, "reg_admin2@test.com")
    nadie = "00000000-0000-0000-0000-000000000001"
    assert (await client.post(f"{API}/admin/users/{nadie}/suspend", headers=admin)).status_code == 404
    async with session_factory() as session:
        assert (await session.scalars(select(AdminActionModel))).all() == []


class _RegistroCaido:
    async def record(self, *args, **kwargs) -> None:
        raise RuntimeError("base caída")


async def test_si_el_registro_falla_la_accion_hecha_no_responde_error(
    client: AsyncClient, session_factory
):
    """Suspender ya quedó hecho: un 500 haría que la admin lo reintente. Hacer
    admin a alguien, en cambio, no puede quedar sin rastro: ahí sí avisa."""
    from app.main import app
    from app.modules.admin.api.dependencies import get_admin_action_log

    admin = await make_admin(client, session_factory, "reg_admin4@test.com")
    await register_user(client, email="reg_persona4@test.com")
    persona = await _user_id(client, admin, "reg_persona4@test.com")
    # Otra cuenta para el ascenso: a una suspendida no se la puede ascender.
    await register_user(client, email="reg_persona4b@test.com")
    otra = await _user_id(client, admin, "reg_persona4b@test.com")
    app.dependency_overrides[get_admin_action_log] = lambda: _RegistroCaido()
    try:
        suspendida = await client.post(f"{API}/admin/users/{persona}/suspend", headers=admin)
        assert suspendida.status_code == 200, suspendida.text
        try:
            promovida = await client.post(f"{API}/admin/users/{otra}/promote", headers=admin)
            assert promovida.status_code == 500
        except RuntimeError:
            pass  # el cliente de prueba deja pasar la excepción: también es «avisa»
    finally:
        app.dependency_overrides.pop(get_admin_action_log, None)


async def test_el_registro_es_solo_para_admin(client: AsyncClient):
    persona = await auth_headers(client, "worker", "reg_curiosa@test.com", "Curiosa")
    assert (await client.get(f"{API}/admin/actions", headers=persona)).status_code == 403
    assert (await client.get(f"{API}/admin/actions")).status_code == 401


def test_sentry_no_adjunta_el_cuerpo_del_pedido_ni_las_variables(monkeypatch):
    """Es por donde viajaban datos personales en un error 500."""
    recibido: dict = {}
    falso = types.ModuleType("sentry_sdk")
    falso.init = lambda **kwargs: recibido.update(kwargs)
    integraciones = types.ModuleType("sentry_sdk.integrations")
    fastapi = types.ModuleType("sentry_sdk.integrations.fastapi")
    starlette = types.ModuleType("sentry_sdk.integrations.starlette")
    fastapi.FastApiIntegration = lambda **kwargs: object()
    starlette.StarletteIntegration = lambda **kwargs: object()
    monkeypatch.setitem(sys.modules, "sentry_sdk", falso)
    monkeypatch.setitem(sys.modules, "sentry_sdk.integrations", integraciones)
    monkeypatch.setitem(sys.modules, "sentry_sdk.integrations.fastapi", fastapi)
    monkeypatch.setitem(sys.modules, "sentry_sdk.integrations.starlette", starlette)
    monkeypatch.setattr(settings, "sentry_dsn", "https://clave@o0.ingest.sentry.io/0")

    observability.setup_sentry()

    assert recibido["send_default_pii"] is False
    assert recibido["max_request_body_size"] == "never"
    assert recibido["include_local_variables"] is False
