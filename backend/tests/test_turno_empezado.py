"""Un turno que ya empezó (hallazgo A1 de la auditoría antes de la beta).

Antes, quien tenía un turno guardado o abierto de antes se podía postular
aunque hubiera empezado hacía horas: el turno seguía «abierto» hasta que la
pasada de «no cubierto» lo cerraba. La persona se ilusionaba y el comercio
recibía a alguien que ya no llegaba.

La regla: un turno se ofrece y acepta postulaciones hasta `TOLERANCIA_INICIO`
(cinco minutos) después del inicio, que es el mismo margen con el que se deja
publicar un turno que acaba de empezar. Pasado ese rato contesta «ya empezó».
"""

from datetime import datetime, timedelta, timezone

import pytest
from httpx import AsyncClient

from app.modules.shift.domain.entities import Shift
from app.modules.shift.domain.schedule import TOLERANCIA_INICIO
from app.modules.shift.domain.value_objects import ShiftStatus
from tests.conftest import auth_headers, make_admin


API = "/api/v1"
RELOJ = "app.modules.application.application.services._ahora"


def _iso(value: datetime) -> str:
    return value.astimezone(timezone.utc).isoformat()


async def _comercio(client: AsyncClient, email: str) -> dict:
    headers = await auth_headers(client, "employer", email)
    resp = await client.post(
        f"{API}/companies/me/profile",
        headers=headers,
        json={"name": "Bar Palermo", "city": "Palermo"},
    )
    assert resp.status_code == 201, resp.text
    return headers


async def _trabajador(client: AsyncClient, email: str) -> dict:
    headers = await auth_headers(client, "worker", email)
    resp = await client.post(
        f"{API}/workers/me/profile", headers=headers, json={"skills": ["mozo"]}
    )
    assert resp.status_code == 201, resp.text
    return headers


async def _turno_publicado(client: AsyncClient, comercio: dict, inicio: datetime) -> str:
    creado = await client.post(
        f"{API}/shifts",
        headers=comercio,
        json={
            "position": "mozo",
            "quantity": 1,
            "start_at": _iso(inicio),
            "end_at": _iso(inicio + timedelta(hours=6)),
            "pay_amount": "70000.00",
            "city": "Palermo",
        },
    )
    assert creado.status_code == 201, creado.text
    turno_id = creado.json()["id"]
    publicado = await client.post(f"{API}/shifts/{turno_id}/publish", headers=comercio)
    assert publicado.status_code == 200, publicado.text
    return turno_id


INICIO = datetime(2027, 3, 5, 23, 0, tzinfo=timezone.utc)


def _turno(**cambios) -> Shift:
    base = {
        "company_id": "00000000-0000-0000-0000-000000000001",
        "position": "mozo",
        "quantity": 1,
        "start_at": INICIO,
        "end_at": INICIO + timedelta(hours=6),
        "pay_amount": 70000,
        "city": "Palermo",
        "status": ShiftStatus.PUBLICADO,
    }
    base.update(cambios)
    return Shift(**base)


def test_se_ofrece_hasta_cinco_minutos_despues_de_empezar():
    turno = _turno()
    assert turno.is_open_for_applications(INICIO - timedelta(minutes=1))
    assert turno.is_open_for_applications(INICIO + TOLERANCIA_INICIO - timedelta(seconds=1))
    assert not turno.is_open_for_applications(INICIO + TOLERANCIA_INICIO)
    assert not turno.is_open_for_applications(INICIO + timedelta(hours=1))


def test_el_margen_no_abre_un_turno_que_ya_no_busca_a_nadie():
    turno = _turno(status=ShiftStatus.CANCELADO)
    assert not turno.is_open_for_applications(INICIO + timedelta(minutes=1))


async def test_postularse_a_los_cuatro_minutos_de_empezado_todavia_se_puede(
    client: AsyncClient, monkeypatch
):
    comercio = await _comercio(client, "bar_cuatro@staffya.com")
    trabajador = await _trabajador(client, "mozo_cuatro@staffya.com")
    turno_id = await _turno_publicado(client, comercio, INICIO)

    monkeypatch.setattr(RELOJ, lambda: INICIO + timedelta(minutes=4))
    resp = await client.post(f"{API}/applications/shifts/{turno_id}", headers=trabajador)
    assert resp.status_code == 201, resp.text


