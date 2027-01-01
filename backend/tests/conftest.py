"""Fixtures de pytest: la base de datos (SQLite en memoria, o Postgres con
`TEST_POSTGRES_URL`) y el cliente HTTP async."""

import asyncio
import os
import subprocess
import sys
from collections.abc import AsyncGenerator
from contextlib import contextmanager
from datetime import datetime, timedelta, timezone
from pathlib import Path

import pytest
import pytest_asyncio
from cryptography.fernet import Fernet
from httpx import ASGITransport, AsyncClient, Response
from sqlalchemy import event, text
from sqlalchemy.engine import make_url
from sqlalchemy.ext.asyncio import (
    AsyncSession,
    async_sessionmaker,
    create_async_engine,
)

from app.core.config import settings
from app.core.database import Base, get_session
from app.core.gemini import DAILY_BUDGETS
from app.main import app
from app.modules.identity.domain.two_factor import time_step, totp_code
from app.modules.notification.infrastructure.push_tasks import drain_pending_pushes
from app.modules.verification.api.dependencies import get_evidence_file_storage
from app.modules.verification.domain.repositories import EvidenceFileStorage
from app.modules.verification.domain.value_objects import EvidenceFile

# El rate limiting de login/registro es por IP y global al proceso; los tests
# comparten la IP del cliente ASGI, así que se desactiva salvo en el test que
# lo ejercita explícitamente (test_identity::test_rate_limit_*).
settings.rate_limit_enabled = False
# Los topes diarios globales de Gemini se prueban aparte
# (test_gemini_cuota_diaria.py).
for _budget in DAILY_BUDGETS:
    setattr(settings, f"gemini_daily_limit_{_budget}", 0)
# Sin modelos de reserva por defecto en tests: la cadena se prueba aparte
# (test_gemini_cadena_modelos.py).
settings.gemini_fallback_models = ""

# PIN del acceso invitado sólo para tests (en producción es la env var
# `GUEST_ACCESS_PIN`; sin ella el acceso invitado está apagado).
TEST_GUEST_PIN = "pin-de-test-1234"
settings.guest_access_pin = TEST_GUEST_PIN

# Clave de cifrado de la verificación en dos pasos sólo para tests (en
# producción es la env var `TWO_FACTOR_ENCRYPTION_KEY`, ADR-0023).
# Se genera al correr: nada de claves escritas en el repo.
TEST_TWO_FACTOR_KEY = Fernet.generate_key().decode("ascii")
settings.two_factor_encryption_key = TEST_TWO_FACTOR_KEY

# Importar modelos para registrarlos en la metadata antes de create_all
from app.core import idempotency as idempotency_models  # noqa: F401
from app.modules.application.infrastructure import models as application_models  # noqa: F401
from app.modules.assistant.infrastructure import models as assistant_models  # noqa: F401
from app.modules.chat.infrastructure import models as chat_models  # noqa: F401
from app.modules.company.infrastructure import models as company_models  # noqa: F401
from app.modules.encuesta.infrastructure import models as encuesta_models  # noqa: F401
from app.modules.admin.infrastructure import models as admin_models  # noqa: F401
from app.modules.favorite.infrastructure import models as favorite_models  # noqa: F401
from app.modules.identity.infrastructure import models as identity_models  # noqa: F401
# lead: `leads` y la copia semanal de OSM (`lead_place_snapshots`, `lead_snapshot_barrios`).
from app.modules.lead.infrastructure import models as lead_models  # noqa: F401
from app.modules.notification.infrastructure import models as notification_models  # noqa: F401
from app.modules.review.infrastructure import models as review_models  # noqa: F401
from app.modules.saved_shift.infrastructure import models as saved_shift_models  # noqa: F401
from app.modules.shift.infrastructure import models as shift_models  # noqa: F401
from app.modules.subscription.infrastructure import models as subscription_models  # noqa: F401
from app.modules.support.infrastructure import models as support_models  # noqa: F401
from app.modules.verification.infrastructure import models as verification_models  # noqa: F401
from app.modules.worker.infrastructure import models as worker_models  # noqa: F401

