"""Lo que se subió y nadie envió a revisión se borra solo al día (auditoría
antes de la beta, A6 y N2; `verification/domain/unsent_uploads.py`).

El servidor anota cada subida de documento que firma. Si se envía, deja de
seguirla; si pasa un día sin enviarse, la manda a la cola de borrado. Nunca
toca un archivo al que apunte una evidencia guardada.
"""

from datetime import UTC, datetime, timedelta

import pytest
from httpx import AsyncClient
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession, async_sessionmaker

from app.core.config import settings
from app.modules.verification.application import services as verification_services
from app.modules.verification.domain.unsent_uploads import (
    SUBMIT_MARGIN,
    UNSENT_UPLOAD_LIFETIME,
    PendingUpload,
    upload_name,
)
from app.modules.verification.infrastructure import unsent_uploads
from app.modules.verification.infrastructure.file_cleanup_job import (
    run_evidence_file_cleanup,
)
from app.modules.verification.infrastructure.models import (
    EvidenceFileDeletionModel,
    IdentityEvidenceModel,
    IdentityPendingUploadModel,
)
from app.modules.verification.infrastructure.unsent_uploads import (
    run_unsent_upload_cleanup,
)
from tests.conftest import FakeEvidenceFileStorage, auth_headers

SIGN_IDENTITY = "/api/v1/uploads/sign-image?kind=identity"
SIGN_PROFILE = "/api/v1/uploads/sign-image?kind=profile"
SIGN_CONSTANCIA = "/api/v1/uploads/sign-business-document"
SUBMIT_DOCUMENT = "/api/v1/identity/me/document"
SUBMIT_BUSINESS = "/api/v1/identity/me/business"

T0 = datetime(2027, 3, 1, 12, 0, tzinfo=UTC)


@pytest.fixture
def reloj(monkeypatch):
    """Cloudinary configurado y un reloj que la prueba mueve: el de la
    anotación de la firma y el del envío a revisión."""
    monkeypatch.setattr(settings, "cloudinary_api_key", "test-api-key")
    monkeypatch.setattr(settings, "cloudinary_api_secret", "test-api-secret")
    ahora = {"valor": T0}
    monkeypatch.setattr(unsent_uploads, "_ahora", lambda: ahora["valor"])
    monkeypatch.setattr(verification_services, "_now", lambda: ahora["valor"])
    return ahora


def _ref(firma: dict, *, con_carpeta: bool = True) -> dict:
    """Lo que devuelve el storage al subir con esa firma."""
    nombre = firma["public_id"]
    return {
        "public_id": f"{firma['folder']}/{nombre}" if con_carpeta else nombre,
        "resource_type": "image",
        "format": "jpg",
        "type": "authenticated",
    }


async def _firmar(client: AsyncClient, headers: dict, url: str = SIGN_IDENTITY) -> dict:
    res = await client.post(url, headers=headers)
    assert res.status_code == 200, res.text
    return res.json()


async def _anotadas(sessions: async_sessionmaker[AsyncSession]) -> list[str]:
    async with sessions() as session:
        filas = await session.execute(select(IdentityPendingUploadModel.name))
        return sorted(filas.scalars().all())


async def _en_la_cola(sessions: async_sessionmaker[AsyncSession]) -> list[str]:
    async with sessions() as session:
        filas = await session.execute(select(EvidenceFileDeletionModel.public_id))
        return sorted(filas.scalars().all())


def test_una_subida_deja_de_aceptarse_una_hora_antes_de_borrarse():
    subida = PendingUpload("a" * 32, "oido/identidad", "image", "authenticated", T0)
    assert subida.delete_at == T0 + UNSENT_UPLOAD_LIFETIME == T0 + timedelta(hours=24)
    limite = subida.delete_at - SUBMIT_MARGIN
    assert subida.can_still_be_sent(limite - timedelta(seconds=1))
    assert not subida.can_still_be_sent(limite)
    assert subida.public_ids() == (f"oido/identidad/{'a' * 32}", "a" * 32)
    assert upload_name(f"oido/identidad/{'a' * 32}") == upload_name("a" * 32) == "a" * 32


async def test_firmar_un_documento_lo_anota_y_una_foto_de_perfil_no(
    client: AsyncClient, session_factory, reloj
):
    worker = await auth_headers(client, "worker", "w_anota@staffya.com")
    employer = await auth_headers(client, "employer", "e_anota@staffya.com")

    dni = await _firmar(client, worker)
    constancia = await _firmar(client, employer, SIGN_CONSTANCIA)
    await _firmar(client, worker, SIGN_PROFILE)

    assert await _anotadas(session_factory) == sorted(
        [dni["public_id"], constancia["public_id"]]
    )
    async with session_factory() as session:
        fila = await session.get(IdentityPendingUploadModel, constancia["public_id"])
        assert (fila.folder, fila.resource_type, fila.delivery_type) == (
            "oido/constancias",
            "image",
            "authenticated",
        )