async def test_postularse_a_un_turno_que_ya_empezo_dice_que_ya_empezo(
    client: AsyncClient, monkeypatch
):
    comercio = await _comercio(client, "bar_seis@staffya.com")
    trabajador = await _trabajador(client, "mozo_seis@staffya.com")
    turno_id = await _turno_publicado(client, comercio, INICIO)

    monkeypatch.setattr(RELOJ, lambda: INICIO + timedelta(minutes=6))
    resp = await client.post(f"{API}/applications/shifts/{turno_id}", headers=trabajador)
    assert resp.status_code == 409, resp.text
    assert resp.json()["detail"]["code"] == "turno_ya_empezo"
    assert "ya empezó" in resp.json()["detail"]["message"]

    # No quedó nada a medias: el comercio no ve a nadie en la lista.
    lista = await client.get(f"{API}/applications/shifts/{turno_id}", headers=comercio)
    assert lista.status_code == 200, lista.text
    assert lista.json() == []


async def test_el_turno_de_un_comercio_suspendido_no_dice_que_ya_empezo(
    client: AsyncClient, session_factory, monkeypatch
):
    """«Ya empezó» sólo se le dice a quien puede ver el turno. El de un
    comercio suspendido está escondido: contesta lo mismo que un turno que no
    existe, haya empezado o no."""
    comercio = await _comercio(client, "bar_suspendido@staffya.com")
    trabajador = await _trabajador(client, "mozo_suspendido@staffya.com")
    turno_id = await _turno_publicado(client, comercio, INICIO)

    admin = await make_admin(client, session_factory, "admin_empezado@staffya.com")
    usuarios = await client.get(f"{API}/admin/users", headers=admin)
    comercio_id = next(
        u["id"] for u in usuarios.json() if u["email"] == "bar_suspendido@staffya.com"
    )
    suspendido = await client.post(f"{API}/admin/users/{comercio_id}/suspend", headers=admin)
    assert suspendido.status_code == 200, suspendido.text

    monkeypatch.setattr(RELOJ, lambda: INICIO + timedelta(hours=1))
    resp = await client.post(f"{API}/applications/shifts/{turno_id}", headers=trabajador)
    assert resp.status_code == 404, resp.text


async def test_el_inicio_muestra_el_turno_que_empezo_hace_dos_minutos_y_no_el_de_hace_diez(
    client: AsyncClient,
):
    """Un turno se puede publicar hasta cinco minutos después de empezar
    (`schedule.py`). Antes, publicado así, no lo veía nadie: el Inicio sólo
    mostraba turnos con la hora de inicio por delante."""
    comercio = await _comercio(client, "bar_inicio@staffya.com")
    trabajador = await _trabajador(client, "mozo_inicio@staffya.com")
    ahora = datetime.now(timezone.utc)
    recien = await _turno_publicado(client, comercio, ahora - timedelta(minutes=2))
    tarde = await _turno_publicado(client, comercio, ahora - timedelta(minutes=10))

    feed = await client.get(f"{API}/shifts/feed", headers=trabajador)
    assert feed.status_code == 200, feed.text
    ids = {turno["id"] for turno in feed.json()}
    assert recien in ids
    assert tarde not in ids


# ── Elegir a alguien con el turno ya empezado (hallazgo A2) ──────────────────
#
# Se puede. Pero a esa persona se la espera desde que confirmó, no desde un
# inicio que ya había pasado cuando la eligieron: antes figuraba «tarde» aunque
# llegara a los diez minutos de confirmar, y el comercio le podía marcar «No
# se presentó» enseguida.

PERSONA = "00000000-0000-0000-0000-0000000000aa"
ELEGIDA_TARDE = INICIO + timedelta(minutes=30)
CONFIRMO_TARDE = INICIO + timedelta(minutes=33)


