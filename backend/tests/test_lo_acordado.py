"""Lo acordado no cambia por atrás (decisión de Julieta, 2026-12-24).

Una vez publicado, el pago sólo puede subir, se haya postulado alguien o no:
para corregirlo se cancela y se publica otro, sin costo para el comercio. Y un
sí («Voy», «Confirmar») vale para el horario y el pago que la persona tenía en
pantalla. Antes, a quien tenía una invitación sin contestar le podían bajar el
pago sin avisarle y su «Voy» la dejaba confirmada por el pago nuevo."""

from datetime import datetime, timedelta

import pytest
from httpx import AsyncClient

from tests.test_invitaciones import (
    API,
    _avisos,
    _comercio,
    _invitar,
    _mis_invitaciones,
    _persona,
    _turno,
)

pytestmark = pytest.mark.asyncio

CAMPOS = (
    "position", "quantity", "start_at", "end_at", "pay_amount", "currency", "tips", "meal",
    "dress_code", "urgent", "address", "city", "latitude", "longitude", "title", "description",
)


async def _leer(client: AsyncClient, headers: dict, shift_id: str) -> dict:
    return (await client.get(f"{API}/shifts/{shift_id}", headers=headers)).json()


async def _editar(client: AsyncClient, comercio: dict, shift_id: str, **cambios):
    """Como la pantalla: manda el turno entero, con lo que cambió."""
    turno = await _leer(client, comercio, shift_id)
    return await client.put(
        f"{API}/shifts/{shift_id}", headers=comercio, json={**{c: turno[c] for c in CAMPOS}, **cambios}
    )


def _mas_tarde(turno: dict, horas: int = 3) -> dict:
    corrido = timedelta(hours=horas)
    return {
        campo: (datetime.fromisoformat(turno[campo]) + corrido).isoformat()
        for campo in ("start_at", "end_at")
    }


def _visto(turno: dict) -> dict:
    """Lo que la app manda con el sí: lo que la persona tenía en pantalla."""
    return {campo: turno[campo] for campo in ("start_at", "end_at", "pay_amount")}


async def _voy(client: AsyncClient, persona: dict, invitacion: dict, visto: dict | None):
    return await client.post(
        f"{API}/shifts/invitations/{invitacion['id']}/accept", headers=persona, json=visto
    )


async def _de_tipo(client: AsyncClient, persona: dict, tipo: str) -> list[dict]:
    return [a for a in await _avisos(client, persona) if a["type"] == tipo]


# --- Lo publicado sólo puede mejorar -------------------------------------------


@pytest.mark.parametrize("con_postulante", [False, True])
async def test_publicado_el_pago_no_baja_y_si_sube(client: AsyncClient, con_postulante: bool):
    comercio = await _comercio(client, "acuerdo_emp1@staffya.com")
    persona, _ = await _persona(client, "acuerdo_w1@staffya.com")
    shift_id = await _turno(client, comercio)
    if con_postulante:
        await client.post(f"{API}/applications/shifts/{shift_id}", headers=persona)

    baja = await _editar(client, comercio, shift_id, pay_amount="69999.99")
    assert baja.status_code == 400
    assert "sólo puede subir" in baja.json()["detail"]
    assert (await _leer(client, comercio, shift_id))["pay_amount"] == "70000.00"

    sube = await _editar(client, comercio, shift_id, pay_amount="80000.00")
    assert sube.status_code == 200, sube.text
    # Y desde ahí tampoco vuelve al de antes.
    assert (await _editar(client, comercio, shift_id, pay_amount="70000.00")).status_code == 400


async def test_un_turno_que_volvio_a_buscar_tampoco_baja_el_pago(client: AsyncClient):
    comercio = await _comercio(client, "acuerdo_emp2@staffya.com")
    persona, perfil = await _persona(client, "acuerdo_w2@staffya.com")
    shift_id = await _turno(client, comercio)
    await client.post(
        f"{API}/shifts/{shift_id}/assign", headers=comercio, json={"worker_profile_id": perfil}
    )
    await client.post(f"{API}/shifts/{shift_id}/unassign", headers=comercio)

    assert (await _editar(client, comercio, shift_id, pay_amount="40000.00")).status_code == 400


async def test_un_borrador_se_corrige_libremente(client: AsyncClient):
    """No lo leyó nadie. Es también lo que hace el asistente de publicar cuando
    la persona vuelve atrás y corrige antes de publicar."""
    comercio = await _comercio(client, "acuerdo_emp3@staffya.com")
    molde = await _leer(client, comercio, await _turno(client, comercio))
    creado = await client.post(
        f"{API}/shifts",
        headers=comercio,
        json={**{c: molde[c] for c in CAMPOS}, "tips": True, "meal": True},
    )
    assert creado.status_code == 201, creado.text

    r = await _editar(
        client, comercio, creado.json()["id"], pay_amount="50000.00", tips=False, meal=False
    )

    assert r.status_code == 200, r.text
    assert r.json()["pay_amount"] == "50000.00"


