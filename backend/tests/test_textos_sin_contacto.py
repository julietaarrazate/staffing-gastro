"""Los textos libres no llevan datos de contacto (auditoría antes de la beta,
W8 e IA9, 2026-12-29).

El chat ya frenaba teléfonos, mails, usuarios y enlaces hasta que la persona
confirma el turno. La presentación del perfil y la vestimenta de un turno se
escribían libres, así que el contacto se pasaba por ahí antes de que hubiera
trato. Ahora la misma regla corre al guardar.
"""

from uuid import UUID

import pytest
from httpx import AsyncClient
from sqlalchemy import update
from sqlalchemy.ext.asyncio import async_sessionmaker

from app.core.filtro_de_texto import lleva_contacto_o_enlace
from app.modules.chat.domain.content_policy import verificar_mensaje
from app.modules.chat.domain.exceptions import MessageNotAllowedError
from app.modules.review.domain.comment_policy import verificar_comentario
from app.modules.review.domain.exceptions import CommentNotAllowedError
from app.modules.shift.domain.exceptions import ShiftTextNotAllowedError
from app.modules.shift.domain.texto_publico import verificar_textos_del_turno
from app.modules.shift.infrastructure.models import ShiftModel
from app.modules.worker.domain.exceptions import ProfileTextNotAllowedError
from app.modules.worker.domain.textos_del_perfil import verificar_textos_del_perfil
from app.modules.worker.infrastructure.models import WorkerProfileModel
from tests.conftest import auth_headers
from tests.test_shift import _employer_with_company, _event_payload, _shift_payload

pytestmark = pytest.mark.asyncio

PERFIL = "/api/v1/workers/me/profile"
ZONA = {"city": "Palermo", "latitude": -34.58, "longitude": -58.43}


# --- La regla del turno, sola ---------------------------------------------


@pytest.mark.parametrize(
    "vestimenta",
    [
        "Camisa negra. Escribime al 11 5555 4444",
        "Camisa negra, más info en www.cobro-adelantado.com",
        "Camisa negra. Dudas a rrhh@bar-lavalle.com",
        "Camisa negra. Mandame por Instagram",
        "Camisa negra. @barlavalle",
    ],
)
async def test_la_vestimenta_con_un_contacto_no_entra(vestimenta: str):
    with pytest.raises(ShiftTextNotAllowedError) as error:
        verificar_textos_del_turno(vestimenta=vestimenta)
    assert str(error.value).startswith("La vestimenta no puede llevar teléfonos")


@pytest.mark.parametrize(
    "vestimenta",
    [None, "", "Camisa negra y zapatos cerrados", "Remera del local, talle del 38 al 46"],
)
async def test_una_vestimenta_comun_entra(vestimenta: str | None):
    verificar_textos_del_turno(vestimenta=vestimenta)


@pytest.mark.parametrize(
    "texto",
    [
        # Falta un espacio después del punto: no es una página.
        "Ropa: negro total.Es obligatorio",
        # Rangos de años, como en un CV: no son un teléfono.
        "Experiencia: 2012-2014 2016-2019",
        "Temporadas 2018/2019/2020",
    ],
)
async def test_lo_que_parece_un_contacto_y_no_lo_es_entra(texto: str):
    verificar_textos_del_turno(vestimenta=texto, descripcion=texto)
    verificar_textos_del_perfil(bio=texto, languages=[texto], certifications=[texto])


@pytest.mark.parametrize(
    "texto",
    ["11 2015-2019", "Llamame al 11 2034-1987", "+54 9 11 2045-1999", "11 5555-2019"],
)
async def test_un_telefono_con_forma_de_anios_sigue_frenando(texto: str):
    """La excepción de los rangos de años no vale con un número adelante."""
    with pytest.raises(ShiftTextNotAllowedError):
        verificar_textos_del_turno(vestimenta=texto)
    with pytest.raises(ProfileTextNotAllowedError):
        verificar_textos_del_perfil(bio=texto, languages=[], certifications=[])


async def test_el_nombre_puede_nombrar_una_red_pero_no_llevar_un_contacto():
    verificar_textos_del_turno(nombre="Fiesta Insta Café")
    with pytest.raises(ShiftTextNotAllowedError) as error:
        verificar_textos_del_turno(nombre="Boda Martínez 1155554444")
    assert str(error.value).startswith("El nombre no puede llevar")
    with pytest.raises(ShiftTextNotAllowedError) as error:
        verificar_textos_del_turno(descripcion="Más datos en bit.ly/boda")
    assert str(error.value).startswith("La descripción no puede llevar")


# --- Números que no son un teléfono ----------------------------------------


