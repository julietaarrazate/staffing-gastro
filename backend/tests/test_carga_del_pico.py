"""Lo que tiene que aguantar una tanda grande de altas (revisión previa a la
beta, 2026-12-16): la lista de disponibles se recorta en la base, el límite
por IP cuenta IPv6 por bloque y el email tiene índice para su búsqueda."""

import uuid
from datetime import datetime, timedelta, timezone

import pytest
from sqlalchemy import text

from app.core.config import settings
from app.core.rate_limit import RateLimiter, network_key
from app.modules.identity.infrastructure.models import UserModel
from app.modules.matching.domain.entities import ShiftRequirement
from app.modules.matching.domain.repositories import NearArea
from app.modules.matching.domain.scoring import rank_candidates
from app.modules.matching.infrastructure.repositories import SqlAlchemyCandidateRepository
from app.modules.worker.domain.value_objects import WorkerSkill
from app.modules.worker.infrastructure.models import WorkerProfileModel

# Obelisco, Buenos Aires.
LAT, LNG = -34.6037, -58.3816
RADIO_KM = 25.0


async def _trabajador(session, nombre: str, **perfil) -> uuid.UUID:
    user = UserModel(
        id=uuid.uuid4(),
        email=f"{nombre}@x.test",
        hashed_password="x",
        full_name=nombre,
        role="worker",
        status="active",
    )
    session.add(user)
    datos = dict(skills=["mozo"], is_available=True)
    datos.update(perfil)
    profile = WorkerProfileModel(id=uuid.uuid4(), user_id=user.id, **datos)
    session.add(profile)
    await session.flush()
    return profile.id


@pytest.fixture
async def poblacion(session_factory):
    """Un caso de cada clase respecto del turno del Obelisco."""
    en_vivo = datetime.now(timezone.utc) + timedelta(minutes=30)
    vencido = datetime.now(timezone.utc) - timedelta(minutes=30)
    async with session_factory() as session:
        ids = {
            "cerca": await _trabajador(session, "cerca", latitude=-34.60, longitude=-58.40),
            "borde": await _trabajador(session, "borde", latitude=-34.60 + 0.22, longitude=LNG),
            "lejos": await _trabajador(session, "lejos", latitude=-31.42, longitude=-64.18),
            "sin_ubicacion_misma_ciudad": await _trabajador(
                session, "sinubi", city="Buenos Aires"
            ),
            "sin_ubicacion_otra_ciudad": await _trabajador(session, "sinubi2", city="Córdoba"),
            "lejos_pero_ahora_cerca": await _trabajador(
                session,
                "vivo",
                latitude=-31.42,
                longitude=-64.18,
                available_now_until=en_vivo,
                available_now_latitude=-34.61,
                available_now_longitude=-58.39,
            ),
            "cerca_pero_ahora_lejos": await _trabajador(
                session,
                "vivolejos",
                latitude=-34.60,
                longitude=-58.40,
                available_now_until=en_vivo,
                available_now_latitude=-31.42,
                available_now_longitude=-64.18,
            ),
            "lejos_con_en_vivo_vencido_cerca": await _trabajador(
                session,
                "vencido",
                latitude=-31.42,
                longitude=-64.18,
                available_now_until=vencido,
                available_now_latitude=-34.61,
                available_now_longitude=-58.39,
            ),
        }
        await session.commit()
    return ids


def _cerca(candidatos) -> set[uuid.UUID]:
    requisito = ShiftRequirement(
        position=WorkerSkill("mozo"), latitude=LAT, longitude=LNG, city="Buenos Aires"
    )
    return {m.profile_id for m in rank_candidates(candidatos, requisito, max_radius_km=RADIO_KM)}


async def test_recortar_por_zona_no_cambia_a_quien_se_considera_cerca(
    session_factory, poblacion
):
    async with session_factory() as session:
        repo = SqlAlchemyCandidateRepository(session)
        todos = await repo.list_available(WorkerSkill("mozo"))
        recortados = await repo.list_available(
            WorkerSkill("mozo"), near=NearArea.around(LAT, LNG, RADIO_KM)
        )

    assert _cerca(recortados) == _cerca(todos)
    assert _cerca(recortados) == {
        poblacion["cerca"],
        poblacion["borde"],
        poblacion["sin_ubicacion_misma_ciudad"],
        poblacion["lejos_pero_ahora_cerca"],
    }


async def test_recortar_por_zona_no_trae_a_quien_esta_lejos(session_factory, poblacion):
    async with session_factory() as session:
        recortados = await SqlAlchemyCandidateRepository(session).list_available(
            WorkerSkill("mozo"), near=NearArea.around(LAT, LNG, RADIO_KM)
        )
    traidos = {c.profile_id for c in recortados}
    assert poblacion["lejos"] not in traidos
    assert poblacion["sin_ubicacion_misma_ciudad"] in traidos


def test_sin_punto_o_sin_radio_no_hay_zona():
    assert NearArea.around(None, LNG, RADIO_KM) is None
    assert NearArea.around(LAT, None, RADIO_KM) is None
    assert NearArea.around(LAT, LNG, None) is None
    assert NearArea.around(LAT, LNG, RADIO_KM).radius_km > RADIO_KM


# --- Límite por IP -------------------------------------------------------------


def test_ipv6_se_cuenta_por_bloque_de_64():
    a = network_key("2800:810:5a1:b2c3:1111:2222:3333:4444")
    b = network_key("2800:810:5a1:b2c3:aaaa:bbbb:cccc:dddd")
    otra_casa = network_key("2800:810:5a1:b2c4:1111:2222:3333:4444")
    assert a == b
    assert a != otra_casa


def test_ipv4_se_cuenta_por_direccion():
    assert network_key("190.1.2.3") == "190.1.2.3"
    assert network_key("190.1.2.3") != network_key("190.1.2.4")
    assert network_key("::ffff:190.1.2.3") == "190.1.2.3"


def test_lo_que_no_es_una_ip_queda_como_llego():
    assert network_key("unknown") == "unknown"
    assert network_key("") == ""


async def test_rotar_la_direccion_dentro_del_bloque_no_saltea_el_limite(monkeypatch):
    monkeypatch.setattr(settings, "rate_limit_enabled", True)
    from fastapi import HTTPException
    from starlette.requests import Request

    limiter = RateLimiter(max_attempts=3, window_seconds=60, name="prueba_bloque")

    def pedido(ip: str) -> Request:
        return Request({"type": "http", "headers": [], "client": (ip, 1234)})

    for n in range(3):
        await limiter(pedido(f"2800:810:5a1:b2c3::{n + 1}"))
    with pytest.raises(HTTPException) as exc:
        await limiter(pedido("2800:810:5a1:b2c3::ffff"))
    assert exc.value.status_code == 429


# --- Índice del email ----------------------------------------------------------


async def test_la_busqueda_por_email_en_minusculas_tiene_indice(session_factory):
    # Se le pregunta a cada base por sus índices: en SQLite el inspector de
    # SQLAlchemy no lista los que son sobre una expresión.
    en_postgres = session_factory.kw["bind"].dialect.name == "postgresql"
    async with session_factory() as session:
        filas = await session.execute(
            text(
                "select indexname from pg_indexes where tablename = 'users'"
                if en_postgres
                else "select name from sqlite_master where type = 'index' and tbl_name = 'users'"
            )
        )
    assert "ix_users_email_lower" in {fila[0] for fila in filas}
