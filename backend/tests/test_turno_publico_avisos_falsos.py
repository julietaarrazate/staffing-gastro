"""Lo que sale para afuera de un turno (auditoría antes de la beta, P1 y P2).

- P1: una cuenta recién creada publicaba con el nombre de cualquier local, y
  ese turno entraba al mapa del sitio y se anunciaba a Google como oferta de
  ese local. Ahora eso es sólo para comercios verificados; el turno de uno sin
  verificar se sigue abriendo por su enlace.
- P2: la vestimenta, la dirección, la zona y el nombre los escribe el comercio.
  Con un teléfono, un enlace o un usuario de redes adentro no salen en la
  página pública.
"""

from uuid import UUID

import pytest
from httpx import AsyncClient
from sqlalchemy import update
from sqlalchemy.ext.asyncio import async_sessionmaker

from app.modules.shift.domain.texto_publico import texto_para_la_vista_publica
from app.modules.shift.infrastructure.models import ShiftModel
from app.modules.verification.domain.entities import Claim
from app.modules.verification.domain.value_objects import ClaimStatus, ClaimType
from app.modules.verification.infrastructure.repositories import SqlAlchemyClaimRepository
from tests.conftest import login, register_user, verificar_comercio
from tests.test_shift import _shift_payload

pytestmark = pytest.mark.asyncio

INDICE = "/api/v1/shifts/public-index"


async def _comercio(
    client: AsyncClient, email: str, nombre: str = "Bar Lavalle", **perfil
) -> tuple[dict, str]:
    await register_user(client, email=email, role="employer")
    tokens = await login(client, email)
    headers = {"Authorization": f"Bearer {tokens['access_token']}"}
    creado = await client.post(
        "/api/v1/companies/me/profile",
        headers=headers,
        json={"name": nombre, "city": "Palermo", **perfil},
    )
    assert creado.status_code == 201, creado.text
    return headers, tokens["user"]["id"]


async def _publicar(client: AsyncClient, headers: dict, **over) -> str:
    creado = await client.post("/api/v1/shifts", headers=headers, json=_shift_payload(**over))
    assert creado.status_code == 201, creado.text
    shift_id = creado.json()["id"]
    publicado = await client.post(f"/api/v1/shifts/{shift_id}/publish", headers=headers)
    assert publicado.status_code == 200, publicado.text
    return shift_id


async def _ids_del_indice(client: AsyncClient) -> list[str]:
    indice = await client.get(INDICE)
    assert indice.status_code == 200
    return [item["id"] for item in indice.json()]


# --- P1: sólo los comercios verificados se anuncian a los buscadores --------


async def test_el_turno_de_un_comercio_sin_verificar_no_entra_al_mapa_del_sitio(
    client: AsyncClient, session_factory: async_sessionmaker
):
    """Cuenta nueva, comercio «Don Julio Parrilla», turno de mozo: se abre por
    el enlace, pero no se le anuncia a nadie."""
    falso, _ = await _comercio(client, "p1_falso@staffya.com", "Don Julio Parrilla")
    del_falso = await _publicar(client, falso)
    real, _ = await _comercio(client, "p1_real@staffya.com", "Bar Lavalle")
    await verificar_comercio(session_factory, "p1_real@staffya.com")
    del_real = await _publicar(client, real)

    assert await _ids_del_indice(client) == [del_real]

    # El enlace compartido sigue abriendo, y dice que no está verificado.
    publico = await client.get(f"/api/v1/shifts/{del_falso}/public")
    assert publico.status_code == 200
    assert publico.json()["company_verified"] is False
    assert (await client.get(f"/api/v1/shifts/{del_real}/public")).json()[
        "company_verified"
    ] is True


async def test_al_verificarse_el_comercio_sus_turnos_entran_al_mapa_del_sitio(
    client: AsyncClient, session_factory: async_sessionmaker
):
    headers, _ = await _comercio(client, "p1_despues@staffya.com")
    shift_id = await _publicar(client, headers)
    assert await _ids_del_indice(client) == []

    await verificar_comercio(session_factory, "p1_despues@staffya.com")

    assert await _ids_del_indice(client) == [shift_id]
    publico = await client.get(f"/api/v1/shifts/{shift_id}/public")
    assert publico.json()["company_verified"] is True


