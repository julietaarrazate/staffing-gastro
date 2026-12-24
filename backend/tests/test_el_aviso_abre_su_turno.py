"""ADR-0054: cada aviso de un turno abre ESE turno, no la lista entera.

Faltaba en ocho avisos, casi todos del comercio: «confirmó», «salió para tu
local» y «terminó el turno» abrían el panel en el día de hoy, aunque el turno
fuera de otro."""

from datetime import timedelta

import pytest
from httpx import AsyncClient

from app.modules.shift.application import scheduler
from tests._plazos import (
    EN_EL_LOCAL,
    accion,
    avisos,
    comercio,
    confirmado,
    elegir,
    pasa_el_tiempo,
    persona,
    publicado,
)

pytestmark = pytest.mark.asyncio


async def _enlaces(client: AsyncClient, quien: dict) -> dict[str, str | None]:
    return {n["type"]: n["link"] for n in await avisos(client, quien)}


async def test_un_turno_de_punta_a_punta(client: AsyncClient, session_factory):
    dani = await comercio(client, "abre_c1@test.com")
    ana, perfil = await persona(client, "abre_a1@test.com", "Ana")
    turno = await confirmado(client, dani, ana, perfil, en=timedelta(minutes=15))
    for cual, quien, cuerpo in (
        ("en-route", ana, EN_EL_LOCAL),
        ("check-in", ana, EN_EL_LOCAL),
        ("check-out", ana, EN_EL_LOCAL),
        ("finish", dani, None),
        ("mark-paid", dani, None),
    ):
        if cual == "check-out":
            await pasa_el_tiempo(session_factory, turno, timedelta(hours=2))
        resp = await accion(client, turno, cual, quien, cuerpo)
        assert resp.status_code == 200, (cual, resp.text)

    al_comercio = await _enlaces(client, dani)
    assert {"shift_confirmed", "worker_en_route", "shift_checked_out"} <= set(al_comercio)
    assert set(al_comercio.values()) == {f"/shifts?turno={turno}"}

    a_la_persona = await _enlaces(client, ana)
    # Éstos avisan del turno antes de que sea suyo: abren su ficha.
    a_la_persona.pop("new_shift_nearby", None)
    a_la_persona.pop("urgent_shift_nearby", None)
    assert {"shift_assigned", "shift_finished", "shift_paid"} <= set(a_la_persona)
    assert set(a_la_persona.values()) == {f"/my-shifts?turno={turno}"}


@pytest.mark.parametrize("confirmo", [False, True])
async def test_el_comercio_cancela(client: AsyncClient, confirmo: bool):
    dani = await comercio(client, f"abre_c2_{confirmo}@test.com")
    ana, perfil = await persona(client, f"abre_a2_{confirmo}@test.com", "Ana")
    turno = await publicado(client, dani, en=timedelta(days=3))
    assert (await elegir(client, turno, dani, perfil)).status_code == 200
    if confirmo:
        assert (await accion(client, turno, "confirm", ana)).status_code == 200
    assert (await accion(client, turno, "cancel", dani)).status_code == 200

    tipo = "shift_cancelled_late" if confirmo else "shift_cancelled"
    [aviso] = await avisos(client, ana, tipo)
    assert aviso["link"] == f"/my-shifts?turno={turno}"


async def test_queda_sin_cubrir(client: AsyncClient, session_factory, monkeypatch):
    monkeypatch.setattr(scheduler, "AsyncSessionLocal", session_factory)
    dani = await comercio(client, "abre_c3@test.com")
    turno = await publicado(client, dani, en=timedelta(hours=1))
    await pasa_el_tiempo(session_factory, turno, timedelta(hours=8))
    await scheduler.run_coverage_check()

    [aviso] = await avisos(client, dani, "shift_not_covered")
    assert aviso["link"] == f"/shifts?turno={turno}"


async def test_se_baja_cuando_ya_no_hay_horario_para_otra_persona(
    client: AsyncClient, session_factory
):
    dani = await comercio(client, "abre_c4@test.com")
    ana, perfil = await persona(client, "abre_a4@test.com", "Ana")
    turno = await confirmado(client, dani, ana, perfil, en=timedelta(minutes=30))
    await pasa_el_tiempo(session_factory, turno, timedelta(hours=5))
    baja = await accion(client, turno, "worker-cancel", ana)
    assert baja.status_code == 200, baja.text

    [aviso] = await avisos(client, dani, "shift_not_covered")
    assert aviso["link"] == f"/shifts?turno={turno}"
