"""Lugares iguales de un evento (ADR-0064): «3 mozos» son tres turnos
idénticos y postularse a uno es postularse a todos."""

from datetime import datetime, timedelta, timezone
from decimal import Decimal
from uuid import uuid4

import pytest
from httpx import AsyncClient

from app.modules.application.domain.exceptions import AlreadyAppliedError
from app.modules.application.domain.value_objects import ApplicationStatus
from app.modules.application.infrastructure.repositories import (
    SqlAlchemyShiftApplicationRepository,
)
from app.modules.shift.domain.entities import Shift
from app.modules.shift.domain.lugares_iguales import lugares_iguales
from app.modules.worker.domain.value_objects import WorkerSkill
from tests.conftest import auth_headers, count_queries

pytestmark = pytest.mark.asyncio

_API = "/api/v1"


def _turno(**cambios) -> Shift:
    inicio = datetime(2027, 3, 1, 20, tzinfo=timezone.utc)
    datos = dict(
        company_id=uuid4(),
        position=WorkerSkill.MOZO,
        quantity=1,
        start_at=inicio,
        end_at=inicio + timedelta(hours=6),
        pay_amount=Decimal("50000.00"),
        event_id=uuid4(),
    )
    return Shift(**{**datos, **cambios})


async def test_son_iguales_por_evento_puesto_horario_y_pago():
    base = _turno()
    comun = dict(event_id=base.event_id, company_id=base.company_id)
    igual = _turno(
        **comun,
        pay_amount=Decimal("50000"),
        start_at=base.start_at.replace(tzinfo=None),
        end_at=base.end_at.replace(tzinfo=None),
    )
    distintos = [
        _turno(**comun, position=WorkerSkill.BARTENDER),
        _turno(**comun, pay_amount=Decimal("60000")),
        _turno(**comun, end_at=base.end_at + timedelta(hours=1)),
        _turno(**comun, start_at=base.start_at + timedelta(hours=1)),
        _turno(),
    ]
    assert lugares_iguales(base, [base, igual, *distintos]) == [igual]
    suelto = _turno(event_id=None)
    assert lugares_iguales(suelto, [_turno(event_id=None)]) == []


# --- Escenario ---------------------------------------------------------------


async def _comercio(client: AsyncClient, email: str = "lug_emp@staffya.com") -> dict:
    headers = await auth_headers(client, "employer", email, "Salón Palermo")
    await client.post(
        f"{_API}/companies/me/profile",
        headers=headers,
        json={"name": "Salón Palermo", "city": "Palermo"},
    )
    return headers


async def _persona(client: AsyncClient, email: str) -> tuple[dict, str]:
    headers = await auth_headers(client, "worker", email, "Ana Mozo")
    profile = await client.post(
        f"{_API}/workers/me/profile", headers=headers, json={"skills": ["mozo"]}
    )
    return headers, profile.json()["id"]


async def _evento(client: AsyncClient, comercio: dict, mozos: int = 3) -> tuple[str, list[str]]:
    start = datetime.now(timezone.utc) + timedelta(days=2)
    response = await client.post(
        f"{_API}/shifts/events",
        headers=comercio,
        json={
            "name": "Aperol",
            "start_at": start.isoformat(),
            "end_at": (start + timedelta(hours=6)).isoformat(),
            "city": "Palermo",
            "latitude": -34.5875,
            "longitude": -58.43,
            "roles": [{"position": "mozo", "count": mozos, "pay_amount": "50000.00"}],
        },
    )
    assert response.status_code == 201, response.text
    body = response.json()
    return body["event_id"], [s["id"] for s in body["shifts"]]


async def _postular(client: AsyncClient, persona: dict, shift_id: str):
    return await client.post(f"{_API}/applications/shifts/{shift_id}", headers=persona)


async def _filas(client: AsyncClient, persona: dict) -> dict[str, str]:
    """shift_id → estado de sus postulaciones."""
    listed = await client.get(f"{_API}/applications/mine", headers=persona)
    return {a["shift_id"]: a["status"] for a in listed.json()}


async def _ids(client: AsyncClient, persona: dict) -> dict[str, str]:
    listed = await client.get(f"{_API}/applications/mine", headers=persona)
    return {a["shift_id"]: a["id"] for a in listed.json()}


