"""La salida que nadie marcó, y el turno ya trabajado que no se cancela
(ADR-0053).

Hasta el 2026-12-23, si la persona se olvidaba de marcar la salida, el turno
quedaba abierto para siempre: no se podía cerrar, pagar ni calificar, y el
comercio lo podía cancelar entero después de trabajado. Ahora: un aviso a los
dos cuando termina el horario, la salida se marca desde cualquier lado, el
comercio tiene «Ya se fue» y, si nadie hace nada, a las 12 horas la marca Oído.
"""

from datetime import datetime, timedelta, timezone
from decimal import Decimal
from uuid import UUID, uuid4

import pytest
from sqlalchemy import select

from app.modules.shift.application import scheduler
from app.modules.shift.application.services import AUTO_FINISH_DELAY, FINISH_REMINDER_DELAY
from app.modules.shift.domain.baja import COMPANY_HAS_UNPAID_SHIFTS
from app.modules.shift.domain.entities import Shift
from app.modules.shift.domain.exceptions import (
    InvalidShiftTransitionError,
    WorkerTooFarFromShiftError,
)
from app.modules.shift.domain.salida import (
    AVISO_DE_SALIDA,
    SALIDA_SOLA,
    PasoDeSalida,
    SalidaMarcadaPor,
    paso_de_salida,
)
from app.modules.shift.domain.value_objects import ShiftStatus
from app.modules.shift.infrastructure.models import ShiftModel
from app.modules.support.infrastructure.models import SupportMessageModel
from app.modules.worker.domain.value_objects import WorkerSkill
from tests._plazos import (
    API,
    DIRECCION_DEL_LOCAL,
    EN_EL_LOCAL,
    EN_SU_CASA,
    accion,
    avisos,
    comercio,
    confirmado,
    en_el_local,
    pasa_el_tiempo,
    persona,
    ver,
)
from tests.conftest import login, make_admin

FIN = datetime(2026, 12, 23, 23, 0, tzinfo=timezone.utc)  # las 20 en Argentina
MINUTO = timedelta(minutes=1)
HORA = timedelta(hours=1)
# Un turno de `en_el_local`: empieza en 15 minutos y dura 6 horas.
HASTA_EL_FIN = 15 * MINUTO + 6 * HORA


def _turno(estado: ShiftStatus = ShiftStatus.CHECK_IN) -> Shift:
    return Shift(
        id=uuid4(),
        company_id=uuid4(),
        position=WorkerSkill.MOZO,
        quantity=1,
        start_at=FIN - 6 * HORA,
        end_at=FIN,
        pay_amount=Decimal("70000"),
        status=estado,
        worker_profile_id=uuid4(),
        check_in_at=FIN - 6 * HORA,
        address=DIRECCION_DEL_LOCAL,
        **EN_EL_LOCAL,
    )


# --- Las reglas ---------------------------------------------------------------


@pytest.mark.parametrize("estado", [ShiftStatus.CHECK_IN, ShiftStatus.TRABAJANDO])
def test_desde_que_termina_el_horario_la_salida_se_marca_desde_cualquier_lado(estado):
    turno = _turno(estado)
    turno.check_out(now=FIN)
    assert turno.status is ShiftStatus.CHECK_OUT
    assert (turno.check_out_at, turno.check_out_by) == (FIN, None)


def test_la_ubicacion_de_despues_del_turno_no_se_guarda():
    """A esa hora puede ser la de su casa. La app que la persona ya tenía
    abierta la manda igual: se acepta la salida y se descarta la ubicación."""
    turno = _turno()
    turno.check_out(**EN_SU_CASA, now=FIN + 2 * HORA)
    assert turno.status is ShiftStatus.CHECK_OUT
    assert (turno.check_out_latitude, turno.check_out_longitude) == (None, None)


def test_antes_del_fin_tiene_que_estar_en_el_local():
    turno = _turno()
    with pytest.raises(InvalidShiftTransitionError, match="tenés que estar en el local"):
        turno.check_out(now=FIN - MINUTO)
    with pytest.raises(WorkerTooFarFromShiftError) as error:
        turno.check_out(**EN_SU_CASA, now=FIN - MINUTO)
    # El mensaje dice qué hacer si ya se fue.
    assert str(error.value).endswith(
        "Cuando termine el turno, hoy a las 20:00, la podés marcar desde donde estés."
    )
    assert turno.status is ShiftStatus.CHECK_IN
    turno.check_out(**EN_EL_LOCAL, now=FIN - MINUTO)
    assert turno.check_out_latitude == EN_EL_LOCAL["latitude"]


