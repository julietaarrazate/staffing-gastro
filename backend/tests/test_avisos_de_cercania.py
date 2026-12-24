"""A quiénes se les avisa de un turno, cuándo y qué dice cada aviso (ADR-0054).

Cuándo toca cada tanda es una regla pura y se prueba en
`test_tandas_de_avisos.py`; acá va lo que cruza la API, la base y el reloj."""

from datetime import datetime, timedelta, timezone
from uuid import UUID, uuid4

import pytest
from httpx import AsyncClient

from app.core.tz import format_dia_y_hora_art
from app.modules.matching.infrastructure.repositories import SqlAlchemyCandidateRepository
from app.modules.shift.application import scheduler
from app.modules.shift.infrastructure.repositories import SqlAlchemyShiftRepository
from tests._plazos import (
    API,
    EN_EL_LOCAL,
    accion,
    avisos,
    comercio,
    confirmado,
    elegir,
    persona,
    postular,
    publicado,
    ver,
)
from tests._tandas import a_las, lleva_buscando, son
from tests.conftest import auth_headers

pytestmark = pytest.mark.asyncio

EN_DOS_DIAS = timedelta(days=2)
KM_POR_GRADO = 111.19


@pytest.fixture(autouse=True)
def _reloj(monkeypatch, session_factory):
    monkeypatch.setattr(scheduler, "AsyncSessionLocal", session_factory)
    son(monkeypatch, a_las(15))


async def _a_km(client: AsyncClient, email: str, km: float, *, puesto: str = "mozo") -> dict:
    """Alguien con ese puesto, a `km` del local hacia el sur."""
    headers = await auth_headers(client, "worker", email)
    resp = await client.post(
        f"{API}/workers/me/profile",
        headers=headers,
        json={
            "skills": [puesto],
            "city": "Palermo",
            "latitude": EN_EL_LOCAL["latitude"] - km / KM_POR_GRADO,
            "longitude": EN_EL_LOCAL["longitude"],
        },
    )
    assert resp.status_code in (200, 201), resp.text
    return headers


async def _titulos(client: AsyncClient, quien: dict) -> list[str]:
    """Del más viejo al más nuevo, los avisos de turnos cerca."""
    return [
        a["title"]
        for a in reversed(await avisos(client, quien))
        if a["type"] in ("new_shift_nearby", "urgent_shift_nearby")
    ]


async def _editar(client: AsyncClient, turno: str, duenio: dict, **cambios):
    actual = await ver(client, turno, duenio)
    campos = (
        "title position quantity start_at end_at pay_amount currency tips meal dress_code urgent "
        "address city latitude longitude description"
    ).split()
    return await client.put(
        f"{API}/shifts/{turno}",
        headers=duenio,
        json={c: actual[c] for c in campos} | cambios,
    )


# --- Al publicar -----------------------------------------------------------------


async def test_publicar_dice_a_cuantas_personas_les_avisamos(client: AsyncClient):
    for i in range(3):
        await _a_km(client, f"alcance_{i}@staffya.com", i)
    await _a_km(client, "alcance_barra@staffya.com", 1, puesto="bartender")
    duenio = await comercio(client, "alcance_bar@staffya.com")

    empieza = datetime.now(timezone.utc) + EN_DOS_DIAS
    creado = await client.post(
        f"{API}/shifts",
        headers=duenio,
        json={
            "position": "mozo",
            "quantity": 1,
            "start_at": empieza.isoformat(),
            "end_at": (empieza + timedelta(hours=6)).isoformat(),
            "pay_amount": "70000.00",
            "city": "Palermo",
            **EN_EL_LOCAL,
        },
    )
    assert creado.json()["notified_count"] is None  # un borrador no le avisó a nadie

    publicar = await accion(client, creado.json()["id"], "publish", duenio)

    assert publicar.json()["notified_count"] == 3
    assert publicar.json()["urgent"] is False