@pytest.mark.parametrize("campo", ["tips", "meal"])
async def test_las_propinas_y_la_comida_se_pueden_sumar_pero_no_sacar(
    client: AsyncClient, campo: str
):
    comercio = await _comercio(client, "acuerdo_emp4@staffya.com")
    shift_id = await _turno(client, comercio)

    assert (await _editar(client, comercio, shift_id, **{campo: True})).status_code == 200
    saca = await _editar(client, comercio, shift_id, **{campo: False})

    assert saca.status_code == 400
    assert "no se pueden sacar" in saca.json()["detail"]


async def test_rehacer_el_turno_no_le_cuesta_nada_al_comercio(client: AsyncClient):
    """Es lo que promete la pantalla: ni el plan ni la reputación."""
    comercio = await _comercio(client, "acuerdo_emp5@staffya.com")
    persona, _ = await _persona(client, "acuerdo_w5@staffya.com")
    shift_id = await _turno(client, comercio)
    await client.post(f"{API}/applications/shifts/{shift_id}", headers=persona)

    cancelado = await client.post(f"{API}/shifts/{shift_id}/cancel", headers=comercio)
    await _turno(client, comercio)

    assert cancelado.status_code == 200, cancelado.text
    plan = (await client.get(f"{API}/subscription", headers=comercio)).json()
    assert plan["turnos_usados_mes"] == 0
    perfil = (await client.get(f"{API}/companies/me/profile", headers=comercio)).json()
    assert perfil["late_cancellations"] == 0
    # Quien se había postulado se entera.
    assert len(await _de_tipo(client, persona, "applied_shift_cancelled")) == 1


# --- Con gente postulada o invitada, el lugar tampoco cambia -----------------------

OTRO_LUGAR = {"address": "Av. Mitre 5000", "city": "Avellaneda", "latitude": -34.67, "longitude": -58.35}


@pytest.mark.parametrize("como", ["postuladas", "invitadas"])
async def test_con_gente_no_se_cambia_el_lugar_ni_el_puesto(client: AsyncClient, como: str):
    comercio = await _comercio(client, "acuerdo_emp6@staffya.com")
    persona, perfil = await _persona(client, "acuerdo_w6@staffya.com")
    shift_id = await _turno(client, comercio)
    if como == "postuladas":
        await client.post(f"{API}/applications/shifts/{shift_id}", headers=persona)
    else:
        assert (await _invitar(client, comercio, shift_id, perfil)).status_code == 201

    lugar = await _editar(client, comercio, shift_id, **OTRO_LUGAR)
    assert lugar.status_code == 400
    assert lugar.json()["detail"].startswith(f"Ya hay personas {como}: no se puede cambiar el lugar.")
    puesto = await _editar(client, comercio, shift_id, position="bartender")
    assert puesto.status_code == 400
    assert "no se puede cambiar el puesto" in puesto.json()["detail"]

    quedo = await _leer(client, comercio, shift_id)
    assert (quedo["city"], quedo["position"]) == ("Palermo", "mozo")


async def test_con_el_mismo_lugar_se_puede_editar_lo_demas(client: AsyncClient):
    """Las coordenadas vuelven de la base iguales a como se mandaron: guardar
    otra cosa no puede confundirse con un cambio de lugar."""
    comercio = await _comercio(client, "acuerdo_emp7@staffya.com")
    persona, _ = await _persona(client, "acuerdo_w7@staffya.com")
    shift_id = await _turno(client, comercio)
    exacto = {"address": "Gorriti 4567 ", "latitude": -34.588123456789, "longitude": -58.430987654321}
    assert (await _editar(client, comercio, shift_id, **exacto)).status_code == 200
    await client.post(f"{API}/applications/shifts/{shift_id}", headers=persona)

    r = await _editar(client, comercio, shift_id, dress_code="Camisa negra")

    assert r.status_code == 200, r.text


# --- Invitaciones sin contestar --------------------------------------------------