async def test_lo_que_nadie_envio_se_borra_al_dia_y_no_antes(
    client: AsyncClient, session_factory, reloj
):
    worker = await auth_headers(client, "worker", "w_abandona@staffya.com")
    dni = await _firmar(client, worker)
    nombre = dni["public_id"]

    # A las 23 h 59 todavía no: la pasada dice cuándo vence.
    casi = T0 + UNSENT_UPLOAD_LIFETIME - timedelta(minutes=1)
    proxima = await run_unsent_upload_cleanup(session_factory, casi)
    assert proxima == (T0 + UNSENT_UPLOAD_LIFETIME).replace(tzinfo=None)
    assert await _en_la_cola(session_factory) == []

    # Al día: va a la cola con las dos formas en que pudo quedar guardada, y
    # deja de seguirse.
    al_dia = T0 + UNSENT_UPLOAD_LIFETIME
    assert await run_unsent_upload_cleanup(session_factory, al_dia) is None
    assert await _en_la_cola(session_factory) == sorted([nombre, f"oido/identidad/{nombre}"])
    assert await _anotadas(session_factory) == []

    # La pasada que vacía la cola es la que borra el archivo.
    storage = FakeEvidenceFileStorage()
    await run_evidence_file_cleanup(session_factory, storage, al_dia)
    assert sorted(f.public_id for f in storage.deleted) == sorted(
        [nombre, f"oido/identidad/{nombre}"]
    )
    assert {(f.resource_type, f.delivery_type) for f in storage.deleted} == {
        ("image", "authenticated")
    }

    # Otra pasada no vuelve a pedir nada.
    assert await run_unsent_upload_cleanup(session_factory, al_dia + timedelta(days=1)) is None
    assert len(await _en_la_cola(session_factory)) == 2


@pytest.mark.parametrize("con_carpeta", [True, False])
async def test_lo_que_se_envio_a_revision_no_se_borra(
    client: AsyncClient, session_factory, reloj, con_carpeta
):
    worker = await auth_headers(client, "worker", f"w_envia_{int(con_carpeta)}@staffya.com")
    frente = await _firmar(client, worker)
    selfie = await _firmar(client, worker)
    suelta = await _firmar(client, worker)  # una foto que cambió antes de enviar

    reloj["valor"] = T0 + timedelta(hours=2)
    res = await client.post(
        SUBMIT_DOCUMENT,
        json={
            "dni_frente": _ref(frente, con_carpeta=con_carpeta),
            "selfie": _ref(selfie, con_carpeta=con_carpeta),
        },
        headers=worker,
    )
    assert res.status_code == 200, res.text
    # Las enviadas dejan de seguirse en el momento.
    assert await _anotadas(session_factory) == [suelta["public_id"]]

    await run_unsent_upload_cleanup(session_factory, T0 + timedelta(days=3))
    # Sólo se suelta la que no se envió.
    assert await _en_la_cola(session_factory) == sorted(
        [suelta["public_id"], f"oido/identidad/{suelta['public_id']}"]
    )
    async with session_factory() as session:
        apuntados = await session.execute(select(IdentityEvidenceModel.file_public_id))
        assert len([p for p in apuntados.scalars().all() if p]) == 2


async def test_enviar_despues_del_plazo_pide_subir_de_nuevo(
    client: AsyncClient, session_factory, reloj
):
    worker = await auth_headers(client, "worker", "w_tarde@staffya.com")
    frente = await _firmar(client, worker)
    selfie = await _firmar(client, worker)
    payload = {"dni_frente": _ref(frente), "selfie": _ref(selfie)}

    # A las 23 h ya no entra: está por borrarse.
    reloj["valor"] = T0 + UNSENT_UPLOAD_LIFETIME - SUBMIT_MARGIN
    res = await client.post(SUBMIT_DOCUMENT, json=payload, headers=worker)
    assert res.status_code == 409
    assert res.json()["detail"]["code"] == "subida_vencida"
    assert "Subilas de nuevo" in res.json()["detail"]["message"]

    # Tampoco después de la pasada, cuando la fila ya no está y el archivo
    # figura en la cola de borrado (con la carpeta o sin ella).
    reloj["valor"] = T0 + timedelta(days=2)
    await run_unsent_upload_cleanup(session_factory, reloj["valor"])
    for con_carpeta in (True, False):
        res = await client.post(
            SUBMIT_DOCUMENT,
            json={
                "dni_frente": _ref(frente, con_carpeta=con_carpeta),
                "selfie": _ref(selfie, con_carpeta=con_carpeta),
            },
            headers=worker,
        )
        assert res.status_code == 409, res.text
        assert res.json()["detail"]["code"] == "subida_vencida"

    # No quedó ningún envío guardado apuntando a un archivo borrado.
    estado = await client.get("/api/v1/identity/me", headers=worker)
    assert estado.json()["claims"] == []
    async with session_factory() as session:
        assert (await session.execute(select(IdentityEvidenceModel.id))).first() is None


