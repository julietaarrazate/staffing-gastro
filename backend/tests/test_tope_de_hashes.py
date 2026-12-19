"""El tope de hashes de contraseña a la vez (`core/password_gate.py`, ADR-0040).

Primero el tope solo, con un trabajo que se frena a mano en vez de bcrypt
(así las pruebas no dependen de cuánto tarda un hash); después por la API: el
excedente recibe 503 `server_busy` con `Retry-After`, sin consultar la base.
"""

import asyncio
import threading

import pytest
from httpx import AsyncClient
from sqlalchemy.ext.asyncio import AsyncSession, async_sessionmaker

from app.core import password_gate as gate_module
from app.core import security
from app.core.password_gate import (
    SERVER_BUSY_CODE,
    SERVER_BUSY_MESSAGE,
    HashGate,
    HashWork,
    ServerBusyError,
)
from tests.conftest import DEFAULT_PASSWORD, count_queries, register_user

pytestmark = pytest.mark.asyncio

# Contraseñas de prueba: palabras con guiones, sin números (los detectores
# de secretos del repo toman por credencial cualquier otra cosa).
CLAVE_NUEVA = "otra-clave-distinta"
CLAVE_EQUIVOCADA = "no-es-la-clave"

VACIO = {"admitted": 0, "admitted_unreserved": 0, "running": 0, "waiting": 0}


def _gate(**overrides) -> HashGate:
    values = dict(
        concurrency=1, queue=2, max_wait_seconds=5.0, login_reserve=0, retry_after_seconds=5
    )
    values.update(overrides)
    return HashGate(**values)


class _Trabajo:
    """Un «hash» que no termina hasta que la prueba lo suelta."""

    def __init__(self) -> None:
        self.empezo = threading.Event()
        self.soltar = threading.Event()

    def __call__(self, valor: str = "listo") -> str:
        self.empezo.set()
        assert self.soltar.wait(timeout=10), "la prueba nunca soltó el trabajo"
        return valor


async def _correr(gate: HashGate, kind: HashWork, fn, *args):
    async with gate.turn(kind) as turn:
        return await turn.run(fn, *args)


async def _hasta(condicion, timeout: float = 5.0) -> None:
    """Espera a que el estado del tope llegue a donde la prueba necesita."""
    limite = asyncio.get_running_loop().time() + timeout
    while not condicion():
        assert asyncio.get_running_loop().time() < limite, "el tope no llegó a ese estado"
        await asyncio.sleep(0.005)


# --- Admisión -----------------------------------------------------------


async def test_un_hash_corre_y_devuelve_todo():
    gate = _gate()
    assert await _correr(gate, HashWork.LOGIN, lambda: "hecho") == "hecho"
    assert gate.snapshot() == VACIO


async def test_sin_lugar_el_excedente_se_rechaza_en_el_acto_sin_esperar():
    """Con los lugares ocupados (uno calculando y la cola llena) el que llega
    recibe `ServerBusyError` al pedir el turno, que no es una espera: no hay
    `await` de por medio, así que la cola no puede crecer."""
    gate = _gate(concurrency=1, queue=1)
    trabajo = _Trabajo()
    primero = asyncio.create_task(_correr(gate, HashWork.OTHER, trabajo))
    segundo = asyncio.create_task(_correr(gate, HashWork.OTHER, lambda: "segundo"))
    await _hasta(lambda: gate.snapshot()["waiting"] == 1)

    with pytest.raises(ServerBusyError) as rechazo:
        gate.turn(HashWork.OTHER)
    assert rechazo.value.retry_after == 5
    # Rechazar no ocupó nada.
    assert gate.snapshot() == {"admitted": 2, "admitted_unreserved": 2, "running": 1, "waiting": 1}

    trabajo.soltar.set()
    assert await primero == "listo"
    assert await segundo == "segundo"
    assert gate.snapshot() == VACIO


async def test_la_reserva_deja_lugar_al_ingreso_cuando_las_altas_llenan_su_parte():
    """De 3 lugares, 1 es de reserva: entran dos altas, la tercera no, y un
    ingreso sí. Una tanda de altas no deja afuera a quien ya tiene cuenta."""
    gate = _gate(concurrency=1, queue=2, login_reserve=1)
    alta_1 = gate.turn(HashWork.SIGNUP)
    alta_2 = gate.turn(HashWork.SIGNUP)
    with pytest.raises(ServerBusyError):
        gate.turn(HashWork.SIGNUP)
    ingreso = gate.turn(HashWork.LOGIN)
    # Ya no queda lugar para nadie.
    with pytest.raises(ServerBusyError):
        gate.turn(HashWork.LOGIN)

    for turno in (alta_1, alta_2, ingreso):
        turno.close()
    assert gate.snapshot() == VACIO


