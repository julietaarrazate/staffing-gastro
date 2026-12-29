"""«Quién está activo ahora» en «Turnos en vivo» (pedido de Abril, 2026-12-29).

`GET /admin/live-shifts` trae además a quienes tienen «Disponible ahora»
prendido y vigente (`available_now`) y, en cada turno con punto, cuáles de
esas personas le quedan cerca (`nearby_available`).

Son reglas de privacidad (ADR-0014 §3, nota del 2026-12-29 en el ADR-0062):
el tablero dice **qué tan lejos**, con la misma distancia pública que ve el
comercio en «Buscar personas», y nunca **dónde**: ni coordenadas exactas, ni
el pin desplazado. Hasta cuándo dura sí sale (`available_until`): de ahí se
deduce cuándo lo prendió, que es lo que el comercio ya ve como «hace X».
"""

from datetime import UTC, datetime, timedelta
from uuid import UUID

import pytest
from httpx import AsyncClient
from sqlalchemy import select, update
from sqlalchemy.ext.asyncio import AsyncSession, async_sessionmaker

from app.core import geo
from app.core.geo import fuzz_point, haversine_km
from app.modules.admin.application.periods import day_bounds
from app.modules.admin.application.services import AdminService
from app.modules.application.infrastructure.repositories import (
    SqlAlchemyShiftApplicationRepository,
)
from app.modules.company.infrastructure.repositories import SqlAlchemyCompanyProfileRepository
from app.modules.identity.application.services import GUEST_ACCOUNT_EMAILS
from app.modules.identity.domain.value_objects import UserStatus
from app.modules.identity.infrastructure.models import UserModel
from app.modules.identity.infrastructure.repositories import (
    SqlAlchemyRefreshSessionRepository,
    SqlAlchemyUserRepository,
)
from app.modules.matching.application import services as matching_services
from app.modules.matching.application.services import MatchingService
from app.modules.matching.infrastructure.repositories import SqlAlchemyCandidateRepository
from app.modules.shift.application.tandas import CERCA_TUYO_KM
from app.modules.shift.infrastructure.models import ShiftModel
from app.modules.shift.infrastructure.repositories import SqlAlchemyShiftRepository
from app.modules.subscription.infrastructure.fake_billing_gateway import FakeBillingGateway
from app.modules.subscription.infrastructure.repositories import (
    SqlAlchemySubscriptionRepository,
)
from app.modules.support.infrastructure.repositories import SqlAlchemySupportTicketRepository
from app.modules.verification.domain.value_objects import ClaimStatus, ClaimType
from app.modules.verification.infrastructure.models import IdentityClaimModel
from app.modules.worker.infrastructure.models import WorkerProfileModel
from app.modules.worker.infrastructure.repositories import SqlAlchemyWorkerProfileRepository
from tests.conftest import auth_headers, count_queries, login, make_admin, register_user

pytestmark = pytest.mark.asyncio

API = "/api/v1"
# El punto del turno (Palermo) y cuántos km es un grado de latitud.
LAT, LNG = -34.5800, -58.4300
KM_POR_GRADO = geo.EARTH_RADIUS_KM * 3.141592653589793 / 180
# El domicilio del perfil, lejos del turno: lo que se mide es la posición de
# «Disponible ahora», no esta.
CASA = (-34.9200, -57.9500)

CLAVES_DE_PERSONA = {
    "user_id",
    "full_name",
    "skills",
    "zone",
    "available_until",
    "identity_verified",
}
CLAVES_DE_CERCA = {"user_id", "distance_km", "same_position"}
CLAVES_PROHIBIDAS = {"latitude", "longitude", "lat", "lng", "position_updated_at"}


def _al_norte(km: float) -> tuple[float, float]:
    """Un punto a `km` del turno, hacia el norte."""
    return LAT + km / KM_POR_GRADO, LNG


async def _comercio(client: AsyncClient, email: str, nombre: str = "Bar Activo") -> dict:
    headers = await auth_headers(client, "employer", email)
    await client.post(
        f"{API}/companies/me/profile", headers=headers, json={"name": nombre, "city": "Palermo"}
    )
    return headers


