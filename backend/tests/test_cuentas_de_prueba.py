"""Cuentas de prueba y su arenero (ADR-0049, pedido de Julieta 2026-12-20).

La admin marca una cuenta como de prueba desde su ficha. Lo de prueba sólo se
cruza con lo de prueba (feed, Buscar, avisos, recomendados, postulación,
invitación, asignación) y queda fuera de los números: métricas del panel, uso
del plan y reputación de las cuentas reales. Sólo en una cuenta de prueba la
admin puede dar por verificada la identidad sin documentos.
"""

import importlib.util
from datetime import datetime, timezone
from pathlib import Path
from uuid import UUID

import pytest
from httpx import AsyncClient
from sqlalchemy import select, update

from app.core.config import settings
from app.modules.admin.infrastructure.models import AdminActionModel
from app.modules.identity.domain.cuentas_de_prueba import (
    arenero_de,
    cuenta_en_la_reputacion,
    se_cruzan,
)
from app.modules.identity.infrastructure.models import UserModel
from app.modules.review.infrastructure.models import ReviewModel
from app.modules.review.infrastructure.repositories import SqlAlchemyReviewRepository
from app.modules.verification.domain.value_objects import (
    ClaimStatus,
    ClaimType,
    VerificationMethod,
)
from app.modules.verification.infrastructure.models import IdentityClaimModel
from app.modules.worker.infrastructure.models import WorkerProfileModel
from tests._turno_completado import (
    PALERMO,
    comercio_en_palermo,
    completar,
    publicar,
    trabajador_en_palermo,
)
from tests.conftest import TEST_GUEST_PIN, access_token_of, make_admin, verificar_comercio

pytestmark = pytest.mark.asyncio

API = "/api/v1"


async def _marcar(session_factory, email: str, valor: bool = True) -> None:
    async with session_factory() as session:
        await session.execute(
            update(UserModel).where(UserModel.email == email).values(is_test_account=valor)
        )
        await session.commit()


async def _user_id(session_factory, email: str) -> UUID:
    async with session_factory() as session:
        return (
            await session.execute(select(UserModel.id).where(UserModel.email == email))
        ).scalar_one()


async def _feed_ids(client: AsyncClient, headers: dict) -> set[str]:
    response = await client.get(f"{API}/shifts/feed", headers=headers, params={"scope": "all"})
    assert response.status_code == 200, response.text
    return {s["id"] for s in response.json()}


async def _avisos(client: AsyncClient, headers: dict) -> list[str]:
    response = await client.get(f"{API}/notifications", headers=headers)
    return [n["type"] for n in response.json()]


async def _verificar(session_factory, profile_id: str) -> None:
    async with session_factory() as session:
        perfil = await session.get(WorkerProfileModel, UUID(profile_id))
        session.add(
            IdentityClaimModel(
                user_id=perfil.user_id,
                claim_type=ClaimType.DOCUMENTO_VERIFICADO.value,
                status=ClaimStatus.VERIFICADA.value,
            )
        )
        await session.commit()


# --- La regla (dominio) -------------------------------------------------------


async def test_la_regla_del_arenero():
    assert se_cruzan(True, True) and se_cruzan(False, False)
    assert not se_cruzan(True, False) and not se_cruzan(False, True)
    assert arenero_de(True) is True and arenero_de(False) is False
    assert arenero_de(False, ve_todo=True) is None
    # Una cuenta real no carga con lo que viene de una de prueba; el resto, sí.
    assert not cuenta_en_la_reputacion(False, True)
    assert cuenta_en_la_reputacion(False, False)
    assert cuenta_en_la_reputacion(True, True) and cuenta_en_la_reputacion(True, False)


# --- La marca: sólo la admin, auditada, con filtro en «Personas» ---------------