async def test_la_reserva_es_solo_del_ingreso():
    """La contraseña nueva y lo interno comparten los lugares del alta: no
    pueden ocupar los reservados y dejar sin lugar a quien ingresa."""
    gate = _gate(concurrency=1, queue=3, login_reserve=2)
    otros = [gate.turn(HashWork.OTHER), gate.turn(HashWork.SIGNUP)]
    for kind in (HashWork.OTHER, HashWork.SIGNUP):
        with pytest.raises(ServerBusyError):
            gate.turn(kind)
        with pytest.raises(ServerBusyError):
            gate.ensure_room(kind)
    gate.ensure_room(HashWork.LOGIN)
    ingresos = [gate.turn(HashWork.LOGIN), gate.turn(HashWork.LOGIN)]
    with pytest.raises(ServerBusyError):
        gate.ensure_room(HashWork.LOGIN)
    assert gate.snapshot() == {
        "admitted": 4, "admitted_unreserved": 2, "running": 0, "waiting": 0
    }
    for turno in (*otros, *ingresos):
        turno.close()
    assert gate.snapshot() == VACIO


async def test_mirar_si_hay_lugar_no_ocupa_ninguno():
    gate = _gate(concurrency=1, queue=0)
    for _ in range(5):
        gate.ensure_room(HashWork.SIGNUP)
        gate.ensure_room(HashWork.LOGIN)
    assert gate.snapshot() == VACIO


async def test_el_ingreso_pasa_adelante_de_las_altas_que_esperan():
    """La reserva sola daba un lugar para esperar, no el turno: un ingreso
    quedaba detrás de la fila de altas y vencía. Pasa primero; entre las
    altas sigue valiendo el orden de llegada."""
    gate = _gate(concurrency=1, queue=5, login_reserve=1)
    trabajo = _Trabajo()
    orden: list[str] = []
    primero = asyncio.create_task(_correr(gate, HashWork.SIGNUP, trabajo))
    await _hasta(lambda: gate.snapshot()["running"] == 1)
    resto = []
    for nombre, kind in (
        ("alta-1", HashWork.SIGNUP),
        ("alta-2", HashWork.SIGNUP),
        ("ingreso-1", HashWork.LOGIN),
        ("otro", HashWork.OTHER),
        ("ingreso-2", HashWork.LOGIN),
    ):
        resto.append(asyncio.create_task(_correr(gate, kind, orden.append, nombre)))
        await _hasta(lambda n=len(resto): gate.snapshot()["waiting"] == n)

    trabajo.soltar.set()
    await asyncio.gather(primero, *resto)
    assert orden == ["ingreso-1", "ingreso-2", "alta-1", "alta-2", "otro"]
    assert gate.snapshot() == VACIO


async def test_un_ingreso_no_vence_esperando_detras_de_una_fila_de_altas():
    """Con la fila de altas llena y cada hash tardando más que la paciencia
    repartida, el ingreso que entra por la reserva igual llega a su turno."""
    gate = _gate(concurrency=1, queue=4, login_reserve=1, max_wait_seconds=0.5)

    def hash_lento() -> str:
        threading.Event().wait(0.2)
        return "hecho"

    altas = [asyncio.create_task(_correr(gate, HashWork.SIGNUP, hash_lento)) for _ in range(4)]
    await _hasta(lambda: gate.snapshot()["waiting"] == 3)
    assert await _correr(gate, HashWork.LOGIN, hash_lento) == "hecho"
    resultados = await asyncio.gather(*altas, return_exceptions=True)
    # Las altas que no llegaron a tiempo reciben «servidor ocupado», no un cuelgue.
    assert all(r == "hecho" or isinstance(r, ServerBusyError) for r in resultados)
    assert gate.snapshot() == VACIO


