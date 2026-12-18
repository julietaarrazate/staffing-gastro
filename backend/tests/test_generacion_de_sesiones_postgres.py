"""La generación de sesiones con dos transacciones solapadas de verdad (ADR-0041).

SQLite escribe de a uno: ahí no existe el caso de un cierre en bloque y una
sesión que se guarda al mismo tiempo, cada uno en su transacción sin
confirmar. En Postgres sí, y sin tomar la fila de la cuenta ninguno de los
dos veía lo del otro: quedaba una sesión viva después del cierre.

Corren sólo con `TEST_POSTGRES_URL=postgresql+asyncpg://…` apuntando a una
base vacía y descartable (se borran todas sus tablas), igual que
`test_postulacion_estado_viejo.py`. CI corre con SQLite y los saltea.
"""

import asyncio
import os
from collections.abc import AsyncIterator
from datetime import datetime, timedelta, timezone
from uuid import UUID, uuid4

import pytest
import pytest_asyncio
from httpx import ASGITransport, AsyncClient
from sqlalchemy import func, select, text
from sqlalchemy.ext.asyncio import AsyncSession, async_sessionmaker, create_async_engine

from app.core.database import Base, get_session
from app.core.security import decode_token
from app.main import app
from app.modules.identity.domain.entities import RefreshSession
from app.modules.identity.infrastructure.models import RefreshSessionModel, UserModel
from app.modules.identity.infrastructure.repositories import (
    SqlAlchemyRefreshSessionRepository,
)
from app.modules.notification.api.dependencies import get_email_sender
from app.modules.notification.infrastructure.fake_email_sender import FakeEmailSender
from tests.conftest import APP_MARK, DEFAULT_PASSWORD, access_token_of, register_user
from tests.test_password_reset import _extract_token

POSTGRES_URL = os.environ.get("TEST_POSTGRES_URL")

pytestmark = [
    pytest.mark.asyncio,
    pytest.mark.skipif(
        not POSTGRES_URL,
        reason="la carrera sólo existe en Postgres: TEST_POSTGRES_URL="
        "postgresql+asyncpg://… apuntando a una base vacía y descartable",
    ),
]

Fabrica = async_sessionmaker[AsyncSession]


@pytest_asyncio.fixture
async def postgres() -> AsyncIterator[Fabrica]:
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


async def _cuenta(postgres: Fabrica) -> UUID:
    async with postgres() as base:
        cuenta = UserModel(
            email=f"{uuid4().hex}@staffya.com",
            hashed_password="sin-uso-en-estos-tests",
            full_name="Cuenta de prueba",
            role="worker",
        )
        base.add(cuenta)
        await base.commit()
        return cuenta.id


def _sesion(user_id: UUID) -> RefreshSession:
    return RefreshSession(
        user_id=user_id,
        jti=str(uuid4()),
        expires_at=datetime.now(timezone.utc) + timedelta(days=30),
    )


async def _sesion_guardada(postgres: Fabrica, user_id: UUID, *, generation: int = 0) -> str:
    sesion = _sesion(user_id)
    async with postgres() as base:
        assert await SqlAlchemyRefreshSessionRepository(base).add(sesion, generation=generation)
    return sesion.jti


async def _vivas(postgres: Fabrica, user_id: UUID) -> int:
    async with postgres() as base:
        contadas = await base.execute(
            select(func.count())
            .select_from(RefreshSessionModel)
            .where(
                RefreshSessionModel.user_id == user_id,
                RefreshSessionModel.revoked_at.is_(None),
            )
        )
        return contadas.scalar_one()


class _Freno:
    def __init__(self) -> None:
        self.llego = asyncio.Event()
        self.seguir = asyncio.Event()


def _frenar_al_confirmar(base: AsyncSession) -> _Freno:
    """La transacción de `base` manda todo lo suyo a Postgres y se queda sin
    confirmar hasta que el test la suelte."""
    freno = _Freno()
    confirmar = base.commit

    async def frenado() -> None:
        await base.flush()
        freno.llego.set()
        await freno.seguir.wait()
        await confirmar()

    base.commit = frenado  # type: ignore[method-assign]
    return freno


