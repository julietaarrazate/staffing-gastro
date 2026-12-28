"""Frenos al abuso entre usuarios (revisión previa a la beta, tanda 7):
topes por comercio para publicar y asignar, tope por par comercio → persona,
cierre del chat de un turno que ya no une a las dos partes, y el asunto del
mail de «te eligieron» sin el nombre del comercio."""

from datetime import datetime, timedelta, timezone

import pytest
from httpx import AsyncClient

from app.core.config import settings
from app.core.rate_limit import reset_all_rate_limiters
from app.modules.chat.application import services as chat_services
from app.modules.chat.application.services import chat_cerrado
from tests.test_chat import _assigned_shift, _employer_with_company, _worker_with_profile

API = "/api/v1"
TURNO = {
    "position": "mozo",
    "quantity": 1,
    "start_at": "2026-06-28T20:00:00",
    "end_at": "2026-06-29T03:00:00",
    "pay_amount": "70000.00",
    "city": "Palermo",
}


@pytest.fixture
def con_limites(monkeypatch):
    reset_all_rate_limiters()
    monkeypatch.setattr(settings, "rate_limit_enabled", True)
    yield
    reset_all_rate_limiters()


async def _publicado(client: AsyncClient, headers: dict) -> str:
    creado = await client.post(f"{API}/shifts", headers=headers, json=TURNO)
    assert creado.status_code == 201, creado.text
    return creado.json()["id"]


# --- Topes por comercio -------------------------------------------------------


async def test_publicar_tiene_tope_por_comercio_y_no_frena_a_otro(client, con_limites):
    uno = await _employer_with_company(client, "tope_pub1@test.com")
    otro = await _employer_with_company(client, "tope_pub2@test.com")
    for _ in range(40):
        turno = await _publicado(client, uno)
        assert (await client.post(f"{API}/shifts/{turno}/publish", headers=uno)).status_code == 200
    turno = await _publicado(client, uno)
    frenado = await client.post(f"{API}/shifts/{turno}/publish", headers=uno)
    assert frenado.status_code == 429, frenado.text
    # Sigue en borrador: el tope corta antes de avisarle a nadie.
    assert (await client.get(f"{API}/shifts/{turno}", headers=uno)).json()["status"] == "borrador"

    turno = await _publicado(client, otro)
    assert (await client.post(f"{API}/shifts/{turno}/publish", headers=otro)).status_code == 200


async def test_un_evento_cuenta_por_puesto_y_uno_grande_entra_entero(client, con_limites):
    comercio = await _employer_with_company(client, "tope_evento@test.com")
    evento = {
        "name": "Casamiento",
        "start_at": TURNO["start_at"],
        "end_at": TURNO["end_at"],
        "roles": [{"position": "mozo", "count": 25, "pay_amount": "70000.00"}],
        "city": "Palermo",
        "latitude": -34.5875,
        "longitude": -58.43,
    }
    primero = await client.post(f"{API}/shifts/events", headers=comercio, json=evento)
    assert primero.status_code == 201, primero.text
    assert len(primero.json()["shifts"]) == 25
    # Con 25 publicados todavía no llegó a los 40 por hora: la segunda tanda
    # entra entera aunque los pase (un evento tiene hasta 25 puestos).
    segundo = await client.post(f"{API}/shifts/events", headers=comercio, json=evento)
    assert segundo.status_code == 201, segundo.text
    assert len(segundo.json()["shifts"]) == 25
    # 50 puestos ya pasaron los 40 por hora: la tercera no entra.
    tercero = await client.post(f"{API}/shifts/events", headers=comercio, json=evento)
    assert tercero.status_code == 429, tercero.text


async def test_un_intento_que_falla_no_gasta_el_tope(client, con_limites):
    """Elegir a alguien que no existe da 404 las veces que sea; después, a una
    persona real se la puede elegir igual."""
    comercio = await _employer_with_company(client, "tope_falla@test.com")
    _persona, perfil = await _worker_with_profile(client, "tope_falla_w@test.com", "Juana")
    turno = await _publicado(client, comercio)
    await client.post(f"{API}/shifts/{turno}/publish", headers=comercio)
    nadie = "00000000-0000-0000-0000-000000000001"
    for _ in range(5):
        falla = await client.post(
            f"{API}/shifts/{turno}/assign", headers=comercio, json={"worker_profile_id": nadie}
        )
        assert falla.status_code == 404, falla.text
    elegida = await client.post(
        f"{API}/shifts/{turno}/assign", headers=comercio, json={"worker_profile_id": perfil}
    )
    assert elegida.status_code == 200, elegida.text


async def test_no_se_puede_insistir_con_la_misma_persona(client, con_limites):
    """La persona rechaza y el comercio la vuelve a elegir: a la cuarta vez en
    el día, no. A otra persona sí la puede elegir."""
    comercio = await _employer_with_company(client, "tope_par@test.com")
    persona, perfil = await _worker_with_profile(client, "tope_par_w@test.com", "Juana")
    _otra, otro_perfil = await _worker_with_profile(client, "tope_par_w2@test.com", "Rosa")

    # Con fecha por venir: al rechazar, el turno vuelve a quedar abierto.
    empieza = datetime.now(timezone.utc).replace(microsecond=0, tzinfo=None) + timedelta(days=3)
    creado = await client.post(
        f"{API}/shifts",
        headers=comercio,
        json={
            **TURNO,
            "start_at": empieza.isoformat(),
            "end_at": (empieza + timedelta(hours=6)).isoformat(),
        },
    )
    turno = creado.json()["id"]
    await client.post(f"{API}/shifts/{turno}/publish", headers=comercio)
    for _ in range(3):
        elegida = await client.post(
            f"{API}/shifts/{turno}/assign", headers=comercio, json={"worker_profile_id": perfil}
        )
        assert elegida.status_code == 200, elegida.text
        rechazo = await client.post(f"{API}/shifts/{turno}/reject", headers=persona)
        assert rechazo.status_code == 200, rechazo.text
    insistencia = await client.post(
        f"{API}/shifts/{turno}/assign", headers=comercio, json={"worker_profile_id": perfil}
    )
    assert insistencia.status_code == 429, insistencia.text
    otra = await client.post(
        f"{API}/shifts/{turno}/assign", headers=comercio, json={"worker_profile_id": otro_perfil}
    )
    assert otra.status_code == 200, otra.text