def test_con_solo_el_barrio_la_salida_antes_del_fin_no_se_rechaza_por_distancia():
    """«En otra zona» guarda el centro del barrio: no es el lugar (J10)."""
    turno = _turno()
    turno.address = None
    turno.check_out(**EN_SU_CASA, now=FIN - MINUTO)
    assert turno.status is ShiftStatus.CHECK_OUT


def test_ya_se_fue_vale_desde_que_termina_el_horario():
    turno = _turno()
    with pytest.raises(InvalidShiftTransitionError) as error:
        turno.company_check_out(FIN - MINUTO)
    assert str(error.value) == (
        "El turno termina hoy a las 20:00: hasta entonces la salida la marca la persona."
    )
    turno.company_check_out(FIN)
    assert turno.status is ShiftStatus.CHECK_OUT
    assert (turno.check_out_at, turno.check_out_by) == (FIN, SalidaMarcadaPor.COMERCIO)


def test_oido_la_marca_a_las_doce_horas_y_no_antes():
    turno = _turno()
    with pytest.raises(InvalidShiftTransitionError):
        turno.auto_check_out(FIN + SALIDA_SOLA - MINUTO)
    turno.auto_check_out(FIN + SALIDA_SOLA)
    assert turno.check_out_by is SalidaMarcadaPor.OIDO
    # Queda cuándo se marcó, no una hora de salida inventada.
    assert turno.check_out_at == FIN + SALIDA_SOLA


@pytest.mark.parametrize(
    ("pasaron", "avisado", "paso", "proxima"),
    [
        (-HORA, False, None, AVISO_DE_SALIDA),
        (14 * MINUTO, False, None, AVISO_DE_SALIDA),
        (AVISO_DE_SALIDA, False, PasoDeSalida.AVISO, SALIDA_SOLA),
        (HORA, True, None, SALIDA_SOLA),
        (SALIDA_SOLA, True, PasoDeSalida.MARCARLA, None),
        # Si el reloj estuvo parado, no se avisa algo que ya se resuelve solo.
        (SALIDA_SOLA + HORA, False, PasoDeSalida.MARCARLA, None),
    ],
)
def test_que_toca_en_cada_momento(pasaron, avisado, paso, proxima):
    toca, cuando = paso_de_salida(FIN, FIN if avisado else None, FIN + pasaron)
    assert toca is paso
    esperada = None if proxima is None else (FIN + proxima).replace(tzinfo=None)
    assert cuando == esperada


@pytest.mark.parametrize("estado", [ShiftStatus.CHECK_IN, ShiftStatus.TRABAJANDO])
def test_un_turno_ya_trabajado_no_se_cancela(estado):
    turno = _turno(estado)
    assert turno.can_be_cancelled(FIN - MINUTO)
    assert not turno.can_be_cancelled(FIN)
    with pytest.raises(InvalidShiftTransitionError, match="ya se trabajó.*«Ya se fue»"):
        turno.cancel(FIN)
    assert turno.status is estado


# --- De punta a punta ---------------------------------------------------------


@pytest.fixture
def reloj(session_factory, monkeypatch):
    """El reloj interno, sobre la base del test."""
    monkeypatch.setattr(scheduler, "AsyncSessionLocal", session_factory)
    return scheduler


