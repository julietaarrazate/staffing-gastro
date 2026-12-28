"""Lo que le deja trabajo al reloj fuera del módulo de turnos lo despierta
(auditoría previa a la beta, 2026-12-27).

El reloj interno duerme hasta la próxima fecha que conoce, y como mucho 6
horas. Cuatro cosas le dejaban una fecha nueva sin avisarle, y las cuatro son
datos personales:

- Prender «Disponible ahora»: la posición tiene que borrarse a las 4 horas
  (lo dice `/privacidad`) y podía quedar guardada hasta 6.
- Un archivo (DNI, CV) cuyo borrado falló: el reintento era a los 15 minutos
  y podía esperar hasta 6 horas.
- Eliminar la cuenta: el DNI, el CV y las fotos quedan en la cola de borrado y
  nadie los borraba hasta la pasada siguiente.
- Enviar el DNI con la identidad ya aprobada: el envío se rechaza (409) y sus
  archivos quedan en la cola; el borrado de después de responder no corre
  cuando el pedido termina con error.
"""

from datetime import UTC, datetime, timedelta

import pytest
from httpx import AsyncClient

import app.main  # noqa: F401  (registra al reloj como despertador)
from app.core import reloj
from app.core.dt import naive
from app.modules.shift.application import scheduler_signal
from app.modules.verification.infrastructure.file_cleanup_job import (
    run_evidence_file_cleanup,
)
from tests.conftest import DEFAULT_PASSWORD, auth_headers
from tests.test_available_now import _worker_with_profile
from tests.test_borrado_evidencias import _admin, _file, _pending_claim_id, _queue

pytestmark = pytest.mark.asyncio

API = "/api/v1"


@pytest.fixture
def despertador():
    """Cuenta las veces que alguien despierta al reloj."""
    llamadas: list[int] = []
    anterior = reloj._despertador
    reloj.set_despertador(lambda: llamadas.append(1))
    yield llamadas
    reloj.set_despertador(anterior)


async def test_el_servidor_registra_al_reloj_como_despertador():
    assert reloj._despertador is scheduler_signal.notify_scheduler


async def test_sin_reloj_registrado_despertar_no_hace_nada():
    anterior = reloj._despertador
    reloj.set_despertador(None)
    try:
        reloj.despertar_reloj()
    finally:
        reloj.set_despertador(anterior)


async def test_prender_disponible_ahora_despierta_al_reloj(client: AsyncClient, despertador):
    headers = await _worker_with_profile(
        client, "reloj-disponible@staffya.com", latitude=-34.58, longitude=-58.43
    )
    assert despertador == []

    on = await client.post(
        f"{API}/workers/me/available-now",
        headers=headers,
        json={"latitude": -34.6, "longitude": -58.45},
    )
    assert on.status_code == 200
    assert despertador == [1]

    # Mirar el estado o apagarlo no le deja ninguna fecha nueva.
    await client.get(f"{API}/workers/me/available-now", headers=headers)
    await client.delete(f"{API}/workers/me/available-now", headers=headers)
    assert despertador == [1]


async def test_un_borrado_de_archivo_que_falla_despierta_al_reloj(
    client: AsyncClient, session_factory, evidence_storage, despertador
):
    worker = await auth_headers(client, "worker", "reloj-falla@test.com")
    admin = await _admin(client, session_factory, "reloj-falla-admin@test.com")
    files = {"dni_frente": _file(), "selfie": _file()}
    await client.post(f"{API}/identity/me/document", headers=worker, json=files)
    claim_id = await _pending_claim_id(client, admin, "documento_verificado")

    evidence_storage.fail = True
    antes = datetime.now(UTC)
    resp = await client.post(f"{API}/identity/claims/{claim_id}/approve", headers=admin)
    assert resp.status_code == 200
    assert despertador == [1]

    # Despierto, el reloj se entera de cuándo toca el reintento.
    deadline = await run_evidence_file_cleanup(session_factory, evidence_storage)
    assert naive(antes) + timedelta(minutes=14) < deadline < naive(antes) + timedelta(minutes=16)


async def test_un_borrado_de_archivo_que_sale_bien_no_despierta_al_reloj(
    client: AsyncClient, session_factory, evidence_storage, despertador
):
    worker = await auth_headers(client, "worker", "reloj-bien@test.com")
    admin = await _admin(client, session_factory, "reloj-bien-admin@test.com")
    files = {"dni_frente": _file(), "selfie": _file()}
    await client.post(f"{API}/identity/me/document", headers=worker, json=files)
    claim_id = await _pending_claim_id(client, admin, "documento_verificado")

    resp = await client.post(f"{API}/identity/claims/{claim_id}/approve", headers=admin)
    assert resp.status_code == 200
    assert await _queue(session_factory) == []
    assert despertador == []


async def test_un_envio_rechazado_por_identidad_ya_aprobada_despierta_al_reloj(
    client: AsyncClient, session_factory, evidence_storage, despertador
):
    worker = await auth_headers(client, "worker", "reloj-409@test.com")
    admin = await _admin(client, session_factory, "reloj-409-admin@test.com")
    await client.post(
        f"{API}/identity/me/document",
        headers=worker,
        json={"dni_frente": _file(), "selfie": _file()},
    )
    claim_id = await _pending_claim_id(client, admin, "documento_verificado")
    resp = await client.post(f"{API}/identity/claims/{claim_id}/approve", headers=admin)
    assert resp.status_code == 200
    assert despertador == []

    de_mas = {"dni_frente": _file(), "selfie": _file()}
    otra_vez = await client.post(f"{API}/identity/me/document", headers=worker, json=de_mas)
    assert otra_vez.status_code == 409
    # Los archivos del envío rechazado quedaron en la cola y el reloj lo sabe.
    assert sorted(q.public_id for q in await _queue(session_factory)) == sorted(
        f["public_id"] for f in de_mas.values()
    )
    assert despertador == [1]

    assert await run_evidence_file_cleanup(session_factory, evidence_storage) is None
    assert await _queue(session_factory) == []


async def test_eliminar_la_cuenta_despierta_al_reloj_para_que_borre_sus_archivos(
    client: AsyncClient, session_factory, evidence_storage, despertador
):
    worker = await auth_headers(client, "worker", "reloj-baja@test.com")
    files = {"dni_frente": _file(), "selfie": _file()}
    enviado = await client.post(f"{API}/identity/me/document", headers=worker, json=files)
    assert enviado.status_code == 200, enviado.text

    baja = await client.post(
        f"{API}/auth/me/delete", headers=worker, json={"password": DEFAULT_PASSWORD}
    )
    assert baja.status_code == 204, baja.text
    # Los archivos quedaron en la cola y el reloj ya lo sabe.
    assert sorted(q.public_id for q in await _queue(session_factory)) == sorted(
        f["public_id"] for f in files.values()
    )
    assert despertador == [1]

    # Su pasada los borra.
    assert await run_evidence_file_cleanup(session_factory, evidence_storage) is None
    assert await _queue(session_factory) == []