async def test_si_no_hay_nadie_a_25_km_mira_mas_lejos_en_el_momento(
    client: AsyncClient, session_factory, monkeypatch
):
    """Esperar 8 minutos para mirar más lejos no le sirve a nadie. Y como esa
    era la segunda tanda, a los 8 minutos no se repite."""
    a_30 = await _a_km(client, "lejos_30@staffya.com", 30)
    a_45 = await _a_km(client, "lejos_45@staffya.com", 45)
    duenio = await comercio(client, "lejos_bar@staffya.com")

    turno = await publicado(client, duenio, en=EN_DOS_DIAS)

    [titulo] = await _titulos(client, a_30)
    assert titulo.startswith("Mozo para el salón el ") and titulo.endswith(", cerca tuyo")
    assert await _titulos(client, a_45) == []
    assert (await ver(client, turno, duenio))["notified_count"] == 1

    await lleva_buscando(session_factory, monkeypatch, turno)
    await scheduler.run_escalation_check()
    assert len(await _titulos(client, a_30)) == 1


async def test_sin_nadie_cerca_el_alcance_es_cero_y_no_vacio(client: AsyncClient):
    await _a_km(client, "cero_lejos@staffya.com", 300)
    duenio = await comercio(client, "cero_bar@staffya.com")
    turno = await publicado(client, duenio, en=EN_DOS_DIAS)
    assert (await ver(client, turno, duenio))["notified_count"] == 0


async def test_si_falla_el_aviso_el_turno_igual_queda_publicado(
    client: AsyncClient, monkeypatch
):
    """Y del alcance no se dice nada: cero sería mentira."""
    await _a_km(client, "falla_w@staffya.com", 1)
    duenio = await comercio(client, "falla_bar@staffya.com")

    async def rompe(*_args, **_kwargs):
        raise RuntimeError("la base no contesta")

    monkeypatch.setattr(SqlAlchemyCandidateRepository, "list_available", rompe)
    turno = await publicado(client, duenio, en=EN_DOS_DIAS)

    detalle = await ver(client, turno, duenio)
    assert detalle["status"] == "publicado"
    assert detalle["notified_count"] is None


async def test_el_alcance_lo_ve_el_comercio_y_no_quien_trabaja(client: AsyncClient):
    duenio = await comercio(client, "oculto_bar@staffya.com")
    ana, perfil = await persona(client, "oculto_ana@staffya.com", "Ana Paz")
    turno = await publicado(client, duenio, en=timedelta(hours=5))

    [mio] = (await client.get(f"{API}/shifts/me", headers=duenio)).json()
    assert mio["notified_count"] == 1
    # Empieza en 5 horas: la marca la puso Oído al publicarlo.
    assert mio["urgent"] is True and mio["urgent_at"] is not None

    async def lo_que_ve_ana() -> list[dict]:
        listas = [
            (await client.get(f"{API}/shifts/{ruta}", headers=ana)).json()
            for ruta in ("feed", "mine")
        ]
        return [await ver(client, turno, ana)] + [t for lista in listas for t in lista]

    abierto = await lo_que_ve_ana()
    await elegir(client, turno, duenio, perfil)
    asignado = await lo_que_ve_ana()

    assert len(abierto) == len(asignado) == 2
    for visto in [*abierto, *asignado]:
        assert visto["urgent"] is True
        assert visto["notified_count"] is None and visto["urgent_at"] is None


# --- Mientras sigue sin nadie -----------------------------------------------------


async def test_la_segunda_tanda_dice_que_sigue_libre(
    client: AsyncClient, session_factory, monkeypatch
):
    ana, _ = await persona(client, "sigue_ana@staffya.com", "Ana Paz")
    duenio = await comercio(client, "sigue_bar@staffya.com")
    turno = await publicado(client, duenio, en=EN_DOS_DIAS)
    ahora = await lleva_buscando(session_factory, monkeypatch, turno)

    await scheduler.run_escalation_check()

    nuevo = (await avisos(client, ana))[0]
    cuando = format_dia_y_hora_art(ahora + EN_DOS_DIAS)
    assert nuevo["type"] == "new_shift_nearby"
    assert nuevo["title"] == f"Sigue libre: Mozo para el salón {cuando}"
    assert nuevo["message"] == (
        "Bar Palermo paga $70.000 por 6 horas, cerca tuyo. Si te sirve, postulate."
    )
    assert nuevo["link"] == f"/turno/{turno}"
    assert (await ver(client, turno, duenio))["urgent"] is False


