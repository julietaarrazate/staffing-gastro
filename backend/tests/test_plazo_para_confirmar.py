"""La persona elegida tiene un plazo para confirmar (ADR-0053).

Hasta el 2026-12-23 el turno la esperaba hasta después de la hora de inicio, el
comercio no podía elegir a otra y nadie se enteraba. Ahora: 15 minutos, 1 hora
o 4 horas según cuánto falte, un recordatorio a mitad de camino, «Elegir a otra
persona» y, si no contesta, el turno vuelve a buscar personal. Sin costo de
reputación para nadie.

Acá también, la gente que ya tomó otro turno a esa hora: no se la puede elegir,
y la lista de postulantes lo dice antes.
"""

import re
from datetime import datetime, timedelta, timezone
from decimal import Decimal
from uuid import UUID, uuid4

import pytest

from app.modules.application.domain.entities import ShiftApplication
from app.modules.application.domain.value_objects import MotivoDesasignacion
from app.modules.shift.application import scheduler
from app.modules.shift.domain.entities import Reapertura, Shift
from app.modules.shift.domain.exceptions import InvalidShiftTransitionError
from app.modules.shift.domain.plazo_de_respuesta import PasoDeConfirmacion, paso_de_confirmacion
from app.modules.shift.domain.value_objects import ShiftStatus
from app.modules.shift.infrastructure.models import ShiftModel
from app.modules.worker.domain.value_objects import WorkerSkill
from tests._plazos import (
    API,
    accion,
    avisos,
    comercio,
    confirmado,
    elegir,
    mi_postulacion,
    pasa_el_tiempo,
    persona,
    postulantes,
    postular,
    publicado,
    ver,
)
from tests.conftest import make_admin

AHORA = datetime(2026, 12, 23, 15, 0, tzinfo=timezone.utc)
MINUTO = timedelta(minutes=1)
HORA = timedelta(hours=1)


def _turno(empieza_en: timedelta, dura: timedelta = 6 * HORA) -> Shift:
    return Shift(
        id=uuid4(),
        company_id=uuid4(),
        position=WorkerSkill.MOZO,
        quantity=1,
        start_at=AHORA + empieza_en,
        end_at=AHORA + empieza_en + dura,
        pay_amount=Decimal("70000"),
        status=ShiftStatus.PUBLICADO,
    )


def _elegido(empieza_en: timedelta, dura: timedelta = 6 * HORA) -> Shift:
    turno = _turno(empieza_en, dura)
    turno.assign(uuid4(), AHORA)
    return turno


# --- Las reglas ---------------------------------------------------------------


@pytest.mark.parametrize(
    ("empieza_en", "plazo"),
    [
        (-20 * MINUTO, 15 * MINUTO),
        (HORA, 15 * MINUTO),
        (3 * HORA - MINUTO, 15 * MINUTO),
        (3 * HORA, HORA),
        (24 * HORA - MINUTO, HORA),
        (24 * HORA, 4 * HORA),
        (72 * HORA, 4 * HORA),
    ],
)
def test_el_plazo_depende_de_cuanto_falta(empieza_en, plazo):
    turno = _elegido(empieza_en)
    assert turno.assigned_at == AHORA
    assert turno.confirm_by == AHORA + plazo


def test_el_plazo_no_se_pasa_del_fin_del_turno():
    turno = _elegido(-50 * MINUTO, HORA)
    assert turno.confirm_by == turno.end_at


@pytest.mark.parametrize(
    ("pasaron", "avisado", "paso", "proxima"),
    [
        (0 * MINUTO, False, None, 30 * MINUTO),
        (29 * MINUTO, False, None, 30 * MINUTO),
        (30 * MINUTO, False, PasoDeConfirmacion.RECORDATORIO, 60 * MINUTO),
        (31 * MINUTO, True, None, 60 * MINUTO),
        (60 * MINUTO, True, PasoDeConfirmacion.VENCIO, None),
        # Si el reloj estuvo parado, no se le recuerda algo que ya venció.
        (90 * MINUTO, False, PasoDeConfirmacion.VENCIO, None),
    ],
)
def test_que_toca_en_cada_momento(pasaron, avisado, paso, proxima):
    toca, cuando = paso_de_confirmacion(
        AHORA, AHORA + HORA, AHORA + 30 * MINUTO if avisado else None, AHORA + pasaron
    )
    assert toca is paso
    esperada = None if proxima is None else (AHORA + proxima).replace(tzinfo=None)
    assert cuando == esperada