async def _queda_esperando(postgres: Fabrica, tarea: asyncio.Task) -> bool:
    """Si `tarea` quedó esperando un candado de otra transacción (y no
    terminó): lo dice Postgres, no un `sleep`."""
    async with postgres() as base:
        for _ in range(100):
            esperando = await base.execute(
                text(
                    "SELECT count(*) FROM pg_stat_activity "
                    "WHERE datname = current_database() AND wait_event_type = 'Lock'"
                )
            )
            await base.rollback()
            if esperando.scalar_one() > 0:
                return True
            if tarea.done():
                return False
            await asyncio.sleep(0.05)
    return False


# --- Guardar una sesión nueva contra un cierre en bloque ------------------------


async def test_el_cierre_espera_a_la_sesion_que_se_esta_guardando_y_la_revoca(postgres):
    """La sesión se manda a la base y todavía no se confirmó cuando llega el
    cierre. El cierre empieza por la fila de la cuenta, que la otra tiene
    tomada: espera, y al seguir ve la sesión y la revoca. Sin eso, el cierre
    terminaba sin verla y la sesión quedaba viva."""
    cuenta = await _cuenta(postgres)
    async with postgres() as base_a, postgres() as base_b:
        freno = _frenar_al_confirmar(base_a)
        guardar = asyncio.create_task(
            SqlAlchemyRefreshSessionRepository(base_a).add(_sesion(cuenta), generation=0)
        )
        await asyncio.wait_for(freno.llego.wait(), 10)
        cerrar = asyncio.create_task(
            SqlAlchemyRefreshSessionRepository(base_b).revoke_all_for_user(cuenta)
        )
        assert await _queda_esperando(postgres, cerrar)
        freno.seguir.set()
        assert await guardar is True
        assert await cerrar == 1
    assert await _vivas(postgres, cuenta) == 0


async def test_la_sesion_espera_al_cierre_en_curso_y_no_se_guarda(postgres):
    """Al revés: el cierre ya subió la generación y todavía no confirmó. La
    sesión que se validó en la generación anterior espera y, al seguir, no
    se guarda."""
    cuenta = await _cuenta(postgres)
    async with postgres() as base_a, postgres() as base_b:
        freno = _frenar_al_confirmar(base_b)
        cerrar = asyncio.create_task(
            SqlAlchemyRefreshSessionRepository(base_b).revoke_all_for_user(cuenta)
        )
        await asyncio.wait_for(freno.llego.wait(), 10)
        guardar = asyncio.create_task(
            SqlAlchemyRefreshSessionRepository(base_a).add(_sesion(cuenta), generation=0)
        )
        assert await _queda_esperando(postgres, guardar)
        freno.seguir.set()
        assert await cerrar == 1
        assert await guardar is False
    assert await _vivas(postgres, cuenta) == 0


async def test_dos_sesiones_de_la_misma_cuenta_se_guardan_sin_esperarse(postgres):
    """Tomar la fila de la cuenta para guardar no pone en fila a los
    ingresos de una misma cuenta: sólo esperan a un cierre."""
    cuenta = await _cuenta(postgres)
    async with postgres() as base_a, postgres() as base_b:
        freno = _frenar_al_confirmar(base_a)
        primera = asyncio.create_task(
            SqlAlchemyRefreshSessionRepository(base_a).add(_sesion(cuenta), generation=0)
        )
        await asyncio.wait_for(freno.llego.wait(), 10)
        segunda = await asyncio.wait_for(
            SqlAlchemyRefreshSessionRepository(base_b).add(_sesion(cuenta), generation=0), 10
        )
        assert segunda is True
        freno.seguir.set()
        assert await primera is True
    assert await _vivas(postgres, cuenta) == 2


# --- La renovación contra un cierre en bloque -------------------------------------


