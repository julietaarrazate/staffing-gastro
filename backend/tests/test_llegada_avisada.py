"""Llegada avisada sin ubicación (ADR-0061).

La llegada se marca con la ubicación del teléfono. Adentro de un local, en un
subsuelo o con el permiso apagado el teléfono a veces no se ubica: la persona
que ya estaba en la puerta no tenía cómo decirlo y a las dos horas quedaba
como ausente. Ahora puede avisar que llegó; el comercio lo confirma con un
toque («Sí, llegó») o dice «Todavía no llegó». El aviso solo no es una
llegada, y si el comercio no contesta decide la administración, no el reloj.
"""

from datetime import datetime, timedelta, timezone
from uuid import UUID, uuid4

import pytest
from httpx import AsyncClient

from app.modules.shift.application import scheduler
from app.modules.shift.domain.entities import Shift
from app.modules.shift.domain.exceptions import InvalidShiftTransitionError
from app.modules.shift.domain.punctuality import (
    ESPERA_MINIMA_ANTES_DE_REVISAR,
    PLAZO_PARA_REVISAR_LA_LLEGADA,
    RECORDATORIO_DE_LLEGADA_AVISADA,
)
from app.modules.shift.domain.value_objects import ShiftStatus
from app.modules.shift.infrastructure.models import ShiftModel
from app.modules.worker.domain.value_objects import WorkerSkill
from app.modules.worker.infrastructure.models import WorkerProfileModel
from tests._turno_empezado import elegida_antes
from tests.conftest import auth_headers, make_admin
from tests.test_cuentas_suspendidas import _notices
from tests.test_scheduler import _confirmed_shift_starting_ago

API = "/api/v1"
AHORA = datetime(2026, 12, 28, 22, 30, tzinfo=timezone.utc)


def _turno(*, empieza_en: timedelta = timedelta(minutes=10)) -> Shift:
    inicio = AHORA + empieza_en
    return Shift(
        company_id=uuid4(),
        position=WorkerSkill.MOZO,
        quantity=1,
        start_at=inicio,
        end_at=inicio + timedelta(hours=5),
        pay_amount=50000,
        currency="ARS",
        status=ShiftStatus.CONFIRMADO,
        worker_profile_id=uuid4(),
    )


# --- Reglas puras -------------------------------------------------------------


def test_avisar_no_es_llegar_y_un_reintento_no_cuenta_dos_veces():
    turno = _turno()

    assert turno.report_arrival(AHORA) is True

    assert turno.status is ShiftStatus.CONFIRMADO
    assert turno.check_in_at is None
    assert turno.arrival_reported_at == AHORA
    assert turno.arrival_report_pending is True
    assert turno.arrival_in_review is False
    # El reintento (doble toque, sin señal) no pisa la hora del primer aviso.
    assert turno.report_arrival(AHORA + timedelta(minutes=3)) is False
    assert turno.arrival_reported_at == AHORA


def test_se_puede_avisar_desde_que_se_habilita_la_llegada_y_hasta_que_termina_el_turno():
    temprano = _turno(empieza_en=timedelta(hours=2))
    with pytest.raises(InvalidShiftTransitionError, match="Todavía no podés marcar tu llegada"):
        temprano.report_arrival(AHORA)
    assert temprano.arrival_reported_at is None

    terminado = _turno(empieza_en=-timedelta(hours=6))
    with pytest.raises(InvalidShiftTransitionError, match="ya terminó"):
        terminado.report_arrival(AHORA)

    sin_nadie = _turno()
    sin_nadie.status = ShiftStatus.BUSCANDO_PERSONAL
    with pytest.raises(InvalidShiftTransitionError):
        sin_nadie.report_arrival(AHORA)


def test_si_llego_deja_la_llegada_a_la_hora_del_aviso_no_a_la_del_toque():
    turno = _turno()
    turno.report_arrival(AHORA)

    turno.confirm_reported_arrival(AHORA + timedelta(minutes=25))

    assert turno.status is ShiftStatus.CHECK_IN
    assert turno.check_in_at == AHORA
    assert turno.arrival_report_pending is False
    # Queda el registro de que entró avisando.
    assert turno.arrival_reported_at == AHORA
    assert turno.arrival_confirmed_from_report is True


@pytest.mark.parametrize("aviso_en", [-timedelta(minutes=10), timedelta(minutes=25)])
def test_la_llegada_avisada_y_confirmada_no_mueve_la_puntualidad(aviso_en):
    """La hora la declaró la persona: ni suma si avisó temprano ni resta si
    avisó tarde, y al comercio no se le pregunta si fue a horario (ADR-0061)."""
    turno = _turno(empieza_en=-aviso_en)
    turno.report_arrival(AHORA)
    turno.confirm_reported_arrival(AHORA + timedelta(minutes=3))

    assert turno.arrival_on_time is None
    assert turno.marked_punctuality is None
    assert turno.counted_punctuality is None
    assert turno.arrival_late_minutes is None
    turno.status = ShiftStatus.FINALIZADO
    assert turno.asks_arrival_at_close is False


def test_si_despues_de_avisar_marca_con_ubicacion_la_puntualidad_se_mide():
    turno = _turno()
    turno.latitude, turno.longitude = -34.5875, -58.4300
    turno.start_at = datetime.now(timezone.utc) - timedelta(minutes=25)
    turno.end_at = turno.start_at + timedelta(hours=5)
    turno.report_arrival()
    turno.check_in(-34.5875, -58.4300, 20)

    assert turno.arrival_confirmed_from_report is False
    assert turno.marked_punctuality is False
    assert turno.arrival_late_minutes in (24, 25)


def test_todavia_no_llego_borra_el_aviso_y_no_es_una_ausencia():
    turno = _turno()
    turno.report_arrival(AHORA)

    assert turno.decline_reported_arrival(AHORA + timedelta(minutes=5)) is True

    assert turno.status is ShiftStatus.CONFIRMADO
    assert turno.worker_profile_id is not None
    assert turno.arrival_reported_at is None
    assert turno.no_show_at is None
    # Puede avisar de nuevo cuando esté adentro.
    assert turno.report_arrival(AHORA + timedelta(minutes=5)) is True


