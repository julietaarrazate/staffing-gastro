"""El reloj interno no se para (auditoría previa a la beta, punto 5).

El scheduler manda los recordatorios, marca ausencias y cierra turnos. Hasta
el 2026-12-23 había tres maneras de quedarse sin él sin que nadie se enterara:
una invitación esperando respuesta hacía fallar la pasada (fecha con zona contra
fecha sin zona, sólo en Postgres); un turno roto dejaba sin atender a los que
venían después; y un error en la cuenta de cuánto dormir mataba la tarea hasta
el próximo deploy.
"""

import asyncio
from datetime import UTC, datetime, timedelta, timezone
from functools import wraps
from uuid import UUID

import pytest
from httpx import AsyncClient

import app.main as main_module
from app.core.dt import naive
from app.modules.shift.application import scheduler, scheduler_signal
from app.modules.shift.application.services import ShiftService
from app.modules.shift.infrastructure.models import ShiftInvitationModel, ShiftModel
from tests.conftest import new_client
from tests.test_invitaciones import _avisos, _comercio, _invitar, _persona, _turno
from tests.test_scheduler import _confirmed_shift_starting_ago

pytestmark = pytest.mark.asyncio

ART = timezone(timedelta(hours=-3))


@pytest.fixture(autouse=True)
def _reloj_de_cero(monkeypatch, session_factory):
    monkeypatch.setattr(scheduler, "AsyncSessionLocal", session_factory)
    monkeypatch.setattr(scheduler, "_fallos_seguidos", {})
    monkeypatch.setattr(scheduler_signal, "_latido_vale_hasta", None)


def _ahora() -> datetime:
    return naive(datetime.now(UTC))


async def _estado(client: AsyncClient, shift_id: str, headers: dict) -> str:
    return (await client.get(f"/api/v1/shifts/{shift_id}", headers=headers)).json()["status"]


# --- Las fechas ---------------------------------------------------------------


async def test_compara_fechas_con_zona_y_sin_zona():
    sin_zona = datetime(2026, 12, 23, 15, 0)
    con_zona = datetime(2026, 12, 23, 14, 0, tzinfo=UTC)
    de_argentina = datetime(2026, 12, 23, 10, 30, tzinfo=ART)  # 13:30 UTC
    assert scheduler._earlier(sin_zona, con_zona) == datetime(2026, 12, 23, 14, 0)
    assert scheduler._earlier(con_zona, sin_zona) == datetime(2026, 12, 23, 14, 0)
    assert scheduler._earlier(con_zona, de_argentina) == datetime(2026, 12, 23, 13, 30)
    assert scheduler._earlier(None, con_zona) == datetime(2026, 12, 23, 14, 0)
    assert scheduler._earlier(None, None) is None
    dentro_de_una_hora = datetime.now(UTC) + timedelta(hours=1)
    assert scheduler._seconds_until(dentro_de_una_hora, had_error=False) == pytest.approx(
        3600, abs=5
    )


async def test_una_pasada_con_una_invitacion_esperando_no_da_error(client: AsyncClient):
    """El caso que fallaba en producción: una invitación pendiente (vence con
    zona) y un turno confirmado (su recordatorio va sin zona). En SQLite nunca
    falló; en Postgres, con el código de antes, `had_error` da `True`."""
    await _confirmed_shift_starting_ago(
        client, "reloj1_bar@staffya.com", "reloj1_w@staffya.com", ago=-timedelta(hours=30)
    )
    comercio = await _comercio(client, "reloj1_otro@staffya.com")
    _persona_headers, perfil = await _persona(client, "reloj1_inv@staffya.com")
    shift_id = await _turno(client, comercio)
    invitacion = (await _invitar(client, comercio, shift_id, perfil)).json()

    proxima, had_error = await scheduler._una_pasada((), ())

    assert had_error is False
    assert proxima is not None and proxima.tzinfo is None
    vence = naive(datetime.fromisoformat(invitacion["expires_at"]))
    assert proxima <= vence


# --- Un turno roto no arrastra a los demás --------------------------------------


