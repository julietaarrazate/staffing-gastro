"""«Cerca tuyo» se dice sólo cuando es cerca (repaso de geolocalización,
2026-12-28; pedido de Abril).

El aviso de un turno llega hasta 25 km y, si no hay nadie, hasta 40. A todas
esas personas les decía «cerca tuyo». Desde este cambio se dice sólo a menos de
3 km; más lejos, a cuántos kilómetros, y desde dónde se midió: desde donde la
persona está, si tiene «Disponible ahora», o desde la zona que eligió."""

from datetime import timedelta
from types import SimpleNamespace

import pytest
from httpx import AsyncClient

from app.modules.shift.application import scheduler
from app.modules.shift.application.tandas import CERCA_TUYO_KM, _donde
from tests._plazos import API, EN_EL_LOCAL, avisos, comercio, publicado
from tests._tandas import a_las, son
from tests.conftest import auth_headers

KM_POR_GRADO = 111.19
EN_DOS_DIAS = timedelta(days=2)


def _medida(km: float | None, *, en_vivo: bool = False) -> SimpleNamespace:
    return SimpleNamespace(distance_km=km, is_live=en_vivo)


def test_a_menos_de_3_km_es_cerca_tuyo():
    assert CERCA_TUYO_KM == 3.0
    assert _donde(_medida(0.2)) == "cerca tuyo"
    assert _donde(_medida(2.99, en_vivo=True)) == "cerca tuyo"


def test_mas_lejos_dice_a_cuantos_km_y_desde_donde_se_midio():
    assert _donde(_medida(3.0)) == "a 3 km de tu zona"
    assert _donde(_medida(12.4)) == "a 12 km de tu zona"
    assert _donde(_medida(38.6, en_vivo=True)) == "a 39 km de donde estás"


def test_sin_distancia_que_medir_no_promete_cercania():
    # Entró por la ciudad del turno: ni el turno ni el local tienen punto.
    assert _donde(_medida(None)) == "en tu zona"
    assert _donde(None) == "en tu zona"


@pytest.fixture
def _reloj(monkeypatch, session_factory):
    monkeypatch.setattr(scheduler, "AsyncSessionLocal", session_factory)
    son(monkeypatch, a_las(15))


def _a(km: float) -> dict:
    return {
        "latitude": EN_EL_LOCAL["latitude"] - km / KM_POR_GRADO,
        "longitude": EN_EL_LOCAL["longitude"],
    }


async def _de_la_zona(client: AsyncClient, email: str, km: float) -> dict:
    headers = await auth_headers(client, "worker", email)
    resp = await client.post(
        f"{API}/workers/me/profile",
        headers=headers,
        json={"skills": ["mozo"], "city": "Palermo", **_a(km)},
    )
    assert resp.status_code in (200, 201), resp.text
    return headers


async def _aviso(client: AsyncClient, quien: dict) -> dict:
    [aviso] = [
        a
        for a in await avisos(client, quien)
        if a["type"] in ("new_shift_nearby", "urgent_shift_nearby")
    ]
    return aviso


@pytest.mark.asyncio
async def test_el_aviso_dice_cerca_tuyo_solo_a_quien_le_queda_cerca(
    client: AsyncClient, _reloj
):
    al_lado = await _de_la_zona(client, "cerca_lado@staffya.com", 1)
    a_12 = await _de_la_zona(client, "cerca_doce@staffya.com", 12)
    en_vivo = await _de_la_zona(client, "cerca_vivo@staffya.com", 1)
    prendio = await client.post(
        f"{API}/workers/me/available-now", headers=en_vivo, json=_a(20)
    )
    assert prendio.status_code in (200, 201), prendio.text
    duenio = await comercio(client, "cerca_bar@staffya.com")

    await publicado(client, duenio, en=EN_DOS_DIAS)

    assert (await _aviso(client, al_lado))["title"].endswith(", cerca tuyo")
    # Antes: «…, cerca tuyo» a las tres.
    assert (await _aviso(client, a_12))["title"].endswith(", a 12 km de tu zona")
    # Su zona está al lado, pero avisó que ahora está a 20 km: vale donde está.
    assert (await _aviso(client, en_vivo))["title"].endswith(", a 20 km de donde estás")


@pytest.mark.asyncio
async def test_el_urgente_lo_dice_en_el_mensaje(client: AsyncClient, _reloj):
    a_8 = await _de_la_zona(client, "cerca_ocho@staffya.com", 8)
    duenio = await comercio(client, "cerca_bar2@staffya.com")

    # Empieza en una hora: sale como urgente.
    await publicado(client, duenio, en=timedelta(hours=1))

    aviso = await _aviso(client, a_8)
    assert aviso["type"] == "urgent_shift_nearby"
    assert ", a 8 km de tu zona. Si podés ir, postulate ahora." in aviso["message"]
    assert "cerca tuyo" not in aviso["title"] + aviso["message"]