@pytest.mark.parametrize(
    "dicho_a",
    [
        # Falta menos de media hora para la ausencia automática.
        timedelta(hours=1, minutes=31),
        # La hora de la ausencia automática ya pasó y el reloj todavía no corrió.
        timedelta(hours=2, minutes=1),
    ],
)
def test_todavia_no_llego_sin_tiempo_no_borra_el_aviso_y_lo_manda_a_revision(dicho_a):
    """Si borrara el aviso, el reloj le marcaría la ausencia en la pasada
    siguiente a alguien que dijo que llegó, sin que pueda hacer nada."""
    turno = _turno(empieza_en=timedelta(0))
    turno.report_arrival(AHORA + timedelta(minutes=2))
    cuando = AHORA + dicho_a

    assert turno.decline_reported_arrival(cuando) is False

    assert turno.arrival_reported_at == AHORA + timedelta(minutes=2)
    assert turno.arrival_in_review is True
    assert turno.arrival_review_at == cuando
    assert turno.arrival_declined_at == cuando
    with pytest.raises(InvalidShiftTransitionError, match="avisó que llegó"):
        turno.auto_no_show(AHORA + timedelta(hours=3))
    assert turno.no_show_at is None
    # El comercio todavía puede decir que sí.
    turno.confirm_reported_arrival(AHORA + timedelta(hours=3))
    assert turno.status is ShiftStatus.CHECK_IN


def test_todavia_no_llego_con_el_turno_en_revision_lo_deja_en_revision():
    turno = _turno(empieza_en=timedelta(0))
    turno.report_arrival(AHORA + timedelta(minutes=2))
    turno.send_arrival_to_review(AHORA + timedelta(hours=2))

    assert turno.decline_reported_arrival(AHORA + timedelta(hours=2, minutes=10)) is False

    assert turno.arrival_in_review is True
    # La revisión empezó cuando empezó: el plazo no se corre.
    assert turno.arrival_review_at == AHORA + timedelta(hours=2)
    assert turno.arrival_declined_at == AHORA + timedelta(hours=2, minutes=10)
    # Un segundo toque no cambia cuándo lo dijo.
    turno.decline_reported_arrival(AHORA + timedelta(hours=2, minutes=20))
    assert turno.arrival_declined_at == AHORA + timedelta(hours=2, minutes=10)


def test_todavia_no_llego_con_justo_media_hora_por_delante_si_borra_el_aviso():
    turno = _turno(empieza_en=timedelta(0))
    turno.report_arrival(AHORA + timedelta(minutes=2))

    dicho = AHORA + timedelta(hours=1, minutes=30)
    assert turno.decline_reported_arrival(dicho) is True
    assert turno.arrival_reported_at is None
    assert turno.arrival_review_at is None
    # Queda anotado cuándo lo dijo: es el rato que tiene la persona.
    assert turno.arrival_declined_at == dicho
    # Y la ausencia automática cae justo cuando ese rato termina, no antes.
    assert turno.no_show_blocked_until == turno.automatic_absence_at


def test_un_aviso_nuevo_no_arrastra_el_no_de_antes():
    turno = _turno()
    turno.report_arrival(AHORA)
    turno.arrival_declined_at = AHORA  # como si hubiera quedado de un aviso anterior
    turno.decline_reported_arrival(AHORA + timedelta(minutes=1))

    assert turno.report_arrival(AHORA + timedelta(minutes=5)) is True
    assert turno.arrival_declined_at is None


def test_sin_aviso_no_hay_nada_que_confirmar_ni_que_negar():
    turno = _turno()
    with pytest.raises(InvalidShiftTransitionError, match="aviso de llegada"):
        turno.confirm_reported_arrival(AHORA)
    with pytest.raises(InvalidShiftTransitionError, match="aviso de llegada"):
        turno.decline_reported_arrival()
    with pytest.raises(InvalidShiftTransitionError, match="aviso de llegada"):
        turno.send_arrival_to_review(AHORA)


def test_con_un_aviso_sin_contestar_no_cae_la_ausencia_ni_del_reloj_ni_del_comercio():
    turno = _turno(empieza_en=-timedelta(minutes=20))
    turno.report_arrival(AHORA)

    with pytest.raises(InvalidShiftTransitionError, match="avisó que llegó"):
        turno.auto_no_show(AHORA + timedelta(hours=3))
    # El comercio primero contesta el aviso: no la deja ausente de un toque.
    with pytest.raises(InvalidShiftTransitionError, match="Primero contestá el aviso"):
        turno.no_show(AHORA + timedelta(minutes=30))
    assert turno.status is ShiftStatus.CONFIRMADO
    assert turno.no_show_at is None

    # Dijo «Todavía no llegó» a tiempo: a la persona se le dan 30 minutos
    # para marcar la llegada o avisar de nuevo. Antes, dos toques seguidos
    # del comercio la dejaban ausente sin que pudiera hacer nada.
    dicho = AHORA + timedelta(minutes=30)
    assert turno.decline_reported_arrival(dicho) is True
    assert turno.no_show_blocked_until == dicho + timedelta(minutes=30)
    for despues in (timedelta(seconds=1), timedelta(minutes=29)):
        with pytest.raises(InvalidShiftTransitionError, match="Le acabamos de avisar"):
            turno.no_show(dicho + despues)
    assert turno.no_show_at is None
    # Pasado ese rato sin llegada ni aviso nuevo, la ausencia es la de siempre.
    turno.no_show(dicho + timedelta(minutes=30))
    assert turno.no_show_at is not None
    assert turno.arrival_declined_at is None


def test_si_avisa_de_nuevo_en_ese_rato_vuelve_a_esperar_la_respuesta_del_comercio():
    turno = _turno(empieza_en=-timedelta(minutes=20))
    turno.report_arrival(AHORA)
    turno.decline_reported_arrival(AHORA + timedelta(minutes=5))

    assert turno.report_arrival(AHORA + timedelta(minutes=10)) is True

    assert turno.no_show_blocked_until is None
    with pytest.raises(InvalidShiftTransitionError, match="Primero contestá el aviso"):
        turno.no_show(AHORA + timedelta(minutes=50))