TEST_DATABASE_URL = "sqlite+aiosqlite:///:memory:"

# Con `TEST_POSTGRES_URL` la suite entera corre contra Postgres, que es lo que
# hay en producción: ahí aparece lo que SQLite tapa (fechas con zona, claves
# foráneas, dos transacciones a la vez). Así corre CI; en la máquina de cada
# quien, SQLite por defecto porque no pide instalar nada. El usuario de esa
# dirección tiene que poder crear bases: cada proceso de pytest arma la suya
# (`oido_test_gw0`, …) y nunca toca la que nombra la dirección.
POSTGRES_URL = os.environ.get("TEST_POSTGRES_URL")
solo_en_postgres = pytest.mark.skipif(
    not POSTGRES_URL,
    reason="dos transacciones a la vez: sólo existe en Postgres (TEST_POSTGRES_URL)",
)


def _preparar_postgres(url_base: str) -> str:
    """Una base nueva para este proceso, con el esquema que arman las
    migraciones de verdad (no `create_all`). Devuelve su dirección."""
    url = make_url(url_base)
    nombre = f"oido_test_{os.environ.get('PYTEST_XDIST_WORKER', 'solo')}"

    async def crear() -> None:
        engine = create_async_engine(url, isolation_level="AUTOCOMMIT")
        async with engine.connect() as conn:
            await conn.execute(text(f"drop database if exists {nombre} with (force)"))
            await conn.execute(text(f"create database {nombre}"))
            # Un test que se traba tiene que fallar con su error, no colgar la
            # corrida; y nadie necesita que esta base sobreviva a un corte.
            for ajuste in ("synchronous_commit = off", "lock_timeout = '10s'"):
                await conn.execute(text(f"alter database {nombre} set {ajuste}"))
        await engine.dispose()

    asyncio.run(crear())
    propia = url.set(database=nombre).render_as_string(hide_password=False)
    migrar = subprocess.run(
        [sys.executable, "-m", "alembic", "upgrade", "head"],
        cwd=Path(__file__).resolve().parents[1],
        env={**os.environ, "DATABASE_URL": propia},
        capture_output=True,
        text=True,
    )
    assert migrar.returncode == 0, migrar.stderr[-2000:]
    return propia


@pytest.fixture(scope="session")
def postgres_del_proceso() -> str | None:
    return _preparar_postgres(POSTGRES_URL) if POSTGRES_URL else None


async def _vaciar(engine) -> None:
    """Deja las tablas vacías entre un test y otro."""
    tablas = ", ".join(f'"{t.name}"' for t in Base.metadata.sorted_tables)
    async with engine.begin() as conn:
        # Una sesión que el test anterior dejó abierta tendría tomadas las tablas.
        await conn.execute(
            text(
                "select pg_terminate_backend(pid) from pg_stat_activity "
                "where datname = current_database() and usename = current_user "
                "and pid <> pg_backend_pid()"
            )
        )
        await conn.execute(text(f"truncate {tablas} restart identity cascade"))


@pytest_asyncio.fixture
async def session_factory(
    postgres_del_proceso: str | None,
) -> AsyncGenerator[async_sessionmaker[AsyncSession], None]:
    if postgres_del_proceso is None:
        engine = create_async_engine(TEST_DATABASE_URL, future=True)
        async with engine.begin() as conn:
            await conn.run_sync(Base.metadata.create_all)
    else:
        engine = create_async_engine(postgres_del_proceso, pool_size=12)
        await _vaciar(engine)

    factory = async_sessionmaker(bind=engine, class_=AsyncSession, expire_on_commit=False)
    yield factory

    # Los push salen en tareas de fondo (`push_tasks.py`): que terminen antes
    # de cerrar la base y el event loop del test, que pueden usar.
    await drain_pending_pushes(timeout=5)
    await engine.dispose()


