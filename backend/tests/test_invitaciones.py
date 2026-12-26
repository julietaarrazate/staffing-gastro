"""Invitar a un turno (ADR-0046, pedido de Julieta 2026-12-20).

El comercio invita a mano, de a una persona, a un turno abierto. La persona
dice «Voy» (queda confirmada en un paso) o «No puedo». Topes: una invitación
por persona y turno, 10 esperando a la vez por turno, 5 recibidas por
persona por día. Vencen según la urgencia del turno.
"""

from datetime import datetime, timedelta, timezone
from uuid import UUID

import pytest
from fastapi import BackgroundTasks
from httpx import AsyncClient
from sqlalchemy import func, select, update

from app.core.config import settings
from app.modules.notification.infrastructure.admin_alerts import SqlAlchemyAdminAlerts
from app.modules.notification.infrastructure.null_email_sender import NullEmailSender
from app.modules.shift.api.dependencies import get_shift_service
from app.modules.shift.application import scheduler
from app.modules.shift.domain.exceptions import ShiftConcurrentModificationError
from app.modules.shift.domain.invitacion import (
    TurnoNoInvitableError,
    vencimiento_para,
)
from app.modules.shift.domain.plazo_de_respuesta import (
    PLAZO_TURNO_DEL_DIA,
    PLAZO_TURNO_INMINENTE,
    PLAZO_TURNO_LEJANO,
)
from app.modules.shift.infrastructure.models import ShiftInvitationModel
from app.modules.shift.infrastructure.repositories import SqlAlchemyShiftRepository
from app.modules.verification.domain.value_objects import ClaimStatus, ClaimType
from app.modules.verification.infrastructure.models import IdentityClaimModel
from app.modules.worker.infrastructure.models import WorkerProfileModel
from tests.conftest import DEFAULT_PASSWORD, auth_headers, make_admin

pytestmark = pytest.mark.asyncio

API = "/api/v1"


# --- Helpers ----------------------------------------------------------------


async def _comercio(client: AsyncClient, email: str, nombre: str = "Bar Palermo") -> dict:
    headers = await auth_headers(client, "employer", email)
    await client.post(
        f"{API}/companies/me/profile", headers=headers, json={"name": nombre, "city": "Palermo"}
    )
    return headers


async def _persona(client: AsyncClient, email: str, nombre: str = "Ana Moza") -> tuple[dict, str]:
    headers = await auth_headers(client, "worker", email, nombre)
    profile = await client.post(
        f"{API}/workers/me/profile", headers=headers, json={"skills": ["mozo"]}
    )
    return headers, profile.json()["id"]


async def _turno(client: AsyncClient, comercio: dict, *, en: timedelta = timedelta(days=2)) -> str:
    start = datetime.now(timezone.utc).replace(tzinfo=None, microsecond=0) + en
    created = await client.post(
        f"{API}/shifts",
        headers=comercio,
        json={
            "position": "mozo",
            "quantity": 1,
            "start_at": start.isoformat(),
            "end_at": (start + timedelta(hours=5)).isoformat(),
            "pay_amount": "70000.00",
            "city": "Palermo",
        },
    )
    assert created.status_code == 201, created.text
    shift_id = created.json()["id"]
    published = await client.post(f"{API}/shifts/{shift_id}/publish", headers=comercio)
    assert published.status_code == 200, published.text
    return shift_id


async def _invitar(client, comercio, shift_id, perfil):
    return await client.post(
        f"{API}/shifts/{shift_id}/invitations",
        headers=comercio,
        json={"worker_profile_id": perfil},
    )


async def _mis_invitaciones(client, persona) -> list[dict]:
    resp = await client.get(f"{API}/shifts/invitations/mine", headers=persona)
    assert resp.status_code == 200, resp.text
    return resp.json()


async def _avisos(client, headers) -> list[dict]:
    return (await client.get(f"{API}/notifications", headers=headers)).json()