async def test_la_admin_marca_y_desmarca_y_queda_en_el_registro(
    client: AsyncClient, session_factory
):
    admin = await make_admin(client, session_factory, "cp_admin@staffya.com")
    worker, _ = await trabajador_en_palermo(client, "cp_w@staffya.com")
    target = await _user_id(session_factory, "cp_w@staffya.com")

    me = await client.get(f"{API}/auth/me", headers=worker)
    assert me.json()["is_test_account"] is False

    # La persona no se puede marcar sola.
    sola = await client.put(
        f"{API}/admin/users/{target}/test-account", headers=worker, json={"is_test_account": True}
    )
    assert sola.status_code == 403

    marcada = await client.put(
        f"{API}/admin/users/{target}/test-account", headers=admin, json={"is_test_account": True}
    )
    assert marcada.status_code == 200, marcada.text
    assert marcada.json()["is_test_account"] is True
    assert (await client.get(f"{API}/auth/me", headers=worker)).json()["is_test_account"] is True

    de_prueba = await client.get(
        f"{API}/admin/users", headers=admin, params={"test_account": "true"}
    )
    assert [u["email"] for u in de_prueba.json()] == ["cp_w@staffya.com"]
    ficha = await client.get(f"{API}/admin/users/{target}", headers=admin)
    assert ficha.json()["user"]["is_test_account"] is True

    desmarcada = await client.put(
        f"{API}/admin/users/{target}/test-account", headers=admin, json={"is_test_account": False}
    )
    assert desmarcada.json()["is_test_account"] is False

    async with session_factory() as session:
        acciones = (
            await session.execute(
                select(AdminActionModel.action)
                .where(AdminActionModel.target_id == target)
                .order_by(AdminActionModel.created_at)
            )
        ).scalars().all()
    assert acciones == ["marcar_cuenta_de_prueba", "desmarcar_cuenta_de_prueba"]


async def test_una_admin_no_se_marca_de_prueba(client: AsyncClient, session_factory):
    admin = await make_admin(client, session_factory, "cp_admin2@staffya.com")
    otra = await make_admin(client, session_factory, "cp_admin3@staffya.com")
    assert otra
    target = await _user_id(session_factory, "cp_admin3@staffya.com")
    resp = await client.put(
        f"{API}/admin/users/{target}/test-account", headers=admin, json={"is_test_account": True}
    )
    assert resp.status_code == 409


async def test_las_cuentas_de_ver_como_nacen_de_prueba(client: AsyncClient, session_factory):
    admin = await make_admin(client, session_factory, "cp_admin4@staffya.com")
    cuentas = await client.get(f"{API}/admin/test-accounts", headers=admin)
    assert cuentas.status_code == 200
    async with session_factory() as session:
        marcas = (
            await session.execute(
                select(UserModel.is_test_account).where(UserModel.email.like("prueba.%@oido.beta"))
            )
        ).scalars().all()
    assert marcas == [True, True]


# --- «Explorar sin cuenta»: las cuentas invitadas (J1, 2026-12-27) -----------
#
# Julieta publicó un evento de prueba entrando como invitada y quedó a la vista
# de todos: los cinco turnos estaban en el mapa del sitio y les llegaron a
# personas reales. La migración 0080 sólo había marcado las de «Ver como».


async def _entrar_de_invitada(client: AsyncClient, rol: str) -> dict:
    entrada = await client.post(f"{API}/auth/guest", json={"pin": TEST_GUEST_PIN, "role": rol})
    assert entrada.status_code == 200, entrada.text
    return {"Authorization": f"Bearer {access_token_of(entrada)}"}


async def test_las_cuentas_invitadas_nacen_de_prueba(client: AsyncClient, session_factory):
    for rol in ("worker", "employer"):
        yo = await client.get(f"{API}/auth/me", headers=await _entrar_de_invitada(client, rol))
        assert yo.json()["is_test_account"] is True
    async with session_factory() as session:
        marcas = (
            await session.execute(
                select(UserModel.is_test_account).where(UserModel.email.like("invitado.%@oido.beta"))
            )
        ).scalars().all()
    assert marcas == [True, True]