async def _turno(client: AsyncClient, comercio: dict, *, punto=(LAT, LNG), **cambios) -> str:
    """Un turno publicado y sin cubrir. `punto=None`: sin coordenadas."""
    inicio = datetime.now(UTC) + timedelta(days=1)
    payload = {
        "position": "mozo",
        "quantity": 1,
        "start_at": inicio.isoformat(),
        "end_at": (inicio + timedelta(hours=6)).isoformat(),
        "pay_amount": "70000.00",
        "city": "Palermo",
        "title": "Mozo para la cena",
    }
    if punto is not None:
        payload["latitude"], payload["longitude"] = punto
    payload.update(cambios)
    creado = await client.post(f"{API}/shifts", headers=comercio, json=payload)
    assert creado.status_code == 201, creado.text
    shift_id = creado.json()["id"]
    publicado = await client.post(f"{API}/shifts/{shift_id}/publish", headers=comercio)
    assert publicado.status_code == 200, publicado.text
    return shift_id


async def _persona(
    client: AsyncClient,
    email: str,
    *,
    nombre: str = "Persona Activa",
    skills: tuple[str, ...] = ("mozo",),
    en: tuple[float, float] | None = (LAT, LNG),
    city: str | None = "Palermo",
    casa: tuple[float, float] = CASA,
) -> dict:
    """Alguien que trabaja, con su perfil. Con `en`, prende «Disponible ahora»
    en ese punto."""
    await register_user(client, email=email, full_name=nombre, role="worker")
    sesion = await login(client, email)
    headers = {"Authorization": f"Bearer {sesion['access_token']}"}
    perfil = await client.post(
        f"{API}/workers/me/profile",
        headers=headers,
        json={
            "skills": list(skills),
            "latitude": casa[0],
            "longitude": casa[1],
            "city": city,
            "is_available": True,
        },
    )
    assert perfil.status_code == 201, perfil.text
    persona = {
        "headers": headers,
        "email": email,
        "user_id": sesion["user"]["id"],
        "profile_id": perfil.json()["id"],
    }
    if en is not None:
        await _prender(client, persona, en)
    return persona


async def _prender(client: AsyncClient, persona: dict, en: tuple[float, float]) -> None:
    prendido = await client.post(
        f"{API}/workers/me/available-now",
        headers=persona["headers"],
        json={"latitude": en[0], "longitude": en[1]},
    )
    assert prendido.status_code == 200, prendido.text
    persona["en"] = en


async def _hasta(
    session_factory: async_sessionmaker[AsyncSession], persona: dict, hasta: datetime
) -> None:
    """Mueve el reloj de «Disponible ahora» de alguien, directo en la base."""
    async with session_factory() as session:
        await session.execute(
            update(WorkerProfileModel)
            .where(WorkerProfileModel.id == UUID(persona["profile_id"]))
            .values(available_now_until=hasta)
        )
        await session.commit()


async def _tablero(client: AsyncClient, admin: dict, filtro: str = "") -> dict:
    resp = await client.get(f"{API}/admin/live-shifts{filtro}", headers=admin)
    assert resp.status_code == 200, resp.text
    return resp.json()


def _fila(tablero: dict, shift_id: str) -> dict:
    return next(s for s in tablero["shifts"] if s["id"] == shift_id)


def _ids(filas: list[dict]) -> list[str]:
    return [f["user_id"] for f in filas]


# --- Quiénes ------------------------------------------------------------------


async def test_solo_entra_quien_tiene_disponible_ahora_vigente(client, session_factory):
    admin = await make_admin(client, session_factory, "act_admin1@test.com")
    activa = await _persona(
        client, "act_viva@test.com", nombre="Ana Activa", skills=("mozo", "bartender")
    )
    # Vive al lado del turno, pero no lo prendió.
    await _persona(client, "act_apagada@test.com", en=None, casa=(LAT, LNG))
    vencida = await _persona(client, "act_vencida@test.com")
    await _hasta(session_factory, vencida, datetime.now(UTC) - timedelta(minutes=1))

    tablero = await _tablero(client, admin)

    assert _ids(tablero["available_now"]) == [activa["user_id"]]
    [persona] = tablero["available_now"]
    assert set(persona) == CLAVES_DE_PERSONA
    assert persona["full_name"] == "Ana Activa"
    assert persona["skills"] == ["mozo", "bartender"]
    assert persona["zone"] == "Palermo"
    assert persona["identity_verified"] is False
    # Hasta cuándo dura: lo mismo que ve ella en su tarjeta.
    suyo = (
        await client.get(f"{API}/workers/me/available-now", headers=activa["headers"])
    ).json()
    assert datetime.fromisoformat(persona["available_until"]).replace(
        tzinfo=None
    ) == datetime.fromisoformat(suyo["until"]).replace(tzinfo=None)