async def _verificar(session_factory, perfil: str) -> None:
    async with session_factory() as session:
        row = await session.get(WorkerProfileModel, UUID(perfil))
        session.add(
            IdentityClaimModel(
                user_id=row.user_id,
                claim_type=ClaimType.DOCUMENTO_VERIFICADO.value,
                status=ClaimStatus.VERIFICADA.value,
            )
        )
        await session.commit()


async def _vencer(session_factory, invitacion_id: str) -> None:
    async with session_factory() as session:
        await session.execute(
            update(ShiftInvitationModel)
            .where(ShiftInvitationModel.id == UUID(invitacion_id))
            .values(expires_at=datetime.now(timezone.utc) - timedelta(minutes=1))
        )
        await session.commit()


def _servicio(session):
    return get_shift_service(
        session, NullEmailSender(), BackgroundTasks(), SqlAlchemyAdminAlerts(session, NullEmailSender())
    )


# --- Vencimiento según la urgencia (dominio) ----------------------------------


@pytest.mark.parametrize(
    ("falta", "plazo"),
    [
        (timedelta(hours=2), PLAZO_TURNO_INMINENTE),
        (timedelta(hours=10), PLAZO_TURNO_DEL_DIA),
        (timedelta(days=3), PLAZO_TURNO_LEJANO),
    ],
)
async def test_el_vencimiento_depende_de_cuanto_falta(falta, plazo):
    ahora = datetime(2026, 12, 20, 15, 0, tzinfo=timezone.utc)
    assert vencimiento_para(ahora + falta, ahora) == ahora + plazo


async def test_el_vencimiento_nunca_pasa_del_inicio_del_turno():
    ahora = datetime(2026, 12, 20, 15, 0, tzinfo=timezone.utc)
    empieza = ahora + timedelta(minutes=10)
    assert vencimiento_para(empieza, ahora) == empieza


# --- Invitar --------------------------------------------------------------------


async def test_invitar_avisa_a_la_persona_y_ella_la_ve(client: AsyncClient):
    comercio = await _comercio(client, "inv1_bar@staffya.com", "La Esquina")
    persona, perfil = await _persona(client, "inv1_w@staffya.com")
    shift_id = await _turno(client, comercio)

    resp = await _invitar(client, comercio, shift_id, perfil)

    assert resp.status_code == 201, resp.text
    body = resp.json()
    assert body["status"] == "vigente"
    assert body["worker_name"] == "Ana Moza"
    assert body["shift_waiting_count"] == 1
    # El turno es en dos días: la invitación vale 4 horas.
    expira = datetime.fromisoformat(body["expires_at"]).replace(tzinfo=None)
    creada = datetime.fromisoformat(body["created_at"]).replace(tzinfo=None)
    assert abs((expira - creada) - PLAZO_TURNO_LEJANO) < timedelta(minutes=1)
    [aviso] = [a for a in await _avisos(client, persona) if a["type"] == "shift_invitation"]
    assert aviso["title"].startswith("La Esquina te invita: Mozo")
    assert "$70.000" in aviso["title"]
    assert aviso["link"].startswith("/my-shifts?tab=invitaciones")
    [mia] = await _mis_invitaciones(client, persona)
    assert mia["status"] == "vigente"
    assert mia["shift"]["id"] == shift_id
    assert mia["shift"]["company_name"] == "La Esquina"
    # La invitación no lo hace parte del turno: nada de datos de otras personas.
    assert mia["shift"]["pending_applicants_count"] is None


async def test_una_invitacion_por_persona_y_turno(client: AsyncClient):
    comercio = await _comercio(client, "inv2_bar@staffya.com")
    _persona_h, perfil = await _persona(client, "inv2_w@staffya.com")
    shift_id = await _turno(client, comercio)

    assert (await _invitar(client, comercio, shift_id, perfil)).status_code == 201
    otra = await _invitar(client, comercio, shift_id, perfil)

    assert otra.status_code == 409
    assert otra.json()["detail"] == "Ya invitaste a esta persona a este turno."