@pytest.mark.parametrize(
    "dicho_a",
    [
        # Faltan menos de 30 minutos para que termine: no le queda rato.
        timedelta(minutes=35),
        # El turno ya terminó: no puede avisar de nuevo.
        timedelta(minutes=70),
    ],
)
def test_en_un_turno_corto_todavia_no_llego_cerca_del_fin_va_a_revision(dicho_a):
    """El tiempo que queda se mide también contra el fin del turno: pasado
    el fin ya no se puede avisar, así que borrar el aviso la dejaba sin
    salida hasta la ausencia automática."""
    turno = _turno(empieza_en=timedelta(0))
    turno.end_at = turno.start_at + timedelta(hours=1)
    turno.report_arrival(AHORA + timedelta(minutes=1))

    assert turno.decline_reported_arrival(AHORA + dicho_a) is False

    assert turno.arrival_reported_at is not None
    assert turno.arrival_in_review is True
    with pytest.raises(InvalidShiftTransitionError, match="avisó que llegó"):
        turno.auto_no_show(AHORA + timedelta(hours=2, minutes=1))
    assert turno.no_show_at is None


def test_la_ausencia_de_la_revision_solo_vale_con_el_turno_en_revision():
    turno = _turno(empieza_en=-timedelta(minutes=20))
    turno.report_arrival(AHORA)
    with pytest.raises(InvalidShiftTransitionError, match="llegada en revisión"):
        turno.review_no_show(AHORA + timedelta(hours=3))

    turno.send_arrival_to_review(AHORA + timedelta(hours=2))
    turno.review_no_show(AHORA + timedelta(hours=3))

    assert turno.no_show_at is not None
    assert turno.arrival_reported_at is None
    assert turno.arrival_declined_at is None


def test_el_plazo_de_pago_cuenta_desde_que_se_confirmo_una_llegada_avisada_tarde():
    """Si la administración (o el comercio) confirma la llegada con el turno
    ya terminado, hasta ese momento no figuraba como trabajado: el «pago a
    tiempo» no puede correr desde el fin del turno."""
    turno = _turno(empieza_en=-timedelta(minutes=20))
    turno.report_arrival(AHORA)
    assert turno.payment_due_from == turno.end_at

    tres_dias_despues = turno.end_at + timedelta(days=3)
    turno.send_arrival_to_review(AHORA + timedelta(hours=2))
    turno.confirm_reported_arrival(tres_dias_despues)
    assert turno.payment_due_from == tres_dias_despues

    # Confirmada durante el turno, el plazo es el de siempre.
    otro = _turno(empieza_en=-timedelta(minutes=20))
    otro.report_arrival(AHORA)
    otro.confirm_reported_arrival(AHORA + timedelta(minutes=5))
    assert otro.payment_due_from == otro.end_at


def test_sin_respuesta_pasa_a_revision_una_sola_vez_y_tiene_plazo():
    turno = _turno(empieza_en=-timedelta(minutes=20))
    turno.report_arrival(AHORA)
    assert turno.arrival_review_closes_at is None

    cuando = AHORA + timedelta(hours=2)
    assert turno.send_arrival_to_review(cuando) is True
    assert turno.send_arrival_to_review(cuando + timedelta(hours=1)) is False

    assert turno.arrival_in_review is True
    assert turno.arrival_review_closes_at == cuando + PLAZO_PARA_REVISAR_LA_LLEGADA
    # En revisión el comercio todavía puede contestar.
    turno.confirm_reported_arrival(cuando + timedelta(hours=5))
    assert turno.status is ShiftStatus.CHECK_IN
    assert turno.arrival_in_review is False


def test_marcar_la_llegada_con_ubicacion_despues_de_avisar_deja_de_esperar_respuesta():
    turno = _turno()
    turno.latitude, turno.longitude = -34.5875, -58.4300
    turno.start_at = datetime.now(timezone.utc) + timedelta(minutes=10)
    turno.end_at = turno.start_at + timedelta(hours=5)
    turno.report_arrival()

    turno.check_in(-34.5875, -58.4300, 20)

    assert turno.status is ShiftStatus.CHECK_IN
    assert turno.arrival_report_pending is False
    with pytest.raises(InvalidShiftTransitionError, match="aviso de llegada"):
        turno.confirm_reported_arrival()


# --- API y scheduler ----------------------------------------------------------


def _now() -> datetime:
    return datetime.now(timezone.utc).replace(tzinfo=None)


async def _fila(session_factory, shift_id: str) -> ShiftModel:
    async with session_factory() as session:
        return await session.get(ShiftModel, UUID(shift_id))


async def _mover(session_factory, shift_id: str, **campos) -> None:
    async with session_factory() as session:
        model = await session.get(ShiftModel, UUID(shift_id))
        for campo, valor in campos.items():
            setattr(model, campo, valor)
        if "start_at" in campos:
            model.end_at = model.start_at + timedelta(hours=5)
            # Mover el inicio es hacer de cuenta que pasó el tiempo: a la
            # persona la habían elegido antes.
            elegida_antes(model)
        await session.commit()


async def _perfil_de(session_factory, shift_id: str) -> WorkerProfileModel:
    async with session_factory() as session:
        turno = await session.get(ShiftModel, UUID(shift_id))
        return await session.get(WorkerProfileModel, turno.worker_profile_id)


async def _turno_por_empezar(
    client: AsyncClient, tag: str, *, empezo_hace: timedelta = -timedelta(minutes=10)
) -> tuple[str, dict, dict]:
    return await _confirmed_shift_starting_ago(
        client, f"lleg_{tag}_emp@staffya.com", f"lleg_{tag}_w@staffya.com", ago=empezo_hace
    )


async def _avisar(client: AsyncClient, shift_id: str, worker: dict):
    return await client.post(f"{API}/shifts/{shift_id}/report-arrival", headers=worker)