async def test_el_repositorio_corta_en_la_base_a_quien_no_esta_en_vivo(client, session_factory):
    """El tablero se pide cada 30 segundos: no trae todos los perfiles para
    quedarse con los pocos que tienen «Disponible ahora»."""
    viva = await _persona(client, "act_repo_viva@test.com")
    await _persona(client, "act_repo_apagada@test.com", en=None)
    vencida = await _persona(client, "act_repo_vencida@test.com")
    await _hasta(session_factory, vencida, datetime.now(UTC) - timedelta(minutes=1))

    async with session_factory() as session:
        candidatos = SqlAlchemyCandidateRepository(session)
        todas = await candidatos.list_available(arenero=False)
        en_vivo = await candidatos.list_available(arenero=False, solo_en_vivo=True)

    assert len(todas) == 3
    assert [str(c.user_id) for c in en_vivo] == [viva["user_id"]]
    assert en_vivo[0].is_live_position


async def test_sin_zona_en_el_perfil_va_null(client, session_factory):
    admin = await make_admin(client, session_factory, "act_admin_zona@test.com")
    await _persona(client, "act_sin_zona@test.com", city=None)

    [persona] = (await _tablero(client, admin))["available_now"]
    assert persona["zone"] is None


async def test_la_cuenta_de_prueba_no_entra(client, session_factory):
    admin = await make_admin(client, session_factory, "act_admin2@test.com")
    comercio = await _comercio(client, "act_emp2@test.com")
    turno = await _turno(client, comercio)
    real = await _persona(client, "act_real@test.com")
    de_prueba = await _persona(client, "act_prueba@test.com")
    async with session_factory() as session:
        await session.execute(
            update(UserModel)
            .where(UserModel.email == de_prueba["email"])
            .values(is_test_account=True)
        )
        await session.commit()

    tablero = await _tablero(client, admin)

    assert _ids(tablero["available_now"]) == [real["user_id"]]
    assert _ids(_fila(tablero, turno)["nearby_available"]) == [real["user_id"]]


async def test_la_cuenta_suspendida_no_entra(client, session_factory):
    admin = await make_admin(client, session_factory, "act_admin3@test.com")
    comercio = await _comercio(client, "act_emp3@test.com")
    turno = await _turno(client, comercio)
    sigue = await _persona(client, "act_sigue@test.com")
    suspendida = await _persona(client, "act_suspendida@test.com")
    # El estado directo en la base: lo que se prueba es que el tablero no la
    # muestre aunque su «Disponible ahora» siga prendido.
    async with session_factory() as session:
        await session.execute(
            update(UserModel)
            .where(UserModel.email == suspendida["email"])
            .values(status=UserStatus.SUSPENDED.value)
        )
        await session.commit()
        hasta = await session.scalar(
            select(WorkerProfileModel.available_now_until).where(
                WorkerProfileModel.id == UUID(suspendida["profile_id"])
            )
        )
        assert hasta is not None

    tablero = await _tablero(client, admin)

    assert _ids(tablero["available_now"]) == [sigue["user_id"]]
    assert _ids(_fila(tablero, turno)["nearby_available"]) == [sigue["user_id"]]


async def test_quien_lo_apaga_deja_de_salir(client, session_factory):
    admin = await make_admin(client, session_factory, "act_admin_apaga@test.com")
    comercio = await _comercio(client, "act_emp_apaga@test.com")
    turno = await _turno(client, comercio)
    sigue = await _persona(client, "act_sigue_prendida@test.com")
    apaga = await _persona(client, "act_apaga@test.com")
    antes = await _tablero(client, admin)
    assert set(_ids(antes["available_now"])) == {sigue["user_id"], apaga["user_id"]}

    apagado = await client.delete(f"{API}/workers/me/available-now", headers=apaga["headers"])
    assert apagado.status_code in (200, 204), apagado.text

    tablero = await _tablero(client, admin)

    assert _ids(tablero["available_now"]) == [sigue["user_id"]]
    assert _ids(_fila(tablero, turno)["nearby_available"]) == [sigue["user_id"]]