async def test_la_migracion_marca_las_invitadas_que_ya_existian(
    client: AsyncClient, session_factory
):
    """Las dos cuentas ya existían sin la marca: la 0086 las marca, y a nadie más."""
    await _entrar_de_invitada(client, "worker")
    await _entrar_de_invitada(client, "employer")
    await trabajador_en_palermo(client, "cp_w_real_mig@staffya.com")
    for email in ("invitado.trabajador@oido.beta", "invitado.comercio@oido.beta"):
        await _marcar(session_factory, email, False)

    ruta = Path(__file__).resolve().parents[1] / "alembic/versions/0086_cuentas_invitadas_de_prueba.py"
    spec = importlib.util.spec_from_file_location("migracion_0086", ruta)
    migracion = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(migracion)
    async with session_factory() as session:
        await session.execute(migracion.marcar_las_invitadas())
        await session.commit()
        marcas = dict(
            (await session.execute(select(UserModel.email, UserModel.is_test_account))).all()
        )
    assert marcas == {
        "invitado.trabajador@oido.beta": True,
        "invitado.comercio@oido.beta": True,
        "cp_w_real_mig@staffya.com": False,
    }


async def test_lo_que_publica_la_invitada_no_le_llega_a_gente_real(
    client: AsyncClient, session_factory
):
    invitada = await _entrar_de_invitada(client, "employer")
    local = await client.post(
        f"{API}/companies/me/profile",
        headers=invitada,
        json={"name": "Mi comercio", "city": "Palermo", **PALERMO},
    )
    assert local.status_code in (200, 201), local.text
    real_w, _ = await trabajador_en_palermo(client, "cp_w_real_inv@staffya.com")
    prueba_w, _ = await trabajador_en_palermo(client, "cp_w_prueba_inv@staffya.com")
    await _marcar(session_factory, "cp_w_prueba_inv@staffya.com")

    turno = await publicar(client, invitada, **PALERMO)

    assert await _feed_ids(client, real_w) == set()
    assert (await client.get(f"{API}/shifts/{turno}", headers=real_w)).status_code == 404
    assert (await client.post(f"{API}/applications/shifts/{turno}", headers=real_w)).status_code == 404
    assert "new_shift_nearby" not in await _avisos(client, real_w)
    # Ni en la web pública ni en el mapa del sitio.
    assert (await client.get(f"{API}/shifts/{turno}/public")).status_code == 404
    assert (await client.get(f"{API}/shifts/public-index")).json() == []
    # Otra cuenta de prueba sí lo ve: para eso es el arenero.
    assert await _feed_ids(client, prueba_w) == {turno}


# --- El arenero: feed, detalle, postulación -----------------------------------


async def test_feed_detalle_y_postulacion_no_cruzan_el_arenero(
    client: AsyncClient, session_factory
):
    real_bar = await comercio_en_palermo(client, "cp_bar_real@staffya.com")
    prueba_bar = await comercio_en_palermo(client, "cp_bar_prueba@staffya.com")
    await _marcar(session_factory, "cp_bar_prueba@staffya.com")
    real_w, _ = await trabajador_en_palermo(client, "cp_w_real@staffya.com")
    prueba_w, _ = await trabajador_en_palermo(client, "cp_w_prueba@staffya.com")
    await _marcar(session_factory, "cp_w_prueba@staffya.com")

    turno_real = await publicar(client, real_bar, **PALERMO)
    turno_prueba = await publicar(client, prueba_bar, **PALERMO)

    assert await _feed_ids(client, real_w) == {turno_real}
    assert await _feed_ids(client, prueba_w) == {turno_prueba}
    # El Inicio (cerca) y el mapa usan el mismo filtro.
    cerca = await client.get(f"{API}/shifts/feed", headers=prueba_w)
    assert {s["id"] for s in cerca.json()} == {turno_prueba}

    # El detalle: lo del otro arenero no existe.
    assert (await client.get(f"{API}/shifts/{turno_prueba}", headers=real_w)).status_code == 404
    assert (await client.get(f"{API}/shifts/{turno_real}", headers=prueba_w)).status_code == 404
    assert (await client.get(f"{API}/shifts/{turno_prueba}", headers=prueba_w)).status_code == 200

    # Postularse al del otro arenero: 404 (no-disclosure), al propio, sí.
    cruzada = await client.post(f"{API}/applications/shifts/{turno_prueba}", headers=real_w)
    assert cruzada.status_code == 404
    cruzada = await client.post(f"{API}/applications/shifts/{turno_real}", headers=prueba_w)
    assert cruzada.status_code == 404
    propia = await client.post(f"{API}/applications/shifts/{turno_prueba}", headers=prueba_w)
    assert propia.status_code == 201, propia.text

    # El mapa del sitio no lista turnos de prueba (los dos comercios están
    # verificados: lo que deja afuera al de prueba es ser de prueba).
    await verificar_comercio(session_factory, "cp_bar_real@staffya.com")
    await verificar_comercio(session_factory, "cp_bar_prueba@staffya.com")
    indice = await client.get(f"{API}/shifts/public-index")
    assert {s["id"] for s in indice.json()} == {turno_real}


