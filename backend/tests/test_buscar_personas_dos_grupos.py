"""De quién se dice a cuántos metros está, y a quién se cuenta (ADR-0059).

Abril, 2026-12-28: amigas que se registraron para probar eligieron Palermo o
Chacarita y, sin estar ahí, salían como «personas cerca» con sus metros. Desde
este cambio:

- los metros se dicen sólo de quien está «Disponible ahora» (se midieron desde
  donde está); al resto se lo muestra por la zona que eligió;
- quien no abre la app hace 14 días no sale al buscar ni en «Recomendados», y
  no se la cuenta entre los avisados (el aviso le llega igual);
- «Le avisamos a N» trae cuántas de esas personas estaban disponibles ahora.
"""

from datetime import datetime, timedelta, timezone

import pytest
from httpx import AsyncClient
from sqlalchemy import delete, select, update

from app.modules.identity.infrastructure.models import RefreshSessionModel, UserModel
from app.modules.matching.domain.value_objects import SIN_ABRIR_LA_APP
from app.modules.shift.application import scheduler
from app.modules.shift.application.services import ShiftService
from tests._plazos import API, EN_EL_LOCAL, accion, avisos, comercio, ver
from tests._tandas import a_las, son
from tests.conftest import auth_headers, login, make_admin

pytestmark = pytest.mark.asyncio

KM_POR_GRADO = 111.19
EN_DOS_DIAS = timedelta(days=2)


@pytest.fixture(autouse=True)
def _reloj(monkeypatch, session_factory):
    monkeypatch.setattr(scheduler, "AsyncSessionLocal", session_factory)
    son(monkeypatch, a_las(15))


def _a(km: float) -> dict:
    """Un punto a `km` del local, hacia el sur."""
    return {
        "latitude": EN_EL_LOCAL["latitude"] - km / KM_POR_GRADO,
        "longitude": EN_EL_LOCAL["longitude"],
    }


async def _de_la_zona(
    client: AsyncClient, email: str, km: float, *, zona: str = "Palermo"
) -> dict:
    """Alguien que eligió esa zona al registrarse: su punto es el del perfil."""
    headers = await auth_headers(client, "worker", email)
    resp = await client.post(
        f"{API}/workers/me/profile",
        headers=headers,
        json={"skills": ["mozo"], "city": zona, **_a(km)},
    )
    assert resp.status_code in (200, 201), resp.text
    return headers


async def _disponible_ahora(client: AsyncClient, quien: dict, km: float) -> None:
    resp = await client.post(f"{API}/workers/me/available-now", headers=quien, json=_a(km))
    assert resp.status_code in (200, 201), resp.text


async def _sin_abrir_la_app(session_factory, email: str, dias: int) -> None:
    """Hace de cuenta que la cuenta se creó y entró por última vez hace `dias`."""
    hace = datetime.now(timezone.utc) - timedelta(days=dias)
    async with session_factory() as session:
        user = (
            await session.execute(select(UserModel).where(UserModel.email == email))
        ).scalar_one()
        user.created_at = hace
        await session.execute(
            update(RefreshSessionModel)
            .where(RefreshSessionModel.user_id == user.id)
            .values(created_at=hace)
        )
        await session.commit()


async def _buscar(client: AsyncClient, duenio: dict, **params) -> list[dict]:
    resp = await client.get(
        f"{API}/matching/search", headers=duenio, params={**EN_EL_LOCAL, **params}
    )
    assert resp.status_code == 200, resp.text
    return resp.json()


async def _turno(client: AsyncClient, duenio: dict) -> dict:
    """Un turno de mozo para dentro de dos días, publicado."""
    empieza = datetime.now(timezone.utc) + EN_DOS_DIAS
    creado = await client.post(
        f"{API}/shifts",
        headers=duenio,
        json={
            "position": "mozo",
            "quantity": 1,
            "start_at": empieza.isoformat(),
            "end_at": (empieza + timedelta(hours=6)).isoformat(),
            "pay_amount": "70000.00",
            "city": "Palermo",
            **EN_EL_LOCAL,
        },
    )
    assert creado.status_code == 201, creado.text
    publicar = await accion(client, creado.json()["id"], "publish", duenio)
    assert publicar.status_code == 200, publicar.text
    return publicar.json()