async def test_a_6_horas_queda_urgente_y_sale_el_ultimo_llamado(
    client: AsyncClient, session_factory, monkeypatch
):
    ana, _ = await persona(client, "ultimo_ana@staffya.com", "Ana Paz")
    duenio = await comercio(client, "ultimo_bar@staffya.com")
    turno = await publicado(client, duenio, en=EN_DOS_DIAS)
    ahora = await lleva_buscando(session_factory, monkeypatch, turno, hace=timedelta(days=1))
    await scheduler.run_escalation_check()  # la segunda, atrasada
    assert (await ver(client, turno, duenio))["urgent"] is False

    a_6_horas = son(monkeypatch, ahora + EN_DOS_DIAS - timedelta(hours=6))
    assert await scheduler.run_escalation_check() is None  # no queda nada por hacer

    detalle = await ver(client, turno, duenio)
    assert detalle["urgent"] is True and detalle["urgent_at"] is not None
    nuevo = (await avisos(client, ana))[0]
    cuando = format_dia_y_hora_art(a_6_horas + timedelta(hours=6))
    assert nuevo["type"] == "urgent_shift_nearby"
    assert nuevo["title"] == f"¡Urgente! Mozo para el salón {cuando}"
    assert nuevo["message"] == (
        "Bar Palermo todavía busca a alguien: paga $70.000 por 6 horas, cerca tuyo. "
        "Si podés ir, postulate ahora."
    )
    assert len(await _titulos(client, ana)) == 3


async def test_si_el_comercio_le_saca_la_marca_de_urgente_no_vuelve(
    client: AsyncClient, session_factory, monkeypatch
):
    await persona(client, "saca_ana@staffya.com", "Ana Paz")
    duenio = await comercio(client, "saca_bar@staffya.com")
    turno = await publicado(client, duenio, en=timedelta(hours=5))
    assert (await ver(client, turno, duenio))["urgent"] is True

    assert (await _editar(client, turno, duenio, urgent=False)).status_code == 200
    son(monkeypatch, datetime.now(timezone.utc) + timedelta(minutes=20))
    await scheduler.run_escalation_check()

    assert (await ver(client, turno, duenio))["urgent"] is False


async def test_no_recibe_quien_ya_contesto_ni_quien_tiene_otro_turno_a_esa_hora(
    client: AsyncClient, session_factory, monkeypatch
):
    libre, _ = await persona(client, "quien_libre@staffya.com", "Lua Libre")
    postulada, _ = await persona(client, "quien_post@staffya.com", "Pau Postula")
    retirada, _ = await persona(client, "quien_ret@staffya.com", "Rey Retira")
    ocupada, perfil = await persona(client, "quien_ocup@staffya.com", "Ona Ocupada")
    duenio = await comercio(client, "quien_bar@staffya.com")
    turno = await publicado(client, duenio, en=EN_DOS_DIAS)
    assert (await ver(client, turno, duenio))["notified_count"] == 4

    otro = await comercio(client, "quien_otro_bar@staffya.com")
    el_otro = await confirmado(client, otro, ocupada, perfil, en=EN_DOS_DIAS)
    assert (await postular(client, turno, postulada)).status_code == 201
    postulacion = (await postular(client, turno, retirada)).json()["id"]
    retiro = await client.post(f"{API}/applications/{postulacion}/withdraw", headers=retirada)
    assert retiro.status_code == 200, retiro.text
    antes = {q: len(await _titulos(client, h)) for q, h in _todas(locals())}

    await lleva_buscando(session_factory, monkeypatch, turno, el_otro)
    await scheduler.run_escalation_check()

    despues = {q: len(await _titulos(client, h)) for q, h in _todas(locals())}
    assert {q: despues[q] - antes[q] for q in antes} == {
        "libre": 1,
        "postulada": 0,
        "retirada": 0,
        "ocupada": 0,
    }
    # Llegó a cuatro la primera vez: que a la segunda sean menos no lo achica.
    assert (await ver(client, turno, duenio))["notified_count"] == 4