async def test_un_turno_que_falla_no_deja_sin_atender_al_resto(
    client: AsyncClient, session_factory, monkeypatch
):
    """El que falla rompe además la transacción, que la pasada comparte: sin
    limpiar la sesión fallarían todos los que siguen."""
    pasados = scheduler.NO_SHOW_GRACE_PERIOD + timedelta(minutes=5)
    roto, roto_emp, _ = await _confirmed_shift_starting_ago(
        client, "reloj2_a@staffya.com", "reloj2_wa@staffya.com", ago=pasados + timedelta(hours=1)
    )
    sano, sano_emp, _ = await _confirmed_shift_starting_ago(
        client, "reloj2_b@staffya.com", "reloj2_wb@staffya.com", ago=pasados
    )
    original = ShiftService.auto_mark_no_show

    @wraps(original)  # los fallos se cuentan por el nombre de la acción
    async def auto_mark_no_show(self, shift_id: UUID):
        if shift_id == UUID(roto):
            session = self._shifts._session
            session.add(ShiftModel(id=shift_id))  # repetido e incompleto: no entra
            await session.flush()
        return await original(self, shift_id)

    monkeypatch.setattr(ShiftService, "auto_mark_no_show", auto_mark_no_show)

    proxima = await scheduler.run_attendance_check()

    # Al sano le quedan horas por delante: la ausencia lo reofrece (U080).
    assert await _estado(client, sano, sano_emp) == "buscando_personal"
    assert await _estado(client, roto, roto_emp) == "confirmado"
    assert proxima - _ahora() == pytest.approx(timedelta(minutes=5), abs=timedelta(seconds=20))

    # Sigue fallando: el reintento se espacia. Cuando anda, se olvida.
    proxima = await scheduler.run_attendance_check()
    assert proxima - _ahora() == pytest.approx(timedelta(minutes=10), abs=timedelta(seconds=20))
    monkeypatch.setattr(ShiftService, "auto_mark_no_show", original)
    assert await scheduler.run_attendance_check() is None
    assert await _estado(client, roto, roto_emp) != "confirmado"
    assert scheduler._fallos_seguidos == {}


async def test_un_recordatorio_que_falla_no_despierta_la_base_cada_30_segundos(
    client: AsyncClient, monkeypatch
):
    """Un recordatorio que perdió contra un toque se vuelve a mirar enseguida;
    uno que falla de verdad espera como cualquier otro error."""
    await _confirmed_shift_starting_ago(
        client, "reloj3_a@staffya.com", "reloj3_w@staffya.com", ago=timedelta(minutes=1)
    )

    async def rompe(self, shift_id, paso):
        raise RuntimeError("no se pudo mandar")

    monkeypatch.setattr(ShiftService, "send_checkin_reminder", rompe)
    proxima = await scheduler.run_attendance_check()
    assert proxima - _ahora() > timedelta(minutes=3)


async def test_una_ronda_de_invitaciones_que_falla_no_frena_a_las_otras(
    client: AsyncClient, session_factory, monkeypatch
):
    turnos = []
    for letra in ("a", "b"):
        comercio = await _comercio(client, f"reloj4_{letra}@staffya.com")
        _headers, perfil = await _persona(client, f"reloj4_w{letra}@staffya.com")
        shift_id = await _turno(client, comercio)
        invitacion = (await _invitar(client, comercio, shift_id, perfil)).json()
        async with session_factory() as session:
            fila = await session.get(ShiftInvitationModel, UUID(invitacion["id"]))
            fila.expires_at = datetime.now(UTC) - timedelta(minutes=1)
            await session.commit()
        turnos.append((shift_id, comercio))
    roto, sano = turnos[0], turnos[1]
    original = ShiftService.cerrar_ronda_si_termino

    async def cerrar(self, shift_id, ahora=None):
        if shift_id == UUID(roto[0]):
            raise RuntimeError("esta ronda no se puede cerrar")
        return await original(self, shift_id, ahora)

    monkeypatch.setattr(ShiftService, "cerrar_ronda_si_termino", cerrar)
    proxima = await scheduler.run_invitation_round_check()

    async def sin_respuesta(headers):
        return [
            a for a in await _avisos(client, headers) if a["type"] == "shift_invitations_unanswered"
        ]

    assert len(await sin_respuesta(sano[1])) == 1
    assert await sin_respuesta(roto[1]) == []
    assert proxima - _ahora() == pytest.approx(timedelta(minutes=5), abs=timedelta(seconds=20))