async def _recomendados(client: AsyncClient, turno: str, duenio: dict) -> list[dict]:
    resp = await client.get(f"{API}/shifts/{turno}/candidates", headers=duenio)
    assert resp.status_code == 200, resp.text
    return resp.json()


async def _le_llego(client: AsyncClient, quien: dict) -> bool:
    return any(
        a["type"] in ("new_shift_nearby", "urgent_shift_nearby")
        for a in await avisos(client, quien)
    )


# --- Buscar personas: dos grupos ---------------------------------------------------


async def test_a_la_gente_de_la_zona_no_se_le_ponen_metros(client: AsyncClient):
    duenio = await comercio(client, "grupos_bar1@staffya.com")
    await _de_la_zona(client, "grupos_zona1@staffya.com", 0.4)

    [persona] = await _buscar(client, duenio)

    assert persona["is_live"] is False
    assert persona["zone"] == "Palermo"
    # No se sabe dónde está: decir «a 400 m» era prometerla.
    assert persona["distance_km"] is None
    # Ni el punto: con él se sacaba la misma distancia.
    assert persona["latitude"] is None
    assert persona["longitude"] is None


async def test_quien_esta_disponible_ahora_va_primero_y_con_su_distancia(
    client: AsyncClient,
):
    duenio = await comercio(client, "grupos_bar2@staffya.com")
    # La de la zona eligió un punto pegado al local; la disponible está a 3 km.
    await _de_la_zona(client, "grupos_zona2@staffya.com", 0.1)
    en_vivo = await _de_la_zona(client, "grupos_vivo2@staffya.com", 12, zona="Caballito")
    await _disponible_ahora(client, en_vivo, 3)

    primera, segunda = await _buscar(client, duenio)

    assert primera["is_live"] is True
    assert 2 < primera["distance_km"] < 4
    assert primera["zone"] == "Caballito"
    # De quien está ahora sí va el punto (desplazado, como siempre).
    assert primera["latitude"] is not None and primera["longitude"] is not None
    assert segunda["is_live"] is False
    assert segunda["distance_km"] is None
    assert segunda["latitude"] is None and segunda["longitude"] is None


async def test_el_radio_sigue_dejando_afuera_a_la_zona_que_queda_lejos(
    client: AsyncClient,
):
    """Que no se digan los metros no es que no se midan: la zona elegida sigue
    cortando por radio."""
    duenio = await comercio(client, "grupos_bar3@staffya.com")
    await _de_la_zona(client, "grupos_zona3@staffya.com", 2)
    await _de_la_zona(client, "grupos_lejos3@staffya.com", 30, zona="Tigre")

    personas = await _buscar(client, duenio, radius_km=15)

    assert [p["zone"] for p in personas] == ["Palermo"]


async def test_recomendados_dicen_la_zona_y_los_metros_solo_de_quien_esta_ahora(
    client: AsyncClient,
):
    duenio = await comercio(client, "grupos_bar4@staffya.com")
    await _de_la_zona(client, "grupos_zona4@staffya.com", 0.6, zona="Villa Crespo")
    en_vivo = await _de_la_zona(client, "grupos_vivo4@staffya.com", 10, zona="Flores")
    await _disponible_ahora(client, en_vivo, 2)
    turno = await _turno(client, duenio)

    por_zona = {c["zone"]: c for c in await _recomendados(client, turno["id"], duenio)}

    assert por_zona["Villa Crespo"]["is_live"] is False
    assert por_zona["Villa Crespo"]["distance_km"] is None
    assert por_zona["Flores"]["is_live"] is True
    assert 1 < por_zona["Flores"]["distance_km"] < 3


# --- 14 días sin abrir la app ------------------------------------------------------


