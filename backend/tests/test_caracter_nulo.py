"""Un carácter nulo en un texto no entra a la app (S12, 2026-12-28).

Postgres no guarda `\\x00` en un texto: llegaba a la base y volvía como error
del servidor, y en una consulta a soporte dejaba la consulta creada sin su
mensaje. SQLite sí lo guarda, así que acá se prueba la entrada (vale en las
dos bases) y, sólo contra Postgres, la red del manejo de `DataError`.
"""

import pytest
from httpx import AsyncClient
from sqlalchemy import text
from sqlalchemy.exc import DataError

from app.core.caracter_nulo import TEXTO_CON_CARACTER_NULO, trae_caracter_nulo
from app.main import _es_caracter_nulo, handle_data_error
from tests.conftest import auth_headers, solo_en_postgres

pytestmark = pytest.mark.asyncio

CONSULTA = {"subject": "Pago", "body": "No me aparece el pago", "category": "general"}


@pytest.mark.parametrize("campo", ["subject", "body"])
async def test_una_consulta_a_soporte_con_un_caracter_nulo_da_422_y_no_queda_a_medias(
    client: AsyncClient, campo
):
    worker = await auth_headers(client, "worker", f"nulo_{campo}@staffya.com")

    response = await client.post(
        "/api/v1/support/tickets", headers=worker, json={**CONSULTA, campo: "No me \x00 aparece"}
    )

    assert response.status_code == 422, response.text
    assert response.json() == {"detail": TEXTO_CON_CARACTER_NULO}
    # Con el nulo en el cuerpo, antes quedaba la consulta creada sin su mensaje.
    mias = await client.get("/api/v1/support/tickets/mine", headers=worker)
    assert mias.json() == []
    # Y la cuenta sigue usando la app.
    bien = await client.post("/api/v1/support/tickets", headers=worker, json=CONSULTA)
    assert bien.status_code == 201, bien.text


async def test_un_mensaje_con_un_caracter_nulo_en_una_consulta_abierta_da_422(client: AsyncClient):
    worker = await auth_headers(client, "worker", "nulo_mensaje@staffya.com")
    ticket = await client.post("/api/v1/support/tickets", headers=worker, json=CONSULTA)
    assert ticket.status_code == 201, ticket.text

    response = await client.post(
        f"/api/v1/support/tickets/{ticket.json()['id']}/messages",
        headers=worker,
        json={"body": "Sigo \x00 esperando"},
    )

    assert response.status_code == 422, response.text
    assert response.json() == {"detail": TEXTO_CON_CARACTER_NULO}


async def test_el_caracter_nulo_en_la_direccion_da_422(client: AsyncClient):
    worker = await auth_headers(client, "worker", "nulo_direccion@staffya.com")

    response = await client.get("/api/v1/shifts/feed?q=%00", headers=worker)

    assert response.status_code == 422
    assert response.json() == {"detail": TEXTO_CON_CARACTER_NULO}


async def test_el_texto_barra_u0000_escrito_tal_cual_no_es_un_caracter_nulo(client: AsyncClient):
    """Quien pega un pedazo de un registro con «\\u0000» escrito (seis
    caracteres) no manda un carácter nulo: se guarda como lo escribió."""
    worker = await auth_headers(client, "worker", "nulo_literal@staffya.com")
    asunto = "El log dice \\u0000 al final"

    response = await client.post(
        "/api/v1/support/tickets", headers=worker, json={**CONSULTA, "subject": asunto}
    )

    assert response.status_code == 201, response.text
    assert response.json()["subject"] == asunto


@pytest.mark.parametrize(
    ("cuerpo", "esperado"),
    [
        (b'{"a":"hola"}', False),
        (b'{"a":"ho\\u0000la"}', True),
        (b'{"a":"ho\x00la"}', True),
        (b'{"a":"\\u00001"}', True),
        (b'{"a":"ho\\\\u0000la"}', False),  # la barra está escapada: texto tal cual
        (b'{"a":"ho\\\\\\u0000la"}', True),  # una barra escrita y después el nulo
        (b'{"a":"\\u0001"}', False),
        (b"", False),
    ],
)
async def test_que_cuenta_como_caracter_nulo_en_un_cuerpo(cuerpo, esperado):
    assert trae_caracter_nulo(cuerpo) is esperado


@solo_en_postgres
async def test_la_red_un_nulo_que_llega_a_la_base_por_otro_camino_tambien_es_422(session_factory):
    async with session_factory() as session:
        with pytest.raises(DataError) as nulo:
            await session.execute(text("select cast(:x as text)"), {"x": "a\x00b"})
        await session.rollback()
        with pytest.raises(DataError) as otro:
            await session.execute(text("select 1 / cast(:x as integer)"), {"x": 0})
        await session.rollback()

    assert _es_caracter_nulo(nulo.value)
    respuesta = await handle_data_error(None, nulo.value)
    assert respuesta.status_code == 422
    # Cualquier otro error de datos sigue siendo un error del servidor.
    assert not _es_caracter_nulo(otro.value)
    with pytest.raises(DataError):
        await handle_data_error(None, otro.value)