@pytest.mark.asyncio
async def test_la_persona_avisa_y_el_comercio_se_entera_en_el_momento(
    client: AsyncClient, session_factory
):
    shift_id, employer, worker = await _turno_por_empezar(client, "avisa")

    respuesta = await _avisar(client, shift_id, worker)

    assert respuesta.status_code == 200, respuesta.text
    cuerpo = respuesta.json()
    assert cuerpo["status"] == "confirmado"
    assert cuerpo["check_in_at"] is None
    assert cuerpo["arrival_reported_at"] is not None
    assert cuerpo["arrival_in_review"] is False

    [aviso] = await _notices(client, employer, "arrival_reported")
    assert aviso["title"] == "Test User avisó que llegó"
    assert "Su teléfono no pudo ubicarse: confirmalo desde tu panel." in aviso["message"]
    assert aviso["link"] == f"/shifts?turno={shift_id}"
    # El comercio lo ve en el turno.
    visto = (await client.get(f"{API}/shifts/{shift_id}", headers=employer)).json()
    assert visto["arrival_reported_at"] == cuerpo["arrival_reported_at"]
    # Queda contado para la administración, sin tocar la reputación.
    perfil = await _perfil_de(session_factory, shift_id)
    assert perfil.arrival_reports == 1
    assert perfil.no_shows == 0

    # Un segundo toque no manda otro aviso ni cuenta dos veces.
    otra = await _avisar(client, shift_id, worker)
    assert otra.status_code == 200
    assert otra.json()["arrival_reported_at"] == cuerpo["arrival_reported_at"]
    assert len(await _notices(client, employer, "arrival_reported")) == 1
    assert (await _perfil_de(session_factory, shift_id)).arrival_reports == 1


@pytest.mark.asyncio
async def test_si_llego_registra_la_llegada_a_la_hora_del_aviso(
    client: AsyncClient, session_factory
):
    shift_id, employer, worker = await _turno_por_empezar(client, "si")
    avisado = (await _avisar(client, shift_id, worker)).json()["arrival_reported_at"]
    # El comercio lo mira 20 minutos después.
    hace_20 = _now() - timedelta(minutes=20)
    await _mover(session_factory, shift_id, arrival_reported_at=hace_20)

    respuesta = await client.post(f"{API}/shifts/{shift_id}/confirm-arrival", headers=employer)

    assert respuesta.status_code == 200, respuesta.text
    cuerpo = respuesta.json()
    assert cuerpo["status"] == "check_in"
    assert cuerpo["check_in_at"] != avisado
    assert datetime.fromisoformat(cuerpo["check_in_at"]).replace(tzinfo=None) == hace_20
    assert cuerpo["arrival_in_review"] is False

    [aviso] = await _notices(client, worker, "arrival_report_answered")
    assert aviso["title"] == "El local confirmó tu llegada"
    assert "la hora en que avisaste" in aviso["message"]
    assert aviso["link"] == f"/my-shifts?turno={shift_id}"
    # Ya no hay aviso que contestar.
    de_nuevo = await client.post(f"{API}/shifts/{shift_id}/confirm-arrival", headers=employer)
    assert de_nuevo.status_code == 400


@pytest.mark.asyncio
async def test_un_turno_cerrado_con_llegada_avisada_no_mueve_la_puntualidad(
    client: AsyncClient, session_factory
):
    """Avisó 20 minutos tarde y el comercio dijo «Sí, llegó»: el turno cuenta
    como trabajado, pero no entra en la puntualidad ni se le pregunta al
    comercio si llegó a horario."""
    shift_id, employer, worker = await _turno_por_empezar(
        client, "punt", empezo_hace=timedelta(minutes=20)
    )
    await _avisar(client, shift_id, worker)
    confirmado = await client.post(f"{API}/shifts/{shift_id}/confirm-arrival", headers=employer)
    assert confirmado.status_code == 200, confirmado.text
    assert confirmado.json()["arrival_late_minutes"] is None

    for quien, paso, cuerpo in (
        (worker, "start-working", None),
        (worker, "check-out", {"latitude": -34.58, "longitude": -58.43}),
        (employer, "finish", None),
    ):
        kwargs = {"json": cuerpo} if cuerpo is not None else {}
        respuesta = await client.post(f"{API}/shifts/{shift_id}/{paso}", headers=quien, **kwargs)
        assert respuesta.status_code == 200, f"{paso}: {respuesta.text}"

    detalle = (await client.get(f"{API}/shifts/{shift_id}", headers=employer)).json()
    assert detalle["status"] == "finalizado"
    assert detalle["asks_arrival_at_close"] is False
    assert detalle["arrival_late_minutes"] is None
    perfil = await _perfil_de(session_factory, shift_id)
    assert perfil.events_completed == 1
    assert perfil.punctuality_samples == 0
    assert perfil.punctuality_on_time == 0
    no_se_pregunta = await client.post(
        f"{API}/shifts/{shift_id}/arrival-at-close", headers=employer, json={"on_time": False}
    )
    assert no_se_pregunta.status_code == 400


@pytest.mark.asyncio
async def test_todavia_no_llego_vuelve_atras_sin_contarle_nada_a_nadie(
    client: AsyncClient, session_factory
):
    shift_id, employer, worker = await _turno_por_empezar(client, "no")
    await _avisar(client, shift_id, worker)

    respuesta = await client.post(f"{API}/shifts/{shift_id}/decline-arrival", headers=employer)

    assert respuesta.status_code == 200, respuesta.text
    cuerpo = respuesta.json()
    assert cuerpo["status"] == "confirmado"
    assert cuerpo["arrival_reported_at"] is None
    assert cuerpo["worker_profile_id"] is not None
    [aviso] = await _notices(client, worker, "arrival_report_answered")
    assert aviso["title"] == "El local todavía no te vio"
    perfil = await _perfil_de(session_factory, shift_id)
    assert perfil.no_shows == 0
    assert perfil.cancellations == 0

    # Puede avisar de nuevo, y el comercio se entera otra vez.
    assert (await _avisar(client, shift_id, worker)).json()["arrival_reported_at"] is not None
    assert len(await _notices(client, employer, "arrival_reported")) == 2