async def _retirar(client: AsyncClient, persona: dict, shift_id: str):
    application_id = (await _ids(client, persona))[shift_id]
    return await client.post(f"{_API}/applications/{application_id}/withdraw", headers=persona)


async def _elegir(client: AsyncClient, comercio: dict, shift_id: str, profile_id: str):
    return await client.post(
        f"{_API}/shifts/{shift_id}/assign",
        headers=comercio,
        json={"worker_profile_id": profile_id},
    )


async def _accion(client: AsyncClient, headers: dict, shift_id: str, accion: str):
    response = await client.post(f"{_API}/shifts/{shift_id}/{accion}", headers=headers)
    assert response.status_code == 200, response.text
    return response


async def _confirmado(client, comercio, shift_id, persona, profile_id):
    assert (await _elegir(client, comercio, shift_id, profile_id)).status_code == 200
    await _accion(client, persona, shift_id, "confirm")


async def _avisos(client: AsyncClient, headers: dict, tipo: str) -> list[dict]:
    listed = await client.get(f"{_API}/notifications", headers=headers)
    return [n for n in listed.json() if n["type"] == tipo]


# --- 2. Postularse a uno es postularse a todos -------------------------------


async def test_postularse_a_uno_vale_para_todos_con_un_solo_aviso(client: AsyncClient):
    comercio = await _comercio(client)
    ana, _ = await _persona(client, "lug_ana@staffya.com")
    _, lugares = await _evento(client, comercio)

    response = await _postular(client, ana, lugares[1])

    assert response.status_code == 201, response.text
    assert response.json()["shift_id"] == lugares[1]
    assert await _filas(client, ana) == {s: "pendiente" for s in lugares}
    assert len(await _avisos(client, comercio, "new_applicant")) == 1


async def test_postularse_dos_veces_al_grupo_no_duplica(client: AsyncClient):
    comercio = await _comercio(client)
    ana, _ = await _persona(client, "lug_ana@staffya.com")
    _, lugares = await _evento(client, comercio)
    await _postular(client, ana, lugares[0])

    otra_vez = await _postular(client, ana, lugares[2])

    assert otra_vez.status_code == 409
    assert otra_vez.json()["detail"]["code"] == "ya_postulado"
    assert len(await _filas(client, ana)) == 3
    assert len(await _avisos(client, comercio, "new_applicant")) == 1


async def test_con_el_pedido_cerrado_vale_para_el_hermano_abierto(client: AsyncClient):
    comercio = await _comercio(client)
    ana, _ = await _persona(client, "lug_ana@staffya.com")
    _, otra_id = await _persona(client, "lug_otra@staffya.com")
    _, lugares = await _evento(client, comercio)
    assert (await _elegir(client, comercio, lugares[0], otra_id)).status_code == 200

    response = await _postular(client, ana, lugares[0])

    assert response.status_code == 201, response.text
    assert response.json()["shift_id"] in lugares[1:]
    assert await _filas(client, ana) == {s: "pendiente" for s in lugares[1:]}


async def test_sin_ningun_lugar_abierto_es_el_404_de_siempre(client: AsyncClient):
    comercio = await _comercio(client)
    ana, _ = await _persona(client, "lug_ana@staffya.com")
    event_id, lugares = await _evento(client, comercio, mozos=2)
    await client.post(f"{_API}/shifts/events/{event_id}/cancel", headers=comercio)

    assert (await _postular(client, ana, lugares[0])).status_code == 404


async def test_un_lugar_donde_ya_no_puede_volver_se_saltea(client: AsyncClient):
    comercio = await _comercio(client)
    ana, ana_id = await _persona(client, "lug_ana@staffya.com")
    _, lugares = await _evento(client, comercio)
    await _postular(client, ana, lugares[0])
    assert (await _elegir(client, comercio, lugares[0], ana_id)).status_code == 200
    await _accion(client, ana, lugares[0], "reject")

    response = await _postular(client, ana, lugares[0])

    assert response.status_code == 201, response.text
    filas = await _filas(client, ana)
    assert filas[lugares[0]] == "desasignada"
    assert [filas[s] for s in lugares[1:]] == ["pendiente", "pendiente"]