async def test_la_admin_ve_los_dos_areneros(client: AsyncClient, session_factory):
    admin = await make_admin(client, session_factory, "cp_admin5@staffya.com")
    real_bar = await comercio_en_palermo(client, "cp_bar_real2@staffya.com")
    prueba_bar = await comercio_en_palermo(client, "cp_bar_prueba2@staffya.com")
    await _marcar(session_factory, "cp_bar_prueba2@staffya.com")
    turno_real = await publicar(client, real_bar, **PALERMO)
    turno_prueba = await publicar(client, prueba_bar, **PALERMO)
    assert await _feed_ids(client, admin) == {turno_real, turno_prueba}
    assert (await client.get(f"{API}/shifts/{turno_prueba}", headers=admin)).status_code == 200


# --- Buscar, recomendados, avisos, invitación y asignación --------------------


async def test_buscar_recomendados_y_avisos_no_cruzan_el_arenero(
    client: AsyncClient, session_factory
):
    real_bar = await comercio_en_palermo(client, "cp_bar_real3@staffya.com")
    prueba_bar = await comercio_en_palermo(client, "cp_bar_prueba3@staffya.com")
    await _marcar(session_factory, "cp_bar_prueba3@staffya.com")
    real_w, real_id = await trabajador_en_palermo(client, "cp_w_real3@staffya.com")
    prueba_w, prueba_id = await trabajador_en_palermo(client, "cp_w_prueba3@staffya.com")
    await _marcar(session_factory, "cp_w_prueba3@staffya.com")

    buscar = {"latitude": PALERMO["latitude"], "longitude": PALERMO["longitude"], "radius_km": 10}
    encontrados = await client.get(f"{API}/matching/search", headers=real_bar, params=buscar)
    assert [w["profile_id"] for w in encontrados.json()] == [real_id]
    encontrados = await client.get(f"{API}/matching/search", headers=prueba_bar, params=buscar)
    assert [w["profile_id"] for w in encontrados.json()] == [prueba_id]

    turno_real = await publicar(client, real_bar, **PALERMO)
    turno_prueba = await publicar(client, prueba_bar, **PALERMO)
    # Del turno de cada uno se avisa sólo a su arenero.
    assert await _avisos(client, real_w) == ["new_shift_nearby"]
    assert await _avisos(client, prueba_w) == ["new_shift_nearby"]

    recomendados = await client.get(f"{API}/shifts/{turno_real}/candidates", headers=real_bar)
    assert [c["profile_id"] for c in recomendados.json()] == [real_id]
    recomendados = await client.get(f"{API}/shifts/{turno_prueba}/candidates", headers=prueba_bar)
    assert [c["profile_id"] for c in recomendados.json()] == [prueba_id]

    # Invitar o asignar a alguien del otro arenero: «no encontrado».
    invitar = await client.post(
        f"{API}/shifts/{turno_real}/invitations",
        headers=real_bar,
        json={"worker_profile_id": prueba_id},
    )
    assert invitar.status_code == 404
    asignar = await client.post(
        f"{API}/shifts/{turno_prueba}/assign",
        headers=prueba_bar,
        json={"worker_profile_id": real_id},
    )
    assert asignar.status_code == 404
    invitar = await client.post(
        f"{API}/shifts/{turno_prueba}/invitations",
        headers=prueba_bar,
        json={"worker_profile_id": prueba_id},
    )
    assert invitar.status_code in (200, 201), invitar.text


# --- Fuera de los números -------------------------------------------------------