async def test_la_cuenta_invitada_no_entra(client, session_factory):
    """«Explorar sin cuenta» es una cuenta compartida, no una persona: aunque
    tenga «Disponible ahora» prendido, el tablero no la nombra."""
    admin = await make_admin(client, session_factory, "act_admin_inv@test.com")
    comercio = await _comercio(client, "act_emp_inv@test.com")
    turno = await _turno(client, comercio)
    real = await _persona(client, "act_real_inv@test.com")
    invitada = await _persona(client, "act_invitada@test.com")
    async with session_factory() as session:
        await session.execute(
            update(UserModel)
            .where(UserModel.email == invitada["email"])
            .values(email=sorted(GUEST_ACCOUNT_EMAILS)[0])
        )
        await session.commit()

    tablero = await _tablero(client, admin)

    assert _ids(tablero["available_now"]) == [real["user_id"]]
    assert _ids(_fila(tablero, turno)["nearby_available"]) == [real["user_id"]]


async def test_quien_no_esta_disponible_no_entra_aunque_lo_tenga_prendido(client, session_factory):
    """Quien se sacó de las búsquedas (`is_available` apagado) no aparece,
    aunque le quede tiempo de «Disponible ahora»."""
    admin = await make_admin(client, session_factory, "act_admin_nodisp@test.com")
    comercio = await _comercio(client, "act_emp_nodisp@test.com")
    turno = await _turno(client, comercio)
    sigue = await _persona(client, "act_sigue_disp@test.com")
    oculta = await _persona(client, "act_oculta@test.com")
    async with session_factory() as session:
        await session.execute(
            update(WorkerProfileModel)
            .where(WorkerProfileModel.id == UUID(oculta["profile_id"]))
            .values(is_available=False)
        )
        await session.commit()
        hasta = await session.scalar(
            select(WorkerProfileModel.available_now_until).where(
                WorkerProfileModel.id == UUID(oculta["profile_id"])
            )
        )
        assert hasta is not None

    tablero = await _tablero(client, admin)

    assert _ids(tablero["available_now"]) == [sigue["user_id"]]
    assert _ids(_fila(tablero, turno)["nearby_available"]) == [sigue["user_id"]]


async def test_identidad_verificada_de_cada_persona(client, session_factory):
    admin = await make_admin(client, session_factory, "act_admin4@test.com")
    verificada = await _persona(client, "act_verificada@test.com")
    sin_verificar = await _persona(client, "act_sin_verificar@test.com")
    async with session_factory() as session:
        session.add(
            IdentityClaimModel(
                user_id=UUID(verificada["user_id"]),
                claim_type=ClaimType.DOCUMENTO_VERIFICADO.value,
                status=ClaimStatus.VERIFICADA.value,
            )
        )
        await session.commit()

    tablero = await _tablero(client, admin)

    por_id = {p["user_id"]: p["identity_verified"] for p in tablero["available_now"]}
    assert por_id == {verificada["user_id"]: True, sin_verificar["user_id"]: False}


# --- La distancia -------------------------------------------------------------


async def test_matching_y_el_tablero_miden_con_la_misma_funcion():
    """Una sola distancia pública, en `app/core/geo.py`: matching no guarda
    una copia propia."""
    assert matching_services.public_distance_km is geo.public_distance_km
    assert not hasattr(matching_services, "_public_distance_km")


async def test_la_distancia_es_la_publica_de_buscar_personas(client, session_factory):
    """La persona está parada en el punto exacto del turno: la distancia real
    es cero. El tablero dice la misma que `MatchingService.search_workers`
    para esa persona y ese origen, medida desde el punto desplazado."""
    admin = await make_admin(client, session_factory, "act_admin5@test.com")
    comercio = await _comercio(client, "act_emp5@test.com")
    turno = await _turno(client, comercio)
    persona = await _persona(client, "act_encima@test.com")

    tablero = await _tablero(client, admin)
    [cerca] = _fila(tablero, turno)["nearby_available"]

    async with session_factory() as session:
        buscar = MatchingService(
            SqlAlchemyShiftRepository(session), SqlAlchemyCandidateRepository(session)
        )
        encontradas = await buscar.search_workers(latitude=LAT, longitude=LNG, arenero=False)
    [la_misma] = [r for r in encontradas if str(r.user_id) == persona["user_id"]]

    assert set(cerca) == CLAVES_DE_CERCA
    assert cerca["user_id"] == persona["user_id"]
    assert cerca["distance_km"] == la_misma.distance_km
    # Desde el punto desplazado (a 150 m o más del real), nunca desde el real.
    pin = fuzz_point(LAT, LNG, persona["profile_id"])
    assert cerca["distance_km"] == round(haversine_km(*pin, LAT, LNG), 1)
    assert cerca["distance_km"] > 0


