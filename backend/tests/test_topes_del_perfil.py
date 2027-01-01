"""Topes de los datos del perfil (G14): cuántos idiomas y certificaciones, y
una fecha de nacimiento posible. Sólo se mira lo que cambia."""

from datetime import date, timedelta
from uuid import UUID

import pytest
from httpx import AsyncClient
from sqlalchemy import update
from sqlalchemy.ext.asyncio import async_sessionmaker

from app.core.tz import hoy_art
from app.modules.worker.infrastructure.models import WorkerProfileModel
from tests.conftest import auth_headers

pytestmark = pytest.mark.asyncio

PERFIL = "/api/v1/workers/me/profile"
TRESCIENTOS = [f"Idioma {i}" for i in range(300)]


def _hace(anios: int, dias: int = 0) -> str:
    hoy = hoy_art()
    return (date(hoy.year - anios, hoy.month, min(hoy.day, 28)) - timedelta(days=dias)).isoformat()


@pytest.mark.parametrize(
    ("cambio", "mensaje"),
    [
        ({"languages": TRESCIENTOS}, "Podés cargar hasta 10 idiomas."),
        ({"languages": ["x" * 41]}, "Cada idioma puede tener hasta 40 letras."),
        ({"certifications": ["Barista"] * 21}, "Podés cargar hasta 20 certificaciones."),
        ({"certifications": ["x" * 121]}, "Cada certificación puede tener hasta 120 letras."),
        ({"birth_date": "2031-01-01"}, "Revisá tu fecha de nacimiento."),
        ({"birth_date": "1800-01-01"}, "Revisá tu fecha de nacimiento."),
        ({"birth_date": _hace(15)}, "Oído es sólo para mayores de 18 años."),
    ],
)
async def test_un_dato_imposible_no_entra(client: AsyncClient, cambio: dict, mensaje: str):
    headers = await auth_headers(client, "worker", "g14_crear@staffya.com")
    rechazado = await client.post(PERFIL, headers=headers, json={"city": "Palermo", **cambio})
    assert rechazado.status_code == 400, rechazado.text
    assert mensaje in rechazado.json()["detail"]
    assert (await client.get(PERFIL, headers=headers)).status_code == 404

    creado = await client.post(PERFIL, headers=headers, json={"city": "Palermo"})
    assert creado.status_code == 201, creado.text
    al_editar = await client.put(PERFIL, headers=headers, json={"city": "Palermo", **cambio})
    assert al_editar.status_code == 400, al_editar.text
    assert mensaje in al_editar.json()["detail"]


async def test_los_datos_en_el_borde_entran(client: AsyncClient):
    headers = await auth_headers(client, "worker", "g14_borde@staffya.com")
    creado = await client.post(
        PERFIL,
        headers=headers,
        json={
            "city": "Palermo",
            "birth_date": _hace(18),
            "languages": ["x" * 40] + ["Inglés"] * 9,
            "certifications": ["x" * 120] + ["Barista"] * 19,
        },
    )
    assert creado.status_code == 201, creado.text


async def test_un_dato_viejo_fuera_de_tope_no_impide_guardar_otra_cosa(
    client: AsyncClient, session_factory: async_sessionmaker
):
    headers = await auth_headers(client, "worker", "g14_viejo@staffya.com")
    creado = await client.post(PERFIL, headers=headers, json={"city": "Palermo"})
    async with session_factory() as session:
        await session.execute(
            update(WorkerProfileModel)
            .where(WorkerProfileModel.id == UUID(creado.json()["id"]))
            .values(
                birth_date=date(2031, 1, 1),
                languages=TRESCIENTOS,
                certifications=["x" * 500],
            )
        )
        await session.commit()
    guardado = (await client.get(PERFIL, headers=headers)).json()

    otra_cosa = await client.put(
        PERFIL,
        headers=headers,
        json={
            "city": "Belgrano",
            "is_available": False,
            "birth_date": guardado["birth_date"],
            "languages": guardado["languages"],
            "certifications": guardado["certifications"],
        },
    )
    assert otra_cosa.status_code == 200, otra_cosa.text
    assert otra_cosa.json()["city"] == "Belgrano"
    assert len(otra_cosa.json()["languages"]) == 300