def _confirmado(*, elegida: datetime, confirmo: datetime, **cambios) -> Shift:
    estado = {
        "status": ShiftStatus.CONFIRMADO,
        "worker_profile_id": PERSONA,
        "assigned_at": elegida,
        "confirmed_at": confirmo,
    }
    estado.update(cambios)
    return _turno(**estado)


def test_a_quien_eligen_con_el_turno_empezado_se_la_espera_desde_que_confirmo():
    turno = _confirmado(elegida=ELEGIDA_TARDE, confirmo=CONFIRMO_TARDE)
    assert turno.taken_after_start
    assert turno.expected_from == CONFIRMO_TARDE


def test_a_quien_eligen_antes_de_empezar_se_la_sigue_esperando_desde_el_inicio():
    """Confirmar tarde no mueve nada: el horario ya estaba pactado."""
    turno = _confirmado(
        elegida=INICIO - timedelta(minutes=10), confirmo=INICIO + timedelta(minutes=3)
    )
    assert not turno.taken_after_start
    assert turno.expected_from == INICIO


def test_no_se_le_puede_marcar_ausente_a_los_dos_minutos_de_confirmar():
    from app.modules.shift.domain.exceptions import InvalidShiftTransitionError

    turno = _confirmado(elegida=ELEGIDA_TARDE, confirmo=CONFIRMO_TARDE)
    with pytest.raises(InvalidShiftTransitionError) as error:
        turno.no_show(now=CONFIRMO_TARDE + timedelta(minutes=2))
    assert "después de que confirmó." in str(error.value)
    assert "reemplazo" not in str(error.value)

    # Pasados los diez minutos desde que confirmó, sí.
    turno.no_show(now=CONFIRMO_TARDE + timedelta(minutes=11))
    assert turno.last_no_show_worker_profile_id == PERSONA


def test_a_quien_eligen_tarde_no_le_baja_la_puntualidad_por_llegar_despues_del_inicio():
    turno = _confirmado(
        elegida=ELEGIDA_TARDE,
        confirmo=CONFIRMO_TARDE,
        status=ShiftStatus.CHECK_IN,
        check_in_at=CONFIRMO_TARDE + timedelta(minutes=12),
    )
    assert turno.marked_punctuality is None
    assert turno.counted_punctuality is None