def _todas(variables: dict) -> list[tuple[str, dict]]:
    return [(q, variables[q]) for q in ("libre", "postulada", "retirada", "ocupada")]


async def test_de_madrugada_espera_a_las_8(client: AsyncClient, session_factory, monkeypatch):
    ana, _ = await persona(client, "noche_ana@staffya.com", "Ana Paz")
    duenio = await comercio(client, "noche_bar@staffya.com")
    turno = await publicado(client, duenio, en=EN_DOS_DIAS)
    await lleva_buscando(session_factory, monkeypatch, turno, ahora=a_las(1))

    proxima = await scheduler.run_escalation_check()
    assert len(await _titulos(client, ana)) == 1
    assert proxima == a_las(8).replace(tzinfo=None)

    son(monkeypatch, a_las(8))
    await scheduler.run_escalation_check()
    assert len(await _titulos(client, ana)) == 2


async def test_si_falla_la_busqueda_en_el_reloj_la_tanda_no_se_pierde(
    client: AsyncClient, session_factory, monkeypatch
):
    """Al revés que al publicar: acá nadie espera la respuesta, así que el error
    sube y el reloj lo reintenta a los 5 minutos."""
    ana, _ = await persona(client, "reint_ana@staffya.com", "Ana Paz")
    duenio = await comercio(client, "reint_bar@staffya.com")
    turno = await publicado(client, duenio, en=EN_DOS_DIAS)
    ahora = await lleva_buscando(session_factory, monkeypatch, turno)

    async def rompe(*_args, **_kwargs):
        raise RuntimeError("la base no contesta")

    monkeypatch.setattr(scheduler, "_fallos_seguidos", {})
    with monkeypatch.context() as roto:
        roto.setattr(SqlAlchemyCandidateRepository, "list_available", rompe)
        proxima = await scheduler.run_escalation_check()
    falta = proxima - datetime.now(timezone.utc).replace(tzinfo=None)
    assert timedelta(minutes=4) < falta <= timedelta(minutes=5)
    assert len(await _titulos(client, ana)) == 1

    son(monkeypatch, ahora + timedelta(minutes=5))
    await scheduler.run_escalation_check()
    assert len(await _titulos(client, ana)) == 2


# --- Cuando alguien lo deja ---------------------------------------------------------


async def test_se_baja_y_no_queda_nadie_postulado_sale_en_el_momento(client: AsyncClient):
    duenio = await comercio(client, "baja_bar@staffya.com")
    ana, perfil = await persona(client, "baja_ana@staffya.com", "Ana Paz")
    beto, _ = await persona(client, "baja_beto@staffya.com", "Beto Sol")
    turno = await confirmado(client, duenio, ana, perfil, en=EN_DOS_DIAS)
    assert len(await _titulos(client, beto)) == 1

    assert (await accion(client, turno, "worker-cancel", ana)).status_code == 200

    empieza = datetime.fromisoformat((await ver(client, turno, duenio))["start_at"])
    assert (await _titulos(client, beto))[1:] == [
        f"Se liberó: Mozo para el salón {format_dia_y_hora_art(empieza)}"
    ]
    # A quien lo dejó no se le ofrece de nuevo.
    assert len(await _titulos(client, ana)) == 1