async def test_el_chequeo_que_anda_no_borra_la_cuenta_del_que_falla(
    client: AsyncClient, session_factory, monkeypatch
):
    """Los avisos a quienes están cerca y la ronda de invitaciones miran el mismo
    turno en cada pasada. Con una cuenta por turno, la ronda (que anda) la ponía
    en cero y los avisos (que fallan) despertaban la base cada 5 minutos para
    siempre."""
    comercio = await _comercio(client, "reloj5_a@staffya.com")
    _headers, perfil = await _persona(client, "reloj5_w@staffya.com")
    shift_id = await _turno(client, comercio)
    assert (await _invitar(client, comercio, shift_id, perfil)).status_code == 201

    async def rompe(self, turnos):
        raise RuntimeError("no se pudo avisar")

    monkeypatch.setattr(ShiftService, "seguir_buscando", rompe)
    minutos = []
    for _ in range(4):
        proxima, had_error = await scheduler._una_pasada((), ())
        assert had_error is False
        minutos.append(round((proxima - _ahora()).total_seconds() / 60))
    assert minutos == [5, 10, 20, 30]


async def test_los_reintentos_se_espacian_hasta_media_hora():
    minutos = [scheduler._espera_de_reintento(n).total_seconds() / 60 for n in range(1, 7)]
    assert minutos == [5, 10, 20, 30, 30, 30]
    assert scheduler._espera_de_reintento(100_000) == timedelta(minutes=30)


# --- El loop ------------------------------------------------------------------


class _Corte(Exception):
    pass


def _dormir_n_veces(monkeypatch, n: int) -> list[float]:
    siestas: list[float] = []

    async def wait(seconds: float) -> None:
        siestas.append(seconds)
        if len(siestas) == n:
            raise _Corte

    monkeypatch.setattr(scheduler, "wait_for_wakeup", wait)
    return siestas


async def test_un_error_en_cualquier_parte_de_la_pasada_no_mata_la_tarea(monkeypatch):
    pasadas: list[int] = []

    async def pasada(*_):
        pasadas.append(1)
        if len(pasadas) <= 2:
            raise TypeError("can't subtract offset-naive and offset-aware datetimes")
        return None, False

    monkeypatch.setattr(scheduler, "_una_pasada", pasada)
    siestas = _dormir_n_veces(monkeypatch, 3)
    with pytest.raises(_Corte):
        await scheduler.scheduler_loop()
    assert siestas == [5 * 60, 10 * 60, scheduler.MAX_SLEEP.total_seconds()]


async def test_un_chequeo_colgado_se_corta_y_los_otros_corren(monkeypatch):
    monkeypatch.setattr(scheduler, "CHECK_TIMEOUT", timedelta(seconds=0.3))
    corrio: list[str] = []

    async def colgado():
        await asyncio.sleep(3600)

    async def otro():
        corrio.append("otro")

    monkeypatch.setattr(scheduler, "run_attendance_check", colgado)
    proxima, had_error = await asyncio.wait_for(
        scheduler._una_pasada((otro,), ()), timeout=20
    )
    assert corrio == ["otro"]
    assert had_error is True and proxima is None


# --- Si igual se para, se nota ----------------------------------------------------


@pytest.fixture
def salud(monkeypatch, session_factory):
    monkeypatch.setattr(main_module, "_health_db_last", None)
    monkeypatch.setattr(main_module.database, "engine", session_factory.kw["bind"])