async def test_la_constancia_del_comercio_sigue_la_misma_regla(
    client: AsyncClient, session_factory, reloj
):
    employer = await auth_headers(client, "employer", "e_constancia@staffya.com")
    abandonada = await _firmar(client, employer, SIGN_CONSTANCIA)
    enviada = await _firmar(client, employer, SIGN_CONSTANCIA)

    res = await client.post(
        SUBMIT_BUSINESS, json={"constancia": _ref(enviada)}, headers=employer
    )
    assert res.status_code == 200, res.text

    await run_unsent_upload_cleanup(session_factory, T0 + UNSENT_UPLOAD_LIFETIME)
    assert await _en_la_cola(session_factory) == sorted(
        [abandonada["public_id"], f"oido/constancias/{abandonada['public_id']}"]
    )

    reloj["valor"] = T0 + timedelta(days=2)
    tarde = await client.post(
        SUBMIT_BUSINESS, json={"constancia": _ref(abandonada)}, headers=employer
    )
    assert tarde.status_code == 409
    assert tarde.json()["detail"]["code"] == "subida_vencida"
    assert "Subila de nuevo" in tarde.json()["detail"]["message"]


async def test_la_pasada_no_suelta_un_archivo_al_que_apunta_una_evidencia(
    client: AsyncClient, session_factory, reloj
):
    """Si el envío se guardó pero la fila quedó (un corte en el medio), la
    pasada mira las evidencias antes de soltar nada."""
    worker = await auth_headers(client, "worker", "w_corte@staffya.com")
    frente = await _firmar(client, worker)
    selfie = await _firmar(client, worker)
    res = await client.post(
        SUBMIT_DOCUMENT,
        json={"dni_frente": _ref(frente), "selfie": _ref(selfie, con_carpeta=False)},
        headers=worker,
    )
    assert res.status_code == 200, res.text

    # Las filas vuelven, como si no se hubieran podido sacar.
    async with session_factory() as session:
        for firma in (frente, selfie):
            session.add(
                IdentityPendingUploadModel(
                    name=firma["public_id"],
                    folder="oido/identidad",
                    resource_type="image",
                    delivery_type="authenticated",
                    signed_at=T0,
                    delete_at=T0 + UNSENT_UPLOAD_LIFETIME,
                )
            )
        await session.commit()

    assert await run_unsent_upload_cleanup(session_factory, T0 + timedelta(days=2)) is None
    assert await _en_la_cola(session_factory) == []
    assert await _anotadas(session_factory) == []


async def test_un_reenvio_con_la_misma_foto_sigue_entrando(
    client: AsyncClient, session_factory, reloj
):
    """Cambiar sólo la selfie días después: el frente del DNI ya es de un
    envío guardado y no tiene plazo."""
    worker = await auth_headers(client, "worker", "w_reenvia@staffya.com")
    frente = await _firmar(client, worker)
    selfie = await _firmar(client, worker)
    primero = await client.post(
        SUBMIT_DOCUMENT,
        json={"dni_frente": _ref(frente), "selfie": _ref(selfie)},
        headers=worker,
    )
    assert primero.status_code == 200, primero.text

    reloj["valor"] = T0 + timedelta(days=5)
    otra_selfie = await _firmar(client, worker)
    segundo = await client.post(
        SUBMIT_DOCUMENT,
        json={"dni_frente": _ref(frente), "selfie": _ref(otra_selfie)},
        headers=worker,
    )
    assert segundo.status_code == 200, segundo.text
    # La selfie reemplazada fue a la cola; el frente, no.
    cola = await _en_la_cola(session_factory)
    assert f"oido/identidad/{selfie['public_id']}" in cola
    assert f"oido/identidad/{frente['public_id']}" not in cola

    # Y la selfie vieja ya no se puede volver a mandar: el archivo no está.
    viejo = await client.post(
        SUBMIT_DOCUMENT,
        json={"dni_frente": _ref(frente), "selfie": _ref(selfie)},
        headers=worker,
    )
    assert viejo.status_code == 409
    assert viejo.json()["detail"]["code"] == "subida_vencida"


async def test_un_archivo_que_el_servidor_no_anoto_entra_como_siempre(
    client: AsyncClient, session_factory, reloj
):
    """Lo subido antes de que existiera la anotación (o mientras se
    desplegaba) no tiene fila: se envía igual."""
    worker = await auth_headers(client, "worker", "w_de_antes@staffya.com")
    res = await client.post(
        SUBMIT_DOCUMENT,
        json={
            "dni_frente": {
                "public_id": f"oido/identidad/{'1' * 32}",
                "resource_type": "image",
                "format": "jpg",
                "type": "authenticated",
            },
            "selfie": {
                "public_id": f"oido/identidad/{'2' * 32}",
                "resource_type": "image",
                "format": "jpg",
                "type": "authenticated",
            },
        },
        headers=worker,
    )
    assert res.status_code == 200, res.text