def test_a_quien_eligieron_antes_de_que_hubiera_plazo_no_se_le_vence_nada():
    assert paso_de_confirmacion(None, None, None, AHORA) == (None, None)


def test_confirmar_tarde_vale_mientras_el_turno_siga_siendo_suyo():
    turno = _elegido(10 * HORA)
    turno.confirm_by = datetime.now(timezone.utc) - MINUTO
    turno.confirm()
    assert turno.status is ShiftStatus.CONFIRMADO
    assert turno.confirm_by is None


def test_no_se_vence_antes_de_hora_ni_si_ya_confirmo():
    turno = _elegido(10 * HORA)
    with pytest.raises(InvalidShiftTransitionError):
        turno.expire_assignment(AHORA + 59 * MINUTO)
    assert turno.status is ShiftStatus.ASIGNADO
    turno.confirm()
    with pytest.raises(InvalidShiftTransitionError):
        turno.expire_assignment(AHORA + 2 * HORA)
    assert turno.status is ShiftStatus.CONFIRMADO


def test_al_vencer_vuelve_a_buscar_y_el_siguiente_arranca_con_su_propio_plazo():
    turno = _elegido(10 * HORA)
    turno.confirm_reminder_sent_at = AHORA + 30 * MINUTO
    assert turno.expire_assignment(AHORA + HORA) is Reapertura.ABIERTO
    assert turno.status is ShiftStatus.BUSCANDO_PERSONAL
    assert turno.worker_profile_id is None
    assert (turno.assigned_at, turno.confirm_by, turno.confirm_reminder_sent_at) == (
        None,
        None,
        None,
    )
    turno.assign(uuid4(), AHORA + 8 * HORA)
    assert turno.confirm_by == AHORA + 8 * HORA + 15 * MINUTO
    assert turno.confirm_reminder_sent_at is None


@pytest.mark.parametrize(
    ("empieza_en", "como_sigue"),
    [
        (5 * MINUTO, Reapertura.REOFRECIDO),  # ya empezó y le queda la tarde
        (-4 * HORA, Reapertura.SIN_CUBRIR),  # le quedan menos de 2 horas
    ],
)
def test_si_vence_con_el_turno_empezado_sigue_como_cualquier_otro_que_se_reabre(
    empieza_en, como_sigue
):
    turno = _elegido(empieza_en)
    assert turno.expire_assignment(AHORA + 15 * MINUTO) is como_sigue


def test_elegir_a_otra_no_cierra_un_turno_al_que_le_queda_poco():
    turno = _elegido(-4 * HORA)
    with pytest.raises(InvalidShiftTransitionError, match="le queda poco horario"):
        turno.unassign(AHORA + MINUTO)
    assert turno.status is ShiftStatus.ASIGNADO
    assert turno.worker_profile_id is not None


# --- De punta a punta ---------------------------------------------------------


@pytest.fixture
def reloj(session_factory, monkeypatch):
    """El reloj interno, sobre la base del test."""
    monkeypatch.setattr(scheduler, "AsyncSessionLocal", session_factory)
    return scheduler


