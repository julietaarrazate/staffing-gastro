"""Corregir un turno mientras nadie esté asignado (decisión de Julieta,
2026-11-26).

Antes sólo se editaba un borrador o un turno publicado, y la app no tenía
pantalla para hacerlo: un error de tipeo obligaba a cancelar y publicar de
nuevo, perdiendo a los postulantes. Ahora se corrige mientras nadie esté
comprometido; quien se postuló se entera si cambia el horario. Con alguien
asignado o confirmado no se edita.

El pago es la excepción desde el 2026-12-24 (también de Julieta): una vez
publicado sólo puede subir. Esas pruebas están en `test_lo_acordado.py`."""

from datetime import datetime, timedelta, timezone

import pytest
from httpx import AsyncClient

from app.modules.shift.infrastructure.repositories import SqlAlchemyShiftRepository
from tests.conftest import auth_headers
from tests.test_cuentas_suspendidas import _notices

pytestmark = pytest.mark.asyncio

INICIO = datetime(2026, 6, 28, 23, 0, tzinfo=timezone.utc)


def _payload(**cambios) -> dict:
    base = {
        "position": "mozo",
        "quantity": 1,
        "start_at": INICIO.isoformat(),
        "end_at": (INICIO + timedelta(hours=5)).isoformat(),
        "pay_amount": "70000.00",
        "city": "Palermo",
    }
    base.update(cambios)
    return base


async def _comercio(client: AsyncClient, email: str) -> dict:
    headers = await auth_headers(client, "employer", email)
    await client.post(
        "/api/v1/companies/me/profile", headers=headers, json={"name": "Bar Palermo", "city": "Palermo"}
    )
    return headers


async def _persona(client: AsyncClient, email: str) -> tuple[dict, str]:
    headers = await auth_headers(client, "worker", email)
    profile = await client.post(
        "/api/v1/workers/me/profile", headers=headers, json={"skills": ["mozo"]}
    )
    return headers, profile.json()["id"]


async def _publicado(client: AsyncClient, comercio: dict) -> str:
    created = await client.post("/api/v1/shifts", headers=comercio, json=_payload())
    shift_id = created.json()["id"]
    await client.post(f"/api/v1/shifts/{shift_id}/publish", headers=comercio)
    return shift_id


async def test_con_postulantes_se_corrige_el_horario_y_se_les_avisa(client: AsyncClient):
    comercio = await _comercio(client, "edit_emp1@staffya.com")
    persona, _ = await _persona(client, "edit_w1@staffya.com")
    shift_id = await _publicado(client, comercio)
    await client.post(f"/api/v1/applications/shifts/{shift_id}", headers=persona)

    # El detalle le dice al comercio cuántas personas se postularon (la
    # pantalla lo usa para anticipar el aviso); a la postulante, no.
    detalle = await client.get(f"/api/v1/shifts/{shift_id}", headers=comercio)
    assert detalle.json()["pending_applicants_count"] == 1
    de_ella = await client.get(f"/api/v1/shifts/{shift_id}", headers=persona)
    assert de_ella.json()["pending_applicants_count"] is None

    nuevo_inicio = INICIO + timedelta(hours=1)
    response = await client.put(
        f"/api/v1/shifts/{shift_id}",
        headers=comercio,
        json=_payload(
            start_at=nuevo_inicio.isoformat(),
            end_at=(nuevo_inicio + timedelta(hours=5)).isoformat(),
        ),
    )

    assert response.status_code == 200, response.text
    assert response.json()["is_editable"] is True
    [aviso] = await _notices(client, persona, "applied_shift_changed")
    assert aviso["title"] == "Cambió un turno al que te postulaste"
    assert "de 21:00 a 02:00" in aviso["message"]  # hora argentina
    assert "$70.000" in aviso["message"]
    # La postulación sigue: decide la persona.
    mias = (await client.get("/api/v1/applications/mine", headers=persona)).json()
    assert [a["status"] for a in mias] == ["pendiente"]


