"""Tests de "Personas" del panel de admin: buscador, filtros y ficha."""

import pytest
from httpx import AsyncClient
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession, async_sessionmaker

from app.modules.identity.infrastructure.repositories import SqlAlchemyUserRepository
from tests.conftest import DEFAULT_PASSWORD, auth_headers, make_admin

pytestmark = pytest.mark.asyncio

PALERMO = {"latitude": -34.58, "longitude": -58.43}


async def _make_admin(
    client: AsyncClient,
    session_factory: async_sessionmaker[AsyncSession],
    email: str,
) -> dict:
    return await make_admin(client, session_factory, email)


async def _user_id(session_factory, email: str) -> str:
    async with session_factory() as session:
        user = await SqlAlchemyUserRepository(session).get_by_email(email)
        return str(user.id)


async def _people(client, session_factory) -> dict:
    admin = await _make_admin(client, session_factory, "personas_admin@staffya.com")
    worker = await auth_headers(client, "worker", "ana.mozo@staffya.com", full_name="Ana Mozo")
    await client.post(
        "/api/v1/workers/me/profile",
        headers=worker,
        json={"skills": ["mozo"], "city": "Palermo", "years_experience": 3, **PALERMO},
    )
    employer = await auth_headers(
        client, "employer", "bodegon@staffya.com", full_name="Pepe Bodegón"
    )
    await client.post(
        "/api/v1/companies/me/profile",
        headers=employer,
        json={"name": "Bodegón Don Pepe", "city": "Palermo", **PALERMO},
    )
    await client.post(
        "/api/v1/support/tickets",
        headers=worker,
        json={"category": "general", "subject": "No me llegan avisos", "body": "Desde ayer."},
    )
    return {"admin": admin, "worker": worker, "employer": employer}


async def test_search_by_name_or_email_case_insensitive(client, session_factory):
    p = await _people(client, session_factory)

    by_name = await client.get("/api/v1/admin/users?q=ana%20MOZO", headers=p["admin"])
    assert by_name.status_code == 200
    assert [u["email"] for u in by_name.json()] == ["ana.mozo@staffya.com"]

    by_email = await client.get("/api/v1/admin/users?q=BODEGON@", headers=p["admin"])
    assert [u["full_name"] for u in by_email.json()] == ["Pepe Bodegón"]

    # Por nombre del local (el dueño figura con su nombre propio).
    by_company = await client.get("/api/v1/admin/users?q=don%20PEPE", headers=p["admin"])
    assert [u["email"] for u in by_company.json()] == ["bodegon@staffya.com"]

    # El local se suma al resto de los filtros: un trabajador no aparece.
    as_worker = await client.get("/api/v1/admin/users?q=don%20pepe&role=worker", headers=p["admin"])
    assert as_worker.json() == []

    # `%` no es comodín: no trae a todos.
    wildcard = await client.get("/api/v1/admin/users?q=%25", headers=p["admin"])
    assert wildcard.json() == []


async def test_filters_by_role_status_and_verified(client, session_factory):
    p = await _people(client, session_factory)
    worker_id = await _user_id(session_factory, "ana.mozo@staffya.com")

    workers = await client.get("/api/v1/admin/users?role=worker", headers=p["admin"])
    assert [u["email"] for u in workers.json()] == ["ana.mozo@staffya.com"]

    await client.post(f"/api/v1/admin/users/{worker_id}/suspend", headers=p["admin"])
    suspended = await client.get("/api/v1/admin/users?status=suspended", headers=p["admin"])
    assert [u["email"] for u in suspended.json()] == ["ana.mozo@staffya.com"]

    await client.post(f"/api/v1/admin/users/{worker_id}/verify", headers=p["admin"])
    unverified = await client.get(
        "/api/v1/admin/users?verified=false&role=worker", headers=p["admin"]
    )
    assert unverified.json() == []


async def test_worker_detail_has_profile_and_tickets(client, session_factory):
    p = await _people(client, session_factory)
    worker_id = await _user_id(session_factory, "ana.mozo@staffya.com")

    res = await client.get(f"/api/v1/admin/users/{worker_id}", headers=p["admin"])
    assert res.status_code == 200
    body = res.json()
    assert body["user"]["full_name"] == "Ana Mozo"
    assert body["worker"]["skills"] == ["mozo"]
    assert body["worker"]["years_experience"] == 3
    assert body["worker"]["no_shows"] == 0
    assert body["company"] is None
    assert body["recent_shifts"] == []
    assert [t["subject"] for t in body["tickets"]] == ["No me llegan avisos"]
    assert body["tickets"][0]["status"] == "abierto"