async def test_se_mide_desde_donde_esta_ahora_no_desde_su_domicilio(client, session_factory):
    admin = await make_admin(client, session_factory, "act_admin6@test.com")
    comercio = await _comercio(client, "act_emp6@test.com")
    turno = await _turno(client, comercio)
    # Vive lejos y está cerca; la otra vive cerca y está lejos.
    cerca = await _persona(client, "act_esta_cerca@test.com", en=_al_norte(1), casa=CASA)
    await _persona(client, "act_esta_lejos@test.com", en=CASA, casa=(LAT, LNG))

    tablero = await _tablero(client, admin)

    assert len(tablero["available_now"]) == 2
    assert _ids(_fila(tablero, turno)["nearby_available"]) == [cerca["user_id"]]


async def test_fuera_de_tres_km_no_entra_y_la_mas_cercana_va_primero(client, session_factory):
    """«Cerca» es el corte que el producto ya usa (`CERCA_TUYO_KM`), sobre la
    distancia pública: la misma cuenta decide quién entra y en qué orden."""
    admin = await make_admin(client, session_factory, "act_admin7@test.com")
    comercio = await _comercio(client, "act_emp7@test.com")
    turno = await _turno(client, comercio)
    personas = [
        await _persona(client, f"act_km{i}@test.com", en=_al_norte(km))
        for i, km in enumerate((6.0, 2.6, 1.0, 3.4, 2.9, 3.1, 0.3))
    ]
    publica = {
        p["user_id"]: geo.public_distance_km(*p["en"], p["profile_id"], LAT, LNG)
        for p in personas
    }

    cerca = _fila(await _tablero(client, admin), turno)["nearby_available"]

    assert {c["user_id"]: c["distance_km"] for c in cerca} == {
        user_id: km for user_id, km in publica.items() if km < CERCA_TUYO_KM
    }
    assert [c["distance_km"] for c in cerca] == sorted(c["distance_km"] for c in cerca)
    # El desplazamiento es de ~0,65 km como mucho: a 1 km entra, a 6 km no.
    assert personas[2]["user_id"] in _ids(cerca)
    assert personas[0]["user_id"] not in _ids(cerca)


async def test_el_borde_a_tres_km_justos_no_es_cerca(client, session_factory):
    """Igual que el aviso («cerca tuyo» es a menos de 3 km): a 2,9 entra y a
    3,0 no. Los turnos se ubican a esa distancia exacta del punto desplazado
    de la persona, que es desde donde se mide."""
    admin = await make_admin(client, session_factory, "act_admin8@test.com")
    comercio = await _comercio(client, "act_emp8@test.com")
    persona = await _persona(client, "act_borde@test.com")
    pin_lat, pin_lng = fuzz_point(LAT, LNG, persona["profile_id"])
    adentro = await _turno(client, comercio, punto=(pin_lat - 2.9 / KM_POR_GRADO, pin_lng))
    en_el_borde = await _turno(
        client, comercio, punto=(pin_lat - CERCA_TUYO_KM / KM_POR_GRADO, pin_lng)
    )

    tablero = await _tablero(client, admin)

    assert _fila(tablero, adentro)["nearby_available"] == [
        {"user_id": persona["user_id"], "distance_km": 2.9, "same_position": True}
    ]
    assert _fila(tablero, en_el_borde)["nearby_available"] == []


async def test_turno_sin_punto_va_null_y_con_punto_sin_nadie_va_vacio(client, session_factory):
    admin = await make_admin(client, session_factory, "act_admin9@test.com")
    comercio = await _comercio(client, "act_emp9@test.com")
    sin_punto = await _turno(client, comercio, punto=None)
    lejos = await _turno(client, comercio, punto=CASA)
    await _persona(client, "act_palermo@test.com")

    tablero = await _tablero(client, admin)

    assert _fila(tablero, sin_punto)["nearby_available"] is None
    assert _fila(tablero, lejos)["nearby_available"] == []