async def test_el_monitor_ve_que_el_reloj_dejo_de_dar_senales(salud, monkeypatch):
    ahora = 1000.0
    monkeypatch.setattr(scheduler_signal.time, "monotonic", lambda: ahora)
    async with new_client() as monitor:
        # Sin reloj en este proceso (desarrollo, tests) no se dice nada de él.
        assert (await monitor.get("/health/db")).json() == {"status": "ok", "database": "ok"}

        scheduler_signal.latir(6 * 3600)
        viva = await monitor.get("/health/db")
        assert viva.status_code == 200
        assert viva.json() == {"status": "ok", "database": "ok", "scheduler": "ok"}

        # Dijo que volvía en 6 horas y ya pasaron 6 y media.
        ahora += 6.5 * 3600
        parada = await monitor.get("/health/db")
        assert parada.status_code == 503
        assert parada.json() == {
            "status": "unavailable",
            "database": "ok",
            "scheduler": "stopped",
        }
        # Render mira `/health`: no tiene que reiniciar por esto.
        assert (await monitor.get("/health")).status_code == 200


async def test_el_loop_late_antes_de_cada_chequeo_y_antes_de_dormir(monkeypatch):
    latidos: list[float] = []
    monkeypatch.setattr(scheduler, "latir", latidos.append)

    async def nada(*_args, **_kwargs):
        return None

    chequeos = [n for n in dir(scheduler) if n.startswith("run_")]
    # Los que sostienen un turno: sacar uno sin querer también falla acá.
    assert {
        "run_attendance_check",
        "run_reconfirmation_check",
        "run_confirmation_check",
        "run_escalation_check",
        "run_coverage_check",
        "run_invitation_round_check",
        "run_check_out_check",
        "run_finish_check",
    } <= set(chequeos)
    for nombre in chequeos:
        monkeypatch.setattr(scheduler, nombre, nada)
    _dormir_n_veces(monkeypatch, 1)
    with pytest.raises(_Corte):
        await scheduler.scheduler_loop((nada,))
    tope, techo = scheduler.CHECK_TIMEOUT.total_seconds(), scheduler.MAX_SLEEP.total_seconds()
    # Uno por chequeo propio y uno por el que entra de afuera: si se escribe un
    # `run_…` y no se lo pone en el loop, también falla acá.
    assert latidos == [*[tope] * (len(chequeos) + 1), techo]


async def test_arrancar_en_produccion_ya_espera_senales(monkeypatch):
    async def no_arranca(*_):
        await asyncio.sleep(0)

    monkeypatch.setattr(scheduler, "scheduler_loop", no_arranca)
    monkeypatch.setattr(scheduler.settings, "environment", "production")
    tarea = scheduler.start_scheduler()
    assert scheduler_signal.reloj_en_marcha() is True
    await tarea


async def test_al_arrancar_se_programa_una_pasada_mas_a_los_pocos_minutos(monkeypatch):
    """Al publicar una versión, el servidor anterior sigue atendiendo unos
    segundos. Lo que se publica o se asigna ahí despierta a su reloj, que
    está por apagarse, y no al del servidor nuevo, que ya miró la base: ese
    turno quedaba sin segunda tanda, sin recordatorio de confirmar y sin
    cierre hasta el próximo despertar (hasta 6 horas). El servidor nuevo se
    despierta solo una vez más, a los 3 minutos de arrancar."""

    async def no_arranca(*_):
        await asyncio.sleep(0)

    monkeypatch.setattr(scheduler, "scheduler_loop", no_arranca)
    monkeypatch.setattr(scheduler.settings, "environment", "production")
    assert scheduler.REPASO_TRAS_ARRANCAR == timedelta(minutes=3)
    monkeypatch.setattr(scheduler, "REPASO_TRAS_ARRANCAR", timedelta(seconds=0.05))
    scheduler_signal._wakeup.clear()
    try:
        tarea = scheduler.start_scheduler()
        await tarea
        assert not scheduler_signal._wakeup.is_set()
        await asyncio.sleep(0.15)
        assert scheduler_signal._wakeup.is_set()
    finally:
        scheduler_signal._wakeup.clear()


async def test_fuera_de_produccion_no_se_programa_nada(monkeypatch):
    monkeypatch.setattr(scheduler, "REPASO_TRAS_ARRANCAR", timedelta(seconds=0.01), raising=False)
    scheduler_signal._wakeup.clear()
    assert scheduler.start_scheduler() is None
    await asyncio.sleep(0.05)
    assert not scheduler_signal._wakeup.is_set()