@pytest.mark.asyncio
async def test_al_elegirla_se_le_dice_hasta_que_hora_tiene(client, monkeypatch):
    from app.modules.notification.domain import email_templates

    mails: list[str] = []
    original = email_templates.render_shift_accepted_email_html
    monkeypatch.setattr(
        "app.modules.shift.application.services.render_shift_accepted_email_html",
        lambda *a, **k: mails.append(original(*a, **k)) or mails[-1],
    )
    duenio = await comercio(client, "pc_emp1@staffya.com")
    ana, ana_id = await persona(client, "pc_ana1@staffya.com", "Ana Gomez")
    beto, _ = await persona(client, "pc_beto1@staffya.com", "Beto Ruiz")
    turno = await publicado(client, duenio, en=timedelta(days=3))

    elegida = (await elegir(client, turno, duenio, ana_id)).json()

    limite = datetime.fromisoformat(elegida["confirm_by"]).replace(tzinfo=timezone.utc)
    assert abs(limite - datetime.now(timezone.utc) - timedelta(hours=4)) < MINUTO
    en_argentina = limite.astimezone(timezone(timedelta(hours=-3)))
    [aviso] = await avisos(client, ana, "shift_assigned")
    # Con el día: al lado de «el sábado a las 17:00», una hora sola parece del sábado.
    assert re.search(
        rf"confirmá que vas, tenés hasta las {en_argentina:%H:%M} del \w+ {en_argentina:%d/%m}\.$",
        aviso["message"],
    )
    # Abre ese turno: uno de otra semana no está a la vista en «Mis turnos».
    assert aviso["link"] == f"/my-shifts?turno={turno}"
    [mail] = mails
    assert re.search(rf"antes de <strong>las {en_argentina:%H:%M} del \w+ \d\d/\d\d</strong>", mail)
    assert "Si no contestás a tiempo, el turno vuelve a buscar personal." in mail
    # La persona ve su plazo; quien no es parte del turno, no.
    assert (await ver(client, turno, ana))["confirm_by"] == elegida["confirm_by"]
    ajeno = await client.get(f"{API}/shifts/{turno}", headers=beto)
    assert ajeno.status_code != 200 or ajeno.json()["confirm_by"] is None

    assert (await accion(client, turno, "confirm", ana)).status_code == 200
    assert (await ver(client, turno, duenio))["confirm_by"] is None


@pytest.mark.asyncio
async def test_a_mitad_de_camino_se_le_recuerda_una_sola_vez(client, session_factory, reloj):
    duenio = await comercio(client, "pc_emp2@staffya.com")
    ana, ana_id = await persona(client, "pc_ana2@staffya.com", "Ana Gomez")
    turno = await publicado(client, duenio, en=10 * HORA)  # plazo: 1 hora
    await elegir(client, turno, duenio, ana_id)

    await reloj.run_confirmation_check()
    assert await avisos(client, ana, "confirm_reminder") == []

    await pasa_el_tiempo(session_factory, turno, 31 * MINUTO)
    proxima = await reloj.run_confirmation_check()
    await reloj.run_confirmation_check()

    [aviso] = await avisos(client, ana, "confirm_reminder")
    assert re.fullmatch(r"¿Vas\? Tenés hasta las \d\d:\d\d del \w+ \d\d/\d\d", aviso["title"])
    assert "Bar Palermo te eligió" in aviso["message"]
    assert aviso["link"] == f"/my-shifts?turno={turno}"
    # Sigue siendo suyo, y el reloj se despierta cuando venza.
    assert (await ver(client, turno, duenio))["status"] == "asignado"
    assert proxima is not None
    assert timedelta(0) < proxima - datetime.now(timezone.utc).replace(tzinfo=None) <= 29 * MINUTO


@pytest.mark.asyncio
async def test_si_no_contesta_el_turno_vuelve_a_buscar_sin_costo_para_nadie(
    client, session_factory, reloj
):
    duenio = await comercio(client, "pc_emp3@staffya.com")
    ana, ana_id = await persona(client, "pc_ana3@staffya.com", "Ana Gomez")
    beto, beto_id = await persona(client, "pc_beto3@staffya.com", "Beto Ruiz")
    turno = await publicado(client, duenio, en=10 * HORA)
    assert (await postular(client, turno, ana)).status_code == 201
    assert (await postular(client, turno, beto)).status_code == 201
    await elegir(client, turno, duenio, ana_id)
    assert (await mi_postulacion(client, turno, beto))["status"] == "rechazada"

    await pasa_el_tiempo(session_factory, turno, HORA)
    await reloj.run_confirmation_check()
    await reloj.run_confirmation_check()

    reabierto = await ver(client, turno, duenio)
    assert reabierto["status"] == "buscando_personal"
    assert reabierto["worker_profile_id"] is None
    # Los demás vuelven a la lista, y quien no contestó queda al final.
    assert (await mi_postulacion(client, turno, beto))["status"] == "pendiente"
    lista = await postulantes(client, turno, duenio)
    assert [(p["full_name"], p["status"], p["motivo"]) for p in lista] == [
        ("Beto Ruiz", "pendiente", None),
        ("Ana Gomez", "desasignada", "sin_respuesta"),
    ]
    # Un aviso a cada parte, que lleva a lo que puede hacer.
    [al_comercio] = await avisos(client, duenio, "shift_reopened")
    assert al_comercio["title"] == "Ana Gomez no confirmó a tiempo"
    assert "elegí a otra persona o esperá" in al_comercio["message"]
    assert al_comercio["link"] == f"/shifts/{turno}/candidates"
    [a_ella] = await avisos(client, ana, "assignment_ended")
    assert a_ella["title"] == "Se pasó el tiempo para confirmar"
    assert "No afecta tu reputación" in a_ella["message"]
    assert a_ella["link"] == f"/turno/{turno}"
    perfil = (await client.get(f"{API}/workers/me/profile", headers=ana)).json()
    assert (perfil["no_shows"], perfil["cancellations"]) == (0, 0)

    # Ya no es suyo: confirmar tarde no lo recupera. Volver a postularse, sí.
    assert (await accion(client, turno, "confirm", ana)).status_code == 404
    assert (await postular(client, turno, ana)).status_code == 201
    de_nuevo = await mi_postulacion(client, turno, ana)
    assert (de_nuevo["status"], de_nuevo["motivo"]) == ("pendiente", None)
    # Y el comercio puede elegir a otra.
    assert (await elegir(client, turno, duenio, beto_id)).status_code == 200