async def test_se_baja_y_queda_alguien_postulado_le_da_8_minutos_al_comercio(
    client: AsyncClient,
):
    duenio = await comercio(client, "baja2_bar@staffya.com")
    ana, perfil = await persona(client, "baja2_ana@staffya.com", "Ana Paz")
    beto, _ = await persona(client, "baja2_beto@staffya.com", "Beto Sol")
    caro, _ = await persona(client, "baja2_caro@staffya.com", "Caro Luz")
    turno = await publicado(client, duenio, en=EN_DOS_DIAS)
    assert (await postular(client, turno, caro)).status_code == 201
    await elegir(client, turno, duenio, perfil)
    await accion(client, turno, "confirm", ana)

    assert (await accion(client, turno, "worker-cancel", ana)).status_code == 200
    assert len(await _titulos(client, beto)) == 1

    await scheduler.run_escalation_check()  # para el reloj, ya pasaron
    assert (await _titulos(client, beto))[1].startswith("Se liberó: ")
    assert len(await _titulos(client, caro)) == 1


# --- Si el comercio lo cambia ---------------------------------------------------------


async def test_con_otro_puesto_se_avisa_a_la_gente_de_ese_puesto(client: AsyncClient):
    mozo, _ = await persona(client, "otro_mozo@staffya.com", "Ana Paz")
    barra = [await _a_km(client, f"otro_b{i}@staffya.com", 1, puesto="bartender") for i in range(2)]
    duenio = await comercio(client, "otro_bar@staffya.com")
    turno = await publicado(client, duenio, en=EN_DOS_DIAS)
    assert (await ver(client, turno, duenio))["notified_count"] == 1

    cambio = await _editar(client, turno, duenio, position="bartender", title="Bartender")

    assert cambio.status_code == 200, cambio.text
    assert cambio.json()["notified_count"] == 2
    for quien in barra:
        [titulo] = await _titulos(client, quien)
        assert titulo.startswith("Bartender el ") and titulo.endswith(", cerca tuyo")
    assert len(await _titulos(client, mozo)) == 1


async def test_mudarlo_a_otra_zona_avisa_alla_y_corregir_la_direccion_no(client: AsyncClient):
    aca, _ = await persona(client, "zona_aca@staffya.com", "Ana Paz")
    alla = await _a_km(client, "zona_alla@staffya.com", 60)
    duenio = await comercio(client, "zona_bar@staffya.com")
    turno = await publicado(client, duenio, en=EN_DOS_DIAS)

    a_la_vuelta = EN_EL_LOCAL["latitude"] - 1 / KM_POR_GRADO
    assert (await _editar(client, turno, duenio, latitude=a_la_vuelta)).status_code == 200
    assert (len(await _titulos(client, aca)), len(await _titulos(client, alla))) == (1, 0)

    a_60_km = EN_EL_LOCAL["latitude"] - 60 / KM_POR_GRADO
    assert (await _editar(client, turno, duenio, latitude=a_60_km)).status_code == 200
    assert (len(await _titulos(client, aca)), len(await _titulos(client, alla))) == (1, 1)