@pytest.mark.parametrize(
    "texto",
    [
        "Talles 38 40 42 44 40",
        "vestimenta: camisa 38 40 42 38 44",
        "Fechas 24-12 25-12 31-12 01-01",
        "medidas 60x40 30x20 50x30",
        "mesas 12 14 15 22 20",
        "18-00 18-00 18-00",
        "12-16 20-00 12-16",
        "12 16 20 00 12",
        "atendí las mesas 101 102 103 104",
        "mesas 101 102 103 104 y 105",
        "el turno es el 2026-12-31",
    ],
)
async def test_talles_fechas_medidas_y_mesas_no_son_un_telefono(texto: str):
    verificar_mensaje(texto, contacto_permitido=False)
    verificar_comentario(texto)
    assert not lleva_contacto_o_enlace(texto)


@pytest.mark.parametrize(
    "texto",
    [
        "11 55 55 44 44",
        "+54 9 11 55 55 44 44",
        "+54 911 55 55 44 44",
        "11 5555 12 34",
        "15 5555 12 34",
        "11   5555   1234",
        "11 - 5555 - 1234",
        "11 - 5555 - 12 - 34",
        "mi mesa: 341 555 666 777",
        "mesa 11 234 567 890",
        "mesas 115 556 667 788",
    ],
)
async def test_un_telefono_en_pedacitos_o_tras_la_palabra_mesa_se_frena(texto: str):
    with pytest.raises(MessageNotAllowedError):
        verificar_mensaje(texto, contacto_permitido=False)
    with pytest.raises(CommentNotAllowedError):
        verificar_comentario(texto)
    assert lleva_contacto_o_enlace(texto)


@pytest.mark.parametrize("texto", ["11-15 19-23 11-15", "15 20 25 30 10"])
async def test_una_corrida_de_pares_que_arranca_en_11_o_15_se_frena_y_es_sabido(texto: str):
    assert lleva_contacto_o_enlace(texto)


# --- El turno, por la API --------------------------------------------------


async def test_no_se_crea_un_turno_con_un_telefono_en_la_vestimenta(client: AsyncClient):
    headers = await _employer_with_company(client, "ia9_crear@staffya.com")

    rechazado = await client.post(
        "/api/v1/shifts",
        headers=headers,
        json=_shift_payload(dress_code="Camisa negra. Wsp 11 5555 4444"),
    )

    assert rechazado.status_code == 400, rechazado.text
    assert "La vestimenta no puede llevar teléfonos" in rechazado.json()["detail"]
    assert "chat" in rechazado.json()["detail"]
    mios = await client.get("/api/v1/shifts/me", headers=headers)
    assert mios.json() == []
    # Sin el contacto, el mismo turno entra.
    creado = await client.post(
        "/api/v1/shifts", headers=headers, json=_shift_payload(dress_code="Camisa negra")
    )
    assert creado.status_code == 201, creado.text


async def test_no_se_edita_un_turno_para_sumarle_un_contacto(client: AsyncClient):
    headers = await _employer_with_company(client, "ia9_editar@staffya.com")
    creado = await client.post(
        "/api/v1/shifts", headers=headers, json=_shift_payload(dress_code="Camisa negra")
    )
    shift_id = creado.json()["id"]

    rechazado = await client.put(
        f"/api/v1/shifts/{shift_id}",
        headers=headers,
        json=_shift_payload(dress_code="Camisa negra. Mi mail: jefe@bar.com"),
    )

    assert rechazado.status_code == 400, rechazado.text
    assert "La vestimenta no puede llevar" in rechazado.json()["detail"]
    guardado = await client.get(f"/api/v1/shifts/{shift_id}", headers=headers)
    assert guardado.json()["dress_code"] == "Camisa negra"


async def test_un_turno_de_antes_con_un_contacto_en_el_nombre_se_puede_seguir_editando(
    client: AsyncClient, session_factory: async_sessionmaker
):
    """La pantalla de editar no tiene campo de nombre: lo reenvía como vino.
    Un evento publicado antes de la regla tiene que poder subir el pago."""
    headers = await _employer_with_company(client, "ia9_nombre_viejo@staffya.com")
    creado = await client.post(
        "/api/v1/shifts", headers=headers, json=_shift_payload(dress_code="Camisa negra")
    )
    shift_id = creado.json()["id"]
    viejo = "Fiesta @lacasona"
    async with session_factory() as session:
        await session.execute(
            update(ShiftModel).where(ShiftModel.id == UUID(shift_id)).values(title=viejo)
        )
        await session.commit()

    con_mas_pago = await client.put(
        f"/api/v1/shifts/{shift_id}",
        headers=headers,
        json=_shift_payload(dress_code="Camisa negra", title=viejo, pay_amount="99000.00"),
    )
    con_otro_nombre = await client.put(
        f"/api/v1/shifts/{shift_id}",
        headers=headers,
        json=_shift_payload(dress_code="Camisa negra", title="Fiesta @otracasona"),
    )

    assert con_mas_pago.status_code == 200, con_mas_pago.text
    assert con_mas_pago.json()["title"] == viejo
    assert con_otro_nombre.status_code == 400, con_otro_nombre.text
    assert "El nombre no puede llevar" in con_otro_nombre.json()["detail"]