@pytest.mark.asyncio
async def test_si_vence_con_el_turno_ya_empezado_se_reofrece_como_urgente(
    client, session_factory, reloj
):
    duenio = await comercio(client, "pc_emp4@staffya.com")
    ana, ana_id = await persona(client, "pc_ana4@staffya.com", "Ana Gomez")
    turno = await publicado(client, duenio, en=10 * MINUTO)
    al_publicar = await avisos(client, ana, "urgent_shift_nearby")
    await elegir(client, turno, duenio, ana_id)

    await pasa_el_tiempo(session_factory, turno, 16 * MINUTO)
    await reloj.run_confirmation_check()

    reabierto = await ver(client, turno, duenio)
    assert reabierto["status"] == "buscando_personal"
    assert reabierto["reoffered_at"] is not None
    [aviso] = await avisos(client, duenio, "shift_reopened")
    assert aviso["title"] == "Ana Gomez no confirmó a tiempo"
    assert "lo reofrecimos como urgente hasta las" in aviso["message"]
    # No le llega, además, otro «turno urgente cerca» del mismo turno.
    assert await avisos(client, ana, "urgent_shift_nearby") == al_publicar


@pytest.mark.asyncio
async def test_si_vence_y_ya_no_queda_horario_queda_sin_cubrir(client, session_factory, reloj):
    duenio = await comercio(client, "pc_emp5@staffya.com")
    ana, ana_id = await persona(client, "pc_ana5@staffya.com", "Ana Gomez")
    turno = await publicado(client, duenio, en=10 * MINUTO, dura=2 * HORA)
    await elegir(client, turno, duenio, ana_id)

    await pasa_el_tiempo(session_factory, turno, 16 * MINUTO)
    await reloj.run_confirmation_check()

    assert (await ver(client, turno, duenio))["status"] == "no_cubierto"
    [aviso] = await avisos(client, duenio, "shift_not_covered")
    assert "quedó sin cubrir: Ana Gomez no confirmó a tiempo" in aviso["message"]
    # A ella no se le ofrece volver a postularse a algo que ya no está.
    [a_ella] = await avisos(client, ana, "assignment_ended")
    assert "ya no está disponible" in a_ella["message"]
    assert a_ella["link"] == "/feed"
    perfil = (await client.get(f"{API}/workers/me/profile", headers=ana)).json()
    assert (perfil["no_shows"], perfil["cancellations"]) == (0, 0)


