"""«Hubo un problema» (ADR-0057): cualquiera de las dos partes avisa que un
turno empezado salió mal, antes de que se cierre solo.

Antes de este cambio un turno con la llegada marcada se cerraba con todos sus
efectos (turno completado, puntualidad, uso del plan) aunque una de las dos
supiera que había salido mal; lo único que había era escribir a Soporte, que no
frenaba nada. Estas pruebas cubren la regla (dominio), el recorrido por la API
(quién puede, cuándo, 404 de lo ajeno), la pausa (ni el comercio ni el reloj lo
cierran, nadie suma ni resta), los avisos, la consulta de Soporte, las cuatro
formas de resolverlo con lo que le toca a cada uno, y el cierre solo a los 7
días."""

from datetime import datetime, timedelta, timezone
from uuid import UUID, uuid4

import pytest
from httpx import AsyncClient

from app.modules.company.infrastructure.models import CompanyProfileModel
from app.modules.shift.application import scheduler
from app.modules.shift.application.services import AUTO_FINISH_DELAY, PAYMENT_TOLERANCE
from app.modules.shift.domain.cobro import PLAZO_PARA_AVISAR_QUE_NO_COBRO
from app.modules.shift.domain.entities import Shift
from app.modules.shift.domain.exceptions import (
    AdminCloseNotAllowedError,
    InvalidShiftTransitionError,
    ProblemReportNotAllowedError,
)
from app.modules.shift.domain.problema import (
    ESPERA_PARA_COMPLETAR,
    MOTIVOS_POR_PARTE,
    PLAZO_PARA_RESOLVER,
    PLAZO_PARA_RESPONDER,
    MotivoDeProblema,
    QuienAviso,
    ResultadoDeProblema,
)
from app.modules.shift.domain.salida import AVISO_DE_SALIDA, SALIDA_SOLA, SalidaMarcadaPor
from app.modules.shift.domain.value_objects import ShiftStatus
from app.modules.shift.infrastructure.models import ShiftModel
from app.modules.shift.infrastructure.support_gateway import SupportPaymentReportOpener
from app.modules.worker.domain.value_objects import WorkerSkill
from app.modules.worker.infrastructure.models import WorkerProfileModel
from tests.conftest import auth_headers, make_admin
from tests.test_scheduler import _confirmed_shift_starting_ago

API = "/api/v1"
AHORA = datetime(2026, 12, 26, 18, 0, tzinfo=timezone.utc)


# --- Dominio ------------------------------------------------------------------


def _turno(status: ShiftStatus = ShiftStatus.CHECK_IN) -> Shift:
    inicio = AHORA - timedelta(hours=2)
    return Shift(
        company_id=uuid4(),
        position=WorkerSkill.MOZO,
        quantity=1,
        start_at=inicio,
        end_at=inicio + timedelta(hours=5),
        pay_amount=50000,
        currency="ARS",
        status=status,
        worker_profile_id=uuid4(),
        check_in_at=inicio - timedelta(minutes=5),
        check_out_at=AHORA if status is ShiftStatus.CHECK_OUT else None,
    )


def _con_aviso(status: ShiftStatus = ShiftStatus.CHECK_IN) -> Shift:
    turno = _turno(status)
    assert turno.report_problem(QuienAviso.PERSONA, MotivoDeProblema.ME_MANDARON_ANTES, AHORA)
    return turno


def test_los_plazos_son_48_horas_para_responder_y_7_dias_para_resolver():
    assert PLAZO_PARA_RESPONDER == timedelta(hours=48)
    assert PLAZO_PARA_RESOLVER == timedelta(days=7)
    # Los valores se guardan en columnas cortas y viajan a la app.
    assert all(len(m.value) <= 30 for m in MotivoDeProblema)
    assert all(len(r.value) <= 20 for r in ResultadoDeProblema)
    assert all(len(q.value) <= 10 for q in QuienAviso)
    # «Otro» y «maltrato» valen para las dos partes; el resto es de una sola.
    de_la_persona = set(MOTIVOS_POR_PARTE[QuienAviso.PERSONA])
    del_comercio = set(MOTIVOS_POR_PARTE[QuienAviso.COMERCIO])
    assert de_la_persona & del_comercio == {MotivoDeProblema.MALTRATO, MotivoDeProblema.OTRO}
    assert de_la_persona | del_comercio == set(MotivoDeProblema)


@pytest.mark.parametrize(
    "estado", [ShiftStatus.CHECK_IN, ShiftStatus.TRABAJANDO, ShiftStatus.CHECK_OUT]
)
def test_se_avisa_con_la_llegada_marcada_y_el_turno_sin_cerrar(estado):
    turno = _turno(estado)
    assert turno.can_report_problem is True
    assert turno.report_problem(QuienAviso.COMERCIO, MotivoDeProblema.SE_FUE_ANTES, AHORA) is True
    assert turno.problem_open is True
    assert turno.can_report_problem is False
    assert turno.problem_reported_at == AHORA
    assert turno.problem_reported_by is QuienAviso.COMERCIO
    assert turno.problem_reason is MotivoDeProblema.SE_FUE_ANTES
    assert turno.status is estado  # la marca no es un estado nuevo


@pytest.mark.parametrize(
    ("estado", "dice"),
    [
        (ShiftStatus.PUBLICADO, "cuando queda marcada la llegada"),
        (ShiftStatus.ASIGNADO, "cuando queda marcada la llegada"),
        (ShiftStatus.CONFIRMADO, "cuando queda marcada la llegada"),
        (ShiftStatus.EN_CAMINO, "cuando queda marcada la llegada"),
        (ShiftStatus.FINALIZADO, "ya se cerró"),
        (ShiftStatus.PAGADO, "ya se cerró"),
        (ShiftStatus.CANCELADO, "ya se cerró"),
    ],
)
def test_antes_de_la_llegada_o_con_el_turno_cerrado_no_se_avisa(estado, dice):
    turno = _turno(estado)
    assert turno.can_report_problem is False
    with pytest.raises(ProblemReportNotAllowedError) as error:
        turno.report_problem(QuienAviso.PERSONA, MotivoDeProblema.OTRO, AHORA)
    assert dice in str(error.value)
    assert "Soporte" in str(error.value)  # siempre queda una salida
    assert turno.problem_reported_at is None


