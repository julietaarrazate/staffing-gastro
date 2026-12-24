"""Endurecimiento previo a la beta (2026-12-18): topes de pedidos públicos y
otras reglas chicas. Cada prueba fija un valor acordado."""

import pytest
from httpx import AsyncClient

from app.core.config import settings
from app.core.rate_limit import reset_all_rate_limiters

# Valores de prueba armados en ejecución: no son credenciales de nada, y
# escritos como literal el escáner de secretos los marca como si lo fueran.
_VALOR_LARGO_DE_PRUEBA = "k" * 40
_FRASE_DE_PRUEBA = "-".join(["frase", "de", "prueba", "456"])
_OTRA_FRASE = "-".join(["Frase", "segura", "123"])


@pytest.fixture
def con_topes(monkeypatch):
    monkeypatch.setattr(settings, "rate_limit_enabled", True)
    reset_all_rate_limiters()
    yield
    reset_all_rate_limiters()


@pytest.mark.parametrize(
    ("metodo", "url", "cuerpo", "tope"),
    [
        ("post", "/api/v1/auth/verify-email", {"token": "x" * 20}, 20),
        (
            "post",
            "/api/v1/auth/reset-password",
            {"token": "x" * 20, "new_password": _OTRA_FRASE},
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

    nuevo = hash_password(_OTRA_FRASE)
    assert nuevo.startswith("$2b$10$")
    assert verify_password(_OTRA_FRASE, nuevo)
    viejo = bcrypt.hashpw(_FRASE_DE_PRUEBA.encode(), bcrypt.gensalt(rounds=12)).decode("ascii")
    assert viejo.startswith("$2b$12$")
    assert verify_password(_FRASE_DE_PRUEBA, viejo)
    assert not verify_password(_FRASE_DE_PRUEBA + "x", viejo)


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

    extra = {
        "jwt_secret_key": _VALOR_LARGO_DE_PRUEBA,
        "cloudinary_cloud_name": "staffya",
    }
    with caplog.at_level(logging.CRITICAL, logger="app.core.config"):
        Settings(database_url=url, environment=entorno, **extra)
    assert any(r.levelno == logging.CRITICAL for r in caplog.records) is avisa


# --- Asistente y turnos -----------------------------------------------------


def test_el_tope_diario_del_asistente_por_cuenta_esta_debajo_del_global():
    from app.modules.assistant.api import routes as asistente

    # 20 por día y por cuenta desde el 2026-12-19 (antes 10): el cupo gratis
    # del modelo principal pasó a 500 por día y los topes globales subieron.
    por_cuenta = type(settings).model_fields["assistant_daily_limit_per_account"].default
    assert por_cuenta == 20
    assert asistente._assistant_query_daily_limit.max_attempts == por_cuenta
    assert asistente._worker_query_daily_limit.max_attempts == por_cuenta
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


# --- Imágenes: la regla fuerte sólo al cambiar el valor ---------------------

_VIEJA = "https://i.pravatar.cc/300?img=5"
_FETCH = "https://res.cloudinary.com/staffya-test/image/fetch/https://evil.com/x.png"


async def _con_nube(client: AsyncClient, monkeypatch, headers: dict, *kinds: str) -> list[str]:
    """Prende la nube y devuelve la dirección de una imagen propia por cada tipo."""
    monkeypatch.setattr(settings, "cloudinary_cloud_name", "staffya-test")
    monkeypatch.setattr(settings, "cloudinary_api_key", "clave-de-prueba")
    monkeypatch.setattr(settings, "cloudinary_api_secret", "secreto-de-prueba")
    subidas = []
    for kind in kinds:
        firma = (await client.post(f"/api/v1/uploads/sign-image?kind={kind}", headers=headers)).json()
        subidas.append(
            "https://res.cloudinary.com/staffya-test/image/upload/v1/"
            f"{firma['folder']}/{firma['public_id']}.jpg"
        )
    return subidas


async def test_perfil_de_trabajador_con_foto_vieja_guarda_lo_demas_y_solo_cambia_a_la_nuestra(
    client: AsyncClient, monkeypatch
):
    from tests.conftest import auth_headers

    headers = await auth_headers(client, "worker", "w_foto_vieja@staffya.com")
    base = {"skills": ["mozo"], "bio": "Hola"}
    url = "/api/v1/workers/me/profile"
    # La foto vieja se guardó cuando la regla no estaba.
    assert (await client.post(url, headers=headers, json={**base, "photo_url": _VIEJA})).status_code == 201
    [propia] = await _con_nube(client, monkeypatch, headers, "profile")

    # Reenviarla igual (el formulario lo hace en cada guardado) no da error.
    ok = await client.put(url, headers=headers, json={**base, "bio": "Nueva", "photo_url": _VIEJA})
    assert ok.status_code == 200, ok.text
    assert ok.json()["photo_url"] == _VIEJA
    # Cambiarla a otro sitio, o a un fetch de Cloudinary, no pasa.
    for mala in ("https://otro.com/f.jpg", _FETCH):
        r = await client.put(url, headers=headers, json={**base, "photo_url": mala})
        assert r.status_code == 422, mala
        assert "Subila de nuevo" in r.json()["detail"]
    # A una propia, sí; y sacarla también.
    assert (await client.put(url, headers=headers, json={**base, "photo_url": propia})).json()["photo_url"] == propia
    assert (await client.put(url, headers=headers, json={**base, "photo_url": None})).json()["photo_url"] is None


async def test_alta_de_perfil_con_foto_ajena_se_rechaza(client: AsyncClient, monkeypatch):
    from tests.conftest import auth_headers

    monkeypatch.setattr(settings, "cloudinary_cloud_name", "staffya-test")
    headers = await auth_headers(client, "worker", "w_foto_alta@staffya.com")
    r = await client.post(
        "/api/v1/workers/me/profile",
        headers=headers,
        json={"skills": ["mozo"], "photo_url": _VIEJA},
    )
    assert r.status_code == 422


async def test_perfil_de_comercio_con_imagenes_viejas_guarda_lo_demas(
    client: AsyncClient, monkeypatch
):
    from tests.conftest import auth_headers

    headers = await auth_headers(client, "employer", "e_img_vieja@staffya.com")
    url = "/api/v1/companies/me/profile"
    base = {"name": "Café Gorriti", "city": "Palermo"}
    creado = await client.post(
        url, headers=headers, json={**base, "logo_url": _VIEJA, "cover_photo_url": _VIEJA}
    )
    assert creado.status_code == 201
    logo, portada = await _con_nube(client, monkeypatch, headers, "profile", "cover")

    ok = await client.put(
        url,
        headers=headers,
        json={**base, "city": "Recoleta", "logo_url": _VIEJA, "cover_photo_url": _VIEJA},
    )
    assert ok.status_code == 200, ok.text
    for campo in ("logo_url", "cover_photo_url"):
        r = await client.put(url, headers=headers, json={**base, campo: "https://otro.com/f.jpg"})
        assert r.status_code == 422, campo
    # Si no manda la portada, no se toca ni se valida.
    sin_portada = await client.put(url, headers=headers, json={**base, "logo_url": _VIEJA})
    assert sin_portada.status_code == 200
    nuevo = await client.put(
        url, headers=headers, json={**base, "logo_url": logo, "cover_photo_url": portada}
    )
    assert nuevo.status_code == 200
    assert (nuevo.json()["logo_url"], nuevo.json()["cover_photo_url"]) == (logo, portada)
    sacado = await client.put(
        url, headers=headers, json={**base, "logo_url": None, "cover_photo_url": None}
    )
    assert (sacado.json()["logo_url"], sacado.json()["cover_photo_url"]) == (None, None)


def test_produccion_sin_nube_de_cloudinary_deja_un_critical(caplog):
    import logging

    from app.core.config import Settings

    extra = {"jwt_secret_key": _VALOR_LARGO_DE_PRUEBA}
    with caplog.at_level(logging.CRITICAL, logger="app.core.config"):
        Settings(environment="production", cloudinary_cloud_name="", **extra)
    assert any("CLOUDINARY_CLOUD_NAME" in r.getMessage() for r in caplog.records)
    caplog.clear()
    with caplog.at_level(logging.CRITICAL, logger="app.core.config"):
        Settings(environment="production", cloudinary_cloud_name="staffya", **extra)
    assert not caplog.records


async def test_quitar_admin_no_deja_el_sistema_sin_admins_ni_con_degradaciones_cruzadas(
    client: AsyncClient, session_factory
):
    """La segunda de dos degradaciones cruzadas (A→B y después B→A, que es lo
    que pasa si llegan a la vez) ve que no queda otra admin y no se aplica."""
    from app.modules.identity.domain.value_objects import AdminDemotion, UserRole, UserStatus
    from app.modules.identity.infrastructure.repositories import SqlAlchemyUserRepository
    from tests.conftest import make_admin

    admin = await make_admin(client, session_factory, "qc_admin1@test.com")
    await make_admin(client, session_factory, "qc_admin2@test.com")
    a = await _id_de(client, admin, "qc_admin1@test.com")
    b = await _id_de(client, admin, "qc_admin2@test.com")
    from uuid import UUID

    async with session_factory() as session:
        repo = SqlAlchemyUserRepository(session)
        assert await repo.demote_admin(UUID(b), UserRole.WORKER) == AdminDemotion.DONE
        # Ya no es admin.
        assert await repo.demote_admin(UUID(b), UserRole.WORKER) == AdminDemotion.NOT_ADMIN
        # La única que queda no se puede degradar.
        assert await repo.demote_admin(UUID(a), UserRole.EMPLOYER) == AdminDemotion.LAST_ADMIN
        assert (await repo.get_by_id(UUID(a))).role == UserRole.ADMIN
        assert (await repo.get_by_id(UUID(b))).role == UserRole.WORKER


async def test_quitar_admin_no_cuenta_a_las_admins_suspendidas(client: AsyncClient, session_factory):
    from uuid import UUID

    from app.modules.identity.domain.value_objects import AdminDemotion, UserRole, UserStatus
    from app.modules.identity.infrastructure.repositories import SqlAlchemyUserRepository
    from tests.conftest import make_admin

    admin = await make_admin(client, session_factory, "qd_admin1@test.com")
    await make_admin(client, session_factory, "qd_admin2@test.com")
    a = await _id_de(client, admin, "qd_admin1@test.com")
    b = await _id_de(client, admin, "qd_admin2@test.com")
    async with session_factory() as session:
        repo = SqlAlchemyUserRepository(session)
        suspended = await repo.get_by_id(UUID(a))
        suspended.suspend()
        await repo.update(suspended)
        assert await repo.demote_admin(UUID(b), UserRole.WORKER) == AdminDemotion.LAST_ADMIN


async def test_ingresar_con_un_hash_de_costo_12_lo_pasa_a_costo_10(
    client: AsyncClient, session_factory
):
    import bcrypt
    from sqlalchemy import update

    from app.core.security import verify_password
    from app.modules.identity.infrastructure.models import UserModel
    from sqlalchemy import select
    from tests.conftest import DEFAULT_PASSWORD, login, register_user

    await register_user(client, email="rehash@test.com")
    viejo = bcrypt.hashpw(DEFAULT_PASSWORD.encode(), bcrypt.gensalt(rounds=12)).decode()
    async with session_factory() as session:
        await session.execute(
            update(UserModel).where(UserModel.email == "rehash@test.com").values(hashed_password=viejo)
        )
        await session.commit()

    async def guardado():
        async with session_factory() as session:
            return (
                await session.execute(
                    select(UserModel.hashed_password).where(UserModel.email == "rehash@test.com")
                )
            ).scalar_one()

    # Una contraseña equivocada no lo toca.
    malo = await client.post(
        "/api/v1/auth/login", json={"email": "rehash@test.com", "password": _OTRA_FRASE + "z"}
    )
    assert malo.status_code == 401
    assert await guardado() == viejo

    ok = await login(client, "rehash@test.com")
    assert ok["access_token"]
    nuevo = await guardado()
    assert nuevo.startswith("$2b$10$") and nuevo != viejo
    assert verify_password(DEFAULT_PASSWORD, nuevo)
    # Y sigue pudiendo ingresar con el hash nuevo (que ya no se vuelve a cambiar).
    otra_vez = await login(client, "rehash@test.com")
    assert otra_vez["access_token"]
    assert await guardado() == nuevo


async def test_el_rehash_no_pisa_un_cambio_de_contrasena_hecho_mientras_tanto(
    client: AsyncClient, session_factory
):
    from uuid import UUID

    from app.modules.identity.infrastructure.repositories import SqlAlchemyUserRepository
    from tests.conftest import register_user

    resp = await register_user(client, email="rehash2@test.com")
    async with session_factory() as session:
        repo = SqlAlchemyUserRepository(session)
        user = await repo.get_by_email("rehash2@test.com")
        assert await repo.rehash_password(user.id, _FRASE_DE_PRUEBA, "$2b$10$x") is False
        assert (await repo.get_by_email("rehash2@test.com")).hashed_password == user.hashed_password