async def test_las_metricas_del_panel_no_cuentan_las_de_prueba(
    client: AsyncClient, session_factory
):
    admin = await make_admin(client, session_factory, "cp_admin6@staffya.com")
    antes = (await client.get(f"{API}/admin/stats", headers=admin)).json()
    await trabajador_en_palermo(client, "cp_w_metricas@staffya.com")
    bar = await comercio_en_palermo(client, "cp_bar_metricas@staffya.com")
    con_reales = (await client.get(f"{API}/admin/stats", headers=admin)).json()
    assert con_reales["total_users"] == antes["total_users"] + 2

    await _marcar(session_factory, "cp_w_metricas@staffya.com")
    await _marcar(session_factory, "cp_bar_metricas@staffya.com")
    await publicar(client, bar, **PALERMO)
    despues = (await client.get(f"{API}/admin/stats", headers=admin)).json()
    assert despues["total_users"] == antes["total_users"]
    assert despues["workers"] == antes["workers"]
    assert despues["employers"] == antes["employers"]

    # «Hoy»: el turno publicado por el comercio de prueba no está ni en los
    # números del día ni en el tablero de turnos en vivo.
    hoy = (await client.get(f"{API}/admin/today-numbers", headers=admin)).json()
    assert hoy["shifts_published"] == 0
    assert hoy["signups_workers"] == 0 and hoy["signups_companies"] == 0
    vivos = (await client.get(f"{API}/admin/live-shifts", headers=admin)).json()
    assert vivos["total"] == 0 and vivos["shifts"] == []


async def test_un_turno_de_prueba_no_gasta_el_plan_ni_la_reputacion_real(
    client: AsyncClient, session_factory
):
    """Un comercio de prueba (marcado después de asignar, el único camino
    para que se crucen) cierra un turno con una persona real: no suma al uso
    de su plan y no toca los números de la persona."""
    bar = await comercio_en_palermo(client, "cp_bar_plan@staffya.com")
    _, profile_id = await trabajador_en_palermo(client, "cp_w_plan@staffya.com")
    await _marcar(session_factory, "cp_bar_plan@staffya.com")
    await completar(client, session_factory, bar, profile_id)

    plan = await client.get(f"{API}/subscription", headers=bar)
    assert plan.json()["turnos_usados_mes"] == 0
    async with session_factory() as session:
        perfil = await session.get(WorkerProfileModel, UUID(profile_id))
        assert perfil.events_completed == 0
        assert (perfil.punctuality_samples or 0) == 0


async def test_entre_cuentas_reales_el_turno_cuenta(client: AsyncClient, session_factory):
    bar = await comercio_en_palermo(client, "cp_bar_plan2@staffya.com")
    _, profile_id = await trabajador_en_palermo(client, "cp_w_plan2@staffya.com")
    await completar(client, session_factory, bar, profile_id)
    plan = await client.get(f"{API}/subscription", headers=bar)
    assert plan.json()["turnos_usados_mes"] == 1
    async with session_factory() as session:
        perfil = await session.get(WorkerProfileModel, UUID(profile_id))
        assert perfil.events_completed == 1


async def test_una_resena_de_una_cuenta_de_prueba_no_toca_a_una_real(
    client: AsyncClient, session_factory
):
    await trabajador_en_palermo(client, "cp_w_resena@staffya.com")
    await comercio_en_palermo(client, "cp_bar_resena_real@staffya.com")
    await comercio_en_palermo(client, "cp_bar_resena_prueba@staffya.com")
    await _marcar(session_factory, "cp_bar_resena_prueba@staffya.com")
    persona = await _user_id(session_factory, "cp_w_resena@staffya.com")
    real = await _user_id(session_factory, "cp_bar_resena_real@staffya.com")
    prueba = await _user_id(session_factory, "cp_bar_resena_prueba@staffya.com")
    bar = await comercio_en_palermo(client, "cp_bar_turnos@staffya.com")
    turno_a = await publicar(client, bar)
    turno_b = await publicar(client, bar)
    # Las dos ya están publicadas: una reseña sin publicar no le cuenta a nadie,
    # y acá se prueba otra cosa (de quién es la cuenta que la dejó).
    ya_publicada = datetime.now(timezone.utc)
    async with session_factory() as session:
        session.add(
            ReviewModel(
                shift_id=UUID(turno_a),
                reviewer_user_id=real,
                reviewee_user_id=persona,
                rating=5,
                published_at=ya_publicada,
            )
        )
        session.add(
            ReviewModel(
                shift_id=UUID(turno_b),
                reviewer_user_id=prueba,
                reviewee_user_id=persona,
                rating=1,
                published_at=ya_publicada,
            )
        )
        await session.commit()
        repo = SqlAlchemyReviewRepository(session)
        assert await repo.average_rating(persona) == 5.0
        assert len(await repo.list_received_by_user(persona)) == 1

    # Si la persona también es de prueba, entre cuentas de prueba da igual.
    await _marcar(session_factory, "cp_w_resena@staffya.com")
    async with session_factory() as session:
        repo = SqlAlchemyReviewRepository(session)
        assert await repo.average_rating(persona) == 3.0
        assert len(await repo.list_received_by_user(persona)) == 2


