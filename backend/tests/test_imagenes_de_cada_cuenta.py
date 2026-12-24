"""La foto, el logo y la portada son de la cuenta que los subió (2026-12-24).

El nombre que firma el servidor lleva la marca de quien sube
(`core/cloudinary.py`). El perfil guarda sólo una imagen propia, y al dar de
baja una cuenta se borran las suyas y ninguna más. Las de antes no tienen
marca: siguen donde estaban.
"""

from uuid import UUID, uuid4

import pytest
from httpx import AsyncClient
from sqlalchemy import select, update

from app.core.cloudinary import cv_public_id_for, is_cv_upload_of, is_image_upload_of
from app.core.config import settings
from app.core.url import MENSAJE_IMAGEN_NO_ACEPTADA, es_imagen_subida_por
from app.modules.company.infrastructure.models import CompanyProfileModel
from app.modules.verification.infrastructure.models import EvidenceFileDeletionModel
from app.modules.verification.infrastructure.repositories import queue_image_url_deletions
from app.modules.worker.infrastructure.models import WorkerProfileModel
from tests.conftest import DEFAULT_PASSWORD, auth_headers

API = "/api/v1"
NUBE = "staffya-test"
SUBIDAS = f"https://res.cloudinary.com/{NUBE}/image/upload"


@pytest.fixture(autouse=True)
def nube(monkeypatch):
    monkeypatch.setattr(settings, "cloudinary_cloud_name", NUBE)
    monkeypatch.setattr(settings, "cloudinary_api_key", "clave-de-prueba")
    monkeypatch.setattr(settings, "cloudinary_api_secret", "secreto-de-prueba")


async def _id(client: AsyncClient, headers: dict) -> UUID:
    return UUID((await client.get(f"{API}/auth/me", headers=headers)).json()["id"])


async def _subir(client: AsyncClient, headers: dict, kind: str = "profile") -> str:
    """Lo que hace la app: pide la firma, sube y se queda con la dirección que
    contesta Cloudinary (carpeta y nombre firmados)."""
    firma = await client.post(f"{API}/uploads/sign-image?kind={kind}", headers=headers)
    assert firma.status_code == 200, firma.text
    datos = firma.json()
    return f"{SUBIDAS}/v1766600000/{datos['folder']}/{datos['public_id']}.jpg"


async def _quien_trabaja(client: AsyncClient, email: str, **perfil) -> dict:
    headers = await auth_headers(client, "worker", email)
    creado = await client.post(
        f"{API}/workers/me/profile", headers=headers, json={"skills": ["mozo"], **perfil}
    )
    assert creado.status_code == 201, creado.text
    return headers


async def _comercio(client: AsyncClient, email: str, **perfil) -> dict:
    headers = await auth_headers(client, "employer", email)
    creado = await client.post(
        f"{API}/companies/me/profile",
        headers=headers,
        json={"name": "Café Gorriti", "city": "Palermo", **perfil},
    )
    assert creado.status_code == 201, creado.text
    return headers


async def _guardar(client: AsyncClient, headers: dict, **cambios):
    quien = "companies" if {"logo_url", "cover_photo_url"} & cambios.keys() else "workers"
    base = {"name": "Café Gorriti", "city": "Palermo"} if quien == "companies" else {"skills": ["mozo"]}
    return await client.put(f"{API}/{quien}/me/profile", headers=headers, json={**base, **cambios})


async def _ya_guardada(session_factory, user_id: UUID, **columnas) -> None:
    """Una imagen de antes de la marca, como quedó en la base."""
    modelo = WorkerProfileModel if "photo_url" in columnas else CompanyProfileModel
    async with session_factory() as session:
        await session.execute(update(modelo).where(modelo.user_id == user_id).values(**columnas))
        await session.commit()


async def _dar_de_baja(client: AsyncClient, headers: dict) -> None:
    baja = await client.post(
        f"{API}/auth/me/delete", headers=headers, json={"password": DEFAULT_PASSWORD}
    )
    assert baja.status_code == 204, baja.text