async def test_el_cierre_espera_a_la_rotacion_en_curso_y_revoca_la_sucesora(postgres):
    """El límite que anotaba el ADR-0002: la rotación revoca la sesión vieja
    y guarda la sucesora; el cierre, que llega antes de que confirme, no veía
    la sucesora y la dejaba viva."""
    cuenta = await _cuenta(postgres)
    vieja = await _sesion_guardada(postgres, cuenta)
    async with postgres() as base_a, postgres() as base_b:
        freno = _frenar_al_confirmar(base_a)
        rotar = asyncio.create_task(
            SqlAlchemyRefreshSessionRepository(base_a).rotate(
                vieja, datetime.now(timezone.utc), _sesion(cuenta), generation=0
            )
        )
        await asyncio.wait_for(freno.llego.wait(), 10)
        cerrar = asyncio.create_task(
            SqlAlchemyRefreshSessionRepository(base_b).revoke_all_for_user(cuenta)
        )
        assert await _queda_esperando(postgres, cerrar)
        freno.seguir.set()
        assert await rotar is True
        assert await cerrar == 1
    assert await _vivas(postgres, cuenta) == 0


async def test_la_rotacion_espera_al_cierre_en_curso_y_no_deja_sucesora(postgres):
    cuenta = await _cuenta(postgres)
    vieja = await _sesion_guardada(postgres, cuenta)
    sucesora = _sesion(cuenta)
    async with postgres() as base_a, postgres() as base_b:
        freno = _frenar_al_confirmar(base_b)
        cerrar = asyncio.create_task(
            SqlAlchemyRefreshSessionRepository(base_b).revoke_all_for_user(cuenta)
        )
        await asyncio.wait_for(freno.llego.wait(), 10)
        rotar = asyncio.create_task(
            SqlAlchemyRefreshSessionRepository(base_a).rotate(
                vieja, datetime.now(timezone.utc), sucesora, generation=0
            )
        )
        assert await _queda_esperando(postgres, rotar)
        freno.seguir.set()
        assert await cerrar == 1
        assert await rotar is False
    assert await _vivas(postgres, cuenta) == 0
    async with postgres() as base:
        assert await SqlAlchemyRefreshSessionRepository(base).get_by_jti(sucesora.jti) is None


async def test_el_cierre_espera_a_la_ventana_de_gracia_en_curso_y_revoca_lo_que_dio(postgres):
    cuenta = await _cuenta(postgres)
    vieja = await _sesion_guardada(postgres, cuenta)
    ahora = datetime.now(timezone.utc)
    async with postgres() as base:
        repo = SqlAlchemyRefreshSessionRepository(base)
        assert await repo.rotate(vieja, ahora, _sesion(cuenta), generation=0)
        rotada = await repo.get_by_jti(vieja)
    async with postgres() as base_a, postgres() as base_b:
        freno = _frenar_al_confirmar(base_a)
        usar = asyncio.create_task(
            SqlAlchemyRefreshSessionRepository(base_a).use_rotation_grace(
                rotada, ahora, _sesion(cuenta), generation=0
            )
        )
        await asyncio.wait_for(freno.llego.wait(), 10)
        cerrar = asyncio.create_task(
            SqlAlchemyRefreshSessionRepository(base_b).revoke_all_for_user(cuenta)
        )
        assert await _queda_esperando(postgres, cerrar)
        freno.seguir.set()
        assert await usar is True
        assert await cerrar == 1
    assert await _vivas(postgres, cuenta) == 0


# --- Muchos a la vez ------------------------------------------------------------------


async def test_tras_cada_cierre_no_queda_viva_ninguna_sesion_de_la_generacion_anterior(postgres):
    """Sin frenos: en cada vuelta, varias sesiones nuevas, una rotación y un
    cierre salen juntos, cada uno con su conexión. Todas se validaron en la
    generación que ese cierre cierra, así que al terminar la vuelta no puede
    quedar ninguna viva; y nadie se bloquea con nadie."""
    cuenta = await _cuenta(postgres)

    async def guardar(generation: int) -> bool:
        async with postgres() as base:
            return await SqlAlchemyRefreshSessionRepository(base).add(
                _sesion(cuenta), generation=generation
            )

    async def rotar(jti: str, generation: int) -> bool:
        async with postgres() as base:
            return await SqlAlchemyRefreshSessionRepository(base).rotate(
                jti, datetime.now(timezone.utc), _sesion(cuenta), generation=generation
            )

    async def cerrar() -> int | None:
        async with postgres() as base:
            return await SqlAlchemyRefreshSessionRepository(base).revoke_all_for_user(cuenta)

    for generacion in range(25):
        a_rotar = await _sesion_guardada(postgres, cuenta, generation=generacion)
        resultados = await asyncio.wait_for(
            asyncio.gather(
                guardar(generacion),
                guardar(generacion),
                rotar(a_rotar, generacion),
                cerrar(),
                guardar(generacion),
                guardar(generacion),
            ),
            30,
        )
        assert resultados[3] == generacion + 1
        assert await _vivas(postgres, cuenta) == 0, (generacion, resultados)