async def test_si_cambia_el_horario_se_le_avisa_a_quien_tiene_una_invitacion(client: AsyncClient):
    comercio = await _comercio(client, "acuerdo_emp8@staffya.com")
    espera, p_espera = await _persona(client, "acuerdo_w8a@staffya.com", "Ana Moza")
    dijo_no, p_no = await _persona(client, "acuerdo_w8b@staffya.com", "Beto Mozo")
    shift_id = await _turno(client, comercio)
    for perfil in (p_espera, p_no):
        assert (await _invitar(client, comercio, shift_id, perfil)).status_code == 201
    [de_beto] = await _mis_invitaciones(client, dijo_no)
    await client.post(f"{API}/shifts/invitations/{de_beto['id']}/decline", headers=dijo_no)
    turno = await _leer(client, comercio, shift_id)
    # La pantalla de editar lo anticipa con este dato.
    assert turno["invitations_waiting_count"] == 1

    r = await _editar(client, comercio, shift_id, **_mas_tarde(turno))

    assert r.status_code == 200, r.text
    [nuevo] = [
        a
        for a in await _de_tipo(client, espera, "shift_invitation")
        if a["title"] == "Cambió el turno al que te invitaron"
    ]
    assert "paga $70.000" in nuevo["message"] and "¿Vas?" in nuevo["message"]
    [invitacion] = await _mis_invitaciones(client, espera)
    assert nuevo["link"].endswith(f"#invitacion-{invitacion['id']}")
    assert invitacion["status"] == "vigente"
    # A quien ya dijo que no, no se le insiste ni se le revive la invitación.
    assert len(await _de_tipo(client, dijo_no, "shift_invitation")) == 1
    assert [i["status"] for i in await _mis_invitaciones(client, dijo_no)] == ["rechazada"]


async def test_el_plazo_para_contestar_arranca_de_nuevo_con_el_cambio(
    client: AsyncClient, session_factory
):
    from sqlalchemy import update

    from app.modules.shift.infrastructure.models import ShiftInvitationModel

    comercio = await _comercio(client, "acuerdo_emp9@staffya.com")
    persona, perfil = await _persona(client, "acuerdo_w9@staffya.com")
    shift_id = await _turno(client, comercio)
    await _invitar(client, comercio, shift_id, perfil)
    [original] = await _mis_invitaciones(client, persona)
    # Le quedaban dos minutos.
    async with session_factory() as session:
        por_vencer = datetime.fromisoformat(original["created_at"]) + timedelta(minutes=2)
        await session.execute(update(ShiftInvitationModel).values(expires_at=por_vencer))
        await session.commit()

    await _editar(client, comercio, shift_id, **_mas_tarde(await _leer(client, comercio, shift_id)))

    [ahora] = await _mis_invitaciones(client, persona)
    vence = datetime.fromisoformat(ahora["expires_at"])
    assert vence >= datetime.fromisoformat(original["expires_at"]) - timedelta(seconds=5)


async def test_subir_el_pago_o_la_vestimenta_no_molesta_a_quien_tiene_una_invitacion(
    client: AsyncClient,
):
    comercio = await _comercio(client, "acuerdo_emp10@staffya.com")
    persona, perfil = await _persona(client, "acuerdo_w10@staffya.com")
    shift_id = await _turno(client, comercio)
    await _invitar(client, comercio, shift_id, perfil)

    r = await _editar(client, comercio, shift_id, pay_amount="80000.00", dress_code="Negro")

    assert r.status_code == 200, r.text
    assert len(await _de_tipo(client, persona, "shift_invitation")) == 1


async def test_quien_se_postulo_y_ademas_tiene_invitacion_recibe_un_solo_aviso(client: AsyncClient):
    comercio = await _comercio(client, "acuerdo_emp11@staffya.com")
    persona, perfil = await _persona(client, "acuerdo_w11@staffya.com")
    shift_id = await _turno(client, comercio)
    await _invitar(client, comercio, shift_id, perfil)
    postulada = await client.post(f"{API}/applications/shifts/{shift_id}", headers=persona)
    assert postulada.status_code == 201, postulada.text

    await _editar(client, comercio, shift_id, **_mas_tarde(await _leer(client, comercio, shift_id)))

    assert len(await _de_tipo(client, persona, "shift_invitation")) == 2  # la original y el cambio
    assert await _de_tipo(client, persona, "applied_shift_changed") == []


# --- Un sí vale para lo que se vio -------------------------------------------------


async def test_voy_a_un_horario_que_cambio_no_confirma_y_deja_decidir_de_nuevo(client: AsyncClient):
    comercio = await _comercio(client, "acuerdo_emp12@staffya.com")
    persona, perfil = await _persona(client, "acuerdo_w12@staffya.com")
    shift_id = await _turno(client, comercio)
    await _invitar(client, comercio, shift_id, perfil)
    [vieja] = await _mis_invitaciones(client, persona)
    await _editar(client, comercio, shift_id, **_mas_tarde(vieja["shift"]))

    r = await _voy(client, persona, vieja, _visto(vieja["shift"]))

    assert r.status_code == 409
    assert r.json()["detail"]["code"] == "turno_cambio"
    turno = await _leer(client, comercio, shift_id)
    assert turno["worker_profile_id"] is None and turno["status"] in ("publicado", "buscando_personal")
    # La invitación sigue en pie: mira cómo quedó y contesta.
    [nueva] = await _mis_invitaciones(client, persona)
    assert nueva["status"] == "vigente"
    assert nueva["shift"]["start_at"] != vieja["shift"]["start_at"]
    si = await _voy(client, persona, nueva, _visto(nueva["shift"]))
    assert si.status_code == 200, si.text
    assert si.json()["status"] == "confirmado"