@pytest.mark.asyncio
async def test_con_la_cuenta_del_comercio_suspendida_vence_igual_sin_avisarle(
    client, session_factory, reloj
):
    admin = await make_admin(client, session_factory, "pc_admin@staffya.com")
    duenio = await comercio(client, "pc_emp6@staffya.com")
    ana, ana_id = await persona(client, "pc_ana6@staffya.com", "Ana Gomez")
    turno = await publicado(client, duenio, en=10 * HORA)
    await elegir(client, turno, duenio, ana_id)
    usuarios = await client.get(
        f"{API}/admin/users", headers=admin, params={"q": "pc_emp6@staffya.com"}
    )
    [cuenta] = [u["id"] for u in usuarios.json() if u["email"] == "pc_emp6@staffya.com"]
    assert (await client.post(f"{API}/admin/users/{cuenta}/suspend", headers=admin)).is_success

    await pasa_el_tiempo(session_factory, turno, HORA)
    await reloj.run_confirmation_check()

    async with session_factory() as session:
        model = await session.get(ShiftModel, UUID(turno))
        assert model is not None
        assert model.worker_profile_id is None or model.status == "cancelado"
    for aviso in await avisos(client, ana, "assignment_ended"):
        assert aviso["link"] == "/feed"


@pytest.mark.asyncio
async def test_elegir_a_otra_persona(client):
    duenio = await comercio(client, "pc_emp7@staffya.com")
    otro = await comercio(client, "pc_emp7b@staffya.com")
    ana, ana_id = await persona(client, "pc_ana7@staffya.com", "Ana Gomez")
    beto, beto_id = await persona(client, "pc_beto7@staffya.com", "Beto Ruiz")
    turno = await publicado(client, duenio, en=10 * HORA)
    await postular(client, turno, ana)
    await postular(client, turno, beto)
    await elegir(client, turno, duenio, ana_id)

    # Sólo el dueño del turno; para los demás no existe.
    assert (await accion(client, turno, "unassign", otro)).status_code == 404
    assert (await accion(client, turno, "unassign", ana)).status_code in (403, 404)

    suelto = await accion(client, turno, "unassign", duenio)
    assert suelto.status_code == 200, suelto.text
    assert suelto.json()["status"] == "buscando_personal"
    assert suelto.json()["worker_profile_id"] is None
    lista = await postulantes(client, turno, duenio)
    assert [(p["full_name"], p["motivo"]) for p in lista] == [
        ("Beto Ruiz", None),
        ("Ana Gomez", "cambio"),
    ]
    [a_ella] = await avisos(client, ana, "assignment_ended")
    assert a_ella["title"] == "El comercio va a elegir a otra persona"
    assert "No afecta tu reputación" in a_ella["message"]
    # Al comercio no se le avisa lo que acaba de hacer.
    assert await avisos(client, duenio, "shift_reopened") == []
    perfil = (await client.get(f"{API}/workers/me/profile", headers=ana)).json()
    assert (perfil["no_shows"], perfil["cancellations"]) == (0, 0)

    # El comercio puede arrepentirse; ella no se vuelve a postular sola.
    assert (await postular(client, turno, ana)).status_code == 409
    assert (await elegir(client, turno, duenio, ana_id)).status_code == 200
    assert (await accion(client, turno, "confirm", ana)).status_code == 200

    # Ya confirmó: soltarla es cancelar, y eso tiene otro botón.
    tarde = await accion(client, turno, "unassign", duenio)
    assert tarde.status_code == 400
    assert tarde.json()["detail"] == (
        "Esta persona ya confirmó el turno. Si no lo necesitás, cancelalo."
    )


@pytest.mark.asyncio
async def test_elegida_sin_postularse_y_soltada_se_puede_postular(client):
    duenio = await comercio(client, "pc_emp12@staffya.com")
    ana, ana_id = await persona(client, "pc_ana12@staffya.com", "Ana Gomez")
    turno = await publicado(client, duenio, en=10 * HORA)
    await elegir(client, turno, duenio, ana_id)
    assert (await accion(client, turno, "unassign", duenio)).status_code == 200

    # El comercio la sigue viendo con su marca, pero para ella no es una
    # postulación: la pantalla no puede decirle «ya tuviste este turno».
    [en_la_lista] = await postulantes(client, turno, duenio)
    assert (en_la_lista["status"], en_la_lista["motivo"]) == ("desasignada", "cambio")
    mias = await client.get(f"{API}/applications/mine", headers=ana)
    assert [a for a in mias.json() if a["shift_id"] == turno] == []

    postulada = await postular(client, turno, ana)
    assert postulada.status_code == 201, postulada.text
    mia = await mi_postulacion(client, turno, ana)
    assert (mia["status"], mia["motivo"]) == ("pendiente", None)
    assert (await elegir(client, turno, duenio, ana_id)).status_code == 200