def test_un_solo_aviso_por_turno():
    turno = _con_aviso()
    # La misma parte otra vez: no cambia nada (un reintento termina los avisos).
    despues = AHORA + timedelta(hours=1)
    assert turno.report_problem(QuienAviso.PERSONA, MotivoDeProblema.OTRO, despues) is False
    assert turno.problem_reported_at == AHORA
    assert turno.problem_reason is MotivoDeProblema.ME_MANDARON_ANTES
    # La otra parte: su versión va por Soporte.
    with pytest.raises(ProblemReportNotAllowedError) as error:
        turno.report_problem(QuienAviso.COMERCIO, MotivoDeProblema.SE_FUE_ANTES, despues)
    assert "ya tiene un aviso" in str(error.value)
    assert turno.problem_reported_by is QuienAviso.PERSONA


def test_cada_parte_elige_de_su_lista():
    with pytest.raises(ProblemReportNotAllowedError):
        _turno().report_problem(QuienAviso.PERSONA, MotivoDeProblema.SE_FUE_ANTES, AHORA)
    with pytest.raises(ProblemReportNotAllowedError):
        _turno().report_problem(QuienAviso.COMERCIO, MotivoDeProblema.ME_MANDARON_ANTES, AHORA)


def test_con_el_aviso_abierto_el_turno_no_se_cierra_ni_se_cancela():
    """La falla que arregla este cambio: el turno se cerraba igual."""
    turno = _con_aviso(ShiftStatus.CHECK_OUT)
    with pytest.raises(InvalidShiftTransitionError) as error:
        turno.finish()
    assert "en pausa" in str(error.value)
    with pytest.raises(InvalidShiftTransitionError):
        turno.auto_finish()
    assert turno.status is ShiftStatus.CHECK_OUT

    en_marcha = _con_aviso(ShiftStatus.CHECK_IN)
    assert en_marcha.can_be_cancelled(AHORA) is False
    with pytest.raises(InvalidShiftTransitionError):
        en_marcha.cancel(AHORA)
    assert en_marcha.status is ShiftStatus.CHECK_IN
    # «Cerrar turno» de una cuenta suspendida tampoco lo saltea.
    with pytest.raises(AdminCloseNotAllowedError):
        en_marcha.admin_close_plan(worker_active=False, company_active=True, now=AHORA)


def test_con_el_aviso_abierto_la_salida_se_sigue_marcando():
    """La salida es un dato, no un cierre: no hay por qué frenarla."""
    turno = _con_aviso(ShiftStatus.CHECK_IN)
    turno.auto_check_out(turno.end_at + timedelta(hours=12))
    assert turno.status is ShiftStatus.CHECK_OUT
    assert turno.problem_open is True


def test_resolver_como_trabajado_lo_cierra_y_marca_la_salida_si_faltaba():
    turno = _con_aviso(ShiftStatus.CHECK_IN)
    admin = uuid4()
    cuando = AHORA + timedelta(days=1)
    turno.resolve_problem(ResultadoDeProblema.TRABAJADO, admin, cuando)
    assert turno.status is ShiftStatus.FINALIZADO
    assert turno.check_out_at == cuando
    assert turno.check_out_by is SalidaMarcadaPor.OIDO
    assert turno.problem_open is False
    assert turno.problem_resolution is ResultadoDeProblema.TRABAJADO
    assert turno.problem_resolved_by_user_id == admin

    con_salida = _con_aviso(ShiftStatus.CHECK_OUT)
    con_salida.resolve_problem(ResultadoDeProblema.TRABAJADO, admin, cuando)
    assert con_salida.status is ShiftStatus.FINALIZADO
    assert con_salida.check_out_at == AHORA  # la que ya estaba


@pytest.mark.parametrize(
    "resultado",
    [
        ResultadoDeProblema.PARCIAL,
        ResultadoDeProblema.PERSONA_SE_FUE,
        ResultadoDeProblema.COMERCIO_NO_DEJO,
    ],
)
def test_los_otros_resultados_lo_cierran_como_cancelado_con_la_persona_ahi(resultado):
    turno = _con_aviso(ShiftStatus.CHECK_OUT)
    cuando = AHORA + timedelta(days=2)
    turno.resolve_problem(resultado, None, cuando)
    assert turno.status is ShiftStatus.CANCELADO
    assert turno.cancelled_after_arrival is True  # ADR-0053: puede decir si cobró
    assert turno.problem_resolution is resultado
    assert turno.problem_resolved_by_user_id is None
    # «Todavía no cobré» se abre 24 h después de la resolución, no del fin.
    assert turno.unpaid_report_opens_at == cuando + PLAZO_PARA_AVISAR_QUE_NO_COBRO


@pytest.mark.parametrize(
    ("estado", "queda_anotado"),
    [
        (ShiftStatus.PAGADO, ResultadoDeProblema.TRABAJADO),
        (ShiftStatus.FINALIZADO, ResultadoDeProblema.TRABAJADO),
        (ShiftStatus.CANCELADO, ResultadoDeProblema.PARCIAL),
    ],
)
@pytest.mark.parametrize("elegido", list(ResultadoDeProblema))
def test_si_el_turno_ya_se_cerro_por_otro_camino_solo_se_cierra_la_marca(
    estado, queda_anotado, elegido
):
    """Si se vuelve a una versión anterior (ADR-0052), que no conoce la pausa,
    esa versión cierra el turno por el reloj y hasta lo deja pagado, con el
    aviso todavía abierto en la base. Resolverlo después no puede convertir un
    turno pagado en cancelado ni cerrarlo dos veces: se cierra la marca, con lo
    que de verdad pasó, y el turno queda como estaba."""
    turno = _con_aviso()
    turno.status = estado  # como lo dejó el código anterior

    assert turno.resolve_problem(elegido, uuid4(), AHORA + timedelta(days=5)) is False

    assert turno.status is estado
    assert not turno.problem_open
    assert turno.problem_resolution is queda_anotado
    # Nunca estuvo en pausa: los plazos del pago no se corren a hoy.
    assert turno.problem_resolved_at == turno.problem_reported_at
    assert turno.payment_due_from == turno.end_at


def test_resolver_un_turno_en_pausa_dice_que_lo_cerro():
    assert _con_aviso().resolve_problem(ResultadoDeProblema.PARCIAL, None, AHORA) is True


def test_sin_aviso_abierto_no_hay_nada_que_resolver():
    with pytest.raises(ProblemReportNotAllowedError):
        _turno().resolve_problem(ResultadoDeProblema.PARCIAL, uuid4(), AHORA)
    turno = _con_aviso()
    turno.resolve_problem(ResultadoDeProblema.PARCIAL, uuid4(), AHORA + timedelta(hours=1))
    with pytest.raises(ProblemReportNotAllowedError):
        turno.resolve_problem(ResultadoDeProblema.TRABAJADO, uuid4(), AHORA + timedelta(hours=2))
    assert turno.status is ShiftStatus.CANCELADO
    # Resuelto, ya no admite otro aviso.
    with pytest.raises(ProblemReportNotAllowedError):
        turno.report_problem(QuienAviso.PERSONA, MotivoDeProblema.OTRO, AHORA)