async def test_el_ingreso_deja_un_lugar_para_el_resto():
    """El ingreso con contraseña no pide cuenta (cualquier email dispara el
    hash de relleno), así que no puede quedarse con todos los lugares: una
    tanda de ingresos dejaba al alta con 503 en la puerta."""
    gate = _gate(concurrency=1, queue=2, login_reserve=1)
    ingresos = [gate.turn(HashWork.LOGIN), gate.turn(HashWork.LOGIN)]
    with pytest.raises(ServerBusyError):
        gate.turn(HashWork.LOGIN)
    with pytest.raises(ServerBusyError):
        gate.ensure_room(HashWork.LOGIN)
    gate.ensure_room(HashWork.SIGNUP)
    alta = gate.turn(HashWork.SIGNUP)
    for turno in (*ingresos, alta):
        turno.close()
    assert gate.snapshot() == VACIO


async def test_con_un_solo_lugar_el_ingreso_lo_puede_usar():
    gate = _gate(concurrency=1, queue=0)
    assert await _correr(gate, HashWork.LOGIN, lambda: "hecho") == "hecho"
    assert gate.snapshot() == VACIO


async def test_despues_de_dos_ingresos_seguidos_le_toca_a_otro_pedido():
    """La prioridad del ingreso tiene techo: con otros esperando, de cada
    tres turnos uno es de ellos. Sin eso una seguidilla de ingresos dejaba a
    las altas esperando hasta vencer."""
    gate = _gate(concurrency=1, queue=7, login_reserve=2)
    trabajo = _Trabajo()
    orden: list[str] = []
    primero = asyncio.create_task(_correr(gate, HashWork.SIGNUP, trabajo))
    await _hasta(lambda: gate.snapshot()["running"] == 1)
    resto = []
    for nombre, kind in (
        ("ingreso-1", HashWork.LOGIN),
        ("ingreso-2", HashWork.LOGIN),
        ("ingreso-3", HashWork.LOGIN),
        ("ingreso-4", HashWork.LOGIN),
        ("alta-1", HashWork.SIGNUP),
        ("otro", HashWork.OTHER),
    ):
        resto.append(asyncio.create_task(_correr(gate, kind, orden.append, nombre)))
        await _hasta(lambda n=len(resto): gate.snapshot()["waiting"] == n)

    trabajo.soltar.set()
    await asyncio.gather(primero, *resto)
    assert orden == ["ingreso-1", "ingreso-2", "alta-1", "ingreso-3", "ingreso-4", "otro"]
    assert gate.snapshot() == VACIO


async def test_el_ingreso_que_entra_sin_esperar_tambien_cuenta_para_los_dos_seguidos():
    """El primero no esperó (la CPU estaba libre): igual es un ingreso, y el
    que sigue es el segundo, no el primero de una cuenta nueva."""
    gate = _gate(concurrency=1, queue=7, login_reserve=2)
    trabajo = _Trabajo()
    orden: list[str] = []
    primero = asyncio.create_task(_correr(gate, HashWork.LOGIN, trabajo))
    await _hasta(lambda: gate.snapshot()["running"] == 1)
    resto = []
    for nombre, kind in (
        ("alta", HashWork.SIGNUP),
        ("ingreso-2", HashWork.LOGIN),
        ("ingreso-3", HashWork.LOGIN),
    ):
        resto.append(asyncio.create_task(_correr(gate, kind, orden.append, nombre)))
        await _hasta(lambda n=len(resto): gate.snapshot()["waiting"] == n)

    trabajo.soltar.set()
    await asyncio.gather(primero, *resto)
    assert orden == ["ingreso-2", "alta", "ingreso-3"]
    assert gate.snapshot() == VACIO


async def test_una_tanda_larga_de_ingresos_no_deja_a_las_altas_en_cero():
    """Los valores por defecto con el tiempo a escala 1:10: ingresos a 2,5 por
    segundo durante 20 s y, mientras tanto, una persona que se registra cada
    1,5 s. Antes no terminaba ninguna alta."""
    escala = 0.1
    gate = _gate(concurrency=1, queue=7, login_reserve=2, max_wait_seconds=6 * escala)
    cuenta = {"ingreso": 0, "alta": 0}

    def hash_de_medio_segundo() -> str:
        threading.Event().wait(0.5 * escala)
        return "hash"

    async def pedido(nombre: str, kind: HashWork) -> None:
        try:
            await _correr(gate, kind, hash_de_medio_segundo)
        except ServerBusyError:
            return
        cuenta[nombre] += 1

    loop = asyncio.get_running_loop()
    inicio = loop.time()
    tareas = []
    proximo_ingreso, proxima_alta = 0.0, 0.2 * escala
    while (ahora := loop.time() - inicio) < 20 * escala:
        if ahora >= proximo_ingreso:
            tareas.append(asyncio.create_task(pedido("ingreso", HashWork.LOGIN)))
            proximo_ingreso += 0.4 * escala
        if ahora >= proxima_alta and ahora < 13 * escala:
            tareas.append(asyncio.create_task(pedido("alta", HashWork.SIGNUP)))
            proxima_alta += 1.5 * escala
        await asyncio.sleep(0.002)
    await asyncio.gather(*tareas)

    assert cuenta["alta"] >= 3, cuenta
    # Y el ingreso sigue llevándose la mayor parte.
    assert cuenta["ingreso"] > cuenta["alta"], cuenta
    assert gate.snapshot() == VACIO