@pytest.mark.asyncio
async def test_a_los_quince_minutos_del_fin_se_les_avisa_a_los_dos_una_sola_vez(
    client, session_factory, reloj
):
    duenio = await comercio(client, "ss_emp1@staffya.com")
    ana, ana_id = await persona(client, "ss_ana1@staffya.com", "Ana Gomez")
    turno = await en_el_local(client, duenio, ana, ana_id)

    await pasa_el_tiempo(session_factory, turno, HASTA_EL_FIN + 5 * MINUTO)
    proxima = await reloj.run_check_out_check()
    assert await avisos(client, ana, "check_out_reminder") == []
    assert proxima is not None  # vuelve a mirar cuando toque avisar

    await pasa_el_tiempo(session_factory, turno, 11 * MINUTO)
    await reloj.run_check_out_check()
    await reloj.run_check_out_check()

    [a_ella] = await avisos(client, ana, "check_out_reminder")
    assert a_ella["title"] == "¿Ya terminaste?"
    assert "Podés hacerlo desde donde estés" in a_ella["message"]
    assert a_ella["link"] == f"/my-shifts?turno={turno}"
    [al_comercio] = await avisos(client, duenio, "worker_not_checked_out")
    assert al_comercio["title"] == "Ana Gomez todavía no marcó la salida"
    assert "tocá «Ya se fue»" in al_comercio["message"]
    assert al_comercio["link"] == f"/shifts?turno={turno}"

    # Desde su casa, sin mandar la ubicación.
    salida = await accion(client, turno, "check-out", ana, {})
    assert salida.status_code == 200, salida.text
    assert salida.json()["status"] == "check_out"
    assert salida.json()["check_out_by"] is None


@pytest.mark.asyncio
async def test_ya_se_fue_deja_cerrar_pagar_y_calificar(client, session_factory):
    duenio = await comercio(client, "ss_emp2@staffya.com")
    otro = await comercio(client, "ss_emp2b@staffya.com")
    ana, ana_id = await persona(client, "ss_ana2@staffya.com", "Ana Gomez")
    turno = await en_el_local(client, duenio, ana, ana_id)

    pronto = await accion(client, turno, "company-check-out", duenio)
    assert pronto.status_code == 400
    assert "hasta entonces la salida la marca la persona" in pronto.json()["detail"]

    await pasa_el_tiempo(session_factory, turno, HASTA_EL_FIN + MINUTO)
    # Sólo el dueño del turno; para los demás no existe.
    assert (await accion(client, turno, "company-check-out", otro)).status_code == 404
    assert (await accion(client, turno, "company-check-out", ana)).status_code in (403, 404)

    salida = await accion(client, turno, "company-check-out", duenio)
    assert salida.status_code == 200, salida.text
    assert (salida.json()["status"], salida.json()["check_out_by"]) == ("check_out", "comercio")
    [aviso] = await avisos(client, ana, "check_out_marked")
    assert aviso["title"] == "El comercio marcó tu salida"
    assert "No afecta tu reputación" in aviso["message"]

    # Otra vez no hace nada, y lo dice.
    repetida = await accion(client, turno, "company-check-out", duenio)
    assert repetida.status_code == 400
    assert repetida.json()["detail"] == "La salida ya está marcada: te falta cerrar el turno."

    cerrado = await accion(client, turno, "finish", duenio)
    assert cerrado.status_code == 200, cerrado.text
    assert cerrado.json()["status"] == "finalizado"
    assert (await accion(client, turno, "mark-paid", duenio)).status_code == 200
    for quien in (duenio, ana):
        resena = await client.post(
            f"{API}/reviews/shifts/{turno}", headers=quien, json={"rating": 5}
        )
        assert resena.status_code == 201, resena.text


@pytest.mark.asyncio
async def test_si_nadie_hace_nada_oido_la_marca_y_el_turno_se_cierra_solo(
    client, session_factory, reloj
):
    duenio = await comercio(client, "ss_emp3@staffya.com")
    ana, ana_id = await persona(client, "ss_ana3@staffya.com", "Ana Gomez")
    turno = await en_el_local(client, duenio, ana, ana_id)

    await pasa_el_tiempo(session_factory, turno, HASTA_EL_FIN + SALIDA_SOLA)
    await reloj.run_check_out_check()

    marcado = await ver(client, turno, duenio)
    assert (marcado["status"], marcado["check_out_by"]) == ("check_out", "oido")
    [a_ella] = await avisos(client, ana, "check_out_marked")
    assert a_ella["title"] == "Marcamos tu salida"
    assert "Pasaron 12 horas del fin" in a_ella["message"]
    [al_comercio] = await avisos(client, duenio, "shift_finish_reminder")
    assert al_comercio["title"] == "Marcamos la salida de Ana Gomez"
    assert "Te falta cerrar el turno" in al_comercio["message"]
    # No salió, además, el aviso de «¿ya terminaste?»: ya se resolvió.
    assert await avisos(client, ana, "check_out_reminder") == []

    # De ahí en más, el cierre de siempre, sin decir que la marcó la persona.
    await pasa_el_tiempo(session_factory, turno, FINISH_REMINDER_DELAY)
    await reloj.run_finish_check()
    [recordatorio] = [
        a
        for a in await avisos(client, duenio, "shift_finish_reminder")
        if a["id"] != al_comercio["id"]
    ]
    assert "quedó marcada" in recordatorio["message"]
    assert "La persona marcó" not in recordatorio["message"]

    await pasa_el_tiempo(session_factory, turno, AUTO_FINISH_DELAY - FINISH_REMINDER_DELAY)
    await reloj.run_finish_check()
    assert (await ver(client, turno, duenio))["status"] == "finalizado"
    [cierre] = await avisos(client, ana, "shift_finished")
    assert "desde que quedó marcada tu salida" in cierre["message"]
    perfil = (await client.get(f"{API}/workers/me/profile", headers=ana)).json()
    assert (perfil["no_shows"], perfil["cancellations"]) == (0, 0)
    assert perfil["events_completed"] == 1


