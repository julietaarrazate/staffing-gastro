"""«Gente por zona» del panel (ADR-0054): a cuánta gente le puede llegar un
turno, por zona y puesto, y cuántos se enteran en el momento porque tienen los
avisos prendidos en el teléfono."""

import uuid

import pytest
from sqlalchemy import update

from app.modules.identity.infrastructure.models import UserModel
from app.modules.matching.infrastructure.repositories import SqlAlchemyCandidateRepository
from tests._plazos import API
from tests.conftest import auth_headers, make_admin

pytestmark = pytest.mark.asyncio

URL = f"{API}/admin/people-by-zone"


async def _persona(client, email: str, city: str | None, *puestos: str, telefonos: int = 0) -> dict:
    headers = await auth_headers(client, "worker", email)
    resp = await client.post(
        f"{API}/workers/me/profile", headers=headers, json={"skills": list(puestos), "city": city}
    )
    assert resp.status_code in (200, 201), resp.text
    for _ in range(telefonos):
        alta = await client.post(
            f"{API}/push/subscribe",
            headers=headers,
            json={
                "endpoint": f"https://fcm.googleapis.com/fcm/send/{uuid.uuid4()}",
                "keys": {"p256dh": "clave", "auth": "auth"},
            },
        )
        assert alta.status_code == 201, alta.text
    return headers


async def _marcar(session_factory, email: str, **valores) -> None:
    async with session_factory() as session:
        await session.execute(update(UserModel).where(UserModel.email == email).values(**valores))
        await session.commit()


async def test_cuenta_por_zona_y_puesto_y_quien_tiene_avisos(client, session_factory):
    admin = await make_admin(client, session_factory, "gz_admin1@staffya.com")
    # Dos teléfonos de la misma persona son una persona.
    await _persona(client, "gz_ana@staffya.com", "Palermo", "mozo", "bartender", telefonos=2)
    await _persona(client, "gz_beto@staffya.com", "palermo ", "mozo")
    await _persona(client, "gz_caro@staffya.com", "Palermo", "cocinero", telefonos=1)
    await _persona(client, "gz_dani@staffya.com", "Núñez", "mozo", telefonos=1)
    await _persona(client, "gz_ema@staffya.com", None, "mozo", telefonos=1)

    resp = await client.get(URL, headers=admin)
    assert resp.status_code == 200, resp.text
    assert resp.json() == {
        "people": 5,
        "with_push": 4,
        "zones": [
            {
                "zone": "Palermo",
                "people": 3,
                "with_push": 2,
                "skills": [
                    {"skill": "mozo", "people": 2, "with_push": 1},
                    {"skill": "bartender", "people": 1, "with_push": 1},
                    {"skill": "cocinero", "people": 1, "with_push": 1},
                ],
            },
            {
                "zone": "Núñez",
                "people": 1,
                "with_push": 1,
                "skills": [{"skill": "mozo", "people": 1, "with_push": 1}],
            },
            # Sin zona no le llega ningún aviso de turno cerca: al final.
            {
                "zone": None,
                "people": 1,
                "with_push": 1,
                "skills": [{"skill": "mozo", "people": 1, "with_push": 1}],
            },
        ],
    }


async def test_cuenta_a_los_mismos_que_reciben_los_avisos(client, session_factory):
    admin = await make_admin(client, session_factory, "gz_admin2@staffya.com")
    await _persona(client, "gz_si@staffya.com", "Palermo", "mozo")
    pausada = await _persona(client, "gz_pausa@staffya.com", "Palermo", "mozo")
    resp = await client.put(
        f"{API}/workers/me/profile",
        headers=pausada,
        json={"skills": ["mozo"], "city": "Palermo", "is_available": False},
    )
    assert resp.status_code == 200, resp.text
    await _persona(client, "gz_susp@staffya.com", "Palermo", "mozo")
    await _marcar(session_factory, "gz_susp@staffya.com", status="suspended")
    await _persona(client, "gz_prueba@staffya.com", "Palermo", "mozo")
    await _marcar(session_factory, "gz_prueba@staffya.com", is_test_account=True)

    assert (await client.get(URL, headers=admin)).json()["people"] == 1
    async with session_factory() as session:
        les_llega = await SqlAlchemyCandidateRepository(session).list_available(arenero=False)
    assert len(les_llega) == 1


async def test_sin_nadie_y_sin_permiso(client, session_factory):
    admin = await make_admin(client, session_factory, "gz_admin3@staffya.com")
    vacio = await client.get(URL, headers=admin)
    assert vacio.json() == {"people": 0, "with_push": 0, "zones": []}
    duenio = await auth_headers(client, "employer", "gz_emp@staffya.com")
    assert (await client.get(URL, headers=duenio)).status_code == 403
    assert (await client.get(URL)).status_code == 401