async def test_turno_ajeno_es_404(client: AsyncClient):
    comercio = await _comercio(client, "inv3_bar@staffya.com")
    otro = await _comercio(client, "inv3_otro@staffya.com")
    persona, perfil = await _persona(client, "inv3_w@staffya.com")
    intruso, _ = await _persona(client, "inv3_x@staffya.com")
    shift_id = await _turno(client, comercio)

    assert (await _invitar(client, otro, shift_id, perfil)).status_code == 404
    assert (
        await client.get(f"{API}/shifts/{shift_id}/invitations", headers=otro)
    ).status_code == 404
    invitacion = (await _invitar(client, comercio, shift_id, perfil)).json()
    # La invitación de otra persona tampoco existe para quien no es ella.
    for accion in ("accept", "decline"):
        resp = await client.post(
            f"{API}/shifts/invitations/{invitacion['id']}/{accion}", headers=intruso
        )
        assert resp.status_code == 404
    assert (await _mis_invitaciones(client, intruso)) == []
    assert len(await _mis_invitaciones(client, persona)) == 1


async def test_tope_de_diez_esperando_y_las_rechazadas_o_vencidas_liberan_lugar(
    client: AsyncClient, session_factory
):
    comercio = await _comercio(client, "inv4_bar@staffya.com")
    shift_id = await _turno(client, comercio)
    personas = [await _persona(client, f"inv4_w{i}@staffya.com") for i in range(12)]
    invitaciones = []
    for _h, perfil in personas[:10]:
        resp = await _invitar(client, comercio, shift_id, perfil)
        assert resp.status_code == 201, resp.text
        invitaciones.append(resp.json())

    once = await _invitar(client, comercio, shift_id, personas[10][1])
    assert once.status_code == 409
    assert "10 invitaciones esperando" in once.json()["detail"]

    # Una dice que no: libera un lugar.
    no = await client.post(
        f"{API}/shifts/invitations/{invitaciones[0]['id']}/decline", headers=personas[0][0]
    )
    assert no.status_code == 204
    assert (await _invitar(client, comercio, shift_id, personas[10][1])).status_code == 201

    # Otra vence: también libera.
    assert (await _invitar(client, comercio, shift_id, personas[11][1])).status_code == 409
    await _vencer(session_factory, invitaciones[1]["id"])
    assert (await _invitar(client, comercio, shift_id, personas[11][1])).status_code == 201

    lista = (await client.get(f"{API}/shifts/{shift_id}/invitations", headers=comercio)).json()
    estados = sorted(i["status"] for i in lista)
    assert estados.count("rechazada") == 1
    assert estados.count("vencida") == 1
    assert estados.count("vigente") == 10


async def test_con_recibo_turnos_apagado_no_se_la_puede_invitar(
    client: AsyncClient, session_factory
):
    comercio = await _comercio(client, "inv5_bar@staffya.com")
    _h, perfil = await _persona(client, "inv5_w@staffya.com")
    shift_id = await _turno(client, comercio)
    async with session_factory() as session:
        await session.execute(
            update(WorkerProfileModel)
            .where(WorkerProfileModel.id == UUID(perfil))
            .values(is_available=False)
        )
        await session.commit()

    resp = await _invitar(client, comercio, shift_id, perfil)

    assert resp.status_code == 409
    # No dice por qué: es de la persona.
    assert resp.json()["detail"] == "Esta persona no puede recibir invitaciones ahora. Elegí a otra."


async def test_cada_persona_recibe_como_mucho_cinco_invitaciones_por_dia(client: AsyncClient):
    _h, perfil = await _persona(client, "inv6_w@staffya.com")
    for i in range(5):
        comercio = await _comercio(client, f"inv6_bar{i}@staffya.com")
        shift_id = await _turno(client, comercio, en=timedelta(days=2 + i))
        assert (await _invitar(client, comercio, shift_id, perfil)).status_code == 201
    sexto = await _comercio(client, "inv6_bar5@staffya.com")
    shift_id = await _turno(client, sexto, en=timedelta(days=9))

    resp = await _invitar(client, sexto, shift_id, perfil)

    assert resp.status_code == 409
    assert resp.json()["detail"] == "Esta persona no puede recibir invitaciones ahora. Elegí a otra."