async def _a_borrar(session_factory) -> set[str]:
    async with session_factory() as session:
        return set((await session.execute(select(EvidenceFileDeletionModel.public_id))).scalars())


def _archivo(url: str) -> str:
    return url.split("/v1766600000/")[1].rsplit(".", 1)[0]


async def test_cada_perfil_guarda_lo_que_subio(client: AsyncClient):
    trabaja = await _quien_trabaja(client, "propia_w@staffya.com")
    foto = await _subir(client, trabaja)
    guardado = await _guardar(client, trabaja, photo_url=foto)
    assert (guardado.status_code, guardado.json()["photo_url"]) == (200, foto)

    bar = await _comercio(client, "propia_e@staffya.com")
    logo, portada = await _subir(client, bar), await _subir(client, bar, "cover")
    guardado = await _guardar(client, bar, logo_url=logo, cover_photo_url=portada)
    assert guardado.status_code == 200, guardado.text
    assert (guardado.json()["logo_url"], guardado.json()["cover_photo_url"]) == (logo, portada)


async def test_el_alta_con_foto_propia_anda(client: AsyncClient):
    """La foto se sube antes de que exista el perfil (la bienvenida)."""
    nueva = await auth_headers(client, "worker", "alta_propia@staffya.com")
    foto = await _subir(client, nueva)
    alta = await client.post(
        f"{API}/workers/me/profile", headers=nueva, json={"skills": ["mozo"], "photo_url": foto}
    )
    assert (alta.status_code, alta.json()["photo_url"]) == (201, foto)


async def test_la_imagen_de_otra_cuenta_no_se_guarda(client: AsyncClient):
    bar = await _comercio(client, "duena@staffya.com")
    logo = await _subir(client, bar)
    assert (await _guardar(client, bar, logo_url=logo)).status_code == 200

    trabaja = await _quien_trabaja(client, "otra_w@staffya.com")
    otro_bar = await _comercio(client, "otra_e@staffya.com")
    for headers, campo in ((trabaja, "photo_url"), (otro_bar, "logo_url"), (otro_bar, "cover_photo_url")):
        ajena = await _guardar(client, headers, **{campo: logo})
        assert ajena.status_code == 422, campo
        assert ajena.json()["detail"] == MENSAJE_IMAGEN_NO_ACEPTADA

    nueva = await auth_headers(client, "worker", "alta_w@staffya.com")
    alta = await client.post(
        f"{API}/workers/me/profile", headers=nueva, json={"skills": ["mozo"], "photo_url": logo}
    )
    assert alta.status_code == 422


async def test_una_imagen_de_antes_sigue_en_su_perfil_y_no_pasa_a_otro(
    client: AsyncClient, session_factory
):
    vieja = f"{SUBIDAS}/v1/oido/perfiles/{'a' * 32}.jpg"
    trabaja = await _quien_trabaja(client, "antes_w@staffya.com")
    await _ya_guardada(session_factory, await _id(client, trabaja), photo_url=vieja)
    sigue = await _guardar(client, trabaja, photo_url=vieja, bio="Hola")
    assert (sigue.status_code, sigue.json()["photo_url"]) == (200, vieja)

    otra = await _quien_trabaja(client, "antes_otra@staffya.com")
    assert (await _guardar(client, otra, photo_url=vieja)).status_code == 422


async def test_la_baja_borra_las_imagenes_propias(client: AsyncClient, session_factory):
    trabaja = await _quien_trabaja(client, "baja_w@staffya.com")
    foto = await _subir(client, trabaja)
    assert (await _guardar(client, trabaja, photo_url=foto)).status_code == 200
    bar = await _comercio(client, "baja_e@staffya.com")
    logo, portada = await _subir(client, bar), await _subir(client, bar, "cover")
    guardado = await _guardar(client, bar, logo_url=logo, cover_photo_url=portada)
    assert guardado.status_code == 200, guardado.text

    await _dar_de_baja(client, trabaja)
    assert await _a_borrar(session_factory) == {_archivo(foto)}
    await _dar_de_baja(client, bar)
    assert await _a_borrar(session_factory) == {_archivo(foto), _archivo(logo), _archivo(portada)}