async def test_los_rechazos_seguidos_dejan_un_solo_aviso_en_el_registro(caplog, monkeypatch):
    """Con el tope lleno hay un rechazo por pedido: el registro lleva la
    cuenta y avisa cada tanto, no una línea por cada uno."""
    reloj = {"ahora": 1000.0}
    monkeypatch.setattr(gate_module.time, "monotonic", lambda: reloj["ahora"])
    gate = _gate(concurrency=1, queue=0)
    ocupado = gate.turn(HashWork.OTHER)
    with caplog.at_level("WARNING", logger="app.core.password_gate"):
        for _ in range(50):
            with pytest.raises(ServerBusyError):
                gate.ensure_room(HashWork.SIGNUP)
        avisos = [r for r in caplog.records if r.message == "password_hash.busy"]
        assert len(avisos) == 1

        # La ventana es de 10 s: a los 9 todavía no avisa de nuevo.
        reloj["ahora"] += 9.0
        with pytest.raises(ServerBusyError):
            gate.ensure_room(HashWork.SIGNUP)
        assert len([r for r in caplog.records if r.message == "password_hash.busy"]) == 1

        reloj["ahora"] += 1.0
        with pytest.raises(ServerBusyError):
            gate.ensure_room(HashWork.SIGNUP)
        avisos = [r for r in caplog.records if r.message == "password_hash.busy"]
        assert len(avisos) == 2
        assert avisos[-1].rejected == 51
    ocupado.close()


async def test_los_rechazos_del_final_de_una_tanda_tambien_quedan_en_el_registro(
    caplog, monkeypatch
):
    """Una tanda corta: un rechazo y 500 más en los segundos siguientes, y
    después nada. El aviso del primero dice 1; los otros 500 se avisan
    juntos al cerrar la ventana, sin esperar a que haya otro rechazo."""
    monkeypatch.setattr(gate_module, "BUSY_LOG_EVERY_SECONDS", 0.05)
    gate = _gate(concurrency=1, queue=0)
    ocupado = gate.turn(HashWork.OTHER)
    with caplog.at_level("WARNING", logger="app.core.password_gate"):
        for _ in range(501):
            with pytest.raises(ServerBusyError):
                gate.ensure_room(HashWork.LOGIN)
        await asyncio.sleep(0.2)
    avisos = [r for r in caplog.records if r.message == "password_hash.busy"]
    assert [r.rejected for r in avisos] == [1, 500]
    assert avisos[-1].reason == "summary"
    ocupado.close()


async def test_una_reserva_mal_puesta_no_deja_al_alta_sin_ningun_lugar():
    gate = _gate(concurrency=1, queue=0, login_reserve=5)
    turno = gate.turn(HashWork.SIGNUP)
    turno.close()
    assert gate.snapshot() == VACIO


async def test_un_turno_que_no_llega_a_pedir_el_hash_devuelve_su_lugar():
    """El email repetido, o un token de recuperación inválido, salen del
    turno sin calcular nada."""
    gate = _gate()
    with pytest.raises(LookupError):
        async with gate.turn(HashWork.SIGNUP):
            raise LookupError("email repetido")
    assert gate.snapshot() == VACIO


# --- Turno de CPU -------------------------------------------------------


async def test_la_espera_del_turno_de_cpu_tiene_tope_de_tiempo():
    gate = _gate(concurrency=1, queue=1, max_wait_seconds=0.05)
    trabajo = _Trabajo()
    primero = asyncio.create_task(_correr(gate, HashWork.LOGIN, trabajo))
    await _hasta(lambda: gate.snapshot()["running"] == 1)

    with pytest.raises(ServerBusyError):
        await _correr(gate, HashWork.LOGIN, lambda: "no llega")
    # El que venció dejó la cola y su lugar; el que calcula sigue.
    assert gate.snapshot() == {"admitted": 1, "admitted_unreserved": 0, "running": 1, "waiting": 0}

    trabajo.soltar.set()
    await primero
    assert gate.snapshot() == VACIO