async def test_la_ficha_dice_el_estado_de_la_identidad_aparte_del_email(client, session_factory):
    """«Verificado» en la cuenta es el email. La identidad (el documento) va
    aparte: sin enviar, en revisión y verificada."""
    from tests.test_verification import _doc_payload

    p = await _people(client, session_factory)
    worker_id = await _user_id(session_factory, "ana.mozo@staffya.com")
    employer_id = await _user_id(session_factory, "bodegon@staffya.com")
    admin_id = await _user_id(session_factory, "personas_admin@staffya.com")

    async def ficha(user_id: str) -> dict:
        return (await client.get(f"/api/v1/admin/users/{user_id}", headers=p["admin"])).json()

    assert (await ficha(worker_id))["identity_status"] == "no_presentada"
    assert (await ficha(employer_id))["identity_status"] == "no_presentada"
    # Una admin no verifica identidad: la ficha no informa nada.
    assert (await ficha(admin_id))["identity_status"] is None

    enviado = await client.post(
        "/api/v1/identity/me/document", headers=p["worker"], json=_doc_payload()
    )
    assert enviado.status_code == 200
    assert (await ficha(worker_id))["identity_status"] == "pendiente"

    [pendiente] = (await client.get("/api/v1/identity/claims/pending", headers=p["admin"])).json()
    aprobado = await client.post(
        f"/api/v1/identity/claims/{pendiente['claim_id']}/approve", headers=p["admin"]
    )
    assert aprobado.status_code == 200
    body = await ficha(worker_id)
    assert body["identity_status"] == "verificada"
    # Marcar el email como confirmado no toca la identidad, ni al revés.
    await client.post(f"/api/v1/admin/users/{employer_id}/verify", headers=p["admin"])
    body = await ficha(employer_id)
    assert body["user"]["is_verified"] is True
    assert body["identity_status"] == "no_presentada"


async def test_worker_detail_lists_shift_where_the_worker_was_absent(client, session_factory):
    """`no_show()` desasigna al trabajador; la ficha igual tiene que mostrar
    ese turno (si no, "No se presentó 1" convive con "Todavía no tiene
    turnos")."""
    from datetime import UTC, datetime, timedelta
    from uuid import UUID

    from app.modules.shift.infrastructure.models import ShiftModel
    from app.modules.worker.infrastructure.models import WorkerProfileModel

    p = await _people(client, session_factory)
    worker_id = await _user_id(session_factory, "ana.mozo@staffya.com")
    start = datetime.now(UTC) + timedelta(days=1)
    created = await client.post(
        "/api/v1/shifts",
        headers=p["employer"],
        json={
            "position": "mozo",
            "quantity": 1,
            "start_at": start.isoformat(),
            "end_at": (start + timedelta(hours=6)).isoformat(),
            "pay_amount": "70000.00",
            "city": "Palermo",
            "title": "Cena donde faltó",
        },
    )
    shift_id = created.json()["id"]
    async with session_factory() as session:
        profile_id = (
            await session.execute(
                select(WorkerProfileModel.id).where(WorkerProfileModel.user_id == UUID(worker_id))
            )
        ).scalar_one()
        model = await session.get(ShiftModel, UUID(shift_id))
        model.worker_profile_id = None
        model.last_no_show_worker_profile_id = profile_id
        model.no_show_at = datetime.now(UTC)
        await session.commit()

    body = (await client.get(f"/api/v1/admin/users/{worker_id}", headers=p["admin"])).json()
    assert [(s["title"], s["absent"]) for s in body["recent_shifts"]] == [
        ("Cena donde faltó", True)
    ]


async def test_worker_detail_does_not_accuse_when_shift_expired_unconfirmed(
    client, session_factory
):
    """`mark_not_covered()` guarda a quien estaba asignado sin confirmar: esa
    persona no faltó, y la ficha no dice «No se presentó»."""
    from datetime import UTC, datetime, timedelta
    from uuid import UUID

    from app.modules.shift.infrastructure.models import ShiftModel
    from app.modules.worker.infrastructure.models import WorkerProfileModel

    p = await _people(client, session_factory)
    worker_id = await _user_id(session_factory, "ana.mozo@staffya.com")
    start = datetime.now(UTC) + timedelta(days=1)
    created = await client.post(
        "/api/v1/shifts",
        headers=p["employer"],
        json={
            "position": "mozo",
            "quantity": 1,
            "start_at": start.isoformat(),
            "end_at": (start + timedelta(hours=6)).isoformat(),
            "pay_amount": "70000.00",
            "city": "Palermo",
            "title": "Vencido sin confirmar",
        },
    )
    shift_id = created.json()["id"]
    async with session_factory() as session:
        profile_id = (
            await session.execute(
                select(WorkerProfileModel.id).where(WorkerProfileModel.user_id == UUID(worker_id))
            )
        ).scalar_one()
        model = await session.get(ShiftModel, UUID(shift_id))
        model.status = "asignado"
        model.worker_profile_id = profile_id
        from app.modules.shift.infrastructure.repositories import _to_entity

        shift = _to_entity(model)
        shift.mark_not_covered()
        model.status = shift.status.value
        model.worker_profile_id = shift.worker_profile_id
        model.last_no_show_worker_profile_id = shift.last_no_show_worker_profile_id
        await session.commit()

    body = (await client.get(f"/api/v1/admin/users/{worker_id}", headers=p["admin"])).json()
    assert [(s["title"], s["status"], s["absent"]) for s in body["recent_shifts"]] == [
        ("Vencido sin confirmar", "no_cubierto", False)
    ]