def test_a_quien_eligen_tarde_no_se_le_cuentan_minutos_tarde_contra_un_inicio_que_ya_habia_pasado():
    """Al comercio no se le dice «llegó 45 min tarde» de alguien a quien él
    mismo eligió media hora después del inicio."""
    llegada = CONFIRMO_TARDE + timedelta(minutes=12)
    tarde = _confirmado(
        elegida=ELEGIDA_TARDE,
        confirmo=CONFIRMO_TARDE,
        status=ShiftStatus.CHECK_IN,
        check_in_at=llegada,
    )
    assert llegada - INICIO > timedelta(minutes=5)
    assert tarde.arrival_late_minutes is None

    # A quien eligieron antes del inicio sí: el horario estaba pactado.
    antes = _confirmado(
        elegida=INICIO - timedelta(minutes=10),
        confirmo=CONFIRMO_TARDE,
        status=ShiftStatus.CHECK_IN,
        check_in_at=llegada,
    )
    assert antes.arrival_late_minutes == int((llegada - INICIO).total_seconds() // 60)


def test_ya_llego_del_comercio_no_guarda_a_horario_ni_tarde_de_quien_eligio_tarde():
    """«Ya llegó» marca la llegada; lo de «tarde» no se guarda ni cuenta."""
    ahora = CONFIRMO_TARDE + timedelta(minutes=12)
    tarde = _confirmado(elegida=ELEGIDA_TARDE, confirmo=CONFIRMO_TARDE)
    tarde.company_check_in(False, now=ahora)
    assert tarde.status is ShiftStatus.CHECK_IN
    assert tarde.arrival_marked_by_company_at == ahora
    assert tarde.arrival_on_time is None
    assert tarde.counted_punctuality is None

    # A quien eligieron antes del inicio, lo que diga el comercio vale.
    antes = _confirmado(elegida=INICIO - timedelta(minutes=10), confirmo=CONFIRMO_TARDE)
    antes.company_check_in(False, now=ahora)
    assert antes.arrival_on_time is False
    assert antes.counted_punctuality is False


async def test_ya_llego_a_quien_eligieron_tarde_no_le_avisa_que_llego_tarde(client: AsyncClient):
    """El comercio elige a alguien con el turno ya empezado y después toca
    «Ya llegó». Aunque una pantalla vieja mande «tarde», a la persona no le
    llega «el comercio indicó que llegaste tarde» ni queda anotado."""
    comercio = await _comercio(client, "bar_ya_llego_tarde@staffya.com")
    trabajador = await _trabajador(client, "mozo_ya_llego_tarde@staffya.com")
    inicio = datetime.now(timezone.utc) - timedelta(minutes=2)
    turno_id = await _turno_publicado(client, comercio, inicio)
    postulado = await client.post(f"{API}/applications/shifts/{turno_id}", headers=trabajador)
    assert postulado.status_code == 201, postulado.text
    elegido = await client.post(
        f"{API}/shifts/{turno_id}/assign",
        headers=comercio,
        json={"worker_profile_id": postulado.json()["worker_profile_id"]},
    )
    assert elegido.status_code == 200, elegido.text
    confirmado = await client.post(f"{API}/shifts/{turno_id}/confirm", headers=trabajador)
    assert confirmado.status_code == 200, confirmado.text

    marcada = await client.post(
        f"{API}/shifts/{turno_id}/company-check-in", headers=comercio, json={"on_time": False}
    )

    assert marcada.status_code == 200, marcada.text
    cuerpo = marcada.json()
    assert cuerpo["status"] == "check_in"
    assert cuerpo["arrival_marked_by_company_at"] is not None
    assert cuerpo["arrival_on_time"] is None
    avisos = (await client.get(f"{API}/notifications", headers=trabajador)).json()
    [aviso] = [a for a in avisos if a["type"] == "arrival_marked_by_company"]
    assert "el comercio indicó que llegaste." in aviso["message"]
    assert "tarde" not in aviso["message"]
    assert "a horario" not in aviso["message"]


async def test_elegida_tarde_de_punta_a_punta_ni_minutos_tarde_ni_pregunta_ni_puntualidad(
    client: AsyncClient,
):
    """El turno entero por la API, con la persona elegida media hora después
    del inicio: el comercio no lee «llegó tarde», al cerrar no se le pregunta
    «¿Llegó a horario?» y el turno cuenta como completado sin mover la
    puntualidad."""
    from tests._turno_completado import ciclo_real, comercio_en_palermo, trabajador_en_palermo

    comercio = await comercio_en_palermo(client, "tarde_punta_emp@staffya.com")
    persona, perfil_id = await trabajador_en_palermo(client, "tarde_punta_w@staffya.com")
    shift_id = await ciclo_real(
        client, comercio, persona, perfil_id, empezo_hace=timedelta(minutes=30), elegida_tarde=True
    )

    detalle = (await client.get(f"/api/v1/shifts/{shift_id}", headers=comercio)).json()
    assert detalle["status"] == "finalizado"
    assert detalle["arrival_late_minutes"] is None
    assert detalle["asks_arrival_at_close"] is False
    perfil = (await client.get("/api/v1/workers/me/profile", headers=persona)).json()
    assert perfil["events_completed"] == 1
    assert perfil["punctuality_samples"] == 0


def test_lo_que_se_paga_no_cambia_por_haberla_elegido_tarde():
    turno = _confirmado(elegida=ELEGIDA_TARDE, confirmo=CONFIRMO_TARDE)
    assert turno.amount_due == turno.pay_amount
    assert turno.hourly_pay_amount is None


async def test_no_se_invita_a_un_turno_que_ya_empezo_aunque_siga_ofreciendose(client: AsyncClient):
    """En los cinco minutos de margen el turno se ve y acepta postulaciones,
    pero invitar no sirve: la invitación vale como mucho hasta el inicio, así
    que nacería vencida, gastaría el cupo del día y no dejaría volver a
    invitar a esa persona. El servidor lo dice en lugar de crearla."""
    comercio = await _comercio(client, "bar_invita_tarde@staffya.com")
    trabajador = await _trabajador(client, "mozo_invitado_tarde@staffya.com")
    perfil = (await client.get(f"{API}/workers/me/profile", headers=trabajador)).json()["id"]
    inicio = datetime.now(timezone.utc) - timedelta(minutes=2)
    turno_id = await _turno_publicado(client, comercio, inicio)

    invitada = await client.post(
        f"{API}/shifts/{turno_id}/invitations",
        headers=comercio,
        json={"worker_profile_id": perfil},
    )
    assert invitada.status_code == 409, invitada.text
    assert "ya empezó" in invitada.json()["detail"]
    # No quedó ninguna invitación gastada.
    suyas = await client.get(f"{API}/shifts/invitations/mine", headers=trabajador)
    assert suyas.status_code == 200, suyas.text
    assert suyas.json() == []
    del_turno = await client.get(f"{API}/shifts/{turno_id}/invitations", headers=comercio)
    assert del_turno.status_code == 200, del_turno.text
    assert del_turno.json() == []

    # Postularse, en cambio, sigue pudiéndose.
    postulado = await client.post(f"{API}/applications/shifts/{turno_id}", headers=trabajador)
    assert postulado.status_code == 201, postulado.text


async def test_elegida_con_el_turno_empezado_el_servidor_dice_desde_cuando_se_la_espera(
    client: AsyncClient,
):
    """De punta a punta: el turno empezó hace dos minutos, el comercio elige y
    la persona confirma. Las pantallas reciben `expected_from` (el momento en
    que confirmó) y no repiten la regla. Es un dato de las partes: quien sólo
    mira el turno no lo recibe, porque de él se deduce cuándo confirmó."""
    comercio = await _comercio(client, "bar_elige_tarde@staffya.com")
    trabajador = await _trabajador(client, "mozo_elegido_tarde@staffya.com")
    otro = await _trabajador(client, "mozo_que_mira@staffya.com")
    inicio = datetime.now(timezone.utc) - timedelta(minutes=2)
    turno_id = await _turno_publicado(client, comercio, inicio)

    postulado = await client.post(f"{API}/applications/shifts/{turno_id}", headers=trabajador)
    assert postulado.status_code == 201, postulado.text
    # Otra persona también se postuló: después va a ver el turno entre sus
    # postulaciones, sin ser parte.
    del_otro = await client.post(f"{API}/applications/shifts/{turno_id}", headers=otro)
    assert del_otro.status_code == 201, del_otro.text
    elegido = await client.post(
        f"{API}/shifts/{turno_id}/assign",
        headers=comercio,
        json={"worker_profile_id": postulado.json()["worker_profile_id"]},
    )
    assert elegido.status_code == 200, elegido.text
    confirmado = await client.post(f"{API}/shifts/{turno_id}/confirm", headers=trabajador)
    assert confirmado.status_code == 200, confirmado.text

    for quien in (comercio, trabajador):
        visto = await client.get(f"{API}/shifts/{turno_id}", headers=quien)
        assert visto.status_code == 200, visto.text
        cuerpo = visto.json()
        assert cuerpo["expected_from"] == cuerpo["confirmed_at"]
        assert cuerpo["expected_from"] != cuerpo["start_at"]

    # Quien no es parte no abre el turno ya tomado...
    de_afuera = await client.get(f"{API}/shifts/{turno_id}", headers=otro)
    assert de_afuera.status_code == 404, de_afuera.text
    # ...y donde sí lo recibe (entre sus postulaciones), viene sin el dato.
    mias = await client.get(f"{API}/applications/mine", headers=otro)
    assert mias.status_code == 200, mias.text
    [la_suya] = [a for a in mias.json() if a["shift_id"] == turno_id]
    assert la_suya["shift"]["id"] == turno_id
    assert la_suya["shift"]["expected_from"] is None
    assert la_suya["shift"]["confirmed_at"] is None

    # «No se presentó», recién a los diez minutos de que confirmó.
    ausente = await client.post(f"{API}/shifts/{turno_id}/no-show", headers=comercio)
    assert ausente.status_code == 400, ausente.text
    assert "después de que confirmó." in ausente.json()["detail"]