async def test_los_que_esperan_pasan_en_orden_de_llegada():
    gate = _gate(concurrency=1, queue=3)
    trabajo = _Trabajo()
    orden: list[str] = []
    primero = asyncio.create_task(_correr(gate, HashWork.OTHER, trabajo))
    await _hasta(lambda: gate.snapshot()["running"] == 1)
    resto = []
    for nombre in ("a", "b", "c"):
        resto.append(asyncio.create_task(_correr(gate, HashWork.OTHER, orden.append, nombre)))
        await _hasta(lambda n=len(resto): gate.snapshot()["waiting"] == n)

    trabajo.soltar.set()
    await asyncio.gather(primero, *resto)
    assert orden == ["a", "b", "c"]
    assert gate.snapshot() == VACIO


async def test_nunca_calcula_mas_de_lo_configurado_a_la_vez():
    gate = _gate(concurrency=2, queue=6)
    candado = threading.Lock()
    a_la_vez = 0
    maximo = 0

    def trabajo() -> None:
        nonlocal a_la_vez, maximo
        with candado:
            a_la_vez += 1
            maximo = max(maximo, a_la_vez)
        threading.Event().wait(0.02)
        with candado:
            a_la_vez -= 1

    await asyncio.gather(*(_correr(gate, HashWork.OTHER, trabajo) for _ in range(8)))
    assert maximo == 2
    assert gate.snapshot() == VACIO


async def test_un_error_en_el_trabajo_devuelve_el_lugar():
    gate = _gate()

    def falla() -> None:
        raise ValueError("hash roto")

    with pytest.raises(ValueError):
        await _correr(gate, HashWork.LOGIN, falla)
    assert gate.snapshot() == VACIO


# --- Cancelación --------------------------------------------------------


async def test_si_el_pedido_se_cancela_el_lugar_sigue_ocupado_hasta_que_termina_el_hilo():
    """El navegador cortó, pero bcrypt sigue calculando: la CPU sigue ocupada
    de verdad. Si el lugar se devolviera al cancelar, entraría otro hash y
    habría más cálculos a la vez que los configurados, que es lo que el tope
    existe para impedir."""
    gate = _gate(concurrency=1, queue=0)
    trabajo = _Trabajo()
    pedido = asyncio.create_task(_correr(gate, HashWork.LOGIN, trabajo))
    await asyncio.to_thread(trabajo.empezo.wait, 5)

    pedido.cancel()
    with pytest.raises(asyncio.CancelledError):
        await pedido

    assert gate.snapshot() == {"admitted": 1, "admitted_unreserved": 0, "running": 1, "waiting": 0}
    with pytest.raises(ServerBusyError):
        gate.turn(HashWork.LOGIN)

    trabajo.soltar.set()
    await _hasta(lambda: gate.snapshot() == VACIO)
    # Y vuelve a atender con normalidad, sin reiniciar nada.
    assert await _correr(gate, HashWork.LOGIN, lambda: "otra vez") == "otra vez"


async def test_cancelar_a_uno_que_esperaba_no_pierde_lugares_ni_saltea_al_siguiente():
    gate = _gate(concurrency=1, queue=2)
    trabajo = _Trabajo()
    primero = asyncio.create_task(_correr(gate, HashWork.LOGIN, trabajo))
    await _hasta(lambda: gate.snapshot()["running"] == 1)
    se_va = asyncio.create_task(_correr(gate, HashWork.SIGNUP, lambda: "se fue"))
    await _hasta(lambda: gate.snapshot()["waiting"] == 1)
    espera = asyncio.create_task(_correr(gate, HashWork.LOGIN, lambda: "llegó"))
    await _hasta(lambda: gate.snapshot()["waiting"] == 2)

    se_va.cancel()
    with pytest.raises(asyncio.CancelledError):
        await se_va
    assert gate.snapshot() == {"admitted": 2, "admitted_unreserved": 0, "running": 1, "waiting": 1}

    trabajo.soltar.set()
    await primero
    assert await espera == "llegó"
    assert gate.snapshot() == VACIO