# --- Por la API, con la aplicación entera sobre Postgres ---------------------------------


async def test_ingresos_y_una_contrasena_nueva_a_la_vez_por_la_api(postgres):
    """La aplicación entera sobre Postgres: varios ingresos con la contraseña
    anterior salen junto con la contraseña nueva. Después, ninguna sesión
    abierta con la anterior sirve (ni su renovación ni su token de acceso),
    y con la nueva se entra y se renueva."""

    async def session_dep():
        async with postgres() as session:
            yield session

    correo = FakeEmailSender()
    app.dependency_overrides[get_session] = session_dep
    app.dependency_overrides[get_email_sender] = lambda: correo
    transporte = ASGITransport(app=app)

    def navegador() -> AsyncClient:
        return AsyncClient(transport=transporte, base_url="http://test")

    async def ingresar(clave: str):
        async with navegador() as otro:
            return await otro.post(
                "/api/v1/auth/login", json={"email": "pg@staffya.com", "password": clave}
            )

    try:
        async with navegador() as c:
            assert (await register_user(c, email="pg@staffya.com")).status_code == 201
            assert (
                await c.post("/api/v1/auth/forgot-password", json={"email": "pg@staffya.com"})
            ).status_code == 202
            token = _extract_token(correo.sent[-1].html)

            async def clave_nueva():
                async with navegador() as otro:
                    return await otro.post(
                        "/api/v1/auth/reset-password",
                        json={"token": token, "new_password": "la-clave-nueva-de-la-prueba"},
                    )

            *ingresos, cambio = await asyncio.wait_for(
                asyncio.gather(
                    ingresar(DEFAULT_PASSWORD),
                    ingresar(DEFAULT_PASSWORD),
                    ingresar(DEFAULT_PASSWORD),
                    clave_nueva(),
                ),
                60,
            )
            assert cambio.status_code == 204, cambio.text
            assert {r.status_code for r in ingresos} <= {200, 401}

            for ingreso in ingresos:
                if ingreso.status_code != 200:
                    continue
                # Entró antes de que se confirmara la contraseña nueva: ese
                # cierre la alcanzó.
                assert decode_token(access_token_of(ingreso))["gen"] == 0
                async with navegador() as otro:
                    con_el_token = await otro.get(
                        "/api/v1/auth/me",
                        headers={"Authorization": f"Bearer {access_token_of(ingreso)}"},
                    )
                    assert con_el_token.status_code == 401
                async with AsyncClient(
                    transport=transporte,
                    base_url="http://test",
                    cookies={"staffya_refresh": ingreso.cookies.get("staffya_refresh")},
                ) as otro:
                    renovada = await otro.post("/api/v1/auth/refresh", headers=APP_MARK)
                    assert renovada.status_code == 401

            async with postgres() as base:
                cuenta = (
                    await base.execute(select(UserModel).where(UserModel.email == "pg@staffya.com"))
                ).scalar_one()
            assert cuenta.session_generation == 1
            assert await _vivas(postgres, cuenta.id) == 0

            entra = await ingresar("la-clave-nueva-de-la-prueba")
            assert entra.status_code == 200, entra.text
            assert decode_token(access_token_of(entra))["gen"] == 1
            async with AsyncClient(
                transport=transporte,
                base_url="http://test",
                cookies={"staffya_refresh": entra.cookies.get("staffya_refresh")},
            ) as otro:
                assert (await otro.post("/api/v1/auth/refresh", headers=APP_MARK)).status_code == 200
            assert await _vivas(postgres, cuenta.id) == 1
    finally:
        app.dependency_overrides.clear()
