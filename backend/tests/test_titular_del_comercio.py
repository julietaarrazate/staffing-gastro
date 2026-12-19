"""El nombre del titular de la cuenta no sale en la ficha pública del comercio
(decisión de producto, 2026-12-19).

La ficha pública (`GET /companies/{id}`) muestra sólo el nombre del comercio.
El nombre del titular es el de una persona: lo ve el propio comercio, la
admin y quien trabaja y está asignado o confirmado en un turno vigente de ese
comercio. Al resto no le viaja (no alcanza con no mostrarlo en pantalla)."""

from datetime import datetime, timedelta, timezone

import pytest
from httpx import AsyncClient

from tests.conftest import auth_headers
from tests.test_admin import _make_admin
from tests.test_attendance import _shift_payload, _worker_with_profile

pytestmark = pytest.mark.asyncio

TITULAR = "Julieta Titular"


async def _comercio(client: AsyncClient, email: str) -> tuple[dict, str]:
    headers = await auth_headers(client, "employer", email, full_name=TITULAR)
    created = await client.post(
        "/api/v1/companies/me/profile", headers=headers, json={"name": "Bar Lavalle"}
    )
    assert created.status_code == 201
    return headers, created.json()["id"]


async def _turno_publicado(client: AsyncClient, comercio: dict) -> str:
    start = (datetime.now(timezone.utc) + timedelta(hours=5)).replace(tzinfo=None)
    created = await client.post(
        "/api/v1/shifts",
        headers=comercio,
        json=_shift_payload(
            start_at=start.isoformat(), end_at=(start + timedelta(hours=6)).isoformat()
        ),
    )
    assert created.status_code == 201
    shift_id = created.json()["id"]
    published = await client.post(f"/api/v1/shifts/{shift_id}/publish", headers=comercio)
    assert published.status_code == 200
    return shift_id


async def _titular_visto_por(client: AsyncClient, company_id: str, headers: dict) -> str | None:
    response = await client.get(f"/api/v1/companies/{company_id}", headers=headers)
    assert response.status_code == 200
    body = response.json()
    assert body["name"] == "Bar Lavalle"
    # Ningún otro campo lo trae por otro lado.
    assert TITULAR not in {v for k, v in body.items() if k != "owner_full_name"}
    return body["owner_full_name"]


async def test_sin_sesion_no_hay_ficha(client: AsyncClient):
    _comercio_headers, company_id = await _comercio(client, "tit_anon_emp@staffya.com")
    client.cookies.clear()
    response = await client.get(f"/api/v1/companies/{company_id}")
    assert response.status_code == 401
    assert TITULAR not in response.text


async def test_quien_trabaja_sin_turno_no_recibe_el_nombre_del_titular(client: AsyncClient):
    _comercio_headers, company_id = await _comercio(client, "tit_sin_emp@staffya.com")
    worker, _profile_id = await _worker_with_profile(client, "tit_sin_w@staffya.com")
    sin_perfil = await auth_headers(client, "worker", "tit_sin_w2@staffya.com")
    assert await _titular_visto_por(client, company_id, worker) is None
    assert await _titular_visto_por(client, company_id, sin_perfil) is None


async def test_otro_comercio_no_recibe_el_nombre_del_titular(client: AsyncClient):
    _comercio_headers, company_id = await _comercio(client, "tit_otro_emp@staffya.com")
    otro = await auth_headers(client, "employer", "tit_otro_emp2@staffya.com")
    assert await _titular_visto_por(client, company_id, otro) is None


async def test_el_comercio_y_la_admin_ven_el_nombre_del_titular(
    client: AsyncClient, session_factory
):
    comercio, company_id = await _comercio(client, "tit_prop_emp@staffya.com")
    assert await _titular_visto_por(client, company_id, comercio) == TITULAR
    mio = await client.get("/api/v1/companies/me/profile", headers=comercio)
    assert mio.json()["owner_full_name"] == TITULAR
    admin = await _make_admin(client, session_factory, "tit_admin@staffya.com")
    assert await _titular_visto_por(client, company_id, admin) == TITULAR


async def test_postularse_no_alcanza_asignado_si_y_al_rechazar_se_pierde(client: AsyncClient):
    comercio, company_id = await _comercio(client, "tit_asig_emp@staffya.com")
    worker, profile_id = await _worker_with_profile(client, "tit_asig_w@staffya.com")
    shift_id = await _turno_publicado(client, comercio)

    applied = await client.post(f"/api/v1/applications/shifts/{shift_id}", headers=worker)
    assert applied.status_code in (200, 201)
    assert await _titular_visto_por(client, company_id, worker) is None

    assigned = await client.post(
        f"/api/v1/shifts/{shift_id}/assign",
        headers=comercio,
        json={"worker_profile_id": profile_id},
    )
    assert assigned.status_code == 200
    assert await _titular_visto_por(client, company_id, worker) == TITULAR

    rejected = await client.post(f"/api/v1/shifts/{shift_id}/reject", headers=worker)
    assert rejected.status_code == 200
    assert await _titular_visto_por(client, company_id, worker) is None


async def test_confirmado_lo_ve_y_con_el_turno_cancelado_ya_no(client: AsyncClient):
    comercio, company_id = await _comercio(client, "tit_conf_emp@staffya.com")
    otro_comercio, otra_company_id = await _comercio(client, "tit_conf_emp2@staffya.com")
    worker, profile_id = await _worker_with_profile(client, "tit_conf_w@staffya.com")
    shift_id = await _turno_publicado(client, comercio)
    await client.post(
        f"/api/v1/shifts/{shift_id}/assign",
        headers=comercio,
        json={"worker_profile_id": profile_id},
    )
    confirmed = await client.post(f"/api/v1/shifts/{shift_id}/confirm", headers=worker)
    assert confirmed.status_code == 200
    assert await _titular_visto_por(client, company_id, worker) == TITULAR
    # El turno es de ESTE comercio: el de otro sigue sin verse.
    assert await _titular_visto_por(client, otra_company_id, worker) is None

    cancelled = await client.post(
        f"/api/v1/shifts/{shift_id}/cancel", headers=comercio, json={"reason": "Cierro hoy"}
    )
    assert cancelled.status_code == 200, cancelled.text
    assert await _titular_visto_por(client, company_id, worker) is None