@pytest.mark.asyncio
async def test_no_se_puede_avisar_ni_contestar_por_un_turno_ajeno(
    client: AsyncClient, session_factory
):
    shift_id, _employer, worker = await _turno_por_empezar(client, "ajeno")
    otra_persona = await auth_headers(client, "worker", "lleg_ajeno_w2@staffya.com")
    await client.post(
        f"{API}/workers/me/profile", headers=otra_persona, json={"skills": ["mozo"]}
    )
    otro_comercio = await auth_headers(client, "employer", "lleg_ajeno_emp2@staffya.com")
    await client.post(
        f"{API}/companies/me/profile",
        headers=otro_comercio,
        json={"name": "Otro Bar", "city": "Palermo"},
    )

    assert (await _avisar(client, shift_id, otra_persona)).status_code == 404
    await _avisar(client, shift_id, worker)
    for accion in ("confirm-arrival", "decline-arrival"):
        ajeno = await client.post(f"{API}/shifts/{shift_id}/{accion}", headers=otro_comercio)
        assert ajeno.status_code == 404
        de_la_persona = await client.post(f"{API}/shifts/{shift_id}/{accion}", headers=worker)
        assert de_la_persona.status_code == 403
    # Las de la administración, sólo para la administración.
    for headers in (worker, otro_comercio):
        assert (
            await client.get(f"{API}/admin/arrival-reviews", headers=headers)
        ).status_code == 403
    assert (await _fila(session_factory, shift_id)).arrival_reported_at is not None


@pytest.mark.asyncio
async def test_a_quien_aviso_no_se_le_pide_marcar_ni_se_alerta_al_comercio(
    client: AsyncClient, session_factory, monkeypatch
):
    monkeypatch.setattr(scheduler, "AsyncSessionLocal", session_factory)
    shift_id, employer, worker = await _turno_por_empezar(client, "sinrecord")
    await _avisar(client, shift_id, worker)
    # Ya es la hora de inicio y pasaron los cinco minutos.
    await _mover(session_factory, shift_id, start_at=_now() - timedelta(minutes=6))

    proxima = await scheduler.run_attendance_check()

    assert await _notices(client, worker, "checkin_reminder") == []
    assert await _notices(client, employer, "worker_not_checked_in") == []
    assert (await _fila(session_factory, shift_id)).checkin_reminder_step == 0
    # Lo próximo que mira el reloj es el recordatorio al comercio.
    fila = await _fila(session_factory, shift_id)
    assert proxima == fila.arrival_reported_at.replace(tzinfo=None) + RECORDATORIO_DE_LLEGADA_AVISADA


@pytest.mark.asyncio
async def test_a_los_diez_minutos_sin_respuesta_se_le_recuerda_al_comercio_una_vez(
    client: AsyncClient, session_factory, monkeypatch
):
    monkeypatch.setattr(scheduler, "AsyncSessionLocal", session_factory)
    shift_id, employer, worker = await _turno_por_empezar(client, "record")
    await _avisar(client, shift_id, worker)

    await scheduler.run_attendance_check()
    assert len(await _notices(client, employer, "arrival_reported")) == 1

    await _mover(
        session_factory,
        shift_id,
        arrival_reported_at=_now() - RECORDATORIO_DE_LLEGADA_AVISADA - timedelta(minutes=1),
    )
    await scheduler.run_attendance_check()
    await scheduler.run_attendance_check()

    titulos = [a["title"] for a in await _notices(client, employer, "arrival_reported")]
    assert sorted(titulos) == ["Test User avisó que llegó", "¿Llegó Test User?"]
    assert (await _fila(session_factory, shift_id)).status == "confirmado"


@pytest.mark.asyncio
async def test_a_las_dos_horas_sin_respuesta_no_queda_ausente_va_a_revision(
    client: AsyncClient, session_factory, monkeypatch
):
    monkeypatch.setattr(scheduler, "AsyncSessionLocal", session_factory)
    admin = await make_admin(client, session_factory, "lleg_admin1@staffya.com")
    shift_id, employer, worker = await _turno_por_empezar(client, "revision")
    await _avisar(client, shift_id, worker)
    await _mover(
        session_factory,
        shift_id,
        start_at=_now() - timedelta(hours=2, minutes=5),
        arrival_reported_at=_now() - timedelta(hours=2, minutes=10),
    )

    await scheduler.run_attendance_check()
    proxima = await scheduler.run_attendance_check()

    fila = await _fila(session_factory, shift_id)
    assert fila.status == "confirmado"
    assert fila.worker_profile_id is not None
    assert fila.no_show_at is None
    assert fila.arrival_review_at is not None
    assert (await _perfil_de(session_factory, shift_id)).no_shows == 0
    assert await _notices(client, worker, "shift_no_show") == []
    # Lo próximo que mira el reloj es el cierre solo, a los siete días.
    assert proxima == fila.arrival_review_at.replace(tzinfo=None) + PLAZO_PARA_REVISAR_LA_LLEGADA

    [a_la_persona] = await _notices(client, worker, "arrival_report_answered")
    assert a_la_persona["title"] == "Estamos revisando tu llegada"
    assert "no te cuenta como ausencia" in a_la_persona["message"]
    al_comercio = [a["title"] for a in await _notices(client, employer, "arrival_reported")]
    assert "Falta confirmar si Test User llegó" in al_comercio
    [alerta] = [
        a
        for a in await _notices(client, admin, "admin_alert")
        if a["title"] == "Una llegada avisada quedó sin confirmar"
    ]
    assert alerta["link"] == "/admin/problemas"

    [en_revision] = (
        await client.get(f"{API}/admin/arrival-reviews", headers=admin)
    ).json()
    assert en_revision["shift_id"] == shift_id
    assert en_revision["worker_name"] == "Test User"
    assert en_revision["company_name"] == "Bar Palermo"
    assert en_revision["worker_arrival_reports"] == 1
    # Las dos partes ven que está en revisión.
    for headers in (worker, employer):
        visto = (await client.get(f"{API}/shifts/{shift_id}", headers=headers)).json()
        assert visto["arrival_in_review"] is True
    # La portada «Hoy» de la administración lo cuenta, aparte de los problemas.
    hoy = (await client.get(f"{API}/admin/today", headers=admin)).json()
    assert hoy["arrival_reviews"] == 1
    assert hoy["open_problems"] == 0
    # Y la ficha de la persona dice cuántas veces avisó sin ubicación.
    ficha = (
        await client.get(f"{API}/admin/users/{en_revision['worker_user_id']}", headers=admin)
    ).json()
    assert ficha["worker"]["arrival_reports"] == 1
    assert ficha["worker"]["no_shows"] == 0