@pytest.mark.asyncio
async def test_con_la_cuenta_del_comercio_suspendida_no_se_le_avisa(
    client, session_factory, reloj
):
    admin = await make_admin(client, session_factory, "ss_admin@staffya.com")
    duenio = await comercio(client, "ss_emp4@staffya.com")
    ana, ana_id = await persona(client, "ss_ana4@staffya.com", "Ana Gomez")
    turno = await en_el_local(client, duenio, ana, ana_id)
    usuarios = await client.get(
        f"{API}/admin/users", headers=admin, params={"q": "ss_emp4@staffya.com"}
    )
    [cuenta] = [u["id"] for u in usuarios.json() if u["email"] == "ss_emp4@staffya.com"]
    assert (await client.post(f"{API}/admin/users/{cuenta}/suspend", headers=admin)).is_success

    await pasa_el_tiempo(session_factory, turno, HASTA_EL_FIN + AVISO_DE_SALIDA)
    await reloj.run_check_out_check()
    # La persona sí se entera: la salida la marca ella, sin el comercio.
    assert len(await avisos(client, ana, "check_out_reminder")) == 1

    assert (await client.post(f"{API}/admin/users/{cuenta}/activate", headers=admin)).is_success
    # Suspender cierra sus sesiones: entra de nuevo.
    entro = await login(client, "ss_emp4@staffya.com")
    de_nuevo = {"Authorization": f"Bearer {entro['access_token']}"}
    assert await avisos(client, de_nuevo, "worker_not_checked_out") == []


@pytest.mark.asyncio
async def test_con_el_horario_cumplido_el_comercio_no_puede_cancelar(client, session_factory):
    duenio = await comercio(client, "ss_emp5@staffya.com")
    ana, ana_id = await persona(client, "ss_ana5@staffya.com", "Ana Gomez")
    turno = await en_el_local(client, duenio, ana, ana_id)

    await pasa_el_tiempo(session_factory, turno, HASTA_EL_FIN)
    cancelado = await accion(client, turno, "cancel", duenio)

    assert cancelado.status_code == 400
    assert cancelado.json()["detail"] == (
        "Este turno ya se trabajó, no se puede cancelar. Tocá «Ya se fue» para "
        "cerrarlo y pagarlo; si salió mal, avisalo con «Hubo un problema»."
    )
    assert (await ver(client, turno, duenio))["status"] == "check_in"


@pytest.mark.asyncio
async def test_cancelar_el_evento_no_toca_el_puesto_que_ya_se_trabajo(client, session_factory):
    duenio = await comercio(client, "ss_emp6@staffya.com")
    ana, ana_id = await persona(client, "ss_ana6@staffya.com", "Ana Gomez")
    trabajado = await en_el_local(client, duenio, ana, ana_id)
    pendiente = await en_el_local(
        client, duenio, *(await persona(client, "ss_beto6@staffya.com", "Beto Ruiz"))
    )
    evento = uuid4()
    async with session_factory() as session:
        for turno in (trabajado, pendiente):
            model = await session.get(ShiftModel, UUID(turno))
            assert model is not None
            model.event_id = evento
        await session.commit()
    await pasa_el_tiempo(session_factory, trabajado, HASTA_EL_FIN)

    resp = await client.post(f"{API}/shifts/events/{evento}/cancel", headers=duenio)

    assert resp.status_code == 200, resp.text
    assert (await ver(client, trabajado, duenio))["status"] == "check_in"
    assert (await ver(client, pendiente, duenio))["status"] == "cancelado"