async def test_a_quien_se_postula_mientras_se_guarda_tambien_se_le_avisa(
    client: AsyncClient, monkeypatch
):
    comercio = await _comercio(client, "edit_carrera@staffya.com")
    persona, _ = await _persona(client, "edit_carrera_w@staffya.com")
    shift_id = await _publicado(client, comercio)
    guardar = SqlAlchemyShiftRepository.update

    async def se_postula_justo_antes(self, shift):
        monkeypatch.setattr(SqlAlchemyShiftRepository, "update", guardar)
        r = await client.post(f"/api/v1/applications/shifts/{shift_id}", headers=persona)
        assert r.status_code == 201, r.text
        return await guardar(self, shift)

    monkeypatch.setattr(SqlAlchemyShiftRepository, "update", se_postula_justo_antes)
    inicio = INICIO + timedelta(hours=1)
    r = await client.put(
        f"/api/v1/shifts/{shift_id}",
        headers=comercio,
        json=_payload(
            start_at=inicio.isoformat(), end_at=(inicio + timedelta(hours=5)).isoformat()
        ),
    )
    assert r.status_code == 200, r.text
    assert len(await _notices(client, persona, "applied_shift_changed")) == 1


async def test_subir_el_pago_o_tocar_la_vestimenta_no_avisa(client: AsyncClient):
    comercio = await _comercio(client, "edit_emp2@staffya.com")
    persona, _ = await _persona(client, "edit_w2@staffya.com")
    shift_id = await _publicado(client, comercio)
    await client.post(f"/api/v1/applications/shifts/{shift_id}", headers=persona)

    subir = await client.put(
        f"/api/v1/shifts/{shift_id}", headers=comercio,
        json=_payload(pay_amount="90000.00", dress_code="Camisa negra"),
    )
    assert subir.status_code == 200, subir.text
    assert subir.json()["pay_amount"] == "90000.00"
    assert await _notices(client, persona, "applied_shift_changed") == []


async def test_el_mismo_horario_con_la_zona_argentina_no_es_un_cambio(client: AsyncClient):
    """La pantalla manda la hora con `-03:00` y la base guarda en UTC: se
    comparan instantes (revisión independiente)."""
    art = timezone(timedelta(hours=-3))
    comercio = await _comercio(client, "edit_emp8@staffya.com")
    persona, _ = await _persona(client, "edit_w8@staffya.com")
    shift_id = await _publicado(client, comercio)
    await client.post(f"/api/v1/applications/shifts/{shift_id}", headers=persona)
    fin = INICIO + timedelta(hours=5)

    igual = await client.put(
        f"/api/v1/shifts/{shift_id}", headers=comercio,
        json=_payload(
            start_at=INICIO.astimezone(art).isoformat(), end_at=fin.astimezone(art).isoformat(),
            dress_code="Camisa negra",
        ),
    )
    assert igual.status_code == 200, igual.text
    assert await _notices(client, persona, "applied_shift_changed") == []

    # Tres horas más tarde: en hora argentina el reloj coincide con el UTC de
    # antes, pero el horario cambió de verdad.
    corrido = await client.put(
        f"/api/v1/shifts/{shift_id}", headers=comercio,
        json=_payload(
            start_at=INICIO.replace(tzinfo=art).isoformat(), end_at=fin.replace(tzinfo=art).isoformat()
        ),
    )
    assert corrido.status_code == 200, corrido.text
    assert len(await _notices(client, persona, "applied_shift_changed")) == 1


async def test_sin_postulantes_no_se_avisa_a_nadie(client: AsyncClient):
    comercio = await _comercio(client, "edit_emp3@staffya.com")
    persona, _ = await _persona(client, "edit_w3@staffya.com")
    shift_id = await _publicado(client, comercio)

    nuevo_inicio = INICIO + timedelta(hours=1)
    response = await client.put(
        f"/api/v1/shifts/{shift_id}",
        headers=comercio,
        json=_payload(
            start_at=nuevo_inicio.isoformat(),
            end_at=(nuevo_inicio + timedelta(hours=5)).isoformat(),
        ),
    )

    assert response.status_code == 200
    assert await _notices(client, persona, "applied_shift_changed") == []