@pytest.mark.asyncio
async def test_quien_aviso_recien_no_pasa_a_revision_antes_de_media_hora(
    client: AsyncClient, session_factory, monkeypatch
):
    """Avisó a la hora y cincuenta: el comercio tiene media hora para
    contestar antes de que lo mire la administración."""
    monkeypatch.setattr(scheduler, "AsyncSessionLocal", session_factory)
    shift_id, _employer, worker = await _turno_por_empezar(client, "mediahora")
    await _mover(session_factory, shift_id, start_at=_now() - timedelta(hours=1, minutes=50))
    assert (await _avisar(client, shift_id, worker)).status_code == 200
    await _mover(session_factory, shift_id, start_at=_now() - timedelta(hours=2, minutes=5))

    proxima = await scheduler.run_attendance_check()

    fila = await _fila(session_factory, shift_id)
    assert fila.status == "confirmado"
    assert fila.arrival_review_at is None
    assert fila.no_show_at is None
    avisado = fila.arrival_reported_at.replace(tzinfo=None)
    assert proxima == avisado + RECORDATORIO_DE_LLEGADA_AVISADA

    await _mover(
        session_factory,
        shift_id,
        arrival_reported_at=_now() - ESPERA_MINIMA_ANTES_DE_REVISAR - timedelta(minutes=1),
    )
    await scheduler.run_attendance_check()
    assert (await _fila(session_factory, shift_id)).arrival_review_at is not None


async def _en_revision(
    client: AsyncClient, session_factory, monkeypatch, tag: str
) -> tuple[str, dict, dict, dict]:
    monkeypatch.setattr(scheduler, "AsyncSessionLocal", session_factory)
    admin = await make_admin(client, session_factory, f"lleg_{tag}_admin@staffya.com")
    shift_id, employer, worker = await _turno_por_empezar(client, tag)
    await _avisar(client, shift_id, worker)
    await _mover(
        session_factory,
        shift_id,
        start_at=_now() - timedelta(hours=2, minutes=5),
        arrival_reported_at=_now() - timedelta(hours=2, minutes=10),
        arrival_report_reminder_sent_at=_now() - timedelta(hours=2),
    )
    await scheduler.run_attendance_check()
    assert (await _fila(session_factory, shift_id)).arrival_review_at is not None
    return shift_id, employer, worker, admin


async def _resolver(client: AsyncClient, shift_id: str, admin: dict, *, arrived: bool):
    return await client.post(
        f"{API}/admin/arrival-reviews/{shift_id}/resolve", headers=admin, json={"arrived": arrived}
    )


@pytest.mark.asyncio
async def test_la_administracion_dice_que_llego_y_queda_con_la_hora_del_aviso(
    client: AsyncClient, session_factory, monkeypatch
):
    shift_id, _employer, worker, admin = await _en_revision(
        client, session_factory, monkeypatch, "admsi"
    )
    avisado = (await _fila(session_factory, shift_id)).arrival_reported_at

    respuesta = await _resolver(client, shift_id, admin, arrived=True)

    assert respuesta.status_code == 204, respuesta.text
    fila = await _fila(session_factory, shift_id)
    assert fila.status == "check_in"
    assert fila.check_in_at == avisado
    assert (await _perfil_de(session_factory, shift_id)).no_shows == 0
    titulos = [a["title"] for a in await _notices(client, worker, "arrival_report_answered")]
    assert "Oído confirmó tu llegada" in titulos
    assert (await client.get(f"{API}/admin/arrival-reviews", headers=admin)).json() == []
    # Quedó anotado quién lo resolvió y cómo.
    acciones = (await client.get(f"{API}/admin/actions", headers=admin)).json()
    [accion] = [a for a in acciones if a["action"] == "resolver_llegada"]
    assert accion["target_id"] == shift_id
    assert accion["reason"] == "llego"
    # Ya resuelto: no se puede resolver de nuevo.
    assert (await _resolver(client, shift_id, admin, arrived=False)).status_code == 409


@pytest.mark.asyncio
async def test_la_administracion_dice_que_no_se_presento_y_cuenta_la_ausencia(
    client: AsyncClient, session_factory, monkeypatch
):
    shift_id, employer, worker, admin = await _en_revision(
        client, session_factory, monkeypatch, "admno"
    )
    perfil_id = (await _fila(session_factory, shift_id)).worker_profile_id

    respuesta = await _resolver(client, shift_id, admin, arrived=False)

    assert respuesta.status_code == 204, respuesta.text
    fila = await _fila(session_factory, shift_id)
    assert fila.worker_profile_id is None
    assert fila.no_show_at is not None
    assert fila.last_no_show_worker_profile_id == perfil_id
    assert fila.arrival_reported_at is None
    async with session_factory() as session:
        assert (await session.get(WorkerProfileModel, perfil_id)).no_shows == 1
    [a_la_persona] = await _notices(client, worker, "shift_no_show")
    assert a_la_persona["title"] == "Revisamos tu aviso de llegada"
    assert "quedó como ausencia" in a_la_persona["message"]
    # Al comercio no se le dice «Marcaste que…»: no lo marcó él.
    del_comercio = [
        a
        for a in (await client.get(f"{API}/notifications", headers=employer)).json()
        if "Marcaste que" in a["message"]
    ]
    assert del_comercio == []
    acciones = (await client.get(f"{API}/admin/actions", headers=admin)).json()
    [accion] = [a for a in acciones if a["action"] == "resolver_llegada"]
    assert accion["reason"] == "no_se_presento"