@contextmanager
def count_queries(session_factory: async_sessionmaker):
    """Cuenta los `SELECT`/`INSERT`/... efectivamente enviados al motor
    (`before_cursor_execute`) mientras el bloque `with` está activo. Sirve para
    medir round-trips por endpoint (P3, docs/audits/PERFORMANCE_REPORT.md) sin
    depender de logs manuales; lo usan `test_shift.py` y
    `test_rendimiento_consultas.py`."""
    counter = {"n": 0}
    engine = session_factory.kw["bind"]

    def _on_execute(conn, cursor, statement, parameters, context, executemany):
        counter["n"] += 1

    event.listen(engine.sync_engine, "before_cursor_execute", _on_execute)
    try:
        yield counter
    finally:
        event.remove(engine.sync_engine, "before_cursor_execute", _on_execute)


class FakeEvidenceFileStorage(EvidenceFileStorage):
    """Cloudinary de mentira para el borrado de evidencias (ADR-0021): anota
    qué se borró. Con `fail=True` falla como un Cloudinary caído."""

    def __init__(self) -> None:
        self.deleted: list[EvidenceFile] = []
        self.fail = False

    async def delete(self, file: EvidenceFile) -> None:
        if self.fail:
            raise RuntimeError("Cloudinary no responde")
        self.deleted.append(file)


@pytest.fixture
def evidence_storage() -> FakeEvidenceFileStorage:
    """El storage que ven las rutas de verificación: ningún test llama a
    Cloudinary de verdad al aprobar o rechazar."""
    return FakeEvidenceFileStorage()


@pytest_asyncio.fixture
async def client(
    session_factory: async_sessionmaker[AsyncSession],
    evidence_storage: FakeEvidenceFileStorage,
) -> AsyncGenerator[AsyncClient, None]:
    async def override_get_session() -> AsyncGenerator[AsyncSession, None]:
        async with session_factory() as session:
            yield session

    app.dependency_overrides[get_session] = override_get_session
    app.dependency_overrides[get_evidence_file_storage] = lambda: evidence_storage

    transport = ASGITransport(app=app)
    async with AsyncClient(transport=transport, base_url="http://test") as ac:
        yield ac

    app.dependency_overrides.clear()


# --- Helpers compartidos de registro/login/auth headers -------------------
# No son fixtures: son funciones async normales que reciben el `client` de la
# fixture de arriba. Se importan explícitamente en cada test_*.py
# (`from tests.conftest import ...`) para evitar duplicar estos patrones.

DEFAULT_PASSWORD = "supersecreta123"
# El alta pública pide la fecha de nacimiento de un mayor de 18 (U101).
ADULT_BIRTH_DATE = "1995-05-20"


async def register_user(
    client: AsyncClient,
    email: str = "mozo@staffya.com",
    password: str = DEFAULT_PASSWORD,
    full_name: str = "Juan Mozo",
    role: str = "worker",
    **overrides,
) -> Response:
    """Registra un usuario y devuelve la respuesta cruda (para inspeccionar
    status_code/body, p. ej. en tests de validación del registro)."""
    payload = {
        "email": email,
        "password": password,
        "full_name": full_name,
        "role": role,
        "accepted_terms": True,
        "birth_date": ADULT_BIRTH_DATE,
    }
    payload.update(overrides)
    return await client.post("/api/v1/auth/register", json=payload)


# La marca de la app (`app/core/origin.py`): la llevan los pedidos que usan
# las cookies de la sesión, incluidos `/auth/refresh` y `/auth/logout`.
APP_MARK = {"X-Oido-App": "1"}


def access_token_of(response: Response) -> str:
    """El access token de una respuesta que abre o renueva una sesión. No
    viaja en el cuerpo (ADR-0035): va sólo en la cookie `staffya_access`. Un
    test lo saca de ahí para llamar con `Authorization: Bearer`, el camino de
    lo que no es un navegador. Se lee del encabezado y no del jar del
    cliente, que puede tener la cookie de otra sesión."""
    for header in response.headers.get_list("set-cookie"):
        if header.startswith("staffya_access="):
            return header.split(";", 1)[0].split("=", 1)[1]
    raise AssertionError(f"la respuesta no trae la cookie staffya_access: {response.text}")