def test_el_plazo_de_pago_corre_desde_la_resolucion():
    turno = _turno()
    assert turno.payment_due_from == turno.end_at
    turno.report_problem(QuienAviso.PERSONA, MotivoDeProblema.OTRO, AHORA)
    assert turno.payment_due_from == turno.end_at
    # Resuelto antes del fin: sigue contando el fin.
    antes = turno.end_at - timedelta(hours=1)
    turno.resolve_problem(ResultadoDeProblema.TRABAJADO, None, antes)
    assert turno.payment_due_from == turno.end_at
    tarde = _con_aviso()
    cuando = tarde.end_at + timedelta(days=5)
    tarde.resolve_problem(ResultadoDeProblema.TRABAJADO, None, cuando)
    assert tarde.payment_due_from == cuando


# --- API ----------------------------------------------------------------------


def _now() -> datetime:
    return datetime.now(timezone.utc).replace(tzinfo=None)


async def _turno_empezado(
    client: AsyncClient,
    session_factory,
    tag: str,
    *,
    estado: ShiftStatus = ShiftStatus.CHECK_IN,
    inicio_hace: timedelta = timedelta(hours=2),
    salida_hace: timedelta = timedelta(0),
) -> tuple[str, dict, dict]:
    """Turno confirmado por la API y llevado en la base a `estado` (la llegada
    y la salida reales exigen estar en el lugar y a la hora). Empezó hace
    `inicio_hace` y dura 5 horas."""
    shift_id, employer, worker = await _confirmed_shift_starting_ago(
        client, f"prob_{tag}_emp@staffya.com", f"prob_{tag}_w@staffya.com", ago=-timedelta(days=1)
    )
    inicio = _now() - inicio_hace
    async with session_factory() as session:
        model = await session.get(ShiftModel, UUID(shift_id))
        model.title = "Mozo para la cena"
        model.start_at = inicio
        model.end_at = inicio + timedelta(hours=5)
        model.check_in_at = inicio - timedelta(minutes=5)
        if estado is not ShiftStatus.CONFIRMADO:
            model.status = estado.value
        if estado is ShiftStatus.CHECK_OUT:
            model.check_out_at = _now() - salida_hace
        await session.commit()
    return shift_id, employer, worker


async def _avisar(client, shift_id, quien, motivo="otro", detalle="") -> object:
    return await client.post(
        f"{API}/shifts/{shift_id}/problem",
        headers=quien,
        json={"reason": motivo, "detail": detalle},
    )


async def _resolver(client, shift_id, admin, resultado) -> object:
    return await client.post(
        f"{API}/admin/shift-problems/{shift_id}/resolve",
        headers=admin,
        json={"resolution": resultado},
    )


async def _avisos(client: AsyncClient, headers: dict, tipo: str) -> list[dict]:
    todos = (await client.get(f"{API}/notifications", headers=headers)).json()
    return [a for a in todos if a["type"] == tipo]


async def _fila(session_factory, shift_id: str) -> ShiftModel:
    async with session_factory() as session:
        return await session.get(ShiftModel, UUID(shift_id))


async def _numeros(session_factory, shift_id: str) -> dict:
    """Lo que el turno le sumó a cada uno."""
    async with session_factory() as session:
        shift = await session.get(ShiftModel, UUID(shift_id))
        persona = await session.get(WorkerProfileModel, shift.worker_profile_id)
        comercio = await session.get(CompanyProfileModel, shift.company_id)
        return {
            "completados": persona.events_completed,
            "ausencias": persona.no_shows,
            "tardias": comercio.late_cancellations,
            "pagos": comercio.payments_recorded,
            "a_tiempo": comercio.on_time_payment_rate,
            "plan": shift.plan_usage_counted_at is not None,
        }


SIN_CAMBIOS = {"completados": 0, "ausencias": 0, "tardias": 0, "pagos": 0, "plan": False}


def _sin_tasa(numeros: dict) -> dict:
    return {k: v for k, v in numeros.items() if k != "a_tiempo"}


@pytest.mark.asyncio
async def test_la_persona_avisa_y_el_turno_queda_en_pausa(client, session_factory):
    admin = await make_admin(client, session_factory, "prob_admin1@staffya.com")
    shift_id, employer, worker = await _turno_empezado(client, session_factory, "persona")

    antes = (await client.get(f"{API}/shifts/{shift_id}", headers=worker)).json()
    assert antes["can_report_problem"] is True
    assert antes["problem_open"] is False

    respuesta = await _avisar(
        client, shift_id, worker, "me_mandaron_antes", "Me dijeron que no había gente y me fui."
    )
    assert respuesta.status_code == 200, respuesta.text
    cuerpo = respuesta.json()
    assert cuerpo["problem_open"] is True
    assert cuerpo["problem_reported_by"] == "persona"
    assert cuerpo["can_report_problem"] is False
    assert cuerpo["status"] == "check_in"  # no cambia el estado
    assert "problem_reason" not in cuerpo  # el motivo no viaja en el turno

    # Al comercio se le avisa, sin el motivo ni lo que escribió la persona.
    [aviso] = await _avisos(client, employer, "worker_reported_problem")
    assert aviso["title"] == "Test User avisó un problema"
    assert "queda en pausa" in aviso["message"]
    assert "Soporte" in aviso["message"]
    assert "no había gente" not in aviso["message"]
    assert "mandaron" not in aviso["message"].lower()
    assert aviso["link"] == f"/shifts?turno={shift_id}"
    visto = (await client.get(f"{API}/shifts/{shift_id}", headers=employer)).json()
    assert visto["problem_open"] is True
    assert visto["problem_reported_by"] == "persona"
    assert "me_mandaron_antes" not in str(visto)

    # Consulta de Soporte a nombre de la persona, atada al turno, con lo que contó.
    mias = (await client.get(f"{API}/support/tickets/mine", headers=worker)).json()
    [consulta] = [t for t in mias if t["shift_id"] == shift_id]
    assert consulta["category"] == "turno"
    assert consulta["subject"].startswith("Hubo un problema en el turno del ")
    hilo = (await client.get(f"{API}/support/tickets/{consulta['id']}", headers=worker)).json()
    assert "La mandaron a la casa antes de terminar" in hilo["messages"][0]["body"]
    assert "Me dijeron que no había gente y me fui." in hilo["messages"][0]["body"]
    fila = await _fila(session_factory, shift_id)
    assert str(fila.problem_ticket_id) == consulta["id"]
    assert fila.problem_reason == "me_mandaron_antes"

    # A la administración, en el momento.
    [alerta] = [
        a
        for a in await _avisos(client, admin, "admin_alert")
        if a["title"].startswith("Avisaron un problema en un turno del ")
    ]
    assert "queda en pausa hasta que lo resuelvas" in alerta["message"]
    assert alerta["link"] == "/admin/problemas"

    # En la portada «Hoy»: un turno en pausa.
    hoy = (await client.get(f"{API}/admin/today", headers=admin)).json()
    assert hoy["open_problems"] == 1

    # Y lo ve en su lista, con las dos partes y los plazos.
    [abierto] = (await client.get(f"{API}/admin/shift-problems", headers=admin)).json()
    assert abierto["shift_id"] == shift_id
    assert abierto["reported_by"] == "persona"
    assert abierto["reason"] == "me_mandaron_antes"
    assert abierto["reason_label"] == "La mandaron a la casa antes de terminar"
    assert abierto["ticket_id"] == consulta["id"]
    assert abierto["company_name"] == "Bar Palermo"
    assert abierto["worker_name"] == "Test User"
    assert abierto["company_user_id"] and abierto["worker_user_id"]
    reportado = datetime.fromisoformat(abierto["reported_at"])
    assert datetime.fromisoformat(abierto["respond_by"]) - reportado == PLAZO_PARA_RESPONDER
    assert datetime.fromisoformat(abierto["closes_alone_at"]) - reportado == PLAZO_PARA_RESOLVER


