"""Puestos sumados el 2026-12-11 y el aviso «Sumamos puestos nuevos».

- Cada puesto tiene nombre para mostrar, quien trabaja lo puede tildar y
  destildar en su perfil, y un comercio puede publicar un turno de ese puesto.
- El aviso de novedades (`scripts/novedades.py`) le llega una sola vez a cada
  cuenta activa del rol, con el link de su rol, y deja de salir pasada su
  fecha tope.
"""

from datetime import UTC, date, datetime, timedelta

import pytest
from httpx import AsyncClient
from sqlalchemy import select, update

from app.modules.identity.infrastructure.models import UserModel
from app.modules.notification.domain.value_objects import NotificationType
from app.modules.notification.infrastructure.models import NotificationModel
from app.modules.worker.domain.value_objects import WorkerSkill
from scripts.novedades import NOVEDADES, avisar
from tests.conftest import auth_headers

pytestmark = pytest.mark.asyncio

NUEVOS = [
    "bachero",
    "parrillero",
    "pizzero",
    "pastelero",
    "panadero",
    "sushiman",
    "ayudante_barra",
    "sommelier",
    "encargado_salon",
    "maestranza",
]


def test_cada_puesto_tiene_nombre_para_mostrar():
    assert len(WorkerSkill) == 20
    for skill in WorkerSkill:
        assert skill.label and "_" not in skill.label
    assert WorkerSkill("bachero").label == "Bachero/a"
    assert WorkerSkill("maestranza").label == "Maestranza y limpieza"


async def test_quien_trabaja_tilda_y_destilda_puestos_nuevos(client: AsyncClient):
    headers = await auth_headers(client, "worker", "tilda@staffya.com")
    creado = await client.post(
        "/api/v1/workers/me/profile", headers=headers, json={"skills": ["mozo"]}
    )
    assert creado.status_code in (200, 201), creado.text

    con_nuevos = await client.put(
        "/api/v1/workers/me/profile",
        headers=headers,
        json={"skills": ["mozo", "parrillero", "bachero"]},
    )
    assert con_nuevos.status_code == 200, con_nuevos.text
    assert set(con_nuevos.json()["skills"]) == {"mozo", "parrillero", "bachero"}

    sin_uno = await client.put(
        "/api/v1/workers/me/profile", headers=headers, json={"skills": ["parrillero"]}
    )
    assert sin_uno.status_code == 200, sin_uno.text
    assert sin_uno.json()["skills"] == ["parrillero"]


@pytest.mark.parametrize("puesto", NUEVOS)
async def test_se_publica_un_turno_de_cada_puesto_nuevo(client: AsyncClient, puesto: str):
    headers = await auth_headers(client, "employer", f"local-{puesto}@staffya.com")
    await client.post(
        "/api/v1/companies/me/profile",
        headers=headers,
        json={"name": "Bodegón", "city": "Palermo"},
    )
    start = datetime.now(UTC) + timedelta(days=1)
    creado = await client.post(
        "/api/v1/shifts",
        headers=headers,
        json={
            "position": puesto,
            "quantity": 1,
            "start_at": start.isoformat(),
            "end_at": (start + timedelta(hours=6)).isoformat(),
            "pay_amount": "70000.00",
            "city": "Palermo",
        },
    )
    assert creado.status_code == 201, creado.text
    assert creado.json()["position"] == puesto


async def _avisos(session_factory) -> list[NotificationModel]:
    async with session_factory() as session:
        return list(
            (
                await session.execute(
                    select(NotificationModel).where(
                        NotificationModel.type == NotificationType.NEW_POSITIONS.value
                    )
                )
            )
            .scalars()
            .all()
        )


async def _id_de(session_factory, email: str):
    async with session_factory() as session:
        return await session.scalar(select(UserModel.id).where(UserModel.email == email))


async def test_el_aviso_llega_una_vez_por_persona_y_con_el_link_de_su_rol(
    client: AsyncClient, session_factory
):
    await auth_headers(client, "worker", "w1@staffya.com")
    await auth_headers(client, "worker", "w2@staffya.com")
    await auth_headers(client, "worker", "suspendida@staffya.com")
    await auth_headers(client, "employer", "e1@staffya.com")
    async with session_factory() as session:
        await session.execute(
            update(UserModel)
            .where(UserModel.email == "suspendida@staffya.com")
            .values(status="suspended")
        )
        await session.commit()

    hoy = date(2026, 12, 12)
    assert await avisar(session_factory, hoy=hoy) == 3
    # El deploy siguiente no repite nada.
    assert await avisar(session_factory, hoy=hoy) == 0

    avisos = await _avisos(session_factory)
    por_usuario = {a.user_id: a for a in avisos}
    assert len(avisos) == len(por_usuario) == 3
    assert await _id_de(session_factory, "suspendida@staffya.com") not in por_usuario
    trabajadora = por_usuario[await _id_de(session_factory, "w1@staffya.com")]
    assert trabajadora.link.startswith("/profile/edit")
    assert trabajadora.title == "Sumamos puestos nuevos"
    comercio = por_usuario[await _id_de(session_factory, "e1@staffya.com")]
    assert comercio.link.startswith("/shifts/new")

    # Una cuenta nueva después del primer envío también lo recibe, una vez.
    await auth_headers(client, "worker", "w3@staffya.com")
    assert await avisar(session_factory, hoy=hoy) == 1


async def test_pasada_la_fecha_tope_no_sale(client: AsyncClient, session_factory):
    await auth_headers(client, "worker", "tarde@staffya.com")
    despues = max(n.hasta for n in NOVEDADES) + timedelta(days=1)
    assert await avisar(session_factory, hoy=despues) == 0
    assert await _avisos(session_factory) == []