# --- Identidad verificada (cuenta de prueba) ----------------------------------


async def test_identidad_de_prueba_solo_en_una_cuenta_de_prueba(
    client: AsyncClient, session_factory, monkeypatch: pytest.MonkeyPatch
):
    monkeypatch.setattr(settings, "verificacion_obligatoria", True)
    admin = await make_admin(client, session_factory, "cp_admin7@staffya.com")
    bar = await comercio_en_palermo(client, "cp_bar_ver@staffya.com")
    _, real_id = await trabajador_en_palermo(client, "cp_w_ver_real@staffya.com")
    prueba_w, prueba_id = await trabajador_en_palermo(client, "cp_w_ver_prueba@staffya.com")
    real = await _user_id(session_factory, "cp_w_ver_real@staffya.com")
    prueba = await _user_id(session_factory, "cp_w_ver_prueba@staffya.com")

    # Nunca en una cuenta real.
    resp = await client.post(f"{API}/admin/users/{real}/verify-test-identity", headers=admin)
    assert resp.status_code == 409
    async with session_factory() as session:
        claims = (
            await session.execute(
                select(IdentityClaimModel).where(IdentityClaimModel.user_id == real)
            )
        ).scalars().all()
    assert claims == []

    for email in ("cp_bar_ver@staffya.com", "cp_w_ver_prueba@staffya.com"):
        await _marcar(session_factory, email)
    turno = await publicar(client, bar, **PALERMO)
    postulada = await client.post(f"{API}/applications/shifts/{turno}", headers=prueba_w)
    assert postulada.status_code == 201
    sin_verificar = await client.post(
        f"{API}/shifts/{turno}/assign", headers=bar, json={"worker_profile_id": prueba_id}
    )
    assert sin_verificar.status_code == 409

    resp = await client.post(f"{API}/admin/users/{prueba}/verify-test-identity", headers=admin)
    assert resp.status_code == 204, resp.text
    async with session_factory() as session:
        claim = (
            await session.execute(
                select(IdentityClaimModel).where(IdentityClaimModel.user_id == prueba)
            )
        ).scalar_one()
        accion = (
            await session.execute(
                select(AdminActionModel.action).where(AdminActionModel.target_id == prueba)
            )
        ).scalar_one()
    assert claim.status == ClaimStatus.VERIFICADA.value
    assert claim.method == VerificationMethod.CUENTA_DE_PRUEBA.value
    assert accion == "verificar_identidad_de_prueba"
    ficha = await client.get(f"{API}/admin/users/{prueba}", headers=admin)
    assert ficha.json()["identity_status"] == "verificada"

    # Ahora «Elegir» anda de punta a punta.
    elegida = await client.post(
        f"{API}/shifts/{turno}/assign", headers=bar, json={"worker_profile_id": prueba_id}
    )
    assert elegida.status_code == 200, elegida.text

    # Una segunda vez: ya está verificada.
    otra = await client.post(f"{API}/admin/users/{prueba}/verify-test-identity", headers=admin)
    assert otra.status_code == 409
    assert real_id