# --- 3. Retirar es retirar de todos ------------------------------------------


async def test_retirar_retira_de_todos(client: AsyncClient):
    comercio = await _comercio(client)
    ana, _ = await _persona(client, "lug_ana@staffya.com")
    _, lugares = await _evento(client, comercio)
    await _postular(client, ana, lugares[0])

    response = await _retirar(client, ana, lugares[1])

    assert response.status_code == 200, response.text
    assert await _filas(client, ana) == {s: "retirada" for s in lugares}


async def test_retirar_tambien_la_rechazada_que_si_no_volveria(client: AsyncClient):
    comercio = await _comercio(client)
    ana, _ = await _persona(client, "lug_ana@staffya.com")
    beto, beto_id = await _persona(client, "lug_beto@staffya.com")
    _, lugares = await _evento(client, comercio)
    await _postular(client, ana, lugares[0])
    await _postular(client, beto, lugares[0])
    # Eligen a Beto en el primero: la fila de Ana ahí queda rechazada.
    assert (await _elegir(client, comercio, lugares[0], beto_id)).status_code == 200
    assert (await _filas(client, ana))[lugares[0]] == "rechazada"

    await _retirar(client, ana, lugares[1])
    await _accion(client, beto, lugares[0], "reject")

    assert await _filas(client, ana) == {s: "retirada" for s in lugares}


async def test_retirar_la_pedida_ya_rechazada_si_queda_otra_pendiente(client: AsyncClient):
    comercio = await _comercio(client)
    ana, _ = await _persona(client, "lug_ana@staffya.com")
    _, beto_id = await _persona(client, "lug_beto@staffya.com")
    _, lugares = await _evento(client, comercio)
    await _postular(client, ana, lugares[0])
    assert (await _elegir(client, comercio, lugares[0], beto_id)).status_code == 200

    response = await _retirar(client, ana, lugares[0])

    assert response.status_code == 200, response.text
    assert await _filas(client, ana) == {s: "retirada" for s in lugares}


# --- 4. Quien consigue o deja un lugar no figura en los otros ----------------


async def test_confirmar_uno_la_baja_de_los_otros_sin_aviso(client: AsyncClient):
    comercio = await _comercio(client)
    ana, ana_id = await _persona(client, "lug_ana@staffya.com")
    _, lugares = await _evento(client, comercio)
    await _postular(client, ana, lugares[0])

    await _confirmado(client, comercio, lugares[0], ana, ana_id)

    assert await _filas(client, ana) == {
        lugares[0]: "aceptada",
        lugares[1]: "retirada",
        lugares[2]: "retirada",
    }
    assert await _avisos(client, ana, "applications_withdrawn") == []
    # Y no puede volver a anotarse en otro lugar del grupo.
    assert (await _postular(client, ana, lugares[1])).status_code == 409


async def test_confirmar_uno_y_reabrir_otro_no_la_devuelve(client: AsyncClient):
    comercio = await _comercio(client)
    ana, ana_id = await _persona(client, "lug_ana@staffya.com")
    beto, beto_id = await _persona(client, "lug_beto@staffya.com")
    _, lugares = await _evento(client, comercio)
    await _postular(client, ana, lugares[0])
    # Beto toma el segundo y Ana, con la fila rechazada ahí, confirma el primero.
    assert (await _elegir(client, comercio, lugares[1], beto_id)).status_code == 200
    await _confirmado(client, comercio, lugares[0], ana, ana_id)

    await _accion(client, beto, lugares[1], "reject")

    assert (await _filas(client, ana))[lugares[1]] == "retirada"


@pytest.mark.parametrize("accion", ["reject", "worker-cancel"])
async def test_rechazar_o_cancelar_la_baja_de_los_otros(client: AsyncClient, accion: str):
    comercio = await _comercio(client)
    ana, ana_id = await _persona(client, "lug_ana@staffya.com")
    _, lugares = await _evento(client, comercio)
    await _postular(client, ana, lugares[0])
    assert (await _elegir(client, comercio, lugares[0], ana_id)).status_code == 200
    if accion == "worker-cancel":
        await _accion(client, ana, lugares[0], "confirm")

    await _accion(client, ana, lugares[0], accion)

    assert await _filas(client, ana) == {
        lugares[0]: "desasignada",
        lugares[1]: "retirada",
        lugares[2]: "retirada",
    }