@pytest.mark.asyncio
async def test_el_comercio_avisa_y_se_le_avisa_a_la_persona(client, session_factory):
    shift_id, employer, worker = await _turno_empezado(
        client, session_factory, "comercio", estado=ShiftStatus.CHECK_OUT
    )
    respuesta = await _avisar(client, shift_id, employer, "se_fue_antes", "Se fue a las dos horas.")
    assert respuesta.status_code == 200, respuesta.text
    assert respuesta.json()["problem_reported_by"] == "comercio"

    [aviso] = await _avisos(client, worker, "problem_reported")
    assert aviso["title"] == "El comercio avisó un problema"
    assert aviso["message"].startswith("Bar Palermo avisó que hubo un problema en el turno del ")
    assert "Se fue a las dos horas" not in aviso["message"]
    assert aviso["link"] == f"/my-shifts?turno={shift_id}"
    visto = (await client.get(f"{API}/shifts/{shift_id}", headers=worker)).json()
    assert visto["problem_open"] is True
    assert "se_fue_antes" not in str(visto)

    # La consulta es del comercio: la persona no la ve entre las suyas.
    del_comercio = (await client.get(f"{API}/support/tickets/mine", headers=employer)).json()
    assert [t["category"] for t in del_comercio if t["shift_id"] == shift_id] == ["turno"]
    de_la_persona = (await client.get(f"{API}/support/tickets/mine", headers=worker)).json()
    assert [t for t in de_la_persona if t["shift_id"] == shift_id] == []

    # La otra parte no puede abrir un segundo aviso: su versión va por Soporte.
    segundo = await _avisar(client, shift_id, worker, "otro")
    assert segundo.status_code == 400
    assert "Soporte" in segundo.json()["detail"]


@pytest.mark.asyncio
async def test_avisar_dos_veces_no_repite_nada(client, session_factory):
    shift_id, employer, worker = await _turno_empezado(client, session_factory, "dos")
    primera = await _avisar(client, shift_id, worker, "otro", "Algo")
    segunda = await _avisar(client, shift_id, worker, "maltrato", "Otra cosa")
    assert primera.status_code == segunda.status_code == 200
    assert segunda.json()["problem_reported_at"] == primera.json()["problem_reported_at"]
    assert len(await _avisos(client, employer, "worker_reported_problem")) == 1
    mias = (await client.get(f"{API}/support/tickets/mine", headers=worker)).json()
    assert len([t for t in mias if t["shift_id"] == shift_id]) == 1
    assert (await _fila(session_factory, shift_id)).problem_reason == "otro"


@pytest.mark.asyncio
async def test_si_la_consulta_falla_el_reintento_termina_el_aviso(
    client, session_factory, monkeypatch
):
    """La marca queda guardada antes de abrir la consulta: si eso falla, el
    turno ya está en pausa y el reintento completa lo que faltó."""
    shift_id, employer, worker = await _turno_empezado(client, session_factory, "reintento")
    original = SupportPaymentReportOpener.open_problem_ticket
    intentos = {"n": 0}

    async def falla_la_primera(self, **kwargs):
        intentos["n"] += 1
        if intentos["n"] == 1:
            raise RuntimeError("soporte no contesta")
        return await original(self, **kwargs)

    monkeypatch.setattr(SupportPaymentReportOpener, "open_problem_ticket", falla_la_primera)
    with pytest.raises(RuntimeError):
        await _avisar(client, shift_id, worker, "otro", "Pasó algo")
    fila = await _fila(session_factory, shift_id)
    assert fila.problem_reported_at is not None and fila.problem_ticket_id is None
    assert await _avisos(client, employer, "worker_reported_problem") == []

    segunda = await _avisar(client, shift_id, worker, "otro", "Pasó algo")
    assert segunda.status_code == 200, segunda.text
    assert (await _fila(session_factory, shift_id)).problem_ticket_id is not None
    assert len(await _avisos(client, employer, "worker_reported_problem")) == 1