async def test_mismo_puesto(client, session_factory):
    admin = await make_admin(client, session_factory, "act_admin10@test.com")
    comercio = await _comercio(client, "act_emp10@test.com")
    de_mozo = await _turno(client, comercio, position="mozo")
    de_barra = await _turno(client, comercio, position="bartender")
    solo_mozo = await _persona(client, "act_mozo@test.com", skills=("mozo",))
    los_dos = await _persona(client, "act_los_dos@test.com", skills=("cocinero", "bartender"))

    tablero = await _tablero(client, admin)

    def mismo(shift_id: str) -> dict:
        return {
            c["user_id"]: c["same_position"]
            for c in _fila(tablero, shift_id)["nearby_available"]
        }

    assert mismo(de_mozo) == {solo_mozo["user_id"]: True, los_dos["user_id"]: False}
    assert mismo(de_barra) == {solo_mozo["user_id"]: False, los_dos["user_id"]: True}


async def test_las_ausencias_tambien_dicen_quien_esta_cerca(client, session_factory):
    admin = await make_admin(client, session_factory, "act_admin11@test.com")
    comercio = await _comercio(client, "act_emp11@test.com")
    falto = await _turno(client, comercio, title="Faltó hoy")
    day_start, _ = day_bounds(datetime.now(UTC))
    async with session_factory() as session:
        modelo = await session.get(ShiftModel, UUID(falto))
        modelo.no_show_at = day_start + timedelta(minutes=5)
        await session.commit()
    persona = await _persona(client, "act_reemplazo@test.com")

    ausencias = await _tablero(client, admin, "?no_shows=true")

    assert [s["id"] for s in ausencias["shifts"]] == [falto]
    assert _ids(ausencias["shifts"][0]["nearby_available"]) == [persona["user_id"]]
    assert _ids(ausencias["available_now"]) == [persona["user_id"]]


# --- Topes y costo ------------------------------------------------------------


async def test_los_topes_son_doscientas_personas_y_veinte_por_turno():
    assert AdminService.AVAILABLE_NOW_LIMIT == 200
    assert AdminService.NEARBY_AVAILABLE_LIMIT == 20


async def test_topes_primero_a_quien_mas_tiempo_le_queda(client, session_factory, monkeypatch):
    monkeypatch.setattr(AdminService, "AVAILABLE_NOW_LIMIT", 3)
    monkeypatch.setattr(AdminService, "NEARBY_AVAILABLE_LIMIT", 2)
    admin = await make_admin(client, session_factory, "act_admin12@test.com")
    comercio = await _comercio(client, "act_emp12@test.com")
    turno = await _turno(client, comercio)
    ahora = datetime.now(UTC)
    # A cuántos km del turno está cada una y cuántos minutos le quedan.
    casos = [(0.3, 20), (1.2, 110), (0.6, 50), (2.0, 80), (0.9, 5)]
    personas = []
    for i, (km, minutos) in enumerate(casos):
        persona = await _persona(client, f"act_tope{i}@test.com", en=_al_norte(km))
        await _hasta(session_factory, persona, ahora + timedelta(minutes=minutos))
        personas.append(persona)
    publica = {
        p["user_id"]: geo.public_distance_km(*p["en"], p["profile_id"], LAT, LNG)
        for p in personas
    }

    tablero = await _tablero(client, admin)

    # Las tres con más tiempo por delante, la que más primero.
    en_lista = [personas[1]["user_id"], personas[3]["user_id"], personas[2]["user_id"]]
    assert _ids(tablero["available_now"]) == en_lista
    # Cerca del turno: sólo de las que están en la lista (la pantalla saca el
    # nombre de ahí), las dos más cercanas.
    cerca = _fila(tablero, turno)["nearby_available"]
    assert len(cerca) == 2
    assert set(_ids(cerca)) <= set(en_lista)
    assert [c["distance_km"] for c in cerca] == sorted(publica[u] for u in en_lista)[:2]