async def test_cancelar_justo_cuando_le_dan_el_turno_pasa_el_lugar_al_que_sigue():
    """El turno se entrega y, antes de que quien esperaba retome, lo cancelan:
    ese lugar no puede quedar tomado por nadie."""
    gate = _gate(concurrency=1, queue=2)
    trabajo = _Trabajo()
    primero = asyncio.create_task(_correr(gate, HashWork.OTHER, trabajo))
    await _hasta(lambda: gate.snapshot()["running"] == 1)
    segundo = asyncio.create_task(_correr(gate, HashWork.OTHER, lambda: "segundo"))
    await _hasta(lambda: gate.snapshot()["waiting"] == 1)
    tercero = asyncio.create_task(_correr(gate, HashWork.OTHER, lambda: "tercero"))
    await _hasta(lambda: gate.snapshot()["waiting"] == 2)

    # Cuando el primero termina, el tope le entrega el turno al segundo; en
    # ese mismo paso del loop, antes de que el segundo retome, lo cancelan.
    entregar = gate._release_slot

    def entrega_y_cancela() -> None:
        gate._release_slot = entregar
        entregar()
        segundo.cancel()

    gate._release_slot = entrega_y_cancela
    trabajo.soltar.set()
    await primero
    with pytest.raises(asyncio.CancelledError):
        await segundo

    assert await tercero == "tercero"
    assert gate.snapshot() == VACIO


async def test_los_que_vencen_esperando_no_dejan_el_tope_trabado():
    gate = _gate(concurrency=1, queue=2, max_wait_seconds=0.2)
    trabajo = _Trabajo()
    primero = asyncio.create_task(_correr(gate, HashWork.LOGIN, trabajo))
    await _hasta(lambda: gate.snapshot()["running"] == 1)
    vencidos = [
        asyncio.create_task(_correr(gate, HashWork.LOGIN, lambda: "tarde")) for _ in range(2)
    ]
    resultados = await asyncio.gather(*vencidos, return_exceptions=True)
    assert all(isinstance(r, ServerBusyError) for r in resultados)
    trabajo.soltar.set()
    await primero
    assert gate.snapshot() == VACIO
    assert await _correr(gate, HashWork.LOGIN, lambda: "sigue") == "sigue"


async def test_si_el_turno_llega_justo_al_vencer_la_espera_el_lugar_pasa_al_que_sigue():
    """El plazo vence en el mismo paso del loop en que le entregan el turno:
    quien esperaba se va con «servidor ocupado» y el lugar no se pierde."""
    gate = _gate(concurrency=1, queue=2, max_wait_seconds=30)
    trabajo = _Trabajo()
    primero = asyncio.create_task(_correr(gate, HashWork.OTHER, trabajo))
    await _hasta(lambda: gate.snapshot()["running"] == 1)
    segundo = asyncio.create_task(_correr(gate, HashWork.OTHER, lambda: "segundo"))
    await _hasta(lambda: gate.snapshot()["waiting"] == 1)
    tercero = asyncio.create_task(_correr(gate, HashWork.OTHER, lambda: "tercero"))
    await _hasta(lambda: gate.snapshot()["waiting"] == 2)

    entregar = gate._release_slot
    plazo_del_segundo = gate._waiters[0]

    def entrega_y_vence() -> None:
        gate._release_slot = entregar
        entregar()
        # Lo mismo que hace `asyncio.timeout` cuando vence el plazo.
        for handle in asyncio.get_running_loop()._scheduled:
            if getattr(handle._callback, "__name__", "") == "_on_timeout" and not handle.cancelled():
                handle._run()
                handle.cancel()
                break

    assert not plazo_del_segundo.done()
    gate._release_slot = entrega_y_vence
    trabajo.soltar.set()
    await primero
    with pytest.raises(ServerBusyError):
        await segundo
    assert await tercero == "tercero"
    assert gate.snapshot() == VACIO


async def test_si_no_se_puede_lanzar_el_hilo_el_lugar_se_devuelve(monkeypatch):
    gate = _gate()

    def sin_hilos(*args, **kwargs):
        raise RuntimeError("cannot schedule new futures after shutdown")

    monkeypatch.setattr(gate._executor, "submit", sin_hilos)
    with pytest.raises(RuntimeError):
        await _correr(gate, HashWork.SIGNUP, lambda: "no corre")
    assert gate.snapshot() == VACIO