@pytest.mark.asyncio
async def test_si_quien_aviso_no_reintenta_el_aviso_lo_termina_el_reloj(
    client, session_factory, monkeypatch
):
    """Si falla abrir la consulta y la persona cierra el diálogo, el botón ya no
    está (el turno tiene un aviso): quedaba en pausa sin consulta, sin que la
    administración se enterara y sin que la otra parte supiera que tenía 48
    horas para contar su versión."""
    monkeypatch.setattr(scheduler, "AsyncSessionLocal", session_factory)
    admin = await make_admin(client, session_factory, "prob_admin_medias@staffya.com")
    shift_id, employer, worker = await _turno_empezado(client, session_factory, "amedias")
    original = SupportPaymentReportOpener.open_problem_ticket

    async def falla(self, **kwargs):
        raise RuntimeError("soporte no contesta")

    monkeypatch.setattr(SupportPaymentReportOpener, "open_problem_ticket", falla)
    with pytest.raises(RuntimeError):
        await _avisar(client, shift_id, worker, "me_mandaron_antes", "Me fui a las 21")
    monkeypatch.setattr(SupportPaymentReportOpener, "open_problem_ticket", original)
    reportado = (await _fila(session_factory, shift_id)).problem_reported_at

    # Recién pasó: puede que la persona todavía esté reintentando.
    proxima = await scheduler.run_problem_check()
    assert proxima == reportado.replace(tzinfo=None) + ESPERA_PARA_COMPLETAR
    assert (await _fila(session_factory, shift_id)).problem_ticket_id is None

    await _aviso_de_hace(session_factory, shift_id, ESPERA_PARA_COMPLETAR + timedelta(minutes=1))
    await scheduler.run_problem_check()

    fila = await _fila(session_factory, shift_id)
    assert fila.problem_ticket_id is not None
    assert fila.status == ShiftStatus.CHECK_IN.value  # sigue en pausa, sin resolver
    [al_comercio] = await _avisos(client, employer, "worker_reported_problem")
    assert "en pausa" in al_comercio["message"]
    assert any(
        a["title"].startswith("Avisaron un problema")
        for a in await _avisos(client, admin, "admin_alert")
    )
    consulta = (
        await client.get(f"{API}/support/tickets/{fila.problem_ticket_id}", headers=admin)
    ).json()
    assert "quedó a medias" in consulta["messages"][0]["body"]
    assert "No escribió más detalle" not in consulta["messages"][0]["body"]

    # Otra pasada no abre otra consulta ni repite los avisos.
    await scheduler.run_problem_check()
    assert (await _fila(session_factory, shift_id)).problem_ticket_id == fila.problem_ticket_id
    assert len(await _avisos(client, employer, "worker_reported_problem")) == 1


@pytest.mark.asyncio
async def test_el_reloj_no_termina_el_aviso_de_un_turno_que_ya_se_cerro(
    client, session_factory, monkeypatch
):
    """Aviso a medias y, en el medio, una versión anterior cerró y pagó el
    turno: decirle a la otra parte «queda en pausa» sería mentira."""
    monkeypatch.setattr(scheduler, "AsyncSessionLocal", session_factory)
    shift_id, employer, worker = await _turno_empezado(client, session_factory, "amedias2")

    async def falla(self, **kwargs):
        raise RuntimeError("soporte no contesta")

    with monkeypatch.context() as m:
        m.setattr(SupportPaymentReportOpener, "open_problem_ticket", falla)
        with pytest.raises(RuntimeError):
            await _avisar(client, shift_id, worker, "otro")
    async with session_factory() as session:
        model = await session.get(ShiftModel, UUID(shift_id))
        model.status = ShiftStatus.PAGADO.value
        await session.commit()
    await _aviso_de_hace(session_factory, shift_id, ESPERA_PARA_COMPLETAR + timedelta(minutes=1))

    await scheduler.run_problem_check()

    assert (await _fila(session_factory, shift_id)).problem_ticket_id is None
    assert await _avisos(client, employer, "worker_reported_problem") == []


@pytest.mark.asyncio
async def test_si_tocan_el_turno_mientras_se_abre_la_consulta_no_queda_sin_anotar(
    client, session_factory, monkeypatch
):
    """La consulta se abre y recién después se anota en el turno. Si en ese
    instante la otra parte lo toca (marca la salida), el guardado perdía por la
    versión: la consulta quedaba suelta y el reintento abría otra."""
    shift_id, employer, worker = await _turno_empezado(client, session_factory, "carrera")
    original = SupportPaymentReportOpener.open_problem_ticket
    abiertas: list[UUID] = []

    async def abre_y_alguien_toca_el_turno(self, **kwargs):
        ticket_id = await original(self, **kwargs)
        abiertas.append(ticket_id)
        async with session_factory() as otra:
            model = await otra.get(ShiftModel, UUID(shift_id))
            model.check_out_reminder_sent_at = _now()  # sube la versión
            await otra.commit()
        return ticket_id

    monkeypatch.setattr(
        SupportPaymentReportOpener, "open_problem_ticket", abre_y_alguien_toca_el_turno
    )
    respuesta = await _avisar(client, shift_id, worker, "otro", "Pasó algo")

    assert respuesta.status_code == 200, respuesta.text
    assert (await _fila(session_factory, shift_id)).problem_ticket_id == abiertas[0]
    # Un reintento no abre otra.
    await _avisar(client, shift_id, worker, "otro", "Pasó algo")
    assert len(abiertas) == 1
    assert len(await _avisos(client, employer, "worker_reported_problem")) == 1


@pytest.mark.asyncio
async def test_en_pausa_marcar_la_salida_no_le_pide_al_comercio_que_cierre(
    client, session_factory
):
    """La salida se sigue marcando, pero «Cerralo para calificar y registrar el
    pago» le pedía al comercio algo que la pausa no lo deja hacer."""
    shift_id, employer, worker = await _turno_empezado(
        client, session_factory, "salida1", inicio_hace=timedelta(hours=6)
    )
    assert (await _avisar(client, shift_id, worker, "me_mandaron_antes")).status_code == 200

    salida = await client.post(f"{API}/shifts/{shift_id}/check-out", headers=worker, json={})
    assert salida.status_code == 200, salida.text

    [aviso] = await _avisos(client, employer, "shift_checked_out")
    assert "Cerralo" not in aviso["message"]
    assert "sigue en pausa" in aviso["message"]


@pytest.mark.asyncio
async def test_sin_aviso_marcar_la_salida_sigue_pidiendo_cerrarlo(client, session_factory):
    shift_id, employer, worker = await _turno_empezado(
        client, session_factory, "salida2", inicio_hace=timedelta(hours=6)
    )
    await client.post(f"{API}/shifts/{shift_id}/check-out", headers=worker, json={})
    [aviso] = await _avisos(client, employer, "shift_checked_out")
    assert "Cerralo para calificar y registrar el pago." in aviso["message"]