async def test_la_cantidad_de_consultas_no_crece_con_personas_ni_turnos(client, session_factory):
    admin = await make_admin(client, session_factory, "act_admin13@test.com")
    comercio = await _comercio(client, "act_emp13@test.com")
    await _turno(client, comercio)
    await _persona(client, "act_n0@test.com")

    with count_queries(session_factory) as pocas:
        uno = await _tablero(client, admin)

    for i in range(1, 5):
        await _turno(client, comercio, title=f"Turno {i}")
        await _persona(client, f"act_n{i}@test.com", en=_al_norte(i * 0.2))

    with count_queries(session_factory) as muchas:
        varios = await _tablero(client, admin)

    assert (len(uno["available_now"]), len(varios["available_now"])) == (1, 5)
    assert all(len(s["nearby_available"]) == 5 for s in varios["shifts"])
    assert muchas["n"] == pocas["n"]


async def test_sin_el_puerto_de_candidatos_no_informa_a_nadie(client, session_factory):
    """Un `AdminService` armado sin `candidates` (los tests de antes) sigue
    andando: nadie en la lista y `nearby_available` sin dato."""
    comercio = await _comercio(client, "act_emp14@test.com")
    turno = await _turno(client, comercio)
    await _persona(client, "act_nadie_mira@test.com")

    async with session_factory() as session:
        servicio = AdminService(
            SqlAlchemyUserRepository(session),
            SqlAlchemyShiftRepository(session),
            SqlAlchemyWorkerProfileRepository(session),
            SqlAlchemyCompanyProfileRepository(session),
            SqlAlchemyShiftApplicationRepository(session),
            SqlAlchemySubscriptionRepository(session),
            FakeBillingGateway(),
            SqlAlchemyRefreshSessionRepository(session),
            SqlAlchemySupportTicketRepository(session),
        )
        tablero = await servicio.list_live_shifts()

    assert tablero.available_now == []
    assert [(str(s.id), s.nearby_available) for s in tablero.shifts] == [(turno, None)]


# --- Privacidad: ni una coordenada --------------------------------------------


def _claves(valor):
    if isinstance(valor, dict):
        for clave, hijo in valor.items():
            yield clave
            yield from _claves(hijo)
    elif isinstance(valor, list):
        for hijo in valor:
            yield from _claves(hijo)


def _numeros(valor):
    if isinstance(valor, dict):
        for hijo in valor.values():
            yield from _numeros(hijo)
    elif isinstance(valor, list):
        for hijo in valor:
            yield from _numeros(hijo)
    elif isinstance(valor, (int, float)) and not isinstance(valor, bool):
        yield valor


async def test_el_tablero_no_lleva_coordenadas_de_nadie(client, session_factory):
    """Ni la posición exacta ni la desplazada, ni el campo crudo de cuándo se
    tomó: se recorre todo lo que el tablero dice de las personas (y de las
    ausencias). Hasta cuándo dura (`available_until`) sí sale, a propósito."""
    admin = await make_admin(client, session_factory, "act_admin15@test.com")
    comercio = await _comercio(client, "act_emp15@test.com")
    await _turno(client, comercio)
    await _turno(client, comercio, punto=_al_norte(0.5), position="bartender")
    personas = [
        await _persona(client, "act_priv1@test.com", en=_al_norte(0.4)),
        await _persona(client, "act_priv2@test.com", en=_al_norte(1.1), skills=("bartender",)),
    ]
    # Cuatro decimales, como sale el pin: un número del tablero que coincida
    # con una coordenada (exacta, de la casa o desplazada) es una fuga.
    coordenadas = set()
    for p in personas:
        pin = fuzz_point(*p["en"], p["profile_id"])
        coordenadas |= {round(x, 4) for x in (*p["en"], *CASA, *pin)}

    for filtro in ("", "?urgent=true", "?nobody_near=true", "?no_shows=true"):
        tablero = await _tablero(client, admin, filtro)
        de_personas = [tablero["available_now"]] + [
            s["nearby_available"] for s in tablero["shifts"]
        ]
        assert not CLAVES_PROHIBIDAS & set(_claves(de_personas)), filtro
        assert not coordenadas & {round(n, 4) for n in _numeros(de_personas)}, filtro
        for persona in tablero["available_now"]:
            assert set(persona) == CLAVES_DE_PERSONA
        for fila in tablero["shifts"]:
            for cerca in fila["nearby_available"] or []:
                assert set(cerca) == CLAVES_DE_CERCA

    # La lista en vivo sí tuvo algo que revisar.
    en_vivo = await _tablero(client, admin)
    assert len(en_vivo["available_now"]) == 2
    assert all(len(s["nearby_available"]) == 2 for s in en_vivo["shifts"])