async def test_quien_no_abre_la_app_hace_14_dias_no_sale_y_vuelve_cuando_entra(
    client: AsyncClient, session_factory
):
    duenio = await comercio(client, "dias_bar1@staffya.com")
    await _de_la_zona(client, "dias_esta1@staffya.com", 1, zona="Palermo")
    await _de_la_zona(client, "dias_dormida1@staffya.com", 1, zona="Chacarita")
    turno = await _turno(client, duenio)
    await _sin_abrir_la_app(session_factory, "dias_dormida1@staffya.com", dias=15)

    assert [p["zone"] for p in await _buscar(client, duenio)] == ["Palermo"]
    assert [c["zone"] for c in await _recomendados(client, turno["id"], duenio)] == ["Palermo"]

    # Entra: vuelve sola, sin que nadie haga nada.
    await login(client, "dias_dormida1@staffya.com")

    assert {p["zone"] for p in await _buscar(client, duenio)} == {"Palermo", "Chacarita"}
    assert {c["zone"] for c in await _recomendados(client, turno["id"], duenio)} == {
        "Palermo",
        "Chacarita",
    }


async def test_a_los_13_dias_todavia_sale(client: AsyncClient, session_factory):
    duenio = await comercio(client, "dias_bar2@staffya.com")
    await _de_la_zona(client, "dias_justo2@staffya.com", 1)
    assert SIN_ABRIR_LA_APP == timedelta(days=14)
    await _sin_abrir_la_app(session_factory, "dias_justo2@staffya.com", dias=13)

    assert len(await _buscar(client, duenio)) == 1


async def test_registrarse_cuenta_como_haber_estado(client: AsyncClient, session_factory):
    """Una cuenta nueva sale aunque no tenga ninguna sesión guardada."""
    duenio = await comercio(client, "dias_bar3@staffya.com")
    await _de_la_zona(client, "dias_nueva3@staffya.com", 1)
    async with session_factory() as session:
        user = (
            await session.execute(
                select(UserModel).where(UserModel.email == "dias_nueva3@staffya.com")
            )
        ).scalar_one()
        await session.execute(
            delete(RefreshSessionModel).where(RefreshSessionModel.user_id == user.id)
        )
        await session.commit()

    assert len(await _buscar(client, duenio)) == 1


# --- Los avisos ---------------------------------------------------------------------


async def test_a_la_dormida_el_aviso_le_llega_pero_no_se_la_cuenta(
    client: AsyncClient, session_factory
):
    duenio = await comercio(client, "aviso_bar1@staffya.com")
    esta = await _de_la_zona(client, "aviso_esta1@staffya.com", 1)
    dormida = await _de_la_zona(client, "aviso_dormida1@staffya.com", 2)
    await _sin_abrir_la_app(session_factory, "aviso_dormida1@staffya.com", dias=30)

    turno = await _turno(client, duenio)

    assert turno["notified_count"] == 1
    assert await _le_llego(client, esta)
    # Es lo que la puede traer de vuelta.
    assert await _le_llego(client, dormida)


async def test_publicar_dice_cuantas_estaban_disponibles_ahora(client: AsyncClient):
    duenio = await comercio(client, "aviso_bar2@staffya.com")
    await _de_la_zona(client, "aviso_zona2a@staffya.com", 1)
    await _de_la_zona(client, "aviso_zona2b@staffya.com", 2)
    en_vivo = await _de_la_zona(client, "aviso_vivo2@staffya.com", 10)
    await _disponible_ahora(client, en_vivo, 1)

    turno = await _turno(client, duenio)

    assert turno["notified_count"] == 3
    assert turno["notified_live_count"] == 1
    # Queda guardado, y es sólo del comercio: quien trabaja no lo ve.
    assert (await ver(client, turno["id"], duenio))["notified_live_count"] == 1
    assert (await ver(client, turno["id"], en_vivo))["notified_live_count"] is None