@pytest.mark.asyncio
async def test_en_pausa_los_avisos_de_la_salida_olvidada_no_prometen_un_cierre(
    client, session_factory, monkeypatch
):
    """A los 15 minutos del fin se les recuerda la salida, y a las 12 horas la
    marca Oído: ninguno de esos avisos puede decir «para poder cerrar el
    turno» ni «te falta cerrar el turno» con el turno en pausa."""
    monkeypatch.setattr(scheduler, "AsyncSessionLocal", session_factory)
    shift_id, employer, worker = await _turno_empezado(
        client,
        session_factory,
        "salida3",
        inicio_hace=timedelta(hours=5) + AVISO_DE_SALIDA + timedelta(minutes=5),
    )
    assert (await _avisar(client, shift_id, employer, "se_fue_antes")).status_code == 200

    await scheduler.run_check_out_check()

    [a_la_persona] = await _avisos(client, worker, "check_out_reminder")
    assert "cerrar el turno" not in a_la_persona["message"]
    [al_comercio] = await _avisos(client, employer, "worker_not_checked_out")
    assert "Ya se fue" in al_comercio["message"]
    assert "cerrar el turno" not in al_comercio["message"]

    async with session_factory() as session:
        model = await session.get(ShiftModel, UUID(shift_id))
        model.end_at = _now() - SALIDA_SOLA - timedelta(minutes=5)
        model.start_at = model.end_at - timedelta(hours=5)
        await session.commit()
    await scheduler.run_check_out_check()

    fila = await _fila(session_factory, shift_id)
    assert fila.status == ShiftStatus.CHECK_OUT.value  # la salida se marca igual
    assert fila.problem_resolved_at is None
    [marcamos] = await _avisos(client, employer, "shift_finish_reminder")
    assert "Te falta cerrar" not in marcamos["message"]
    assert "sigue en pausa" in marcamos["message"]
    [tu_salida] = await _avisos(client, worker, "check_out_marked")
    assert "cuando el comercio cierre" not in tu_salida["message"]
    assert "sigue en pausa" in tu_salida["message"]


@pytest.mark.asyncio
async def test_resolver_un_turno_que_ya_se_cerro_por_otro_camino_no_le_cambia_nada_a_nadie(
    client, session_factory
):
    """El caso de volver a una versión anterior y después a ésta: el turno
    figura con el aviso abierto, pero el código anterior ya lo cerró y el
    comercio lo pagó. «La persona se fue» lo dejaba cancelado, con una ausencia
    encima de un turno que ya había contado como trabajado."""
    admin = await make_admin(client, session_factory, "prob_admin_vuelta@staffya.com")
    shift_id, employer, worker = await _turno_empezado(
        client, session_factory, "vuelta", estado=ShiftStatus.CHECK_OUT
    )
    assert (await _avisar(client, shift_id, employer, "se_fue_antes")).status_code == 200
    async with session_factory() as session:
        model = await session.get(ShiftModel, UUID(shift_id))
        model.status = ShiftStatus.PAGADO.value  # como lo dejó la versión anterior
        model.paid_at = _now()
        await session.commit()
    antes = await _numeros(session_factory, shift_id)

    respuesta = await _resolver(client, shift_id, admin, "persona_se_fue")

    assert respuesta.status_code == 204, respuesta.text
    fila = await _fila(session_factory, shift_id)
    assert fila.status == ShiftStatus.PAGADO.value
    assert fila.problem_resolved_at == fila.problem_reported_at  # no corre los plazos
    assert fila.problem_resolution == "trabajado"  # lo que pasó, no lo elegido
    assert await _numeros(session_factory, shift_id) == antes
    assert await _avisos(client, worker, "problem_resolved") == []
    assert await _avisos(client, employer, "shift_problem_resolved") == []
    # Sale de la lista de la administración, y queda en el registro lo anotado.
    abiertos = (await client.get(f"{API}/admin/shift-problems", headers=admin)).json()
    assert shift_id not in [p["shift_id"] for p in abiertos]
    acciones = (await client.get(f"{API}/admin/actions", headers=admin)).json()
    [accion] = [a for a in acciones if a["action"] == "resolver_problema"]
    assert accion["reason"] == "trabajado"


@pytest.mark.asyncio
async def test_solo_las_dos_partes_del_turno_pueden_avisar(client, session_factory):
    shift_id, _employer, _worker = await _turno_empezado(client, session_factory, "ajeno")
    otro_comercio = await auth_headers(client, "employer", "prob_ajeno_emp2@staffya.com")
    await client.post(
        f"{API}/companies/me/profile", headers=otro_comercio, json={"name": "Otro", "city": "X"}
    )
    otra_persona = await auth_headers(client, "worker", "prob_ajeno_w2@staffya.com")
    await client.post(f"{API}/workers/me/profile", headers=otra_persona, json={"skills": ["mozo"]})
    sin_perfil = await auth_headers(client, "worker", "prob_ajeno_w3@staffya.com")
    admin = await make_admin(client, session_factory, "prob_admin_ajeno@staffya.com")

    for quien in (otro_comercio, otra_persona, sin_perfil, admin):
        respuesta = await _avisar(client, shift_id, quien, "otro")
        assert respuesta.status_code == 404, respuesta.text
        assert respuesta.json()["detail"] == "Turno no encontrado"
    inexistente = await _avisar(client, str(uuid4()), otra_persona, "otro")
    assert inexistente.status_code == 404
    assert (await client.post(f"{API}/shifts/{shift_id}/problem", json={})).status_code == 401
    assert (await _fila(session_factory, shift_id)).problem_reported_at is None


@pytest.mark.asyncio
async def test_antes_de_la_llegada_no_se_avisa_y_el_motivo_es_de_la_lista(
    client, session_factory
):
    shift_id, employer, worker = await _turno_empezado(
        client, session_factory, "antes", estado=ShiftStatus.CONFIRMADO
    )
    for quien in (worker, employer):
        respuesta = await _avisar(client, shift_id, quien, "otro")
        assert respuesta.status_code == 400
        assert "Soporte" in respuesta.json()["detail"]

    empezado, comercio, persona = await _turno_empezado(client, session_factory, "lista")
    assert (await _avisar(client, empezado, persona, "se_fue_antes")).status_code == 400
    assert (await _avisar(client, empezado, comercio, "me_mandaron_antes")).status_code == 400
    assert (await _avisar(client, empezado, persona, "cualquiera")).status_code == 422
    largo = await _avisar(client, empezado, persona, "otro", "x" * 601)
    assert largo.status_code == 422
    assert (await _fila(session_factory, empezado)).problem_reported_at is None