def ws_ticket_of(client, access_token: str) -> str:
    """Pase de un solo uso para abrir un WebSocket (`?ticket=`), pedido con el
    `TestClient` sync de Starlette y un access token en `Authorization`. Los
    sockets ya no aceptan `?token=` (ADR-0035): cada apertura pide su pase."""
    response = client.post(
        "/api/v1/auth/ws-ticket", headers={"Authorization": f"Bearer {access_token}"}
    )
    assert response.status_code == 200, response.text
    return response.json()["ticket"]


async def login(client: AsyncClient, email: str, password: str = DEFAULT_PASSWORD) -> dict:
    """Inicia sesión y devuelve el cuerpo de la respuesta (`user`, …) más
    `access_token`, que este helper AGREGA sacándolo de la cookie para que
    los tests armen su `Authorization`: en la respuesta real el cuerpo no
    trae ningún token (ADR-0035; lo afirma `test_sesion_en_cookies.py`). Si
    el login no abrió una sesión (credenciales malas, desafío de dos pasos),
    devuelve el cuerpo tal cual. El refresh token queda sólo en la cookie
    del jar de `client`; usar `client.cookies.get("staffya_refresh")` si un
    test necesita su valor."""
    response = await client.post(
        "/api/v1/auth/login", json={"email": email, "password": password}
    )
    body = response.json()
    if response.status_code == 200 and "staffya_access=" in response.headers.get(
        "set-cookie", ""
    ):
        return {**body, "access_token": access_token_of(response)}
    return body


async def auth_headers(
    client: AsyncClient, role: str, email: str, full_name: str = "Test User"
) -> dict:
    """Registra un usuario, inicia sesión y devuelve el header Authorization listo
    para usar en requests autenticados."""
    await register_user(client, email=email, full_name=full_name, role=role)
    tokens = await login(client, email)
    return {"Authorization": f"Bearer {tokens['access_token']}"}


# --- Helpers de cookie del refresh token (TECH_DEBT.md S1) -----------------
# El refresh token ya no viaja en el body de la respuesta (sólo como cookie
# `HttpOnly staffya_refresh`, ver `identity/api/routes.py`). El `client` de
# la fixture de arriba tiene un jar de cookies real (httpx) que lo guarda y
# reenvía solo entre requests — igual que un navegador — así que la mayoría
# de los flujos (login → refresh → refresh de nuevo) no necesitan tocar nada
# manualmente. Estos dos helpers son sólo para los casos que sí necesitan
# control puntual sobre el valor exacto de la cookie:


def new_client(**kwargs) -> AsyncClient:
    """Cliente HTTP nuevo con jar de cookies propio, contra la misma app (y
    el mismo `dependency_overrides` de sesión que ya seteó la fixture
    `client`) — para simular un dispositivo/sesión independiente."""
    return AsyncClient(transport=ASGITransport(app=app), base_url="http://test", **kwargs)


async def refresh_with_cookie(cookie_value: str) -> Response:
    """Dispara `/auth/refresh` con un valor de cookie puntual, en un cliente
    nuevo (jar vacío) — para reenviar un refresh token capturado en otro
    momento sin que el jar del cliente principal (que puede haber rotado
    desde entonces) interfiera. httpx no sobreescribe una cookie ya presente
    en el jar de un cliente con un `cookies=` puntual por request (agrega un
    segundo header `Cookie` en vez de reemplazarla), así que un jar fresco es
    la única forma confiable de controlar el valor exacto enviado."""
    async with new_client(cookies={"staffya_refresh": cookie_value}) as ac:
        return await ac.post("/api/v1/auth/refresh", headers=APP_MARK)