async def test_si_el_loop_se_cierra_con_un_hilo_calculando_el_lugar_igual_se_devuelve():
    """Un apagado (o una prueba que termina) con bcrypt en curso: el hilo no
    tiene a quién avisarle en ese loop y devuelve el lugar él mismo."""
    gate = _gate(concurrency=1, queue=0)
    trabajo = _Trabajo()

    def en_otro_loop() -> None:
        loop = asyncio.new_event_loop()

        async def pedir_y_cortar() -> None:
            pedido = asyncio.ensure_future(_correr(gate, HashWork.LOGIN, trabajo))
            while not trabajo.empezo.is_set():
                await asyncio.sleep(0.005)
            pedido.cancel()
            with pytest.raises(asyncio.CancelledError):
                await pedido

        try:
            loop.run_until_complete(pedir_y_cortar())
        finally:
            loop.close()

    await asyncio.to_thread(en_otro_loop)
    assert gate.snapshot() == {"admitted": 1, "admitted_unreserved": 0, "running": 1, "waiting": 0}
    trabajo.soltar.set()
    await _hasta(lambda: gate.snapshot() == VACIO)
    assert await _correr(gate, HashWork.LOGIN, lambda: "sigue") == "sigue"


async def test_muchas_cancelaciones_no_dejan_el_tope_trabado():
    gate = _gate(concurrency=1, queue=5)

    def breve() -> None:
        threading.Event().wait(0.01)

    for _ in range(5):
        pedidos = [asyncio.create_task(_correr(gate, HashWork.LOGIN, breve)) for _ in range(6)]
        await asyncio.sleep(0.005)
        for pedido in pedidos[::2]:
            pedido.cancel()
        await asyncio.gather(*pedidos, return_exceptions=True)
    await _hasta(lambda: gate.snapshot() == VACIO)


# --- Por la API ---------------------------------------------------------


@pytest.fixture
def tope_lleno(monkeypatch):
    """Reemplaza el tope del proceso por uno de un solo lugar, ya ocupado."""
    gate = _gate(concurrency=1, queue=0)
    monkeypatch.setattr(gate_module, "password_gate", gate)
    ocupado = gate.turn(HashWork.LOGIN)
    yield ocupado
    ocupado.close()


def _es_servidor_ocupado(response) -> None:
    assert response.status_code == 503, response.text
    assert response.headers["retry-after"] == "5"
    assert response.json() == {
        "detail": {"code": SERVER_BUSY_CODE, "message": SERVER_BUSY_MESSAGE}
    }
    assert SERVER_BUSY_MESSAGE == "Está entrando mucha gente. Probá de nuevo en unos segundos."
    # Un rechazo no abre ninguna sesión.
    assert "set-cookie" not in response.headers


async def test_el_alta_excedente_recibe_503_sin_consultar_la_base(
    client: AsyncClient, tope_lleno, session_factory: async_sessionmaker[AsyncSession]
):
    with count_queries(session_factory) as consultas:
        response = await register_user(client, email="sin-lugar@staffya.com")
    _es_servidor_ocupado(response)
    assert consultas["n"] == 0


async def test_el_ingreso_excedente_recibe_503_sin_consultar_la_base(
    client: AsyncClient, tope_lleno, session_factory: async_sessionmaker[AsyncSession]
):
    with count_queries(session_factory) as consultas:
        response = await client.post(
            "/api/v1/auth/login",
            json={"email": "alguien@staffya.com", "password": DEFAULT_PASSWORD},
        )
    _es_servidor_ocupado(response)
    assert consultas["n"] == 0


async def test_la_contrasena_nueva_excedente_recibe_503_sin_consultar_la_base(
    client: AsyncClient, tope_lleno, session_factory: async_sessionmaker[AsyncSession]
):
    with count_queries(session_factory) as consultas:
        response = await client.post(
            "/api/v1/auth/reset-password",
            json={"token": "un-token-cualquiera", "new_password": CLAVE_NUEVA},
        )
    _es_servidor_ocupado(response)
    assert consultas["n"] == 0


async def test_el_503_no_distingue_un_email_que_existe_de_uno_que_no(
    client: AsyncClient, monkeypatch
):
    """Con el tope lleno, el ingreso contesta lo mismo exista o no la cuenta:
    el 503 no sirve para averiguar qué emails están registrados."""
    await register_user(client, email="existe@staffya.com")
    gate = _gate(concurrency=1, queue=0)
    monkeypatch.setattr(gate_module, "password_gate", gate)
    ocupado = gate.turn(HashWork.LOGIN)
    try:
        respuestas = [
            await client.post(
                "/api/v1/auth/login", json={"email": email, "password": DEFAULT_PASSWORD}
            )
            for email in ("existe@staffya.com", "no-existe@staffya.com")
        ]
    finally:
        ocupado.close()
    for response in respuestas:
        _es_servidor_ocupado(response)
    assert respuestas[0].content == respuestas[1].content