async def test_invitar_no_revela_que_la_persona_tiene_otro_turno_a_esa_hora(
    client: AsyncClient,
):
    """Invitar no sirve para sondear la agenda de alguien que nunca se postuló."""
    persona, perfil = await _persona(client, "inv6b_w@staffya.com")
    uno = await _comercio(client, "inv6b_bar1@staffya.com")
    primero = await _turno(client, uno, en=timedelta(days=3))
    invitacion = (await _invitar(client, uno, primero, perfil)).json()
    aceptada = await client.post(
        f"{API}/shifts/invitations/{invitacion['id']}/accept", headers=persona
    )
    assert aceptada.status_code == 200, aceptada.text
    otro = await _comercio(client, "inv6b_bar2@staffya.com")
    a_la_misma_hora = await _turno(client, otro, en=timedelta(days=3))

    resp = await _invitar(client, otro, a_la_misma_hora, perfil)

    assert resp.status_code == 409
    assert resp.json()["detail"] == "Esta persona no puede recibir invitaciones ahora. Elegí a otra."


async def test_no_se_invita_a_un_turno_que_ya_no_busca(client: AsyncClient):
    comercio = await _comercio(client, "inv7_bar@staffya.com")
    _h, perfil = await _persona(client, "inv7_w@staffya.com")
    shift_id = await _turno(client, comercio)
    await client.post(f"{API}/shifts/{shift_id}/cancel", headers=comercio)

    resp = await _invitar(client, comercio, shift_id, perfil)

    assert resp.status_code == 409


# --- Aceptar y rechazar ---------------------------------------------------------


async def test_voy_deja_el_turno_confirmado_y_avisa_al_comercio(client: AsyncClient):
    comercio = await _comercio(client, "inv8_bar@staffya.com")
    persona, perfil = await _persona(client, "inv8_w@staffya.com", "Ana Moza")
    shift_id = await _turno(client, comercio)
    invitacion = (await _invitar(client, comercio, shift_id, perfil)).json()

    resp = await client.post(
        f"{API}/shifts/invitations/{invitacion['id']}/accept", headers=persona
    )

    assert resp.status_code == 200, resp.text
    assert resp.json()["status"] == "confirmado"
    assert resp.json()["worker_profile_id"] == perfil
    titulos = [a["title"] for a in await _avisos(client, comercio)]
    assert "¡Oído! Ana Moza aceptó tu invitación" in titulos
    [mia] = await _mis_invitaciones(client, persona)
    assert mia["status"] == "aceptada"
    [panel] = (await client.get(f"{API}/shifts/me", headers=comercio)).json()
    assert panel["covered_by_invitation"] is True

    # Doble toque: no pasa nada.
    otra_vez = await client.post(
        f"{API}/shifts/invitations/{invitacion['id']}/accept", headers=persona
    )
    assert otra_vez.status_code == 200
    assert otra_vez.json()["status"] == "confirmado"


async def test_aceptar_una_vencida_es_409(client: AsyncClient, session_factory):
    comercio = await _comercio(client, "inv9_bar@staffya.com")
    persona, perfil = await _persona(client, "inv9_w@staffya.com")
    shift_id = await _turno(client, comercio)
    invitacion = (await _invitar(client, comercio, shift_id, perfil)).json()
    await _vencer(session_factory, invitacion["id"])

    resp = await client.post(
        f"{API}/shifts/invitations/{invitacion['id']}/accept", headers=persona
    )

    assert resp.status_code == 409
    assert resp.json()["detail"] == "Esta invitación venció"
    [mia] = await _mis_invitaciones(client, persona)
    assert mia["status"] == "vencida"


