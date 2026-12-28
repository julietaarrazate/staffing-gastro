"""Helpers de los tests de plazos del turno (ADR-0053): confirmar a tiempo y
marcar la salida. Todo por la API, salvo `pasa_el_tiempo`, que corre hacia
atrás las fechas del turno en la base: es la forma de «esperar» 12 horas."""

from datetime import datetime, timedelta, timezone
from uuid import UUID

from httpx import AsyncClient
from sqlalchemy import DateTime

from app.modules.shift.infrastructure.models import ShiftModel
from tests.conftest import auth_headers

API = "/api/v1"
EN_EL_LOCAL = {"latitude": -34.58, "longitude": -58.43}
# La dirección escrita es lo que dice que el punto del turno es exacto: sin
# ella (sólo el barrio) la llegada no se rechaza por distancia (J10, 2026-12-27).
DIRECCION_DEL_LOCAL = "Honduras 5200, Palermo"
EN_SU_CASA = {"latitude": -34.70, "longitude": -58.60}

# Fechas que no son del reloj del turno: moverlas no simula nada.
_NO_SE_MUEVEN = {"created_at", "updated_at"}


async def comercio(client: AsyncClient, email: str) -> dict:
    headers = await auth_headers(client, "employer", email, "Dani Bar")
    resp = await client.post(
        f"{API}/companies/me/profile",
        headers=headers,
        json={"name": "Bar Palermo", "city": "Palermo", **EN_EL_LOCAL},
    )
    assert resp.status_code in (200, 201), resp.text
    return headers


async def persona(client: AsyncClient, email: str, nombre: str) -> tuple[dict, str]:
    headers = await auth_headers(client, "worker", email, nombre)
    resp = await client.post(
        f"{API}/workers/me/profile",
        headers=headers,
        json={"skills": ["mozo"], "city": "Palermo", **EN_EL_LOCAL},
    )
    assert resp.status_code in (200, 201), resp.text
    return headers, resp.json()["id"]


async def publicado(
    client: AsyncClient,
    duenio: dict,
    *,
    en: timedelta,
    dura: timedelta = timedelta(hours=6),
) -> str:
    empieza = datetime.now(timezone.utc).replace(tzinfo=None, microsecond=0) + en
    creado = await client.post(
        f"{API}/shifts",
        headers=duenio,
        json={
            "title": "Mozo para el salón",
            "position": "mozo",
            "quantity": 1,
            "start_at": empieza.isoformat(),
            "end_at": (empieza + dura).isoformat(),
            "pay_amount": "70000.00",
            "address": DIRECCION_DEL_LOCAL,
            "city": "Palermo",
            **EN_EL_LOCAL,
        },
    )
    assert creado.status_code == 201, creado.text
    turno = creado.json()["id"]
    resp = await client.post(f"{API}/shifts/{turno}/publish", headers=duenio)
    assert resp.status_code == 200, resp.text
    return turno


async def postular(client: AsyncClient, turno: str, quien: dict):
    return await client.post(f"{API}/applications/shifts/{turno}", headers=quien)


async def elegir(client: AsyncClient, turno: str, duenio: dict, perfil: str):
    return await client.post(
        f"{API}/shifts/{turno}/assign", headers=duenio, json={"worker_profile_id": perfil}
    )


async def accion(client: AsyncClient, turno: str, cual: str, quien: dict, cuerpo=None):
    return await client.post(f"{API}/shifts/{turno}/{cual}", headers=quien, json=cuerpo)


async def confirmado(client: AsyncClient, duenio: dict, quien: dict, perfil: str, **cuando) -> str:
    turno = await publicado(client, duenio, **cuando)
    assert (await elegir(client, turno, duenio, perfil)).status_code == 200
    assert (await accion(client, turno, "confirm", quien)).status_code == 200
    return turno


async def en_el_local(client: AsyncClient, duenio: dict, quien: dict, perfil: str) -> str:
    """Un turno de 6 horas que empieza en 15 minutos, con la llegada marcada."""
    turno = await confirmado(client, duenio, quien, perfil, en=timedelta(minutes=15))
    llego = await accion(client, turno, "check-in", quien, EN_EL_LOCAL)
    assert llego.status_code == 200, llego.text
    return turno


async def ver(client: AsyncClient, turno: str, quien: dict) -> dict:
    resp = await client.get(f"{API}/shifts/{turno}", headers=quien)
    assert resp.status_code == 200, resp.text
    return resp.json()


async def avisos(client: AsyncClient, quien: dict, tipo: str | None = None) -> list[dict]:
    resp = await client.get(f"{API}/notifications", headers=quien)
    assert resp.status_code == 200, resp.text
    return [n for n in resp.json() if tipo is None or n["type"] == tipo]


async def mi_postulacion(client: AsyncClient, turno: str, quien: dict) -> dict:
    resp = await client.get(f"{API}/applications/mine", headers=quien)
    [mia] = [a for a in resp.json() if a["shift_id"] == turno]
    return mia


async def postulantes(client: AsyncClient, turno: str, duenio: dict) -> list[dict]:
    resp = await client.get(f"{API}/applications/shifts/{turno}", headers=duenio)
    assert resp.status_code == 200, resp.text
    return resp.json()


async def pasa_el_tiempo(session_factory, turno: str, cuanto: timedelta) -> None:
    """Hace de cuenta que pasó `cuanto`: todas las fechas del turno quedan esa
    distancia más atrás, y entre ellas no cambia nada."""
    async with session_factory() as session:
        model = await session.get(ShiftModel, UUID(turno))
        assert model is not None
        for columna in ShiftModel.__table__.columns:
            if not isinstance(columna.type, DateTime) or columna.name in _NO_SE_MUEVEN:
                continue
            valor = getattr(model, columna.name)
            if valor is not None:
                setattr(model, columna.name, valor - cuanto)
        await session.commit()