@pytest.mark.asyncio
async def test_si_lo_cancela_con_la_persona_en_el_local_ella_puede_decir_que_no_cobro(
    client, session_factory
):
    duenio = await comercio(client, "ss_emp7@staffya.com")
    ana, ana_id = await persona(client, "ss_ana7@staffya.com", "Ana Gomez")
    turno = await en_el_local(client, duenio, ana, ana_id)
    await pasa_el_tiempo(session_factory, turno, 2 * HORA)

    assert (await accion(client, turno, "cancel", duenio)).status_code == 200
    [aviso] = await avisos(client, ana, "shift_cancelled_late")
    assert "se canceló después de tu llegada" in aviso["message"]
    assert "Coordiná con el comercio el pago de lo que trabajaste" in aviso["message"]
    assert aviso["link"] == f"/my-shifts?turno={turno}"

    # El chat sigue abierto para arreglarlo, de los dos lados.
    for quien in (ana, duenio):
        mensaje = await client.post(
            f"{API}/chats/{turno}/messages", headers=quien, json={"body": "¿Cómo hacemos?"}
        )
        assert mensaje.status_code == 201, mensaje.text

    pronto = await accion(client, turno, "payment-missing", ana)
    assert pronto.status_code == 400
    assert "Todavía es pronto para avisar" in pronto.json()["detail"]

    await pasa_el_tiempo(session_factory, turno, 30 * HORA)
    no_cobro = await accion(client, turno, "payment-missing", ana)
    assert no_cobro.status_code == 200, no_cobro.text
    [al_comercio] = await avisos(client, duenio, "worker_reported_unpaid")
    assert "todavía no cobró" in al_comercio["title"]
    async with session_factory() as session:
        [mensaje] = (await session.execute(select(SupportMessageModel))).scalars().all()
    assert (
        "El comercio canceló el turno después de que quedó marcada la llegada." in mensaje.body
    )


async def _cancelado_con_ella_en_el_local(client, session_factory, n: int):
    """El comercio lo canceló a las 2 horas de empezado y ella avisó que no
    cobró: lo que antes le frenaba la baja al comercio sin salida posible."""
    duenio = await comercio(client, f"ss_deuda_emp{n}@staffya.com")
    ana, ana_id = await persona(client, f"ss_deuda_ana{n}@staffya.com", "Ana Gomez")
    turno = await en_el_local(client, duenio, ana, ana_id)
    await pasa_el_tiempo(session_factory, turno, 2 * HORA)
    assert (await accion(client, turno, "cancel", duenio)).status_code == 200
    await pasa_el_tiempo(session_factory, turno, 30 * HORA)
    return duenio, ana, turno


async def _que_frena_la_baja(client, quien) -> str | None:
    resp = await client.get(f"{API}/auth/me/delete", headers=quien)
    assert resp.status_code == 200, resp.text
    return resp.json()["impedimento"]


async def _pagos_a_tiempo(client, duenio) -> tuple:
    perfil = (await client.get(f"{API}/companies/me/profile", headers=duenio)).json()
    return perfil["on_time_payment_rate"], perfil["payments_recorded"]


@pytest.mark.asyncio
async def test_el_comercio_puede_registrar_el_pago_de_lo_que_se_trabajo_antes_de_cancelar(
    client, session_factory
):
    duenio, ana, turno = await _cancelado_con_ella_en_el_local(client, session_factory, 1)
    reputacion = await _pagos_a_tiempo(client, duenio)
    assert (await accion(client, turno, "payment-missing", ana)).status_code == 200
    assert await _que_frena_la_baja(client, duenio) == COMPANY_HAS_UNPAID_SHIFTS

    pago = await accion(client, turno, "mark-paid", duenio)

    assert pago.status_code == 200, pago.text
    # Sigue cancelado: sólo quedó registrado el pago.
    assert pago.json()["status"] == "cancelado"
    assert pago.json()["paid_at"] is not None
    assert await _que_frena_la_baja(client, duenio) is None
    [aviso] = await avisos(client, ana, "shift_paid")
    assert aviso["title"] == "El comercio marcó que te pagó"
    assert aviso["message"].endswith(
        "por lo que trabajaste antes de que se cancelara. Decinos en Mis turnos si ya cobraste."
    )
    assert aviso["link"] == f"/my-shifts?turno={turno}"
    # No se trabajó entero: ni suma ni resta en «paga a tiempo».
    assert await _pagos_a_tiempo(client, duenio) == reputacion

    otra_vez = await accion(client, turno, "mark-paid", duenio)
    assert otra_vez.status_code == 400
    assert otra_vez.json()["detail"] == "Ya marcaste este turno como pagado."
    assert len(await avisos(client, ana, "shift_paid")) == 1
    # Y ella puede decir que sí, que cobró.
    assert (await accion(client, turno, "payment-received", ana)).status_code == 200