async def test_un_borrador_de_antes_con_un_contacto_no_se_publica(
    client: AsyncClient, session_factory: async_sessionmaker
):
    """Un borrador guardado antes de la regla: publicarlo pide corregirlo."""
    headers = await _employer_with_company(client, "ia9_borrador@staffya.com")
    creado = await client.post("/api/v1/shifts", headers=headers, json=_shift_payload())
    shift_id = creado.json()["id"]
    async with session_factory() as session:
        await session.execute(
            update(ShiftModel)
            .where(ShiftModel.id == UUID(shift_id))
            .values(dress_code="Camisa negra. Wsp 11 5555 4444")
        )
        await session.commit()

    rechazado = await client.post(f"/api/v1/shifts/{shift_id}/publish", headers=headers)

    assert rechazado.status_code == 400, rechazado.text
    assert "La vestimenta no puede llevar" in rechazado.json()["detail"]
    sigue = await client.get(f"/api/v1/shifts/{shift_id}", headers=headers)
    assert sigue.json()["status"] == "borrador"


async def test_no_se_publica_un_evento_con_un_contacto_y_no_queda_ningun_puesto(
    client: AsyncClient,
):
    headers = await _employer_with_company(client, "ia9_evento@staffya.com")

    por_vestimenta = await client.post(
        "/api/v1/shifts/events",
        headers=headers,
        json=_event_payload(dress_code="De negro. Avisame al 1155554444", **ZONA),
    )
    por_nombre = await client.post(
        "/api/v1/shifts/events",
        headers=headers,
        json=_event_payload(name="Boda Martínez - www.fotos-boda.com", **ZONA),
    )

    assert por_vestimenta.status_code == 400, por_vestimenta.text
    assert "La vestimenta no puede llevar" in por_vestimenta.json()["detail"]
    assert por_nombre.status_code == 400, por_nombre.text
    assert "El nombre no puede llevar" in por_nombre.json()["detail"]
    mios = await client.get("/api/v1/shifts/me", headers=headers)
    assert mios.json() == []
    # El mismo evento, sin el contacto, se publica entero.
    publicado = await client.post(
        "/api/v1/shifts/events",
        headers=headers,
        json=_event_payload(dress_code="De negro", **ZONA),
    )
    assert publicado.status_code == 201, publicado.text


# --- La regla del perfil, sola ---------------------------------------------


@pytest.mark.parametrize(
    "bio",
    [
        "Mozo con 5 años de salón. Llamame al 11 5555 4444",
        "Bartender. Mi insta es juanperez",
        "Cocinera. Escribime a ana@correo.com",
        "Mirá mi trabajo en www.mi-portfolio.com",
        "Runner. @juan.perez en todas las redes",
    ],
)
async def test_la_presentacion_con_un_contacto_no_entra(bio: str):
    with pytest.raises(ProfileTextNotAllowedError) as error:
        verificar_textos_del_perfil(bio=bio, languages=[], certifications=[])
    assert str(error.value).startswith("La presentación no puede llevar teléfonos")


@pytest.mark.parametrize(
    "bio",
    [
        None,
        "",
        "Trabajé 5 años en una parrilla de Palermo. Manejo de caja y de salón.",
        "Armé y manejé el Instagram del bar donde trabajaba.",
        "Disponible de 18 a 02, de jueves a domingo. Egresé en 2019.",
    ],
)
async def test_una_presentacion_comun_entra(bio: str | None):
    verificar_textos_del_perfil(bio=bio, languages=["Inglés"], certifications=["Barista"])


async def test_un_idioma_o_una_certificacion_con_un_contacto_no_entran():
    with pytest.raises(ProfileTextNotAllowedError) as error:
        verificar_textos_del_perfil(
            bio=None, languages=["Inglés", "wsp 1155554444"], certifications=[]
        )
    assert str(error.value).startswith("Un idioma no puede llevar")
    with pytest.raises(ProfileTextNotAllowedError) as error:
        verificar_textos_del_perfil(
            bio=None, languages=[], certifications=["Barista - ana@correo.com"]
        )
    assert str(error.value).startswith("Una certificación no puede llevar")
    assert "carnet" not in str(error.value)