async def test_company_detail_has_company_summary(client, session_factory):
    p = await _people(client, session_factory)
    employer_id = await _user_id(session_factory, "bodegon@staffya.com")

    body = (await client.get(f"/api/v1/admin/users/{employer_id}", headers=p["admin"])).json()
    assert body["company"]["name"] == "Bodegón Don Pepe"
    assert body["worker"] is None
    assert body["tickets"] == []


async def test_detail_of_unknown_user_is_404(client, session_factory):
    admin = await _make_admin(client, session_factory, "personas_admin2@staffya.com")
    res = await client.get(
        "/api/v1/admin/users/00000000-0000-0000-0000-000000000000", headers=admin
    )
    assert res.status_code == 404


async def test_non_admin_cannot_see_people(client, session_factory):
    p = await _people(client, session_factory)
    worker_id = await _user_id(session_factory, "ana.mozo@staffya.com")
    assert (await client.get("/api/v1/admin/users?q=ana", headers=p["employer"])).status_code == 403
    res = await client.get(f"/api/v1/admin/users/{worker_id}", headers=p["employer"])
    assert res.status_code == 403


async def test_una_cuenta_eliminada_no_rompe_personas_ni_su_ficha(client, session_factory):
    """Quien elimina su cuenta queda en la base con una dirección que no existe
    (`baja-<id>@eliminada.invalid`). La respuesta del panel pedía un mail
    «válido» y esa no lo es: la lista entera y la ficha daban error del
    servidor (auditoría previa a la beta, 2026-12-28)."""
    p = await _people(client, session_factory)
    worker_id = await _user_id(session_factory, "ana.mozo@staffya.com")
    baja = await client.post(
        "/api/v1/auth/me/delete", headers=p["worker"], json={"password": DEFAULT_PASSWORD}
    )
    assert baja.status_code == 204, baja.text

    lista = await client.get("/api/v1/admin/users", headers=p["admin"])
    assert lista.status_code == 200, lista.text
    eliminada = next(u for u in lista.json() if u["id"] == worker_id)
    assert eliminada["email"] == f"baja-{worker_id}@eliminada.invalid"
    assert eliminada["full_name"] == "Cuenta eliminada"
    # Las demás siguen ahí: una baja no esconde a nadie.
    assert "bodegon@staffya.com" in [u["email"] for u in lista.json()]

    ficha = await client.get(f"/api/v1/admin/users/{worker_id}", headers=p["admin"])
    assert ficha.status_code == 200, ficha.text
    assert ficha.json()["user"]["email"] == f"baja-{worker_id}@eliminada.invalid"


async def test_a_un_comercio_eliminado_no_se_le_registra_un_compromiso_de_pago(
    client, session_factory
):
    """Lo encontró el revisor del arreglo de arriba: con la ficha de una cuenta
    eliminada ya a la vista, «Registrar compromiso» seguía andando sobre un
    comercio que ya no es de nadie. Volvía a crear la suscripción que la baja
    había borrado y ese compromiso entraba en los números del panel."""
    p = await _people(client, session_factory)
    employer_id = await _user_id(session_factory, "bodegon@staffya.com")
    baja = await client.post(
        "/api/v1/auth/me/delete", headers=p["employer"], json={"password": DEFAULT_PASSWORD}
    )
    assert baja.status_code == 204, baja.text

    ficha = await client.get(f"/api/v1/admin/users/{employer_id}", headers=p["admin"])
    assert ficha.status_code == 200, ficha.text
    assert ficha.json()["user"]["status"] == "deleted"

    url = f"/api/v1/admin/users/{employer_id}/payment-commitment"
    registrar = await client.put(
        url, headers=p["admin"], json={"plan_code": "pro", "price_ars": 30000}
    )
    assert registrar.status_code == 404, registrar.text
    assert (await client.delete(url, headers=p["admin"])).status_code == 404


async def test_sin_confirmar_no_trae_a_las_cuentas_eliminadas(client, session_factory):
    """Una cuenta eliminada queda con el mail «sin confirmar» (la dirección que
    le queda no es de nadie), pero no es alguien a quien le falte confirmarlo:
    no va en ese filtro de Personas."""
    p = await _people(client, session_factory)
    worker_id = await _user_id(session_factory, "ana.mozo@staffya.com")
    baja = await client.post(
        "/api/v1/auth/me/delete", headers=p["worker"], json={"password": DEFAULT_PASSWORD}
    )
    assert baja.status_code == 204, baja.text

    todas = await client.get("/api/v1/admin/users", headers=p["admin"])
    assert worker_id in [u["id"] for u in todas.json()]
    eliminada = next(u for u in todas.json() if u["id"] == worker_id)
    assert eliminada["is_verified"] is False

    sin_confirmar = await client.get("/api/v1/admin/users?verified=false", headers=p["admin"])
    assert sin_confirmar.status_code == 200, sin_confirmar.text
    assert worker_id not in [u["id"] for u in sin_confirmar.json()]
    # El filtro «Eliminados» no existe en la pantalla, pero el estado sí filtra.
    eliminadas = await client.get("/api/v1/admin/users?status=deleted", headers=p["admin"])
    assert [u["id"] for u in eliminadas.json()] == [worker_id]