@pytest.mark.parametrize("columna", ["logo_url", "cover_photo_url"])
async def test_la_baja_no_borra_la_imagen_que_muestra_otra_cuenta(
    client: AsyncClient, session_factory, columna
):
    """El mismo archivo con otra versión y otra extensión sigue siendo el mismo."""
    compartida = f"oido/perfiles/x_{'b' * 30}"
    solo_suya = f"oido/perfiles/x_{'b' * 30}c"
    bar = await _comercio(client, "muestra_e@staffya.com")
    await _ya_guardada(
        session_factory, await _id(client, bar), **{columna: f"{SUBIDAS}/v1/{compartida}.jpg"}
    )
    una = await _quien_trabaja(client, "comparte_w@staffya.com")
    await _ya_guardada(
        session_factory, await _id(client, una), photo_url=f"{SUBIDAS}/v22/{compartida}.png"
    )
    otra = await _quien_trabaja(client, "sola_w@staffya.com")
    await _ya_guardada(session_factory, await _id(client, otra), photo_url=f"{SUBIDAS}/{solo_suya}.jpg")

    await _dar_de_baja(client, una)
    assert await _a_borrar(session_factory) == set()
    await _dar_de_baja(client, otra)
    assert await _a_borrar(session_factory) == {solo_suya}


async def test_lo_propio_se_borra_aunque_otra_cuenta_lo_muestre(client: AsyncClient, session_factory):
    """La marca manda: quien se va se lleva su foto aunque alguien la tenga."""
    trabaja = await _quien_trabaja(client, "suya_w@staffya.com")
    foto = await _subir(client, trabaja)
    assert (await _guardar(client, trabaja, photo_url=foto)).status_code == 200
    bar = await _comercio(client, "tiene_e@staffya.com")
    await _ya_guardada(session_factory, await _id(client, bar), logo_url=foto)

    await _dar_de_baja(client, trabaja)
    assert await _a_borrar(session_factory) == {_archivo(foto)}


async def test_una_imagen_de_otro_sitio_no_es_nuestra_para_borrar(session_factory):
    async with session_factory() as session:
        ids = await queue_image_url_deletions(
            session, uuid4(), [None, "https://i.pravatar.cc/300?img=5", f"{SUBIDAS}-otra/v1/a.jpg"]
        )
        assert ids == []


def test_la_marca_es_de_una_cuenta_y_de_un_uso(monkeypatch):
    from app.core.cloudinary import sign_image_upload

    quien, otra = uuid4(), uuid4()
    firma = sign_image_upload("profile", quien)
    archivo = f"{firma['folder']}/{firma['public_id']}"
    assert is_image_upload_of(archivo, quien) and not is_image_upload_of(archivo, otra)
    assert es_imagen_subida_por(f"{SUBIDAS}/v1/{archivo}.webp", quien)
    # Otra carpeta, un nombre tocado, o la marca de un CV, no.
    assert not is_image_upload_of(f"oido/identidad/{firma['public_id']}", quien)
    assert not is_image_upload_of(firma["public_id"], quien)
    assert not is_image_upload_of(archivo[:-1] + ("0" if archivo[-1] != "0" else "1"), quien)
    assert not is_image_upload_of(f"oido/perfiles/{cv_public_id_for(quien)}", quien)
    assert not is_cv_upload_of(firma["public_id"], quien)
    # La del documento de identidad sigue siendo un nombre al azar, protegido.
    assert len(sign_image_upload("identity", quien)["public_id"]) == 32
    # Sin el secreto no hay marca que comprobar.
    monkeypatch.setattr(settings, "cloudinary_api_secret", "")
    assert not is_image_upload_of(archivo, quien)