async def test_si_el_comercio_deja_de_esperarla_sigue_en_los_otros(client: AsyncClient):
    comercio = await _comercio(client)
    ana, ana_id = await _persona(client, "lug_ana@staffya.com")
    _, lugares = await _evento(client, comercio)
    await _postular(client, ana, lugares[0])
    assert (await _elegir(client, comercio, lugares[0], ana_id)).status_code == 200

    await _accion(client, comercio, lugares[0], "unassign")

    filas = await _filas(client, ana)
    assert [filas[s] for s in lugares[1:]] == ["pendiente", "pendiente"]


async def test_aceptar_una_invitacion_tambien_la_baja_de_los_otros(client: AsyncClient):
    comercio = await _comercio(client)
    ana, ana_id = await _persona(client, "lug_ana@staffya.com")
    _, lugares = await _evento(client, comercio)
    invitada = await client.post(
        f"{_API}/shifts/{lugares[0]}/invitations",
        headers=comercio,
        json={"worker_profile_id": ana_id},
    )
    assert invitada.status_code == 201, invitada.text
    await _postular(client, ana, lugares[1])

    voy = await client.post(
        f"{_API}/shifts/invitations/{invitada.json()['id']}/accept", headers=ana
    )

    assert voy.status_code == 200, voy.text
    filas = await _filas(client, ana)
    assert [filas[s] for s in lugares[1:]] == ["retirada", "retirada"]


# --- 5. No se elige dos veces ------------------------------------------------


@pytest.mark.parametrize("confirma", [False, True])
async def test_no_se_la_elige_para_dos_lugares_iguales(client: AsyncClient, confirma: bool):
    comercio = await _comercio(client)
    ana, ana_id = await _persona(client, "lug_ana@staffya.com")
    _, lugares = await _evento(client, comercio)
    await _postular(client, ana, lugares[0])
    assert (await _elegir(client, comercio, lugares[0], ana_id)).status_code == 200
    if confirma:
        await _accion(client, ana, lugares[0], "confirm")

    otra_vez = await _elegir(client, comercio, lugares[1], ana_id)

    assert otra_vez.status_code == 409, otra_vez.text
    turno = await client.get(f"{_API}/shifts/{lugares[1]}", headers=comercio)
    assert turno.json()["worker_profile_id"] is None


async def test_tampoco_se_la_invita_a_otro_lugar_igual(client: AsyncClient):
    comercio = await _comercio(client)
    _, ana_id = await _persona(client, "lug_ana@staffya.com")
    _, lugares = await _evento(client, comercio)
    assert (await _elegir(client, comercio, lugares[0], ana_id)).status_code == 200

    invitada = await client.post(
        f"{_API}/shifts/{lugares[1]}/invitations",
        headers=comercio,
        json={"worker_profile_id": ana_id},
    )

    assert invitada.status_code == 409, invitada.text


# --- 6. Al reabrirse un lugar entra quien sigue en carrera -------------------


async def test_al_reabrir_entra_quien_se_postulo_cuando_ese_lugar_estaba_tomado(
    client: AsyncClient,
):
    comercio = await _comercio(client)
    ana, _ = await _persona(client, "lug_ana@staffya.com")
    beto, beto_id = await _persona(client, "lug_beto@staffya.com")
    _, lugares = await _evento(client, comercio)
    assert (await _elegir(client, comercio, lugares[0], beto_id)).status_code == 200
    await _postular(client, ana, lugares[1])
    assert lugares[0] not in await _filas(client, ana)

    await _accion(client, beto, lugares[0], "reject")

    assert (await _filas(client, ana))[lugares[0]] == "pendiente"
    # Beto, que lo dejó, no vuelve a figurar en ninguno.
    assert await _filas(client, beto) == {lugares[0]: "desasignada"}