async def pasar_la_ventana_de_gracia(
    session_factory: async_sessionmaker[AsyncSession],
) -> None:
    """Corre para atrás las rotaciones ya hechas, como si hubiera pasado más
    de `REFRESH_ROTATION_GRACE` (ADR-0002, actualización 2026-11-19): desde
    acá, reusar un refresh rotado vuelve a ser robo."""
    from sqlalchemy import update

    from app.modules.identity.domain.entities import REFRESH_ROTATION_GRACE
    from app.modules.identity.infrastructure.models import RefreshSessionModel

    antes = datetime.now(timezone.utc) - REFRESH_ROTATION_GRACE - timedelta(seconds=1)
    async with session_factory() as session:
        await session.execute(
            update(RefreshSessionModel)
            .where(RefreshSessionModel.rotated_at.is_not(None))
            .values(rotated_at=antes, revoked_at=antes)
        )
        await session.commit()


# --- Admin con la verificación en dos pasos (ADR-0023) ----------------------
# Para un admin la verificación es obligatoria: sin ella, todo endpoint
# responde 403. Los tests que necesitan un admin usan `make_admin`, que lo
# da de alta por la API como lo haría Julieta.


def current_totp(secret: str, steps_ahead: int = 0) -> str:
    """Código de la app autenticadora para `secret`, ahora (o `steps_ahead`
    pasos de 30 s después: el anti-replay no acepta dos veces el mismo paso,
    y la ventana deja usar el siguiente)."""
    from datetime import datetime, timezone

    return totp_code(secret, time_step(datetime.now(timezone.utc)) + steps_ahead)


async def confirm_email(session_factory, email: str) -> None:
    """Deja el email de la cuenta confirmado, como si hubiera tocado el
    enlace del mail. Para las pruebas que usan un proveedor de mails de
    mentira y después publican o se postulan: con el mail de confirmación
    enviado, esas acciones piden el email confirmado."""
    from sqlalchemy import update

    from app.modules.identity.infrastructure.models import UserModel

    async with session_factory() as session:
        await session.execute(
            update(UserModel).where(UserModel.email == email).values(is_verified=True)
        )
        await session.commit()


async def verificar_comercio(session_factory, email: str) -> None:
    """Deja verificado por Oído el comercio de esa cuenta (ADR-0011), como
    queda después de que la administración aprueba su pedido. Hace falta para
    que sus turnos entren al mapa del sitio (`GET /shifts/public-index`)."""
    from datetime import datetime, timezone

    from app.modules.identity.infrastructure.repositories import SqlAlchemyUserRepository
    from app.modules.verification.domain.entities import Claim
    from app.modules.verification.domain.value_objects import ClaimStatus, ClaimType
    from app.modules.verification.infrastructure.repositories import (
        SqlAlchemyClaimRepository,
    )

    async with session_factory() as session:
        user = await SqlAlchemyUserRepository(session).get_by_email(email)
        await SqlAlchemyClaimRepository(session).add(
            Claim(
                user_id=user.id,
                claim_type=ClaimType.NEGOCIO_VERIFICADO,
                status=ClaimStatus.VERIFICADA,
                decided_at=datetime.now(timezone.utc),
            )
        )


async def promote_to_admin(session_factory, email: str) -> None:
    from app.modules.identity.infrastructure.repositories import SqlAlchemyUserRepository

    async with session_factory() as session:
        repo = SqlAlchemyUserRepository(session)
        user = await repo.get_by_email(email)
        user.promote_to_admin()
        await repo.update(user)