@pytest.mark.asyncio
async def test_si_ella_dice_despues_que_cobro_la_baja_del_comercio_se_destraba(
    client, session_factory
):
    duenio, ana, turno = await _cancelado_con_ella_en_el_local(client, session_factory, 2)
    assert (await accion(client, turno, "payment-missing", ana)).status_code == 200
    assert await _que_frena_la_baja(client, duenio) == COMPANY_HAS_UNPAID_SHIFTS

    assert (await accion(client, turno, "payment-received", ana)).status_code == 200

    assert await _que_frena_la_baja(client, duenio) is None
    # Si después el comercio marca el pago, a ella no se le vuelve a preguntar.
    assert (await accion(client, turno, "mark-paid", duenio)).status_code == 200
    [aviso] = await avisos(client, ana, "shift_paid")
    assert aviso["message"].endswith("por lo que trabajaste antes de que se cancelara.")


@pytest.mark.asyncio
async def test_el_ticket_dice_si_el_comercio_ya_habia_marcado_el_pago(client, session_factory):
    duenio, ana, turno = await _cancelado_con_ella_en_el_local(client, session_factory, 3)
    assert (await accion(client, turno, "mark-paid", duenio)).status_code == 200

    no_cobro = await accion(client, turno, "payment-missing", ana)

    assert no_cobro.status_code == 200, no_cobro.text
    async with session_factory() as session:
        [mensaje] = (await session.execute(select(SupportMessageModel))).scalars().all()
    assert (
        "El comercio canceló el turno después de que quedó marcada la llegada "
        "y marcó que ya le pagó." in mensaje.body
    )


@pytest.mark.asyncio
async def test_sin_nadie_en_el_local_un_turno_cancelado_no_se_paga(client, session_factory):
    duenio = await comercio(client, "ss_deuda_emp4@staffya.com")
    ana, ana_id = await persona(client, "ss_deuda_ana4@staffya.com", "Ana Gomez")
    turno = await confirmado(client, duenio, ana, ana_id, en=2 * HORA)
    assert (await accion(client, turno, "cancel", duenio)).status_code == 200

    pago = await accion(client, turno, "mark-paid", duenio)

    assert pago.status_code == 400
    assert pago.json()["detail"] == "Ya cancelaste este turno."
    # Tampoco lo marca otro comercio: para él ese turno no existe.
    ajeno = await comercio(client, "ss_deuda_emp5@staffya.com")
    assert (await accion(client, turno, "mark-paid", ajeno)).status_code == 404


@pytest.mark.asyncio
async def test_un_turno_cancelado_antes_de_llegar_no_tiene_cobro_ni_chat(client, session_factory):
    duenio = await comercio(client, "ss_emp8@staffya.com")
    ana, ana_id = await persona(client, "ss_ana8@staffya.com", "Ana Gomez")
    turno = await confirmado(client, duenio, ana, ana_id, en=2 * HORA)
    assert (await accion(client, turno, "cancel", duenio)).status_code == 200
    await pasa_el_tiempo(session_factory, turno, 40 * HORA)

    no_cobro = await accion(client, turno, "payment-missing", ana)
    assert no_cobro.status_code == 400
    assert no_cobro.json()["detail"] == "Este turno se canceló: no hay cobro que confirmar."
    mensaje = await client.post(
        f"{API}/chats/{turno}/messages", headers=ana, json={"body": "Hola"}
    )
    assert mensaje.status_code == 409