@pytest.mark.asyncio
async def test_con_el_aviso_abierto_no_lo_cierra_el_comercio_ni_el_reloj(
    client, session_factory, monkeypatch
):
    """La falla de antes: a las 72 h de la salida el turno se cerraba solo, con
    turno completado, puntualidad y uso del plan, aunque estuviera avisado."""
    monkeypatch.setattr(scheduler, "AsyncSessionLocal", session_factory)
    shift_id, employer, worker = await _turno_empezado(
        client,
        session_factory,
        "pausa",
        estado=ShiftStatus.CHECK_OUT,
        inicio_hace=AUTO_FINISH_DELAY + timedelta(hours=6),
        salida_hace=AUTO_FINISH_DELAY + timedelta(hours=1),
    )
    assert (await _avisar(client, shift_id, worker, "no_era_lo_acordado")).status_code == 200

    cerrar = await client.post(f"{API}/shifts/{shift_id}/finish", headers=employer)
    assert cerrar.status_code == 400
    assert "en pausa" in cerrar.json()["detail"]
    cancelar = await client.post(f"{API}/shifts/{shift_id}/cancel", headers=employer)
    assert cancelar.status_code == 400

    await scheduler.run_finish_check()

    fila = await _fila(session_factory, shift_id)
    assert fila.status == ShiftStatus.CHECK_OUT.value
    assert fila.auto_finished_at is None
    assert fila.finish_reminder_sent_at is None  # tampoco se le pide que lo cierre
    assert _sin_tasa(await _numeros(session_factory, shift_id)) == SIN_CAMBIOS
    assert await _avisos(client, worker, "shift_finished") == []
    assert await _avisos(client, employer, "shift_finish_reminder") == []


@pytest.mark.asyncio
async def test_sin_aviso_el_reloj_lo_sigue_cerrando_como_siempre(
    client, session_factory, monkeypatch
):
    monkeypatch.setattr(scheduler, "AsyncSessionLocal", session_factory)
    shift_id, _employer, _worker = await _turno_empezado(
        client,
        session_factory,
        "sinaviso",
        estado=ShiftStatus.CHECK_OUT,
        inicio_hace=AUTO_FINISH_DELAY + timedelta(hours=6),
        salida_hace=AUTO_FINISH_DELAY + timedelta(hours=1),
    )
    await scheduler.run_finish_check()
    assert (await _fila(session_factory, shift_id)).status == ShiftStatus.FINALIZADO.value
    assert (await _numeros(session_factory, shift_id))["completados"] == 1


@pytest.mark.asyncio
async def test_resolver_como_trabajado_lo_cierra_con_todos_sus_efectos(client, session_factory):
    admin = await make_admin(client, session_factory, "prob_admin_trab@staffya.com")
    shift_id, employer, worker = await _turno_empezado(client, session_factory, "trab")
    await _avisar(client, shift_id, employer, "no_hizo_el_trabajo")

    respuesta = await _resolver(client, shift_id, admin, "trabajado")
    assert respuesta.status_code == 204, respuesta.text

    fila = await _fila(session_factory, shift_id)
    assert fila.status == ShiftStatus.FINALIZADO.value
    assert fila.check_out_by == "oido"  # faltaba la salida: la marca Oído
    assert fila.problem_resolution == "trabajado"
    assert fila.problem_resolved_by_user_id is not None
    numeros = await _numeros(session_factory, shift_id)
    assert _sin_tasa(numeros) == {**SIN_CAMBIOS, "completados": 1, "plan": True}

    [a_la_persona] = await _avisos(client, worker, "problem_resolved")
    assert "quedó cerrado como trabajado" in a_la_persona["message"]
    assert "calificar a Bar Palermo" in a_la_persona["message"]
    assert a_la_persona["link"] == f"/my-shifts?turno={shift_id}"
    assert await _avisos(client, worker, "shift_finished") == []  # un solo aviso
    [al_comercio] = await _avisos(client, employer, "shift_problem_resolved")
    assert "marcarlo como pagado" in al_comercio["message"]
    assert al_comercio["link"] == f"/shifts?turno={shift_id}"

    visto = (await client.get(f"{API}/shifts/{shift_id}", headers=worker)).json()
    assert visto["problem_open"] is False
    assert visto["problem_resolution"] == "trabajado"
    assert (await client.get(f"{API}/admin/shift-problems", headers=admin)).json() == []
    assert (await client.get(f"{API}/admin/today", headers=admin)).json()["open_problems"] == 0

    # Queda en el registro de acciones de la administración, con el resultado.
    acciones = (await client.get(f"{API}/admin/actions", headers=admin)).json()
    [accion] = [a for a in acciones if a["action"] == "resolver_problema"]
    assert accion["target_type"] == "turno"
    assert accion["target_id"] == shift_id
    assert accion["reason"] == "trabajado"


@pytest.mark.asyncio
@pytest.mark.parametrize(
    ("resultado", "cambia", "dice_a_la_persona", "dice_al_comercio"),
    [
        ("parcial", {}, "sin cambios en tu reputación", "sin cambios en la reputación"),
        (
            "persona_se_fue",
            {"ausencias": 1},
            "cuenta como una ausencia",
            "le cuenta como una ausencia",
        ),
        (
            "comercio_no_dejo",
            {"tardias": 1},
            "no cambia tu reputación",
            "te cuenta como una cancelación tardía",
        ),
    ],
)
async def test_los_otros_resultados_y_lo_que_le_toca_a_cada_uno(
    client, session_factory, resultado, cambia, dice_a_la_persona, dice_al_comercio
):
    admin = await make_admin(client, session_factory, f"prob_admin_{resultado}@staffya.com")
    shift_id, employer, worker = await _turno_empezado(
        client, session_factory, resultado, estado=ShiftStatus.CHECK_OUT
    )
    await _avisar(client, shift_id, worker, "me_mandaron_antes")

    assert (await _resolver(client, shift_id, admin, resultado)).status_code == 204

    fila = await _fila(session_factory, shift_id)
    assert fila.status == ShiftStatus.CANCELADO.value
    assert fila.check_in_at is not None
    assert fila.problem_resolution == resultado
    # Nunca cuenta como turno completado ni gasta el plan del comercio.
    assert _sin_tasa(await _numeros(session_factory, shift_id)) == {**SIN_CAMBIOS, **cambia}

    [a_la_persona] = await _avisos(client, worker, "problem_resolved")
    assert dice_a_la_persona in a_la_persona["message"]
    [al_comercio] = await _avisos(client, employer, "shift_problem_resolved")
    assert dice_al_comercio in al_comercio["message"]

    # Lo que trabajó se puede pagar y ella puede decir si cobró (ADR-0053).
    pago = await client.post(f"{API}/shifts/{shift_id}/mark-paid", headers=employer)
    assert pago.status_code == 200, pago.text
    cobro = await client.post(f"{API}/shifts/{shift_id}/payment-received", headers=worker)
    assert cobro.status_code == 200, cobro.text