async def test_el_segundo_que_acepta_recibe_ya_se_cubrio(client: AsyncClient):
    comercio = await _comercio(client, "inv10_bar@staffya.com")
    primera, perfil_1 = await _persona(client, "inv10_a@staffya.com")
    segunda, perfil_2 = await _persona(client, "inv10_b@staffya.com")
    shift_id = await _turno(client, comercio)
    inv_1 = (await _invitar(client, comercio, shift_id, perfil_1)).json()
    inv_2 = (await _invitar(client, comercio, shift_id, perfil_2)).json()

    ok = await client.post(f"{API}/shifts/invitations/{inv_1['id']}/accept", headers=primera)
    tarde = await client.post(f"{API}/shifts/invitations/{inv_2['id']}/accept", headers=segunda)

    assert ok.status_code == 200
    assert tarde.status_code == 409
    assert tarde.json()["detail"] == "Este turno ya se cubrió"
    [la_de_ella] = await _mis_invitaciones(client, segunda)
    assert la_de_ella["status"] == "cubierto"


async def test_no_puedo_y_la_ronda_sin_nadie_avisa_una_sola_vez(client: AsyncClient):
    comercio = await _comercio(client, "inv11_bar@staffya.com")
    persona, perfil = await _persona(client, "inv11_w@staffya.com")
    shift_id = await _turno(client, comercio)
    invitacion = (await _invitar(client, comercio, shift_id, perfil)).json()

    for _ in range(2):
        resp = await client.post(
            f"{API}/shifts/invitations/{invitacion['id']}/decline", headers=persona
        )
        assert resp.status_code == 204

    [lista] = (await client.get(f"{API}/shifts/{shift_id}/invitations", headers=comercio)).json()
    assert lista["status"] == "rechazada"
    sin_respuesta = [
        a for a in await _avisos(client, comercio) if a["type"] == "shift_invitations_unanswered"
    ]
    assert len(sin_respuesta) == 1
    # Aceptar después de decir que no: ya respondió.
    tarde = await client.post(
        f"{API}/shifts/invitations/{invitacion['id']}/accept", headers=persona
    )
    assert tarde.status_code == 409


async def test_el_scheduler_avisa_cuando_todas_vencieron(
    client: AsyncClient, session_factory, monkeypatch
):
    monkeypatch.setattr(scheduler, "AsyncSessionLocal", session_factory)
    comercio = await _comercio(client, "inv12_bar@staffya.com")
    _a, perfil_a = await _persona(client, "inv12_a@staffya.com")
    _b, perfil_b = await _persona(client, "inv12_b@staffya.com")
    shift_id = await _turno(client, comercio)
    inv_a = (await _invitar(client, comercio, shift_id, perfil_a)).json()
    inv_b = (await _invitar(client, comercio, shift_id, perfil_b)).json()

    proxima = await scheduler.run_invitation_round_check()
    assert proxima is not None  # quedan dos esperando: no hay aviso todavía

    await _vencer(session_factory, inv_a["id"])
    await _vencer(session_factory, inv_b["id"])
    for _ in range(2):
        assert await scheduler.run_invitation_round_check() is None

    sin_respuesta = [
        a for a in await _avisos(client, comercio) if a["type"] == "shift_invitations_unanswered"
    ]
    assert len(sin_respuesta) == 1
    assert sin_respuesta[0]["link"] == f"/shifts?turno={shift_id}"
    [panel] = (await client.get(f"{API}/shifts/me", headers=comercio)).json()
    assert panel["invitations_expired_count"] == 2
    assert panel["invitations_waiting_count"] == 0


# --- Carreras (ADR-0016) ----------------------------------------------------------