async def test_al_reabrir_se_reactiva_la_retirada(client: AsyncClient):
    comercio = await _comercio(client)
    ana, _ = await _persona(client, "lug_ana@staffya.com")
    beto, beto_id = await _persona(client, "lug_beto@staffya.com")
    _, lugares = await _evento(client, comercio)
    await _postular(client, ana, lugares[0])
    await _retirar(client, ana, lugares[0])
    assert (await _elegir(client, comercio, lugares[0], beto_id)).status_code == 200
    # Vuelve con el primero tomado: su fila ahí sigue retirada.
    await _postular(client, ana, lugares[1])
    assert (await _filas(client, ana))[lugares[0]] == "retirada"

    await _accion(client, beto, lugares[0], "reject")

    assert (await _filas(client, ana))[lugares[0]] == "pendiente"


# --- 7. Cancelar no repite avisos --------------------------------------------


async def test_cancelar_un_lugar_no_avisa_a_quien_sigue_en_otro(client: AsyncClient):
    comercio = await _comercio(client)
    ana, _ = await _persona(client, "lug_ana@staffya.com")
    _, lugares = await _evento(client, comercio, mozos=2)
    await _postular(client, ana, lugares[0])

    await _accion(client, comercio, lugares[0], "cancel")
    assert await _avisos(client, ana, "applied_shift_cancelled") == []

    await _accion(client, comercio, lugares[1], "cancel")
    assert len(await _avisos(client, ana, "applied_shift_cancelled")) == 1


async def test_cancelar_el_evento_avisa_una_vez_por_persona(client: AsyncClient):
    comercio = await _comercio(client)
    ana, _ = await _persona(client, "lug_ana@staffya.com")
    event_id, lugares = await _evento(client, comercio)
    # Aunque toque «Postularme» en los tres (ya figura: 409), queda en los tres.
    for lugar in lugares:
        await _postular(client, ana, lugar)
    assert len(await _filas(client, ana)) == 3

    response = await client.post(f"{_API}/shifts/events/{event_id}/cancel", headers=comercio)

    assert response.status_code == 200, response.text
    assert len(await _avisos(client, ana, "applied_shift_cancelled")) == 1


# --- 8. Cuántos lugares hay --------------------------------------------------


async def _feed(client: AsyncClient, persona: dict) -> dict[str, int | None]:
    response = await client.get(f"{_API}/shifts/feed?scope=all", headers=persona)
    assert response.status_code == 200, response.text
    return {s["id"]: s["equal_places_open"] for s in response.json()}


async def test_el_listado_y_el_detalle_dicen_cuantos_lugares_hay(
    client: AsyncClient, session_factory
):
    comercio = await _comercio(client)
    ana, _ = await _persona(client, "lug_ana@staffya.com")
    _, beto_id = await _persona(client, "lug_beto@staffya.com")
    _, lugares = await _evento(client, comercio)
    assert (await _elegir(client, comercio, lugares[0], beto_id)).status_code == 200

    assert await _feed(client, ana) == {s: 2 for s in lugares[1:]}
    detalle = await client.get(f"{_API}/shifts/{lugares[1]}", headers=ana)
    assert detalle.json()["equal_places_open"] == 2

    # Uno con otro pago deja de ser igual a los demás.
    turno = (await client.get(f"{_API}/shifts/{lugares[1]}", headers=comercio)).json()
    editado = await client.put(
        f"{_API}/shifts/{lugares[1]}",
        headers=comercio,
        json={
            **{k: turno[k] for k in ("position", "quantity", "start_at", "end_at", "city")},
            "latitude": turno["latitude"],
            "longitude": turno["longitude"],
            "title": turno["title"],
            "pay_amount": "60000.00",
        },
    )
    assert editado.status_code == 200, editado.text
    assert await _feed(client, ana) == {lugares[1]: 1, lugares[2]: 1}


async def test_los_lugares_del_listado_salen_de_una_sola_consulta(
    client: AsyncClient, session_factory
):
    comercio = await _comercio(client)
    ana, _ = await _persona(client, "lug_ana@staffya.com")
    await _evento(client, comercio, mozos=2)
    with count_queries(session_factory) as uno:
        await _feed(client, ana)
    await _evento(client, comercio, mozos=3)
    await _evento(client, comercio, mozos=3)
    with count_queries(session_factory) as tres:
        assert sorted((await _feed(client, ana)).values()) == [2, 2, 3, 3, 3, 3, 3, 3]

    assert tres["n"] == uno["n"]