async def test_al_desmarcarla_se_revoca_la_identidad_de_prueba(
    client: AsyncClient, session_factory, monkeypatch: pytest.MonkeyPatch
):
    """Marcar de prueba → verificar sin documentos → desmarcar no deja una
    cuenta real verificada sin DNI: la identidad vuelve a «no presentada» en
    la misma operación, queda en el registro, y verificarla como real exige
    presentar el documento."""
    monkeypatch.setattr(settings, "verificacion_obligatoria", True)
    admin = await make_admin(client, session_factory, "cp_admin8@staffya.com")
    bar = await comercio_en_palermo(client, "cp_bar_rev@staffya.com")
    worker, profile_id = await trabajador_en_palermo(client, "cp_w_rev@staffya.com")
    persona = await _user_id(session_factory, "cp_w_rev@staffya.com")

    marcar = await client.put(
        f"{API}/admin/users/{persona}/test-account",
        headers=admin,
        json={"is_test_account": True},
    )
    assert marcar.status_code == 200, marcar.text
    resp = await client.post(f"{API}/admin/users/{persona}/verify-test-identity", headers=admin)
    assert resp.status_code == 204, resp.text

    desmarcar = await client.put(
        f"{API}/admin/users/{persona}/test-account",
        headers=admin,
        json={"is_test_account": False},
    )
    assert desmarcar.status_code == 200, desmarcar.text
    async with session_factory() as session:
        claim = (
            await session.execute(
                select(IdentityClaimModel).where(IdentityClaimModel.user_id == persona)
            )
        ).scalar_one()
        acciones = (
            await session.execute(
                select(AdminActionModel.action).where(AdminActionModel.target_id == persona)
            )
        ).scalars().all()
    assert claim.status == ClaimStatus.NO_PRESENTADA.value
    assert claim.method is None and claim.verified_name is None
    assert "revocar_identidad_de_prueba" in acciones
    ficha = await client.get(f"{API}/admin/users/{persona}", headers=admin)
    assert ficha.json()["identity_status"] != "verificada"

    # Como cuenta real: ni la vía de prueba ni aprobar sin un envío pendiente.
    otra = await client.post(f"{API}/admin/users/{persona}/verify-test-identity", headers=admin)
    assert otra.status_code == 409
    aprobar = await client.post(f"{API}/identity/claims/{claim.id}/approve", headers=admin)
    assert aprobar.status_code == 409
    # Y el comercio real no la puede elegir sin identidad verificada.
    turno = await publicar(client, bar, **PALERMO)
    assert (
        await client.post(f"{API}/applications/shifts/{turno}", headers=worker)
    ).status_code == 201
    elegir = await client.post(
        f"{API}/shifts/{turno}/assign", headers=bar, json={"worker_profile_id": profile_id}
    )
    assert elegir.status_code == 409


async def test_un_cierre_real_no_levanta_un_turno_de_prueba_sin_contar(
    client: AsyncClient, session_factory
):
    """El cierre de un turno real marca en masa los completados sin contar del
    comercio (ADR-0048); uno con un trabajador de prueba no entra."""
    bar = await comercio_en_palermo(client, "cp_bar_masa@staffya.com")
    _, prueba_id = await trabajador_en_palermo(client, "cp_w_masa_prueba@staffya.com")
    _, real_id = await trabajador_en_palermo(client, "cp_w_masa_real@staffya.com")
    await _marcar(session_factory, "cp_w_masa_prueba@staffya.com")

    await completar(client, session_factory, bar, prueba_id)
    assert (await client.get(f"{API}/subscription", headers=bar)).json()[
        "turnos_usados_mes"
    ] == 0
    await completar(client, session_factory, bar, real_id)
    assert (await client.get(f"{API}/subscription", headers=bar)).json()[
        "turnos_usados_mes"
    ] == 1


async def test_la_pagina_publica_de_un_turno_de_prueba_no_existe(
    client: AsyncClient, session_factory
):
    real_bar = await comercio_en_palermo(client, "cp_bar_pub_real@staffya.com")
    prueba_bar = await comercio_en_palermo(client, "cp_bar_pub_prueba@staffya.com")
    await _marcar(session_factory, "cp_bar_pub_prueba@staffya.com")
    turno_real = await publicar(client, real_bar, **PALERMO)
    turno_prueba = await publicar(client, prueba_bar, **PALERMO)
    assert (await client.get(f"{API}/shifts/{turno_real}/public")).status_code == 200
    assert (await client.get(f"{API}/shifts/{turno_prueba}/public")).status_code == 404