async def test_dos_invitados_aceptan_a_la_vez_uno_queda_y_el_otro_recibe_409(
    client: AsyncClient, session_factory
):
    """La segunda aceptación leyó el turno antes de que la primera lo
    guardara: el UPDATE versionado la frena y se traduce en «ya se cubrió»."""
    comercio = await _comercio(client, "inv13_bar@staffya.com")
    primera, perfil_1 = await _persona(client, "inv13_a@staffya.com")
    _segunda, perfil_2 = await _persona(client, "inv13_b@staffya.com")
    shift_id = await _turno(client, comercio)
    inv_1 = (await _invitar(client, comercio, shift_id, perfil_1)).json()
    inv_2 = (await _invitar(client, comercio, shift_id, perfil_2)).json()

    async with session_factory() as session:
        servicio = _servicio(session)
        vieja = await SqlAlchemyShiftRepository(session).get_by_id(UUID(shift_id))
        lecturas = iter([vieja])
        original = servicio.get_shift

        async def lee_antes_de_la_otra(shift_id_):
            try:
                return next(lecturas)
            except StopIteration:
                return await original(shift_id_)

        servicio.get_shift = lee_antes_de_la_otra  # type: ignore[method-assign]
        # Mientras tanto, la primera acepta y gana.
        ok = await client.post(f"{API}/shifts/invitations/{inv_1['id']}/accept", headers=primera)
        assert ok.status_code == 200
        with pytest.raises(TurnoNoInvitableError):
            await servicio.aceptar_invitacion(UUID(perfil_2), UUID(inv_2["id"]))

    detalle = (await client.get(f"{API}/shifts/{shift_id}", headers=comercio)).json()
    assert detalle["worker_profile_id"] == perfil_1
    assert detalle["status"] == "confirmado"


async def test_el_comercio_asigna_mientras_un_invitado_acepta(
    client: AsyncClient, session_factory
):
    comercio = await _comercio(client, "inv14_bar@staffya.com")
    _invitada, perfil_inv = await _persona(client, "inv14_a@staffya.com")
    _elegida, perfil_elegida = await _persona(client, "inv14_b@staffya.com")
    shift_id = await _turno(client, comercio)
    inv = (await _invitar(client, comercio, shift_id, perfil_inv)).json()

    async with session_factory() as session:
        servicio = _servicio(session)
        vieja = await SqlAlchemyShiftRepository(session).get_by_id(UUID(shift_id))
        lecturas = iter([vieja])
        original = servicio.get_shift

        async def lee_antes(shift_id_):
            try:
                return next(lecturas)
            except StopIteration:
                return await original(shift_id_)

        servicio.get_shift = lee_antes  # type: ignore[method-assign]
        asignado = await client.post(
            f"{API}/shifts/{shift_id}/assign",
            headers=comercio,
            json={"worker_profile_id": perfil_elegida},
        )
        assert asignado.status_code == 200
        with pytest.raises(TurnoNoInvitableError):
            await servicio.aceptar_invitacion(UUID(perfil_inv), UUID(inv["id"]))

    detalle = (await client.get(f"{API}/shifts/{shift_id}", headers=comercio)).json()
    assert detalle["worker_profile_id"] == perfil_elegida


async def test_la_carrera_perdida_por_la_ruta_responde_ya_se_cubrio(
    client: AsyncClient, monkeypatch: pytest.MonkeyPatch, session_factory
):
    comercio = await _comercio(client, "inv15_bar@staffya.com")
    persona, perfil = await _persona(client, "inv15_w@staffya.com")
    _otra, perfil_otra = await _persona(client, "inv15_x@staffya.com")
    shift_id = await _turno(client, comercio)
    inv = (await _invitar(client, comercio, shift_id, perfil)).json()
    original = SqlAlchemyShiftRepository.update

    async def pierde(self, shift):
        # Justo antes de guardar, otra persona se queda con el turno.
        async with session_factory() as other:
            repo = SqlAlchemyShiftRepository(other)
            fresco = await repo.get_by_id(shift.id)
            fresco.assign(UUID(perfil_otra))
            await original(repo, fresco)
        raise ShiftConcurrentModificationError(str(shift.id))

    monkeypatch.setattr(SqlAlchemyShiftRepository, "update", pierde)
    resp = await client.post(f"{API}/shifts/invitations/{inv['id']}/accept", headers=persona)

    assert resp.status_code == 409
    assert resp.json()["detail"] == "Este turno ya se cubrió"