@pytest.mark.parametrize("confirma", [True, False])
async def test_pedir_el_lugar_que_ya_es_suyo_no_la_vuelve_a_anotar(
    client: AsyncClient, confirma: bool
):
    """Pantalla vieja: «Postularme» sobre el mismo lugar que ya tiene."""
    comercio = await _comercio(client)
    ana, ana_id = await _persona(client, "lug_ana@staffya.com")
    _, lugares = await _evento(client, comercio)
    if confirma:
        await _postular(client, ana, lugares[0])
        await _confirmado(client, comercio, lugares[0], ana, ana_id)
    else:
        # Elegida sin haberse postulado y todavía sin contestar.
        assert (await _elegir(client, comercio, lugares[0], ana_id)).status_code == 200
    antes = await _filas(client, ana)
    avisos = len(await _avisos(client, comercio, "new_applicant"))

    response = await _postular(client, ana, lugares[0])

    assert response.status_code == 409, response.text
    assert response.json()["detail"]["code"] == "ya_postulado"
    assert await _filas(client, ana) == antes
    assert len(await _avisos(client, comercio, "new_applicant")) == avisos


async def test_quien_ya_recibio_la_cancelacion_no_revive_en_otro_lugar(client: AsyncClient):
    comercio = await _comercio(client)
    ana, _ = await _persona(client, "lug_ana@staffya.com")
    beto, beto_id = await _persona(client, "lug_beto@staffya.com")
    _, lugares = await _evento(client, comercio, mozos=2)
    assert (await _elegir(client, comercio, lugares[1], beto_id)).status_code == 200
    await _postular(client, ana, lugares[0])
    await _accion(client, comercio, lugares[0], "cancel")
    assert len(await _avisos(client, ana, "applied_shift_cancelled")) == 1

    await _accion(client, beto, lugares[1], "reject")

    assert await _filas(client, ana) == {lugares[0]: "rechazada"}


@pytest.mark.parametrize("error", [AlreadyAppliedError("x"), RuntimeError("base caída")])
async def test_si_falla_al_anotar_a_alguien_la_reapertura_sigue_entera(
    client: AsyncClient, monkeypatch: pytest.MonkeyPatch, error: Exception
):
    comercio = await _comercio(client)
    beto, beto_id = await _persona(client, "lug_beto@staffya.com")
    ana, _ = await _persona(client, "lug_ana@staffya.com")
    carla, _ = await _persona(client, "lug_carla@staffya.com")
    _, lugares = await _evento(client, comercio)
    await _confirmado(client, comercio, lugares[0], beto, beto_id)
    await _postular(client, ana, lugares[1])
    await _postular(client, carla, lugares[1])
    avisos = len((await client.get(f"{_API}/notifications", headers=comercio)).json())
    anotar = SqlAlchemyShiftApplicationRepository.add
    fallos = []

    async def falla_la_primera(self, application):
        # Sólo las altas pendientes: la marca «desasignada» de Beto pasa.
        if application.status == ApplicationStatus.PENDIENTE and not fallos:
            fallos.append(application)
            raise error
        return await anotar(self, application)

    monkeypatch.setattr(SqlAlchemyShiftApplicationRepository, "add", falla_la_primera)
    # Que esta cancelación pese: así se ve que el paso posterior se hizo.
    monkeypatch.setattr(
        "app.modules.shift.application.services.cancelacion_sin_peso", lambda *_: False
    )

    await _accion(client, beto, lugares[0], "worker-cancel")

    assert len(fallos) == 1
    anotadas = [lugares[0] in await _filas(client, p) for p in (ana, carla)]
    assert sorted(anotadas) == [False, True]
    # El aviso al comercio y la cancelación en la reputación no se saltean.
    assert len((await client.get(f"{_API}/notifications", headers=comercio)).json()) > avisos
    perfil = await client.get(f"{_API}/workers/me/profile", headers=beto)
    assert perfil.json()["cancellations"] == 1