# --- El chat se cierra --------------------------------------------------------


def test_cuando_se_cierra_un_chat():
    fin = datetime(2026, 6, 29, 3, 0, tzinfo=timezone.utc)
    al_dia = fin + timedelta(days=1)
    assert not chat_cerrado("asignado", fin, al_dia)
    assert not chat_cerrado("pagado", fin, fin + timedelta(days=30))
    assert chat_cerrado("pagado", fin, fin + timedelta(days=30, minutes=1))
    assert chat_cerrado("cancelado", fin, fin - timedelta(days=3))
    assert chat_cerrado("no_cubierto", fin, al_dia)
    # SQLite devuelve la fecha sin zona.
    assert not chat_cerrado("finalizado", fin.replace(tzinfo=None), al_dia)


async def test_un_turno_cancelado_no_admite_mensajes_pero_se_lee(client: AsyncClient):
    turno, comercio, persona = await _assigned_shift(client, "cierre_e@test.com", "cierre_w@test.com")
    antes = await client.post(
        f"{API}/chats/{turno}/messages", headers=persona, json={"body": "Voy para allá"}
    )
    assert antes.status_code == 201, antes.text
    cancelado = await client.post(f"{API}/shifts/{turno}/cancel", headers=comercio)
    assert cancelado.status_code == 200, cancelado.text

    for quien in (comercio, persona):
        despues = await client.post(
            f"{API}/chats/{turno}/messages", headers=quien, json={"body": "¿Seguís ahí?"}
        )
        assert despues.status_code == 409, despues.text
        assert despues.json()["detail"]["code"] == "chat_cerrado"
        leido = await client.get(f"{API}/chats/{turno}/messages", headers=quien)
        assert leido.status_code == 200
        assert [m["body"] for m in leido.json()] == ["Voy para allá"]


async def test_un_turno_viejo_no_admite_mensajes(client: AsyncClient, monkeypatch):
    turno, comercio, _persona = await _assigned_shift(client, "viejo_e@test.com", "viejo_w@test.com")
    fin = datetime(2026, 6, 29, 3, 0, tzinfo=timezone.utc)
    monkeypatch.setattr(chat_services, "_ahora", lambda: fin + timedelta(days=29))
    todavia = await client.post(
        f"{API}/chats/{turno}/messages", headers=comercio, json={"body": "¿Te llegó el pago?"}
    )
    assert todavia.status_code == 201, todavia.text
    monkeypatch.setattr(chat_services, "_ahora", lambda: fin + timedelta(days=31))
    tarde = await client.post(
        f"{API}/chats/{turno}/messages", headers=comercio, json={"body": "Hola de nuevo"}
    )
    assert tarde.status_code == 409, tarde.text


# --- La pantalla sabe que el chat cerró antes de dejar escribir (A3) ----------


async def test_el_estado_dice_si_el_chat_ya_cerro(client: AsyncClient):
    """Antes sólo se sabía al enviar: la pantalla dejaba escribir en un chat
    cerrado y el mensaje se perdía."""
    turno, comercio, persona = await _assigned_shift(client, "estado_e@test.com", "estado_w@test.com")
    for quien in (comercio, persona):
        abierto = await client.get(f"{API}/chats/{turno}/estado", headers=quien)
        assert abierto.status_code == 200, abierto.text
        assert abierto.json() == {"closed": False}

    cancelado = await client.post(f"{API}/shifts/{turno}/cancel", headers=comercio)
    assert cancelado.status_code == 200, cancelado.text

    for quien in (comercio, persona):
        cerrado = await client.get(f"{API}/chats/{turno}/estado", headers=quien)
        assert cerrado.status_code == 200, cerrado.text
        assert cerrado.json() == {"closed": True}


async def test_el_estado_sigue_la_misma_regla_que_el_envio(client: AsyncClient, monkeypatch):
    turno, comercio, _persona = await _assigned_shift(client, "estado30_e@test.com", "estado30_w@test.com")
    fin = datetime(2026, 6, 29, 3, 0, tzinfo=timezone.utc)
    monkeypatch.setattr(chat_services, "_ahora", lambda: fin + timedelta(days=29))
    assert (await client.get(f"{API}/chats/{turno}/estado", headers=comercio)).json() == {"closed": False}
    monkeypatch.setattr(chat_services, "_ahora", lambda: fin + timedelta(days=31))
    assert (await client.get(f"{API}/chats/{turno}/estado", headers=comercio)).json() == {"closed": True}


async def test_el_estado_de_un_chat_ajeno_no_existe(client: AsyncClient):
    turno, _comercio, _persona = await _assigned_shift(client, "estadoaj_e@test.com", "estadoaj_w@test.com")
    ajena, _ = await _worker_with_profile(client, "estadoaj_otra@test.com", "Otra Persona")
    otro_comercio = await _employer_with_company(client, "estadoaj_otro@test.com")
    for quien in (ajena, otro_comercio):
        resp = await client.get(f"{API}/chats/{turno}/estado", headers=quien)
        assert resp.status_code == 404, resp.text
    sin_sesion = await client.get(f"{API}/chats/{turno}/estado")
    assert sin_sesion.status_code == 401