async def test_si_cerca_solo_hay_gente_dormida_se_mira_mas_lejos_en_el_momento(
    client: AsyncClient, session_factory
):
    """Una dormida a 2 km no es «hay gente cerca»: el aviso sale también al
    círculo grande, donde está la que sí abre la app."""
    duenio = await comercio(client, "aviso_bar3@staffya.com")
    await _de_la_zona(client, "aviso_dormida3@staffya.com", 2)
    await _sin_abrir_la_app(session_factory, "aviso_dormida3@staffya.com", dias=20)
    lejos = await _de_la_zona(client, "aviso_lejos3@staffya.com", 32, zona="Tigre")

    turno = await _turno(client, duenio)

    assert turno["notified_count"] == 1
    assert await _le_llego(client, lejos)


async def test_solo_gente_dormida_es_que_no_hay_nadie(client: AsyncClient, session_factory):
    duenio = await comercio(client, "aviso_bar4@staffya.com")
    await _de_la_zona(client, "aviso_dormida4@staffya.com", 2)
    await _sin_abrir_la_app(session_factory, "aviso_dormida4@staffya.com", dias=20)

    turno = await _turno(client, duenio)

    assert turno["notified_count"] == 0
    assert turno["notified_live_count"] == 0


async def test_el_cupo_es_primero_de_quien_esta(
    client: AsyncClient, session_factory, monkeypatch
):
    """Con lugar para dos, dos dormidas pegadas al local no les sacan el aviso
    a las dos que están un poco más lejos."""
    monkeypatch.setattr(ShiftService, "NEARBY_NOTIFICATION_LIMIT", 2)
    duenio = await comercio(client, "cupo_bar1@staffya.com")
    dormidas = [
        await _de_la_zona(client, f"cupo_dormida{i}@staffya.com", 0.2 + i) for i in range(2)
    ]
    for i in range(2):
        await _sin_abrir_la_app(session_factory, f"cupo_dormida{i}@staffya.com", dias=40)
    estan = [await _de_la_zona(client, f"cupo_esta{i}@staffya.com", 5 + i) for i in range(2)]

    turno = await _turno(client, duenio)

    assert turno["notified_count"] == 2
    assert [await _le_llego(client, quien) for quien in estan] == [True, True]
    assert [await _le_llego(client, quien) for quien in dormidas] == [False, False]


async def test_si_sobra_cupo_entra_la_dormida(client: AsyncClient, session_factory, monkeypatch):
    monkeypatch.setattr(ShiftService, "NEARBY_NOTIFICATION_LIMIT", 2)
    duenio = await comercio(client, "cupo_bar2@staffya.com")
    dormida = await _de_la_zona(client, "cupo_dormida_sola@staffya.com", 1)
    await _sin_abrir_la_app(session_factory, "cupo_dormida_sola@staffya.com", dias=40)
    esta = await _de_la_zona(client, "cupo_esta_sola@staffya.com", 5)

    turno = await _turno(client, duenio)

    assert turno["notified_count"] == 1
    assert await _le_llego(client, esta)
    assert await _le_llego(client, dormida)


async def test_el_evento_tampoco_cuenta_a_la_dormida_y_dice_cuantas_estan_ahora(
    client: AsyncClient, session_factory
):
    """Un evento con dos puestos: el total es de personas distintas que están."""
    duenio = await comercio(client, "evento_bar1@staffya.com")
    await _de_la_zona(client, "evento_zona1@staffya.com", 1)
    en_vivo = await _de_la_zona(client, "evento_vivo1@staffya.com", 9)
    await _disponible_ahora(client, en_vivo, 1)
    dormida = await _de_la_zona(client, "evento_dormida1@staffya.com", 2)
    await _sin_abrir_la_app(session_factory, "evento_dormida1@staffya.com", dias=20)
    empieza = datetime.now(timezone.utc) + EN_DOS_DIAS

    resp = await client.post(
        f"{API}/shifts/events",
        headers=duenio,
        json={
            "name": "Casamiento",
            "start_at": empieza.isoformat(),
            "end_at": (empieza + timedelta(hours=6)).isoformat(),
            "city": "Palermo",
            **EN_EL_LOCAL,
            "roles": [{"position": "mozo", "count": 2, "pay_amount": "70000.00"}],
        },
    )

    assert resp.status_code == 201, resp.text
    assert resp.json()["notified_count"] == 2
    assert resp.json()["notified_live_count"] == 1
    assert await _le_llego(client, dormida)