async def test_ir_y_volver_entre_dos_puestos_no_manda_un_aviso_por_cambio(
    client: AsyncClient, session_factory
):
    """La primera corrección avisa en el momento. Después, uno solo y a los 8
    minutos del último cambio: a la gente del puesto que quedó."""
    mozo = await _a_km(client, "vuelta_mozo@staffya.com", 1)
    barra = await _a_km(client, "vuelta_barra@staffya.com", 1, puesto="bartender")
    duenio = await comercio(client, "vuelta_bar@staffya.com")
    turno = await publicado(client, duenio, en=EN_DOS_DIAS)

    async def cuantos() -> tuple[int, int]:
        return len(await _titulos(client, mozo)), len(await _titulos(client, barra))

    corregido = await _editar(client, turno, duenio, position="bartender")
    assert corregido.json()["notified_count"] == 1
    assert await cuantos() == (1, 1)

    for puesto in ("mozo", "bartender", "mozo"):
        otra_vez = await _editar(client, turno, duenio, position=puesto)
        assert otra_vez.status_code == 200, otra_vez.text
        # Todavía no salió a buscar: no se sabe, y no se dice nada.
        assert otra_vez.json()["notified_count"] is None
    assert await cuantos() == (1, 1)

    await scheduler.run_escalation_check()  # para el reloj, ya pasaron 8 minutos
    assert await cuantos() == (2, 1)
    assert (await _titulos(client, mozo))[-1].startswith("Sigue libre: ")
    assert (await ver(client, turno, duenio))["notified_count"] == 1

    # Y si sigue cambiando, la próxima se separa de la que acaba de salir.
    async with session_factory() as session:
        antes = (await SqlAlchemyShiftRepository(session).get_by_id(UUID(turno))).escalated_at
    assert (await _editar(client, turno, duenio, position="bartender")).status_code == 200
    async with session_factory() as session:
        despues = await SqlAlchemyShiftRepository(session).get_by_id(UUID(turno))
    assert (despues.escalated_at, despues.notified_count) == (antes, None)


async def test_despues_de_una_baja_la_primera_correccion_tambien_es_en_el_momento(
    client: AsyncClient,
):
    """Se bajó el mozo, faltan minutos y ahora sirve alguien de barra: lo que se
    había corregido antes de elegir a esa persona no cuenta."""
    mozo, perfil = await persona(client, "baja_mozo@staffya.com", "Ana Paz")
    barra = await _a_km(client, "baja_barra@staffya.com", 1, puesto="bartender")
    duenio = await comercio(client, "baja_bar@staffya.com")
    turno = await publicado(client, duenio, en=timedelta(minutes=50))
    for puesto in ("bartender", "mozo"):
        assert (await _editar(client, turno, duenio, position=puesto)).status_code == 200
    antes = len(await _titulos(client, barra))
    assert (await elegir(client, turno, duenio, perfil)).status_code == 200
    for paso in ("confirm", "worker-cancel"):
        assert (await accion(client, turno, paso, mozo)).status_code == 200

    corregido = await _editar(client, turno, duenio, position="bartender")
    assert corregido.json()["notified_count"] == 1
    assert len(await _titulos(client, barra)) == antes + 1


async def test_si_a_nadie_le_habia_llegado_cada_cambio_sale_en_el_momento(client: AsyncClient):
    """No hay a quién cansar, y quien prueba con otro puesto quiere saber ya si
    para ése hay gente."""
    cocina = await _a_km(client, "prueba_cocina@staffya.com", 1, puesto="cocinero")
    duenio = await comercio(client, "prueba_bar@staffya.com")
    turno = await publicado(client, duenio, en=EN_DOS_DIAS)
    alcance = [(await ver(client, turno, duenio))["notified_count"]]
    for puesto in ("bartender", "bachero", "cocinero"):
        cambio = await _editar(client, turno, duenio, position=puesto)
        assert cambio.status_code == 200, cambio.text
        alcance.append(cambio.json()["notified_count"])
    assert alcance == [0, 0, 0, 1]
    assert len(await _titulos(client, cocina)) == 1


async def test_si_quien_esta_cerca_ya_se_postulo_no_dice_que_no_hay_nadie(
    client: AsyncClient, session_factory
):
    """Quien ya contestó no recibe otro aviso, pero está: un `0` le diría al
    comercio y a la administración que no hay gente cerca."""
    ana = await _a_km(client, "esta_ana@staffya.com", 1)
    duenio = await comercio(client, "esta_bar@staffya.com")
    turno = await publicado(client, duenio, en=EN_DOS_DIAS)
    assert (await postular(client, turno, ana)).status_code == 201

    a_7_km = EN_EL_LOCAL["latitude"] - 7 / KM_POR_GRADO
    mudado = await _editar(client, turno, duenio, latitude=a_7_km)
    assert mudado.status_code == 200, mudado.text
    assert mudado.json()["notified_count"] is None

    # Tampoco si la tanda la manda el reloj, y no la repite en cada pasada.
    async with session_factory() as session:
        await SqlAlchemyShiftRepository(session).forget_notices(UUID(turno), wide_too=True)
    await scheduler.run_escalation_check()
    async with session_factory() as session:
        guardado = await SqlAlchemyShiftRepository(session).get_by_id(UUID(turno))
    assert guardado.notified_count is None
    assert guardado.escalated_at is not None
    assert len(await _titulos(client, ana)) == 1