async def test_al_liberarse_el_tope_la_api_vuelve_a_atender(client: AsyncClient, monkeypatch):
    gate = _gate(concurrency=1, queue=0)
    monkeypatch.setattr(gate_module, "password_gate", gate)
    ocupado = gate.turn(HashWork.LOGIN)
    assert (await register_user(client, email="vuelve@staffya.com")).status_code == 503
    ocupado.close()
    assert (await register_user(client, email="vuelve@staffya.com")).status_code == 201
    assert gate.snapshot() == VACIO


async def test_el_alta_y_el_ingreso_dejan_el_tope_como_estaba(client: AsyncClient, monkeypatch):
    """Cada camino que pide un turno lo devuelve, termine bien o mal."""
    gate = _gate(concurrency=1, queue=3)
    monkeypatch.setattr(gate_module, "password_gate", gate)
    assert (await register_user(client, email="devuelve@staffya.com")).status_code == 201
    assert (await register_user(client, email="devuelve@staffya.com")).status_code == 409
    for password, esperado in ((DEFAULT_PASSWORD, 200), (CLAVE_EQUIVOCADA, 401)):
        response = await client.post(
            "/api/v1/auth/login", json={"email": "devuelve@staffya.com", "password": password}
        )
        assert response.status_code == esperado
    response = await client.post(
        "/api/v1/auth/login", json={"email": "nadie@staffya.com", "password": DEFAULT_PASSWORD}
    )
    assert response.status_code == 401
    response = await client.post(
        "/api/v1/auth/reset-password",
        json={"token": "no-existe", "new_password": CLAVE_NUEVA},
    )
    assert response.status_code == 400
    assert gate.snapshot() == VACIO


async def test_los_hashes_sueltos_tambien_pasan_por_el_tope(monkeypatch):
    """`hash_password_async` (lo que usa el panel de admin para sus cuentas de
    prueba) no tiene un camino propio por fuera del tope."""
    gate = _gate(concurrency=1, queue=0)
    monkeypatch.setattr(gate_module, "password_gate", gate)
    ocupado = gate.turn(HashWork.LOGIN)
    with pytest.raises(ServerBusyError):
        await security.hash_password_async(CLAVE_NUEVA)
    with pytest.raises(ServerBusyError):
        await security.verify_password_async(CLAVE_NUEVA, "$2b$12$noimporta")
    ocupado.close()
    hashed = await security.hash_password_async(CLAVE_NUEVA)
    assert await security.verify_password_async(CLAVE_NUEVA, hashed)
    assert gate.snapshot() == VACIO


async def test_bcrypt_corre_en_los_hilos_del_tope_y_no_en_los_compartidos():
    """Los hilos por defecto de asyncio los usa el envío de push: una tanda
    de hashes no se los lleva."""
    nombres: list[str] = []
    original = security.hash_password

    def espia(plain: str) -> str:
        nombres.append(threading.current_thread().name)
        return original(plain)

    gate = _gate()
    async with security.GatedPasswordHasher(gate).turn(HashWork.LOGIN) as turno:
        # `_GatedTurn.hash` busca `hash_password` en el módulo al llamar.
        security.hash_password = espia
        try:
            await turno.hash(CLAVE_NUEVA)
        finally:
            security.hash_password = original
    assert nombres and all(nombre.startswith("bcrypt") for nombre in nombres)


async def test_los_valores_por_defecto_son_los_de_medio_nucleo():
    """Lo aprobado para Render Starter (0,5 CPU). Para Free van por variable
    de entorno (docs/reference/DEPLOY.md)."""
    from app.core.config import Settings

    campos = Settings.model_fields
    assert campos["password_hash_concurrency"].default == 1
    assert campos["password_hash_queue"].default == 7
    assert campos["password_hash_max_wait_seconds"].default == 6.0
    assert campos["password_hash_login_reserve"].default == 2
    assert campos["password_hash_retry_after_seconds"].default == 5


async def test_el_costo_de_bcrypt_sigue_en_12():
    assert security.hash_password(CLAVE_NUEVA).startswith("$2b$10$")
