"""Dos altas del mismo perfil a la vez contestan «ya existe» (auditoría
previa a la beta, 2026-12-27).

El alta mira si el perfil existe y después lo guarda. Con dos pedidos a la vez
(un doble toque en «Guardar» de la bienvenida, o la bienvenida y «Editar
perfil» en dos pestañas) los dos miran antes de que alguno guarde: el segundo
chocaba contra la base y salía un error del servidor. Las pantallas ya saben
qué hacer con «ya existe» (409): siguen como una edición.
"""

import pytest
from httpx import AsyncClient

from app.modules.company.infrastructure.repositories import SqlAlchemyCompanyProfileRepository
from app.modules.worker.infrastructure.repositories import SqlAlchemyWorkerProfileRepository
from tests.conftest import auth_headers

pytestmark = pytest.mark.asyncio

API = "/api/v1"


def _miro_antes_de_que_el_otro_guardara(monkeypatch, repositorio) -> None:
    """La primera vez que el alta pregunta si el perfil existe, contesta que
    no: es lo que ve el segundo pedido cuando llegan juntos. Después contesta
    la verdad."""
    real = repositorio.exists_by_user_id
    veces = 0

    async def exists_by_user_id(self, user_id):
        nonlocal veces
        veces += 1
        return False if veces == 1 else await real(self, user_id)

    monkeypatch.setattr(repositorio, "exists_by_user_id", exists_by_user_id)


async def test_dos_altas_a_la_vez_del_perfil_de_quien_trabaja(client: AsyncClient, monkeypatch):
    headers = await auth_headers(client, "worker", "dos-altas-w@staffya.com")
    perfil = {"skills": ["mozo"], "is_available": True}
    primera = await client.post(f"{API}/workers/me/profile", headers=headers, json=perfil)
    assert primera.status_code == 201, primera.text

    _miro_antes_de_que_el_otro_guardara(monkeypatch, SqlAlchemyWorkerProfileRepository)
    segunda = await client.post(f"{API}/workers/me/profile", headers=headers, json=perfil)
    assert segunda.status_code == 409
    assert segunda.json() == {"detail": "El perfil de trabajador ya existe"}

    # La sesión de base quedó sana: el pedido que sigue anda.
    editar = await client.put(
        f"{API}/workers/me/profile", headers=headers, json={**perfil, "bio": "Hola"}
    )
    assert editar.status_code == 200, editar.text
    assert editar.json()["bio"] == "Hola"


async def test_dos_altas_a_la_vez_del_perfil_del_comercio(client: AsyncClient, monkeypatch):
    headers = await auth_headers(client, "employer", "dos-altas-c@staffya.com")
    perfil = {"name": "Bar de Prueba", "city": "Palermo"}
    primera = await client.post(f"{API}/companies/me/profile", headers=headers, json=perfil)
    assert primera.status_code == 201, primera.text

    _miro_antes_de_que_el_otro_guardara(monkeypatch, SqlAlchemyCompanyProfileRepository)
    segunda = await client.post(f"{API}/companies/me/profile", headers=headers, json=perfil)
    assert segunda.status_code == 409
    assert segunda.json() == {"detail": "El perfil de comercio ya existe"}

    editar = await client.put(
        f"{API}/companies/me/profile", headers=headers, json={**perfil, "name": "Bar Nuevo"}
    )
    assert editar.status_code == 200, editar.text
    assert editar.json()["name"] == "Bar Nuevo"