async def test_con_postulantes_no_se_puede_cambiar_el_puesto(client: AsyncClient):
    comercio = await _comercio(client, "edit_emp4@staffya.com")
    persona, _ = await _persona(client, "edit_w4@staffya.com")
    shift_id = await _publicado(client, comercio)
    await client.post(f"/api/v1/applications/shifts/{shift_id}", headers=persona)

    response = await client.put(
        f"/api/v1/shifts/{shift_id}", headers=comercio, json=_payload(position="bartender")
    )

    assert response.status_code == 400
    assert "no se puede cambiar el puesto" in response.json()["detail"]
    assert (await client.get(f"/api/v1/shifts/{shift_id}", headers=comercio)).json()["position"] == "mozo"


async def test_con_alguien_asignado_o_confirmado_no_se_edita(client: AsyncClient):
    comercio = await _comercio(client, "edit_emp5@staffya.com")
    persona, perfil_id = await _persona(client, "edit_w5@staffya.com")
    shift_id = await _publicado(client, comercio)
    await client.post(
        f"/api/v1/shifts/{shift_id}/assign", headers=comercio, json={"worker_profile_id": perfil_id}
    )

    asignado = await client.put(
        f"/api/v1/shifts/{shift_id}", headers=comercio, json=_payload(pay_amount="10000.00")
    )
    assert asignado.status_code == 400
    assert (await client.get(f"/api/v1/shifts/{shift_id}", headers=comercio)).json()["is_editable"] is False

    await client.post(f"/api/v1/shifts/{shift_id}/confirm", headers=persona)
    confirmado = await client.put(
        f"/api/v1/shifts/{shift_id}", headers=comercio, json=_payload(pay_amount="10000.00")
    )
    assert confirmado.status_code == 400
    assert (await client.get(f"/api/v1/shifts/{shift_id}", headers=persona)).json()["pay_amount"] == "70000.00"


async def test_un_turno_reabierto_sin_nadie_asignado_se_puede_corregir(client: AsyncClient):
    comercio = await _comercio(client, "edit_emp6@staffya.com")
    persona, perfil_id = await _persona(client, "edit_w6@staffya.com")
    # Con fecha futura de verdad: un turno ya pasado no se reabre, queda sin cubrir.
    inicio = datetime.now(timezone.utc).replace(microsecond=0) + timedelta(days=3)
    horario = dict(start_at=inicio.isoformat(), end_at=(inicio + timedelta(hours=5)).isoformat())
    created = await client.post("/api/v1/shifts", headers=comercio, json=_payload(**horario))
    shift_id = created.json()["id"]
    await client.post(f"/api/v1/shifts/{shift_id}/publish", headers=comercio)
    await client.post(
        f"/api/v1/shifts/{shift_id}/assign", headers=comercio, json={"worker_profile_id": perfil_id}
    )
    rechazo = await client.post(f"/api/v1/shifts/{shift_id}/reject", headers=persona)
    assert rechazo.status_code == 200, rechazo.text
    assert rechazo.json()["status"] == "buscando_personal"

    response = await client.put(
        f"/api/v1/shifts/{shift_id}", headers=comercio,
        json=_payload(pay_amount="80000.00", **horario),
    )

    assert response.status_code == 200, response.text
    assert response.json()["pay_amount"] == "80000.00"
    assert response.json()["status"] == "buscando_personal"


async def test_editar_un_turno_ajeno_da_404(client: AsyncClient):
    comercio = await _comercio(client, "edit_emp7@staffya.com")
    otro = await _comercio(client, "edit_emp7b@staffya.com")
    shift_id = await _publicado(client, comercio)

    response = await client.put(f"/api/v1/shifts/{shift_id}", headers=otro, json=_payload())

    assert response.status_code == 404