@pytest.mark.parametrize(
    "motivo",
    [MotivoDesasignacion.RECHAZO, MotivoDesasignacion.CANCELACION, MotivoDesasignacion.AUSENCIA],
)
def test_sin_postularse_pero_con_una_decision_suya_no_se_reactiva(motivo):
    fila = ShiftApplication.unassigned(uuid4(), uuid4(), motivo)
    assert not fila.can_reapply
    assert not fila.is_hidden_from_worker


# --- Quien ya tomó otro turno a esa hora ---------------------------------------


@pytest.mark.asyncio
async def test_a_quien_ya_tiene_turno_a_esa_hora_no_se_la_puede_elegir_y_se_ve_antes(client):
    duenio = await comercio(client, "pc_emp8@staffya.com")
    otro = await comercio(client, "pc_emp8b@staffya.com")
    ana, ana_id = await persona(client, "pc_ana8@staffya.com", "Ana Gomez")
    beto, _ = await persona(client, "pc_beto8@staffya.com", "Beto Ruiz")
    turno = await publicado(client, duenio, en=30 * HORA)
    otro_dia = await publicado(client, duenio, en=80 * HORA)
    for cual in (turno, otro_dia):
        await postular(client, cual, ana)
        await postular(client, cual, beto)
    # La persona que quedó esperando respuesta en otro lado todavía puede venir.
    pisado = await publicado(client, otro, en=32 * HORA)
    await elegir(client, pisado, otro, ana_id)
    assert not any(p["ocupado_a_esa_hora"] for p in await postulantes(client, turno, duenio))

    assert (await accion(client, pisado, "confirm", ana)).status_code == 200

    # Al confirmar, la postulación que se le superpone se retira sola.
    lista = await postulantes(client, turno, duenio)
    assert [p["full_name"] for p in lista] == ["Beto Ruiz"]
    ocupada = await elegir(client, turno, duenio, ana_id)
    assert ocupada.status_code == 409
    assert ocupada.json()["detail"] == (
        "Esta persona ya tomó otro turno en ese horario. Elegí a otra."
    )
    assert (await ver(client, turno, duenio))["status"] == "publicado"
    # Tampoco se la recomienda para ese turno; para el del otro día, sí.
    recomendados = {}
    for cual in (turno, otro_dia):
        resp = await client.get(f"{API}/shifts/{cual}/candidates", headers=duenio)
        assert resp.status_code == 200, resp.text
        recomendados[cual] = {c["profile_id"] for c in resp.json()}
    assert ana_id not in recomendados[turno]
    assert ana_id in recomendados[otro_dia]


@pytest.mark.asyncio
async def test_la_ocupada_va_al_final_de_la_lista_con_su_marca(client):
    duenio = await comercio(client, "pc_emp9@staffya.com")
    otro = await comercio(client, "pc_emp9b@staffya.com")
    ana, ana_id = await persona(client, "pc_ana9@staffya.com", "Ana Gomez")
    beto, _ = await persona(client, "pc_beto9@staffya.com", "Beto Ruiz")
    carla, carla_id = await persona(client, "pc_carla9@staffya.com", "Carla Paz")
    turno = await publicado(client, duenio, en=30 * HORA)
    # Ana ya tomó otro turno que se superpone, y se postula igual a éste.
    await confirmado(client, otro, ana, ana_id, en=32 * HORA)
    for quien in (ana, carla, beto):
        assert (await postular(client, turno, quien)).status_code == 201
    # Carla ya lo tuvo y el comercio la soltó: sigue en la lista, con su marca.
    await elegir(client, turno, duenio, carla_id)
    assert (await accion(client, turno, "unassign", duenio)).status_code == 200

    lista = await postulantes(client, turno, duenio)

    assert [(p["full_name"], p["status"], p["ocupado_a_esa_hora"]) for p in lista] == [
        ("Beto Ruiz", "pendiente", False),
        ("Carla Paz", "desasignada", False),
        ("Ana Gomez", "pendiente", True),
    ]
    assert (await elegir(client, turno, duenio, ana_id)).status_code == 409