async def test_un_numero_de_carnet_largo_se_explica():
    """Un número de carnet de ocho cifras no se distingue de un teléfono: se
    frena igual, y el mensaje dice qué sacar."""
    with pytest.raises(ProfileTextNotAllowedError) as error:
        verificar_textos_del_perfil(
            bio=None, languages=[], certifications=["Libreta sanitaria N° 12345678"]
        )
    assert "Si pusiste el número del carnet" in str(error.value)
    # Con un número corto o un año, entra.
    verificar_textos_del_perfil(
        bio=None,
        languages=[],
        certifications=["Manipulación de alimentos 2024", "Curso de barista, 120 hs"],
    )


async def test_lo_que_ya_estaba_guardado_no_se_vuelve_a_mirar():
    """El perfil se guarda entero al cambiar la foto o «Disponible»: un texto
    de antes de la regla no puede trabar esos guardados."""
    vieja = "Mozo. Llamame al 11 5555 4444"
    verificar_textos_del_perfil(
        bio=vieja,
        languages=["wsp 1155554444"],
        certifications=["ana@correo.com"],
        bio_anterior=vieja,
        languages_anteriores=["wsp 1155554444"],
        certifications_anteriores=["ana@correo.com"],
    )
    # Si la toca, tiene que sacar el contacto.
    with pytest.raises(ProfileTextNotAllowedError):
        verificar_textos_del_perfil(
            bio=vieja + " o al 11 4444 3333",
            languages=[],
            certifications=[],
            bio_anterior=vieja,
        )


# --- El perfil, por la API -------------------------------------------------


async def test_no_se_crea_un_perfil_con_un_telefono_en_la_presentacion(client: AsyncClient):
    headers = await auth_headers(client, "worker", "w8_crear@staffya.com")

    rechazado = await client.post(
        PERFIL,
        headers=headers,
        json={"city": "Palermo", "bio": "Mozo. Llamame al 11 5555 4444"},
    )

    assert rechazado.status_code == 400, rechazado.text
    assert "La presentación no puede llevar teléfonos" in rechazado.json()["detail"]
    assert (await client.get(PERFIL, headers=headers)).status_code == 404
    creado = await client.post(
        PERFIL, headers=headers, json={"city": "Palermo", "bio": "Mozo con 5 años de salón"}
    )
    assert creado.status_code == 201, creado.text


async def test_no_se_guarda_un_contacto_al_editar_el_perfil(client: AsyncClient):
    headers = await auth_headers(client, "worker", "w8_editar@staffya.com")
    await client.post(
        PERFIL, headers=headers, json={"city": "Palermo", "bio": "Mozo con 5 años de salón"}
    )

    por_bio = await client.put(
        PERFIL,
        headers=headers,
        json={"city": "Palermo", "bio": "Mozo. Mi insta es juanperez"},
    )
    por_certificacion = await client.put(
        PERFIL,
        headers=headers,
        json={
            "city": "Palermo",
            "bio": "Mozo con 5 años de salón",
            "certifications": ["Barista", "Consultas: www.mi-sitio.com"],
        },
    )

    assert por_bio.status_code == 400, por_bio.text
    assert "La presentación no puede llevar" in por_bio.json()["detail"]
    assert por_certificacion.status_code == 400, por_certificacion.text
    assert "Una certificación no puede llevar" in por_certificacion.json()["detail"]
    guardado = (await client.get(PERFIL, headers=headers)).json()
    assert guardado["bio"] == "Mozo con 5 años de salón"
    assert guardado["certifications"] == []


async def test_un_perfil_de_antes_con_un_contacto_sigue_guardando_lo_demas(
    client: AsyncClient, session_factory: async_sessionmaker
):
    """Quien ya tenía un teléfono en la presentación puede seguir cambiando la
    zona o «Disponible» (la app reenvía el perfil entero)."""
    headers = await auth_headers(client, "worker", "w8_antes@staffya.com")
    creado = await client.post(PERFIL, headers=headers, json={"city": "Palermo"})
    vieja = "Mozo. Llamame al 11 5555 4444"
    async with session_factory() as session:
        await session.execute(
            update(WorkerProfileModel)
            .where(WorkerProfileModel.id == UUID(creado.json()["id"]))
            .values(bio=vieja)
        )
        await session.commit()

    guardado = await client.put(
        PERFIL,
        headers=headers,
        json={"city": "Belgrano", "bio": vieja, "is_available": False},
    )

    assert guardado.status_code == 200, guardado.text
    assert guardado.json()["city"] == "Belgrano"
    assert guardado.json()["bio"] == vieja