@pytest.mark.asyncio
async def test_solo_la_administracion_resuelve_y_una_sola_vez(client, session_factory):
    admin = await make_admin(client, session_factory, "prob_admin_solo@staffya.com")
    shift_id, employer, worker = await _turno_empezado(client, session_factory, "solo")

    # Sin aviso no hay nada que resolver.
    assert (await _resolver(client, shift_id, admin, "parcial")).status_code == 409
    await _avisar(client, shift_id, worker, "otro")

    for quien in (employer, worker):
        assert (await _resolver(client, shift_id, quien, "trabajado")).status_code == 403
        lista = await client.get(f"{API}/admin/shift-problems", headers=quien)
        assert lista.status_code == 403
    assert (await _resolver(client, shift_id, admin, "inventado")).status_code == 422
    assert (await _resolver(client, str(uuid4()), admin, "parcial")).status_code == 404
    assert (await _fila(session_factory, shift_id)).problem_resolved_at is None

    assert (await _resolver(client, shift_id, admin, "persona_se_fue")).status_code == 204
    otra_vez = await _resolver(client, shift_id, admin, "comercio_no_dejo")
    assert otra_vez.status_code == 409
    numeros = await _numeros(session_factory, shift_id)
    assert (numeros["ausencias"], numeros["tardias"]) == (1, 0)
    assert len(await _avisos(client, worker, "problem_resolved")) == 1


@pytest.mark.asyncio
async def test_el_pago_a_tiempo_se_cuenta_desde_la_resolucion(client, session_factory):
    """Un comercio que esperó la resolución no queda con pago tardío: el
    turno terminó hace 5 días, se resolvió recién y lo paga enseguida."""
    admin = await make_admin(client, session_factory, "prob_admin_pago@staffya.com")
    shift_id, employer, worker = await _turno_empezado(
        client,
        session_factory,
        "pago",
        estado=ShiftStatus.CHECK_OUT,
        inicio_hace=timedelta(days=5, hours=5),
        salida_hace=timedelta(days=5),
    )
    assert PAYMENT_TOLERANCE < timedelta(days=5)
    await _avisar(client, shift_id, worker, "otro")
    assert (await _resolver(client, shift_id, admin, "trabajado")).status_code == 204

    pago = await client.post(f"{API}/shifts/{shift_id}/mark-paid", headers=employer)
    assert pago.status_code == 200, pago.text
    numeros = await _numeros(session_factory, shift_id)
    assert (numeros["pagos"], numeros["a_tiempo"]) == (1, 1.0)
    # Y ella no puede decir «todavía no cobré» antes de darle tiempo a pagar…
    # salvo que el comercio ya haya dicho que pagó, que vale enseguida.
    turno = (await client.get(f"{API}/shifts/{shift_id}", headers=worker)).json()
    assert turno["unpaid_report_opens_at"] is not None


@pytest.mark.asyncio
async def test_sin_aviso_el_pago_a_tiempo_sigue_contando_desde_el_fin(client, session_factory):
    shift_id, employer, _worker = await _turno_empezado(
        client,
        session_factory,
        "pagotarde",
        estado=ShiftStatus.CHECK_OUT,
        inicio_hace=timedelta(days=5, hours=5),
        salida_hace=timedelta(days=5),
    )
    cerrado = await client.post(f"{API}/shifts/{shift_id}/finish", headers=employer)
    assert cerrado.status_code == 200
    assert (
        await client.post(f"{API}/shifts/{shift_id}/mark-paid", headers=employer)
    ).status_code == 200
    numeros = await _numeros(session_factory, shift_id)
    assert (numeros["pagos"], numeros["a_tiempo"]) == (1, 0.0)


# --- El reloj: nada queda esperando para siempre ------------------------------


async def _aviso_de_hace(session_factory, shift_id: str, hace: timedelta) -> datetime:
    async with session_factory() as session:
        model = await session.get(ShiftModel, UUID(shift_id))
        model.problem_reported_at = _now() - hace
        await session.commit()
        return model.problem_reported_at


@pytest.mark.asyncio
async def test_antes_de_los_7_dias_el_reloj_no_toca_el_aviso(client, session_factory, monkeypatch):
    monkeypatch.setattr(scheduler, "AsyncSessionLocal", session_factory)
    shift_id, employer, worker = await _turno_empezado(client, session_factory, "reloj1")
    await _avisar(client, shift_id, worker, "otro")
    reportado = await _aviso_de_hace(
        session_factory, shift_id, PLAZO_PARA_RESOLVER - timedelta(hours=1)
    )

    proxima = await scheduler.run_problem_check()

    assert proxima == reportado.replace(tzinfo=None) + PLAZO_PARA_RESOLVER
    fila = await _fila(session_factory, shift_id)
    assert fila.problem_resolved_at is None
    assert fila.status == ShiftStatus.CHECK_IN.value
    assert await _avisos(client, worker, "problem_resolved") == []


@pytest.mark.asyncio
async def test_a_los_7_dias_se_cierra_solo_sin_efectos_para_nadie(
    client, session_factory, monkeypatch
):
    monkeypatch.setattr(scheduler, "AsyncSessionLocal", session_factory)
    shift_id, employer, worker = await _turno_empezado(
        client, session_factory, "reloj2", estado=ShiftStatus.CHECK_OUT
    )
    await _avisar(client, shift_id, employer, "se_fue_antes")
    await _aviso_de_hace(session_factory, shift_id, PLAZO_PARA_RESOLVER + timedelta(minutes=1))

    assert await scheduler.run_problem_check() is None

    fila = await _fila(session_factory, shift_id)
    assert fila.status == ShiftStatus.CANCELADO.value
    assert fila.problem_resolution == "parcial"
    assert fila.problem_resolved_by_user_id is None  # lo cerró el reloj
    assert _sin_tasa(await _numeros(session_factory, shift_id)) == SIN_CAMBIOS
    [a_la_persona] = await _avisos(client, worker, "problem_resolved")
    assert a_la_persona["message"].startswith("Pasaron 7 días sin que se resolviera el aviso")
    [al_comercio] = await _avisos(client, employer, "shift_problem_resolved")
    assert al_comercio["message"].startswith("Pasaron 7 días")

    # Otra pasada no repite nada.
    assert await scheduler.run_problem_check() is None
    assert len(await _avisos(client, worker, "problem_resolved")) == 1


def test_el_chequeo_esta_en_la_pasada_del_scheduler():
    """Sin esto el plazo de 7 días existiría sólo en el papel."""
    import inspect

    assert "run_problem_check" in inspect.getsource(scheduler._una_pasada)