async def test_un_claim_pendiente_o_rechazado_no_alcanza(
    client: AsyncClient, session_factory: async_sessionmaker
):
    headers, user_id = await _comercio(client, "p1_pendiente@staffya.com")
    shift_id = await _publicar(client, headers)
    async with session_factory() as session:
        await SqlAlchemyClaimRepository(session).add(
            Claim(
                user_id=UUID(user_id),
                claim_type=ClaimType.NEGOCIO_VERIFICADO,
                status=ClaimStatus.PENDIENTE,
            )
        )

    assert await _ids_del_indice(client) == []
    publico = await client.get(f"/api/v1/shifts/{shift_id}/public")
    assert publico.json()["company_verified"] is False


# --- P2: los textos libres no salen con un contacto adentro ------------------


@pytest.mark.parametrize(
    "texto",
    [
        "Camisa negra. Wsp 11 5555 4444",
        "Camisa negra - www.cobro-adelantado.com",
        "Remera lisa. IG @barfalso",
        "Camisa negra, escribime al 1155554444",
        "Consultas a turnos@barfalso.com",
        "Mandame un whatsapp y te paso los datos",
    ],
)
async def test_un_texto_con_contacto_no_sale(texto: str):
    assert texto_para_la_vista_publica(texto) is None


@pytest.mark.parametrize(
    "texto",
    [
        "Camisa negra y pantalón de vestir",
        "Zapatos negros talle 38 a 44",
        "Thames 1810",
        "Av. Santa Fe 1234, piso 2 dto B",
        "Honduras 5520 (entre Humboldt y Fitz Roy)",
        "Av. del Libertador 15800",
        "Palermo, CABA",
    ],
)
async def test_un_texto_comun_sale_tal_cual(texto: str):
    assert texto_para_la_vista_publica(texto) == texto


async def test_un_nombre_puede_nombrar_una_red_pero_no_llevar_un_contacto():
    assert texto_para_la_vista_publica("Insta Café", es_nombre=True) == "Insta Café"
    assert texto_para_la_vista_publica("Bar Falso wsp 1155554444", es_nombre=True) is None
    assert texto_para_la_vista_publica("Bar Falso @barfalso", es_nombre=True) is None
    assert texto_para_la_vista_publica(None) is None
    assert texto_para_la_vista_publica("") == ""


async def test_la_pagina_publica_no_muestra_la_vestimenta_ni_la_zona_con_un_contacto(
    client: AsyncClient, session_factory: async_sessionmaker
):
    """Desde el 2026-12-29 una vestimenta con un contacto no entra al guardar
    (`test_textos_sin_contacto.py`). Esto cubre a los turnos que ya estaban
    guardados: por eso el texto se escribe directo en la base."""
    headers, _ = await _comercio(client, "p2_vestimenta@staffya.com")
    shift_id = await _publicar(client, headers, city="Palermo, escribime al 1155554444")
    async with session_factory() as session:
        await session.execute(
            update(ShiftModel)
            .where(ShiftModel.id == UUID(shift_id))
            .values(dress_code="Camisa negra. Wsp 11 5555 4444 - www.cobro-adelantado.com")
        )
        await session.commit()

    publico = await client.get(f"/api/v1/shifts/{shift_id}/public")

    assert publico.status_code == 200
    cuerpo = publico.json()
    assert cuerpo["dress_code"] is None
    assert cuerpo["city"] is None
    assert "5555" not in publico.text
    assert "cobro-adelantado" not in publico.text
    # El resto del turno sale como siempre.
    assert cuerpo["position"] == "mozo"
    assert cuerpo["company_name"] == "Bar Lavalle"
    # Quien tiene sesión sigue viendo lo que el comercio escribió.
    propio = await client.get(f"/api/v1/shifts/{shift_id}", headers=headers)
    assert "Wsp 11 5555 4444" in propio.json()["dress_code"]


async def test_la_pagina_publica_no_muestra_un_nombre_de_comercio_con_un_contacto(
    client: AsyncClient,
):
    headers, _ = await _comercio(
        client, "p2_nombre@staffya.com", "Don Julio wsp 1155554444"
    )
    shift_id = await _publicar(client, headers, dress_code="Camisa negra")

    publico = await client.get(f"/api/v1/shifts/{shift_id}/public")

    assert publico.status_code == 200
    assert publico.json()["company_name"] is None
    assert publico.json()["dress_code"] == "Camisa negra"
    assert "1155554444" not in publico.text