# --- Verificación obligatoria ----------------------------------------------------


@pytest.fixture
def obligatoria(monkeypatch):
    monkeypatch.setattr(settings, "verificacion_obligatoria", True)


async def test_con_verificacion_obligatoria_no_se_invita_a_quien_no_verifico(
    client: AsyncClient, session_factory, obligatoria
):
    comercio = await _comercio(client, "inv16_bar@staffya.com")
    _h, perfil = await _persona(client, "inv16_w@staffya.com")
    shift_id = await _turno(client, comercio)

    resp = await _invitar(client, comercio, shift_id, perfil)
    assert resp.status_code == 409
    assert "no verificó su identidad" in resp.json()["detail"]

    await _verificar(session_factory, perfil)
    assert (await _invitar(client, comercio, shift_id, perfil)).status_code == 201


async def test_aceptar_sin_verificar_es_409(
    client: AsyncClient, monkeypatch: pytest.MonkeyPatch
):
    comercio = await _comercio(client, "inv17_bar@staffya.com")
    persona, perfil = await _persona(client, "inv17_w@staffya.com")
    shift_id = await _turno(client, comercio)
    inv = (await _invitar(client, comercio, shift_id, perfil)).json()
    monkeypatch.setattr(settings, "verificacion_obligatoria", True)

    resp = await client.post(f"{API}/shifts/invitations/{inv['id']}/accept", headers=persona)

    assert resp.status_code == 409
    assert "verificar tu identidad" in resp.json()["detail"]


async def test_postulantes_elegibles_en_el_panel(
    client: AsyncClient, session_factory, obligatoria
):
    comercio = await _comercio(client, "inv18_bar@staffya.com")
    persona, perfil = await _persona(client, "inv18_w@staffya.com")
    shift_id = await _turno(client, comercio)
    await client.post(f"{API}/applications/shifts/{shift_id}", headers=persona)

    [turno] = (await client.get(f"{API}/shifts/me", headers=comercio)).json()
    assert turno["pending_applicants_count"] == 1
    assert turno["eligible_applicants_count"] == 0

    await _verificar(session_factory, perfil)
    [turno] = (await client.get(f"{API}/shifts/me", headers=comercio)).json()
    assert turno["eligible_applicants_count"] == 1


async def test_sin_verificacion_obligatoria_elegibles_son_los_pendientes(client: AsyncClient):
    comercio = await _comercio(client, "inv19_bar@staffya.com")
    persona, _perfil = await _persona(client, "inv19_w@staffya.com")
    shift_id = await _turno(client, comercio)
    await client.post(f"{API}/applications/shifts/{shift_id}", headers=persona)

    [turno] = (await client.get(f"{API}/shifts/me", headers=comercio)).json()
    assert turno["pending_applicants_count"] == 1
    assert turno["eligible_applicants_count"] == 1
    # Fuera del panel del dueño no aparece.
    publico = (await client.get(f"{API}/shifts/{shift_id}", headers=persona)).json()
    assert publico["eligible_applicants_count"] is None


async def test_buscar_dice_quien_verifico(client: AsyncClient, session_factory, obligatoria):
    comercio = await _comercio(client, "inv20_bar@staffya.com")
    _h, perfil = await _persona(client, "inv20_w@staffya.com")

    [fila] = (await client.get(f"{API}/matching/search", headers=comercio)).json()
    assert fila["profile_id"] == perfil
    assert fila["identidad_verificada"] is False
    assert fila["falta_verificar"] is True


# --- Exportación y baja -----------------------------------------------------------


