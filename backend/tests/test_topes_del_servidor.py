"""Topes del servidor (auditoría antes de la beta, fase 2).

- Un pedido no puede pesar más de 256 KB (`app/core/body_limit.py`): antes
  el servidor cargaba en memoria lo que le mandaran.
- Un `offset` o una «capacidad» enormes daban error 500 (la base los
  rechazaba) en vez de un 422 que diga qué está mal.
"""

import pytest
from httpx import AsyncClient

from app.core.body_limit import MAX_BODY_BYTES, TOO_LARGE_DETAIL
from app.core.config import settings
from app.core.paginacion import MAX_OFFSET
from tests.conftest import DEFAULT_PASSWORD, auth_headers

pytestmark = pytest.mark.asyncio

API = "/api/v1"
LOGIN = {"email": "nadie@staffya.com", "password": DEFAULT_PASSWORD}


async def test_un_pedido_mas_grande_que_el_tope_es_413(client: AsyncClient):
    enorme = {**LOGIN, "relleno": "x" * (MAX_BODY_BYTES + 1)}

    resp = await client.post(f"{API}/auth/login", json=enorme)

    assert resp.status_code == 413, resp.text
    assert resp.json()["detail"] == TOO_LARGE_DETAIL


async def test_cuenta_lo_que_llega_aunque_no_declare_el_tamano(client: AsyncClient):
    """En partes y sin `Content-Length`: lo que vale es lo que llega."""

    async def en_partes():
        yield b'{"email": "nadie@staffya.com", "password": "'
        for _ in range(MAX_BODY_BYTES // 65536 + 1):
            yield b"x" * 65536
        yield b'"}'

    resp = await client.post(
        f"{API}/auth/login", content=en_partes(), headers={"Content-Type": "application/json"}
    )

    assert "content-length" not in resp.request.headers
    assert resp.status_code == 413, resp.text
    assert resp.json()["detail"] == TOO_LARGE_DETAIL


async def test_el_413_sale_con_cors_para_que_la_web_pueda_leerlo(client: AsyncClient):
    origen = settings.cors_origins_list[0]

    resp = await client.post(
        f"{API}/auth/login",
        json={**LOGIN, "relleno": "x" * (MAX_BODY_BYTES + 1)},
        headers={"Origin": origen},
    )

    assert resp.status_code == 413
    assert resp.headers["access-control-allow-origin"] == origen


async def test_un_pedido_normal_pasa(client: AsyncClient):
    resp = await client.post(f"{API}/auth/login", json={**LOGIN, "relleno": "x" * 20_000})

    assert resp.status_code == 401, resp.text


@pytest.mark.parametrize(
    "rol, ruta",
    [
        ("worker", "/notifications"),
        ("worker", "/applications/mine"),
        ("worker", "/shifts/feed"),
        ("employer", "/shifts/me"),
        ("employer", "/support/tickets/mine"),
    ],
)
async def test_un_offset_enorme_es_422_y_no_500(client: AsyncClient, rol: str, ruta: str):
    headers = await auth_headers(client, rol, f"offset_{rol}@staffya.com")
    if rol == "employer":
        await client.post(
            f"{API}/companies/me/profile", headers=headers, json={"name": "Bar", "city": "Palermo"}
        )
    else:
        await client.post(f"{API}/workers/me/profile", headers=headers, json={"skills": ["mozo"]})

    en_el_tope = await client.get(f"{API}{ruta}", headers=headers, params={"offset": MAX_OFFSET})
    pasado = await client.get(f"{API}{ruta}", headers=headers, params={"offset": 10**30})

    assert en_el_tope.status_code == 200, en_el_tope.text
    assert pasado.status_code == 422, pasado.text


async def test_una_capacidad_enorme_es_422_y_no_500(client: AsyncClient):
    headers = await auth_headers(client, "employer", "capacidad@staffya.com")

    resp = await client.post(
        f"{API}/companies/me/profile",
        headers=headers,
        json={"name": "Bar", "city": "Palermo", "capacity": 10**12},
    )
    normal = await client.post(
        f"{API}/companies/me/profile",
        headers=headers,
        json={"name": "Bar", "city": "Palermo", "capacity": 120},
    )

    assert resp.status_code == 422, resp.text
    assert normal.status_code in (200, 201), normal.text