# --- Las marcas en la base --------------------------------------------------------------


async def test_dos_pasadas_a_la_vez_mandan_una_sola_tanda(
    client: AsyncClient, session_factory
):
    duenio = await comercio(client, "marca_bar@staffya.com")
    await _a_km(client, "marca_w@staffya.com", 1)
    turno = UUID(await publicado(client, duenio, en=EN_DOS_DIAS))
    primera, segunda = a_las(15), a_las(18)
    async with session_factory() as una, session_factory() as otra:
        una, otra = SqlAlchemyShiftRepository(una), SqlAlchemyShiftRepository(otra)
        antes = (await una.get_by_id(turno)).version
        assert await una.mark_wide_notice(turno, primera, previous=None) is True
        assert await otra.mark_wide_notice(turno, primera, previous=None) is False
        # La que sigue la toma quien vio la anterior.
        assert await otra.mark_wide_notice(turno, segunda, previous=None) is False
        assert await otra.mark_wide_notice(turno, segunda, previous=primera) is True
        # Es una marca de sistema: quien esté tocando el turno no choca con ella.
        assert (await una.get_by_id(turno)).version == antes


async def test_no_se_toma_la_tanda_de_un_turno_que_ya_tiene_a_alguien(
    client: AsyncClient, session_factory
):
    duenio = await comercio(client, "tomada_bar@staffya.com")
    ana, perfil = await persona(client, "tomada_ana@staffya.com", "Ana Paz")
    turno = await confirmado(client, duenio, ana, perfil, en=EN_DOS_DIAS)
    async with session_factory() as session:
        shifts = SqlAlchemyShiftRepository(session)
        assert await shifts.mark_wide_notice(UUID(turno), a_las(15), previous=None) is False


async def test_el_alcance_guarda_la_tanda_que_mas_llego(client: AsyncClient, session_factory):
    duenio = await comercio(client, "maximo_bar@staffya.com")
    turnos = [UUID(await publicado(client, duenio, en=EN_DOS_DIAS)) for _ in range(2)]
    async with session_factory() as session:
        shifts = SqlAlchemyShiftRepository(session)

        async def alcance() -> list[int | None]:
            return [(await shifts.get_by_id(t)).notified_count for t in turnos]

        assert await alcance() == [0, 0]
        await shifts.record_notified({turnos[0]: 12, turnos[1]: 5, uuid4(): 3})
        assert await alcance() == [12, 5]
        await shifts.record_notified({turnos[0]: 7, turnos[1]: 9})
        assert await alcance() == [12, 9]
        await shifts.forget_notices(turnos[0], wide_too=False)
        assert await alcance() == [None, 9]


async def test_olvidar_los_avisos_puede_conservar_cuando_salio_la_ultima_tanda(
    client: AsyncClient, session_factory
):
    duenio = await comercio(client, "olvido_bar@staffya.com")
    turno = UUID(await publicado(client, duenio, en=EN_DOS_DIAS))
    async with session_factory() as session:
        shifts = SqlAlchemyShiftRepository(session)
        salio = (await shifts.get_by_id(turno)).escalated_at
        assert salio is not None  # no había nadie cerca: miró más lejos al publicar
        await shifts.forget_notices(turno, wide_too=False)
        assert (await shifts.get_by_id(turno)).escalated_at == salio
        await shifts.forget_notices(turno, wide_too=True)
        assert (await shifts.get_by_id(turno)).escalated_at is None