async def test_la_baja_borra_las_invitaciones_y_la_exportacion_las_trae(
    client: AsyncClient, session_factory
):
    comercio = await _comercio(client, "inv21_bar@staffya.com", "La Esquina")
    persona, perfil = await _persona(client, "inv21_w@staffya.com")
    shift_id = await _turno(client, comercio)
    await _invitar(client, comercio, shift_id, perfil)

    datos = (await client.get(f"{API}/auth/me/export", headers=persona)).json()
    [recibida] = datos["invitaciones_recibidas"]
    assert recibida["comercio"] == "La Esquina"
    assert recibida["estado"] == "pendiente"
    enviadas = (await client.get(f"{API}/auth/me/export", headers=comercio)).json()
    assert enviadas["invitaciones_enviadas"][0]["persona"] == "Ana Moza"

    borrar = await client.post(
        f"{API}/auth/me/delete", headers=persona, json={"password": DEFAULT_PASSWORD}
    )
    assert borrar.status_code == 204, borrar.text
    async with session_factory() as session:
        quedan = (
            await session.execute(select(func.count()).select_from(ShiftInvitationModel))
        ).scalar_one()
    assert quedan == 0


# --- Comercio suspendido (ADR-0024) ------------------------------------------


async def _cambiar_cuenta(client: AsyncClient, admin: dict, email: str, accion: str) -> None:
    users = await client.get(f"{API}/admin/users", headers=admin, params={"q": email})
    user_id = next(u["id"] for u in users.json() if u["email"] == email)
    resp = await client.post(f"{API}/admin/users/{user_id}/{accion}", headers=admin)
    assert resp.status_code == 200, resp.text


async def test_la_invitacion_de_un_comercio_suspendido_no_se_ve_ni_se_puede_aceptar(
    client: AsyncClient, session_factory
):
    """Los turnos abiertos de un comercio suspendido se ocultan (ADR-0024); su
    invitación seguía «vigente» y aceptarla dejaba a la persona confirmada en
    un turno que después no podía ni abrir."""
    comercio = await _comercio(client, "inv_susp_bar@staffya.com")
    persona, perfil = await _persona(client, "inv_susp_w@staffya.com")
    shift_id = await _turno(client, comercio)
    invitacion = (await _invitar(client, comercio, shift_id, perfil)).json()
    assert [i["status"] for i in await _mis_invitaciones(client, persona)] == ["vigente"]
    admin = await make_admin(client, session_factory, "inv_susp_admin@staffya.com")

    await _cambiar_cuenta(client, admin, "inv_susp_bar@staffya.com", "suspend")

    assert await _mis_invitaciones(client, persona) == []
    resp = await client.post(
        f"{API}/shifts/invitations/{invitacion['id']}/accept", headers=persona
    )
    assert resp.status_code == 404, resp.text
    async with session_factory() as session:
        turno = await SqlAlchemyShiftRepository(session).get_by_id(UUID(shift_id))
    assert turno.worker_profile_id is None
    assert turno.status.value == "publicado"


async def test_si_el_comercio_vuelve_a_estar_activo_la_invitacion_vuelve_a_valer(
    client: AsyncClient, session_factory
):
    """Como sus turnos abiertos: se ocultan mientras dura la suspensión, no
    se pierden."""
    comercio = await _comercio(client, "inv_react_bar@staffya.com")
    persona, perfil = await _persona(client, "inv_react_w@staffya.com")
    shift_id = await _turno(client, comercio)
    invitacion = (await _invitar(client, comercio, shift_id, perfil)).json()
    admin = await make_admin(client, session_factory, "inv_react_admin@staffya.com")
    await _cambiar_cuenta(client, admin, "inv_react_bar@staffya.com", "suspend")
    assert await _mis_invitaciones(client, persona) == []

    await _cambiar_cuenta(client, admin, "inv_react_bar@staffya.com", "activate")

    assert [i["status"] for i in await _mis_invitaciones(client, persona)] == ["vigente"]
    resp = await client.post(
        f"{API}/shifts/invitations/{invitacion['id']}/accept", headers=persona
    )
    assert resp.status_code == 200, resp.text
    assert resp.json()["status"] == "confirmado"