@pytest.mark.asyncio
async def test_todavia_no_llego_con_el_turno_en_revision_no_deja_ausente_a_nadie(
    client: AsyncClient, session_factory, monkeypatch
):
    """El caso que encontró la revisión: el comercio dice «Todavía no llegó»
    con el turno ya en revisión. Antes borraba el aviso y la pasada siguiente
    del reloj marcaba la ausencia, recién después de decirle a la persona
    «no te cuenta como ausencia»."""
    shift_id, employer, worker, admin = await _en_revision(
        client, session_factory, monkeypatch, "revno"
    )
    perfil_id = (await _fila(session_factory, shift_id)).worker_profile_id

    respuesta = await client.post(f"{API}/shifts/{shift_id}/decline-arrival", headers=employer)

    assert respuesta.status_code == 200, respuesta.text
    cuerpo = respuesta.json()
    assert cuerpo["status"] == "confirmado"
    assert cuerpo["arrival_reported_at"] is not None
    assert cuerpo["arrival_in_review"] is True
    assert cuerpo["arrival_declined_at"] is not None

    await scheduler.run_attendance_check()
    await scheduler.run_attendance_check()

    fila = await _fila(session_factory, shift_id)
    assert fila.status == "confirmado"
    assert fila.no_show_at is None
    assert fila.worker_profile_id == perfil_id
    async with session_factory() as session:
        assert (await session.get(WorkerProfileModel, perfil_id)).no_shows == 0
    [dicho] = [
        a
        for a in await _notices(client, worker, "arrival_report_answered")
        if a["title"] == "El local dijo que todavía no te vio"
    ]
    assert "no te cuenta como ausencia" in dicho["message"]
    assert "avisá de nuevo" not in dicho["message"]
    # La administración ve las dos versiones: avisó, y el comercio dijo que no.
    [en_revision] = (await client.get(f"{API}/admin/arrival-reviews", headers=admin)).json()
    assert en_revision["shift_id"] == shift_id
    assert en_revision["declined_at"] is not None

    # Un segundo toque no le vuelve a avisar a la persona.
    antes = len(await _notices(client, worker, "arrival_report_answered"))
    await client.post(f"{API}/shifts/{shift_id}/decline-arrival", headers=employer)
    assert len(await _notices(client, worker, "arrival_report_answered")) == antes
    # Y la administración decide: acá, que no se presentó.
    assert (await _resolver(client, shift_id, admin, arrived=False)).status_code == 204
    async with session_factory() as session:
        assert (await session.get(WorkerProfileModel, perfil_id)).no_shows == 1


@pytest.mark.asyncio
async def test_todavia_no_llego_pasadas_las_dos_horas_va_a_revision_no_a_ausencia(
    client: AsyncClient, session_factory, monkeypatch
):
    """El comercio contesta «Todavía no llegó» justo cuando ya venció la
    ausencia automática y el reloj todavía no pasó: el turno entra a revisión
    en ese momento, con aviso a la administración, y el reloj no lo toca."""
    monkeypatch.setattr(scheduler, "AsyncSessionLocal", session_factory)
    admin = await make_admin(client, session_factory, "lleg_tarde_admin@staffya.com")
    shift_id, employer, worker = await _turno_por_empezar(client, "tarde")
    await _avisar(client, shift_id, worker)
    await _mover(
        session_factory,
        shift_id,
        start_at=_now() - timedelta(hours=2, minutes=5),
        arrival_reported_at=_now() - timedelta(hours=2, minutes=10),
        arrival_report_reminder_sent_at=_now() - timedelta(hours=2),
    )
    perfil_id = (await _fila(session_factory, shift_id)).worker_profile_id

    respuesta = await client.post(f"{API}/shifts/{shift_id}/decline-arrival", headers=employer)

    assert respuesta.status_code == 200, respuesta.text
    assert respuesta.json()["arrival_in_review"] is True
    await scheduler.run_attendance_check()
    fila = await _fila(session_factory, shift_id)
    assert fila.status == "confirmado"
    assert fila.no_show_at is None
    assert fila.arrival_review_at is not None
    async with session_factory() as session:
        assert (await session.get(WorkerProfileModel, perfil_id)).no_shows == 0
    [en_revision] = (await client.get(f"{API}/admin/arrival-reviews", headers=admin)).json()
    assert en_revision["declined_at"] is not None
    # Entró a revisión por el «no» del comercio: no se le manda además el
    # «no lo confirmaste» de cuando no contesta.
    al_comercio = [a["title"] for a in await _notices(client, employer, "arrival_reported")]
    assert not any(t.startswith("Falta confirmar") for t in al_comercio)
    hoy = (await client.get(f"{API}/admin/today", headers=admin)).json()
    assert hoy["arrival_reviews"] == 1


@pytest.mark.asyncio
async def test_con_un_aviso_sin_contestar_el_comercio_no_puede_marcar_no_se_presento(
    client: AsyncClient, session_factory
):
    shift_id, employer, worker = await _turno_por_empezar(
        client, "nsp", empezo_hace=timedelta(minutes=20)
    )
    await _avisar(client, shift_id, worker)

    respuesta = await client.post(f"{API}/shifts/{shift_id}/no-show", headers=employer)

    assert respuesta.status_code == 400, respuesta.text
    assert "Primero contestá el aviso" in respuesta.json()["detail"]
    fila = await _fila(session_factory, shift_id)
    assert fila.status == "confirmado"
    assert fila.no_show_at is None
    assert (await _perfil_de(session_factory, shift_id)).no_shows == 0

    # Contesta que todavía no (con tiempo por delante): a la persona se le
    # dan 30 minutos, y en ese rato el comercio no la puede dejar ausente.
    dicho = await client.post(f"{API}/shifts/{shift_id}/decline-arrival", headers=employer)
    assert dicho.json()["no_show_blocked_until"] is not None
    enseguida = await client.post(f"{API}/shifts/{shift_id}/no-show", headers=employer)
    assert enseguida.status_code == 400, enseguida.text
    assert "Le acabamos de avisar" in enseguida.json()["detail"]
    assert (await _perfil_de(session_factory, shift_id)).no_shows == 0
    [aviso] = await _notices(client, worker, "arrival_report_answered")
    assert "tenés 30 minutos" in aviso["message"]

    # Pasado ese rato sin llegada ni aviso nuevo, sí puede.
    await _mover(session_factory, shift_id, arrival_declined_at=_now() - timedelta(minutes=31))
    despues = await client.post(f"{API}/shifts/{shift_id}/no-show", headers=employer)
    assert despues.status_code == 200, despues.text
    fila = await _fila(session_factory, shift_id)
    assert fila.no_show_at is not None
    assert fila.arrival_declined_at is None