async def enroll_admin(
    client: AsyncClient,
    session_factory,
    email: str,
    full_name: str = "Admin Prueba",
) -> dict:
    """Registra, promueve a admin y activa la verificación en dos pasos.
    Devuelve `headers` (sesión verificada), `secret` y `recovery_codes`."""
    await register_user(client, email=email, full_name=full_name, role="employer")
    await promote_to_admin(session_factory, email)
    tokens = await login(client, email)
    pending = {"Authorization": f"Bearer {tokens['access_token']}"}
    setup = await client.post("/api/v1/auth/2fa/setup", json={}, headers=pending)
    assert setup.status_code == 200, setup.text
    secret = setup.json()["secret"]
    confirm = await client.post(
        "/api/v1/auth/2fa/confirm", json={"code": current_totp(secret)}, headers=pending
    )
    assert confirm.status_code == 200, confirm.text
    body = confirm.json()
    return {
        "headers": {"Authorization": f"Bearer {access_token_of(confirm)}"},
        "secret": secret,
        "recovery_codes": body["recovery_codes"],
    }


async def make_admin(
    client: AsyncClient, session_factory, email: str, full_name: str = "Admin Prueba"
) -> dict:
    """Header Authorization de un admin con la verificación activa."""
    return (await enroll_admin(client, session_factory, email, full_name))["headers"]


@pytest.fixture(autouse=True)
def _reloj_de_la_regla_de_horario(request, monkeypatch):
    """La regla de horario de un turno NUEVO (G14: inicio no pasado, 1 a 16 h,
    `shift/domain/schedule.py`) mira el reloj. Muchos tests de otras áreas
    arman turnos que ya empezaron (o con una fecha fija que el reloj dejó
    atrás) para probar asistencia, el scheduler o el "no cubierto"; a ellos la
    regla no les incumbe, así que su reloj queda en el año 2000. Sólo
    `tests/test_shift_horario.py` (marca `regla_de_horario`) usa el reloj real."""
    if request.node.get_closest_marker("regla_de_horario"):
        return
    monkeypatch.setattr(
        "app.modules.shift.domain.schedule.now_art",
        lambda: datetime(2000, 1, 1, tzinfo=timezone.utc),
    )


@pytest.fixture(autouse=True)
def _reloj_de_postularse(monkeypatch):
    """Nadie se postula a un turno que empezó hace más de cinco minutos
    (`ApplicationService.apply`). Muchas pruebas arman turnos con fechas fijas
    que el reloj ya dejó atrás y no prueban eso: su reloj queda en el año
    2000. Las de la regla (`tests/test_turno_empezado.py`) lo mueven ellas."""
    monkeypatch.setattr(
        "app.modules.application.application.services._ahora",
        lambda: datetime(2000, 1, 1, tzinfo=timezone.utc),
    )


@pytest.fixture(autouse=True)
def _reloj_del_cierre_del_chat(monkeypatch):
    """El chat de un turno deja de admitir mensajes 30 días después de que
    terminó. Muchas pruebas arman turnos con fechas fijas que el reloj ya dejó
    atrás y no prueban eso: su reloj queda en el año 2000. Las del cierre
    (`tests/test_abuso_entre_usuarios.py`) lo mueven ellas."""
    monkeypatch.setattr(
        "app.modules.chat.application.services._ahora",
        lambda: datetime(2000, 1, 1, tzinfo=timezone.utc),
    )


@pytest.fixture(autouse=True)
def _reloj_del_plazo_para_calificar(monkeypatch):
    """Un turno se califica hasta 14 días después de que terminó. Muchas
    pruebas arman turnos con fechas fijas que el reloj ya dejó atrás y no
    prueban eso: su reloj queda en el año 2000. Las del plazo y la
    publicación (`tests/test_resenas_publicacion.py`) lo mueven ellas."""
    monkeypatch.setattr(
        "app.modules.review.application.services._ahora",
        lambda: datetime(2000, 1, 1, tzinfo=timezone.utc),
    )


@pytest.fixture
def alta_con_dominio_reservado(monkeypatch):
    """Deja registrar por la API emails del dominio de las cuentas de prueba e
    invitadas (`oido.beta`), que el alta rechaza. Para las pruebas que
    necesitan esas cuentas armadas y las crean como cualquier otra."""
    from app.modules.identity.application import services as identity_services

    monkeypatch.setattr(identity_services, "is_reserved_email", lambda email: False)