# --- Lo que encontró el revisor: el aviso que no se cuenta también salió -----------


async def _editar(client: AsyncClient, turno: str, duenio: dict, **cambios):
    actual = await ver(client, turno, duenio)
    campos = (
        "title position quantity start_at end_at pay_amount currency tips meal dress_code urgent "
        "address city latitude longitude description"
    ).split()
    return await client.put(
        f"{API}/shifts/{turno}",
        headers=duenio,
        json={c: actual[c] for c in campos} | cambios,
    )


async def _cuantos_avisos(client: AsyncClient, quien: dict) -> int:
    return sum(
        1
        for a in await avisos(client, quien)
        if a["type"] in ("new_shift_nearby", "urgent_shift_nearby")
    )


async def test_cambiar_la_zona_no_le_repite_el_aviso_a_quien_no_abre_la_app(
    client: AsyncClient, session_factory
):
    """Con sólo gente dormida cerca el turno queda en «0 personas», y con 0 cada
    cambio de zona o de puesto sale en el momento («no hay a quién cansar»). A
    ella el aviso le llegó: no se le repite en cada edición."""
    duenio = await comercio(client, "edita_bar1@staffya.com")
    dormida = await _de_la_zona(client, "edita_dormida1@staffya.com", 2)
    await _sin_abrir_la_app(session_factory, "edita_dormida1@staffya.com", dias=20)
    turno = (await _turno(client, duenio))["id"]
    assert await _cuantos_avisos(client, dormida) == 1

    # El primer cambio desde que está libre sale en el momento, como para cualquiera.
    primero = await _editar(client, turno, duenio, **_a(8))
    assert primero.status_code == 200, primero.text
    assert primero.json()["notified_count"] == 0
    assert await _cuantos_avisos(client, dormida) == 2

    # El segundo espera al reloj: ir y volver no le manda un aviso por cambio.
    segundo = await _editar(client, turno, duenio, **_a(16))
    assert segundo.status_code == 200, segundo.text
    assert await _cuantos_avisos(client, dormida) == 2


async def test_si_no_le_llego_a_nadie_cada_cambio_sigue_saliendo_en_el_momento(
    client: AsyncClient,
):
    """La otra mitad: sin nadie (tampoco dormida), el segundo cambio avisa ya."""
    duenio = await comercio(client, "edita_bar2@staffya.com")
    turno = (await _turno(client, duenio))["id"]
    assert (await _editar(client, turno, duenio, **_a(8))).status_code == 200
    llega = await _de_la_zona(client, "edita_llega2@staffya.com", 17)

    segundo = await _editar(client, turno, duenio, **_a(16))

    assert segundo.json()["notified_count"] == 1
    assert await _cuantos_avisos(client, llega) == 1


async def test_la_administracion_lee_que_el_aviso_solo_le_llego_a_gente_dormida(
    client: AsyncClient, session_factory
):
    admin = await make_admin(client, session_factory, "dormidas_admin@staffya.com")
    duenio = await comercio(client, "dormidas_bar@staffya.com")
    await _de_la_zona(client, "dormidas_una@staffya.com", 2)
    await _sin_abrir_la_app(session_factory, "dormidas_una@staffya.com", dias=20)

    await _turno(client, duenio)

    [aviso] = [a for a in await avisos(client, admin, "admin_alert") if "en-vivo" in a["link"]]
    assert aviso["title"] == "No hay gente cerca para Mozo/a"
    assert aviso["message"].endswith(
        "no encontramos a quién avisarle. "
        "El aviso sólo le llegó a 1 persona que no abre la app hace más de 14 días."
    )