async def test_si_el_pago_subio_mientras_lo_miraba_el_voy_vale(client: AsyncClient):
    comercio = await _comercio(client, "acuerdo_emp13@staffya.com")
    persona, perfil = await _persona(client, "acuerdo_w13@staffya.com")
    shift_id = await _turno(client, comercio)
    await _invitar(client, comercio, shift_id, perfil)
    [invitacion] = await _mis_invitaciones(client, persona)
    await _editar(client, comercio, shift_id, pay_amount="80000.00")

    r = await _voy(client, persona, invitacion, _visto(invitacion["shift"]))

    assert r.status_code == 200, r.text
    assert r.json()["pay_amount"] == "80000.00"


async def test_nadie_queda_confirmado_por_menos_de_lo_que_vio(client: AsyncClient, session_factory):
    """El candado es doble: aunque el pago bajara por otro camino (una
    corrección a mano en la base), el «Voy» no lo toma."""
    from decimal import Decimal

    from sqlalchemy import update

    from app.modules.shift.infrastructure.models import ShiftModel

    comercio = await _comercio(client, "acuerdo_emp14@staffya.com")
    persona, perfil = await _persona(client, "acuerdo_w14@staffya.com")
    shift_id = await _turno(client, comercio)
    await _invitar(client, comercio, shift_id, perfil)
    [invitacion] = await _mis_invitaciones(client, persona)
    async with session_factory() as session:
        await session.execute(update(ShiftModel).values(pay_amount=Decimal("40000.00")))
        await session.commit()

    r = await _voy(client, persona, invitacion, _visto(invitacion["shift"]))

    assert r.status_code == 409
    assert (await _leer(client, comercio, shift_id))["worker_profile_id"] is None


async def test_una_app_anterior_que_no_manda_lo_que_vio_sigue_andando(client: AsyncClient):
    comercio = await _comercio(client, "acuerdo_emp15@staffya.com")
    persona, perfil = await _persona(client, "acuerdo_w15@staffya.com")
    shift_id = await _turno(client, comercio)
    await _invitar(client, comercio, shift_id, perfil)
    [invitacion] = await _mis_invitaciones(client, persona)

    r = await client.post(f"{API}/shifts/invitations/{invitacion['id']}/accept", headers=persona)

    assert r.status_code == 200, r.text


async def test_confirmar_un_turno_que_cambio_desde_la_primera_eleccion(client: AsyncClient):
    """La eligen, la sueltan, cambian el horario y la vuelven a elegir: con la
    pantalla vieja abierta, «Confirmar» no la compromete con el horario nuevo."""
    comercio = await _comercio(client, "acuerdo_emp16@staffya.com")
    persona, perfil = await _persona(client, "acuerdo_w16@staffya.com")
    shift_id = await _turno(client, comercio)
    elegir = dict(headers=comercio, json={"worker_profile_id": perfil})
    await client.post(f"{API}/shifts/{shift_id}/assign", **elegir)
    en_pantalla = await _leer(client, persona, shift_id)
    await client.post(f"{API}/shifts/{shift_id}/unassign", headers=comercio)
    assert (await _editar(client, comercio, shift_id, **_mas_tarde(en_pantalla))).status_code == 200
    assert (await client.post(f"{API}/shifts/{shift_id}/assign", **elegir)).status_code == 200

    r = await client.post(
        f"{API}/shifts/{shift_id}/confirm", headers=persona, json=_visto(en_pantalla)
    )
    assert r.status_code == 409
    assert r.json()["detail"]["code"] == "turno_cambio"

    al_dia = await _leer(client, persona, shift_id)
    assert al_dia["status"] == "asignado"
    si = await client.post(f"{API}/shifts/{shift_id}/confirm", headers=persona, json=_visto(al_dia))
    assert si.status_code == 200, si.text


async def test_te_eligieron_dice_el_horario_y_el_pago(client: AsyncClient):
    comercio = await _comercio(client, "acuerdo_emp17@staffya.com")
    persona, perfil = await _persona(client, "acuerdo_w17@staffya.com")
    shift_id = await _turno(client, comercio)
    await client.post(
        f"{API}/shifts/{shift_id}/assign", headers=comercio, json={"worker_profile_id": perfil}
    )

    [aviso] = await _de_tipo(client, persona, "shift_assigned")

    assert "Paga $70.000." in aviso["message"]
    assert ", de " in aviso["message"] and " a " in aviso["message"]