@pytest.mark.asyncio
async def test_si_la_persona_cancela_con_un_aviso_pendiente_el_aviso_no_pasa_al_reemplazo(
    client: AsyncClient, session_factory
):
    shift_id, employer, worker = await _turno_por_empezar(client, "canc")
    await _avisar(client, shift_id, worker)

    cancelado = await client.post(f"{API}/shifts/{shift_id}/worker-cancel", headers=worker)

    assert cancelado.status_code == 200, cancelado.text
    fila = await _fila(session_factory, shift_id)
    assert fila.worker_profile_id is None
    assert fila.arrival_reported_at is None
    assert fila.arrival_review_at is None
    assert fila.arrival_declined_at is None
    # Ya no hay aviso que contestar.
    sin_aviso = await client.post(f"{API}/shifts/{shift_id}/confirm-arrival", headers=employer)
    assert sin_aviso.status_code == 400


@pytest.mark.asyncio
async def test_si_el_comercio_cancela_con_un_aviso_pendiente_no_queda_nada_en_revision(
    client: AsyncClient, session_factory, monkeypatch
):
    shift_id, employer, _worker, admin = await _en_revision(
        client, session_factory, monkeypatch, "cancemp"
    )
    perfil_id = (await _fila(session_factory, shift_id)).worker_profile_id

    cancelado = await client.post(f"{API}/shifts/{shift_id}/cancel", headers=employer)

    assert cancelado.status_code == 200, cancelado.text
    assert (await client.get(f"{API}/admin/arrival-reviews", headers=admin)).json() == []
    await scheduler.run_attendance_check()
    fila = await _fila(session_factory, shift_id)
    assert fila.status == "cancelado"
    assert fila.no_show_at is None
    async with session_factory() as session:
        assert (await session.get(WorkerProfileModel, perfil_id)).no_shows == 0


@pytest.mark.asyncio
async def test_en_revision_el_comercio_todavia_puede_contestar(
    client: AsyncClient, session_factory, monkeypatch
):
    shift_id, employer, _worker, admin = await _en_revision(
        client, session_factory, monkeypatch, "revcom"
    )

    respuesta = await client.post(f"{API}/shifts/{shift_id}/confirm-arrival", headers=employer)

    assert respuesta.status_code == 200, respuesta.text
    assert respuesta.json()["status"] == "check_in"
    assert (await client.get(f"{API}/admin/arrival-reviews", headers=admin)).json() == []


@pytest.mark.asyncio
async def test_si_nadie_lo_resuelve_en_siete_dias_se_cierra_sin_efectos(
    client: AsyncClient, session_factory, monkeypatch
):
    shift_id, employer, worker, admin = await _en_revision(
        client, session_factory, monkeypatch, "vence"
    )
    perfil_id = (await _fila(session_factory, shift_id)).worker_profile_id

    # Todavía en plazo: no pasa nada.
    await scheduler.run_attendance_check()
    assert (await _fila(session_factory, shift_id)).status == "confirmado"

    await _mover(
        session_factory,
        shift_id,
        arrival_review_at=_now() - PLAZO_PARA_REVISAR_LA_LLEGADA - timedelta(minutes=1),
    )
    await scheduler.run_attendance_check()
    await scheduler.run_attendance_check()

    fila = await _fila(session_factory, shift_id)
    assert fila.status == "cancelado"
    assert fila.no_show_at is None
    async with session_factory() as session:
        perfil = await session.get(WorkerProfileModel, perfil_id)
        assert perfil.no_shows == 0
        assert perfil.cancellations == 0
        assert perfil.events_completed == 0
    comercio = (await client.get(f"{API}/companies/me/profile", headers=employer)).json()
    assert comercio["late_cancellations"] == 0
    titulos = [a["title"] for a in await _notices(client, worker, "arrival_report_answered")]
    assert titulos.count("El turno se cerró sin confirmar tu llegada") == 1
    al_comercio = [a["title"] for a in await _notices(client, employer, "arrival_reported")]
    assert al_comercio.count("Un turno se cerró sin confirmar la llegada") == 1
    assert (await client.get(f"{API}/admin/arrival-reviews", headers=admin)).json() == []


@pytest.mark.asyncio
async def test_despues_de_todavia_no_llego_vuelve_a_correr_la_ausencia_de_siempre(
    client: AsyncClient, session_factory, monkeypatch
):
    monkeypatch.setattr(scheduler, "AsyncSessionLocal", session_factory)
    shift_id, employer, worker = await _turno_por_empezar(client, "vuelve")
    await _avisar(client, shift_id, worker)
    await client.post(f"{API}/shifts/{shift_id}/decline-arrival", headers=employer)
    perfil_id = (await _fila(session_factory, shift_id)).worker_profile_id
    await _mover(session_factory, shift_id, start_at=_now() - timedelta(hours=2, minutes=5))

    # Dentro del rato que se le dio para marcar o avisar de nuevo, ni el reloj
    # la deja ausente (no debería llegar a darse: el aviso sólo se borra con
    # ese margen por delante).
    await scheduler.run_attendance_check()
    assert (await _fila(session_factory, shift_id)).no_show_at is None

    await _mover(session_factory, shift_id, arrival_declined_at=_now() - timedelta(minutes=31))
    await scheduler.run_attendance_check()

    fila = await _fila(session_factory, shift_id)
    assert fila.no_show_at is not None
    assert fila.worker_profile_id is None
    async with session_factory() as session:
        assert (await session.get(WorkerProfileModel, perfil_id)).no_shows == 1


@pytest.mark.asyncio
async def test_sin_aviso_la_ausencia_automatica_sigue_igual(
    client: AsyncClient, session_factory, monkeypatch
):
    monkeypatch.setattr(scheduler, "AsyncSessionLocal", session_factory)
    shift_id, _employer, worker = await _turno_por_empezar(
        client, "igual", empezo_hace=timedelta(hours=2, minutes=5)
    )

    await scheduler.run_attendance_check()

    fila = await _fila(session_factory, shift_id)
    assert fila.no_show_at is not None
    [aviso] = await _notices(client, worker, "shift_no_show")
    assert aviso["title"] == "No registramos tu llegada"
