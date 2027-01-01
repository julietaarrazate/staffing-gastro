"""El chat de un turno sirve sólo para coordinar ese turno: largo, links,
contactos antes de confirmar y contenido que no va (`content_policy`)."""

import logging

import pytest
from fastapi.testclient import TestClient
from httpx import AsyncClient

from app.main import app
from app.core.filtro_de_texto import normalizar
from app.modules.chat.domain.content_policy import MAX_MESSAGE_LENGTH, verificar_mensaje
from app.modules.chat.domain.exceptions import MessageNotAllowedError
from tests.conftest import ws_ticket_of
from tests.test_chat import (
    _assigned_shift,
    _setup_assigned_shift_sync,
    _setup_in_memory_db,
)


def _motivo(texto: str, *, contacto: bool) -> str | None:
    try:
        verificar_mensaje(texto, contacto_permitido=contacto)
    except MessageNotAllowedError as exc:
        return exc.motivo
    return None


NORMALES = [
    "Llego 19.30, ¿por dónde entro?",
    "Son $25.000 el turno",
    "Son 25000 pesos el turno",
    "Av. Corrientes 1234 timbre 2",
    "Traé zapatos negros y el DNI",
    "Dale, nos vemos a las 20",
    "Hola.Como va",
    "Entro de 20 a 02, avisame si cambia",
    "El 12/12/2026 a las 21 hs",
    "Sr.Gomez te espera en la barra",
    "Pesa 2.5 kg la caja",
    "Dale. Me aviso cuando llegue",
    "Necesitamos una computadora para el salón",
    "Vamos a Concha y Toro a las 18",
    "Son 35 mil por la noche",
    "Quedan 120.000 de propina entre todos",
    "Gracias, ¡nos vemos!",
    "Tenés Mercado Pago?",
    "Cobro por Mercado Pago",
    "Aceptan mercado pago",
    "Pagan por Mercado Pago o efectivo?",
    "18.00-23.30",
    "Horario 19.30-02.30 hs",
    "Turno 18.00-23.30, $45.000",
    "Mesas 10 11 12 13 14",
    "Av. Libertador 1234-5678",
    "Dame la clave del wifi",
    "pasame el pin de la alarma",
    "decime el código postal",
    "Aceptan tarjeta de crédito?",
    "Cuál es el alias del bar",
    "te voy a matar con el trabajo",
    "DNI 30123456",
    "El horno viejo de mierda no prende",
]


@pytest.mark.parametrize("texto", NORMALES)
@pytest.mark.parametrize("contacto", [False, True])
def test_mensajes_normales_pasan(texto, contacto):
    assert _motivo(texto, contacto=contacto) is None


LINKS = [
    "mirá http://ejemplo.com/x",
    "https://ejemplo.com",
    "HTTPS://EJEMPLO.COM",
    "entrá a www.algo.com.ar",
    "pasate por ejemplo.com",
    "ejemplo.com.ar/turno",
    "bit.ly/abc123",
    "bit . ly/abc123",
    "bit[.]ly/abc123",
    "bit(punto)ly/abc123",
    "ejemplo punto com",
    "wa.me/5491155551234",
    "t.me/usuario",
    "tinyurl.com/x",
    "hxxp://malo.ru",
    "mirá esto: sitio.xyz",
    "ejemp\u200blo.com",
    "ＥＪＥＭＰＬＯ.ＣＯＭ",
    "sitio.pe",
    "sitio.ai/x",
]


@pytest.mark.parametrize("texto", LINKS)
@pytest.mark.parametrize("contacto", [False, True])
def test_links_siempre_bloqueados(texto, contacto):
    assert _motivo(texto, contacto=contacto) == "link"


@pytest.mark.parametrize("contacto", [False, True])
@pytest.mark.parametrize(
    "texto",
    ["Llego tarde.Es por el tren", "Todo bien.es en la puerta de atrás", "Vení de negro.Es obligatorio"],
)
def test_dos_oraciones_pegadas_no_son_un_link(texto, contacto):
    assert _motivo(texto, contacto=contacto) is None


@pytest.mark.parametrize("contacto", [False, True])
@pytest.mark.parametrize(
    "texto",
    [
        "mirá oido.com.ar",
        "wa.me/5491155551234",
        "bit.ly/x",
        "Llego tarde.Es por el tren, mirá oido.com.ar",
        "entrá a otrabolsa.es",
        "entrá a otrabolsa.es/turnos ahora",
        "mirá www.otrabolsa.es ahora",
        "mi mail es ana@correo.es escribime",
    ],
)
def test_la_excepcion_de_la_oracion_pegada_no_deja_pasar_enlaces(texto, contacto):
    assert _motivo(texto, contacto=contacto) == "link"


CONTACTOS = [
    "llamame al 11 5555 1234",
    "mi cel es 1155551234",
    "+54 9 11 5555-1234",
    "(011) 4444-5555",
    "15-5555-1234",
    "1 1 5 5 5 5 1 2 3 4",
    "11.5555.1234",
    "buscame en @juana.mozo",
    "mi insta es juana_mozo",
    "agregame al Instagram",
    "ig: juana",
    "pasame tu whatsapp",
    "mi telegram",
    "1155551234 pesos",
    "$1155551234",
    "11/5555/1234",
    "11_5555_1234",
    "11x5555x1234",
]


@pytest.mark.parametrize("texto", CONTACTOS)
def test_contacto_antes_de_confirmar_bloqueado(texto):
    assert _motivo(texto, contacto=False) == "contacto_antes_de_asignar"


@pytest.mark.parametrize("texto", CONTACTOS)
def test_contacto_despues_de_confirmar_permitido(texto):
    assert _motivo(texto, contacto=True) is None


def test_mail_es_contacto_y_ademas_forma_de_dominio():
    # Un mail tiene forma de dominio: bloquea siempre (como link). Los
    # teléfonos sí pasan tras confirmar; los mails se pasan por teléfono.
    assert _motivo("mi mail es juana@gmail.com", contacto=False) is not None
    assert _motivo("mi mail es juana@gmail.com", contacto=True) == "link"


PROHIBIDOS = [
    "hijo de puta",
    "HIJO DE PUUUTA",
    "hijo de  re puta",
    "la concha de tu madre",
    "te voy a matar",
    "Te MATOOO",
    "te rompo la cara",
    "mandame nudes",
    "pasame fotos íntimas",
    "pasame el CBU",
    "mi cbu es 0000",
    "pasame el código que te llegó",
    "transferime ahora",
    "depositame la seña",
    "seña por adelantado",
    "pasame tu alias",
    "dame el número de tu tarjeta",
    "mercado pago, pasame la plata",
    "transferime a mercado pago",
    "pasame la clave de tu cuenta",
    "decime el código de verificación",
]


@pytest.mark.parametrize("texto", PROHIBIDOS)
@pytest.mark.parametrize("contacto", [False, True])
def test_contenido_prohibido_siempre(texto, contacto):
    assert _motivo(texto, contacto=contacto) == "contenido"


def test_largo_maximo():
    assert _motivo("a" * MAX_MESSAGE_LENGTH, contacto=True) is None
    assert _motivo("a" * (MAX_MESSAGE_LENGTH + 1), contacto=True) == "largo"


def test_normalizar_saca_acentos_y_espacios_de_punto():
    assert normalizar("BIT . LY") == "bit.ly"
    assert normalizar("Seña") == "sena"


# --- Por HTTP ----------------------------------------------------------------


async def _enviar(client, shift_id, headers, body):
    return await client.post(
        f"/api/v1/chats/{shift_id}/messages", headers=headers, json={"body": body}
    )


@pytest.mark.asyncio
async def test_http_link_422_con_mensaje_y_no_se_guarda(client: AsyncClient, caplog):
    shift_id, emp, worker = await _assigned_shift(
        client, "ca_emp1@staffya.com", "ca_w1@staffya.com"
    )
    with caplog.at_level(logging.INFO):
        r = await _enviar(client, shift_id, emp, "mirá bit.ly/secreto")
    assert r.status_code == 422
    assert r.json()["detail"] == {
        "code": "chat_link",
        "message": "En este chat no se pueden mandar links.",
    }
    msgs = await client.get(f"/api/v1/chats/{shift_id}/messages", headers=worker)
    assert msgs.json() == []
    # El log lleva el motivo y el turno, nunca el texto.
    rec = [x for x in caplog.records if x.getMessage() == "chat.mensaje_bloqueado"]
    assert len(rec) == 1
    assert rec[0].motivo == "link" and rec[0].shift_id == shift_id
    assert "secreto" not in str(rec[0].__dict__)


@pytest.mark.asyncio
async def test_http_telefono_solo_despues_de_confirmar(client: AsyncClient):
    shift_id, emp, worker = await _assigned_shift(
        client, "ca_emp2@staffya.com", "ca_w2@staffya.com"
    )
    antes = await _enviar(client, shift_id, emp, "llamame al 11 5555 1234")
    assert antes.status_code == 422
    assert antes.json()["detail"]["code"] == "chat_contacto_antes_de_asignar"

    confirm = await client.post(f"/api/v1/shifts/{shift_id}/confirm", headers=worker)
    assert confirm.status_code == 200, confirm.text

    despues = await _enviar(client, shift_id, emp, "llamame al 11 5555 1234")
    assert despues.status_code == 201
    # Los links siguen prohibidos aun confirmado.
    link = await _enviar(client, shift_id, emp, "mirá www.algo.com")
    assert link.status_code == 422


@pytest.mark.asyncio
async def test_http_contenido_y_largo(client: AsyncClient):
    shift_id, emp, _worker = await _assigned_shift(
        client, "ca_emp3@staffya.com", "ca_w3@staffya.com"
    )
    r = await _enviar(client, shift_id, emp, "pasame el CBU")
    assert r.status_code == 422
    assert r.json()["detail"]["code"] == "chat_contenido"
    assert "sólo para coordinar el turno" in r.json()["detail"]["message"]

    largo = await _enviar(client, shift_id, emp, "a" * (MAX_MESSAGE_LENGTH + 1))
    assert largo.status_code == 422


# --- Por el socket ------------------------------------------------------------


def test_websocket_no_recibe_el_mensaje_bloqueado():
    """El socket sólo empuja lo que se guardó: el bloqueado no llega, y la
    conexión sigue abierta para el siguiente mensaje."""
    _setup_in_memory_db()
    try:
        with TestClient(app) as client:
            shift_id, emp, worker_token, _uid = _setup_assigned_shift_sync(
                client, "ca_ws_emp@staffya.com", "ca_ws_w@staffya.com"
            )
            with client.websocket_connect(
                f"/api/v1/chats/{shift_id}/ws?ticket={ws_ticket_of(client, worker_token)}"
            ) as ws:
                bloqueado = client.post(
                    f"/api/v1/chats/{shift_id}/messages",
                    headers=emp,
                    json={"body": "entrá a bit.ly/x"},
                )
                assert bloqueado.status_code == 422
                ok = client.post(
                    f"/api/v1/chats/{shift_id}/messages",
                    headers=emp,
                    json={"body": "Hola, ¿venís?"},
                )
                assert ok.status_code == 201
                assert ws.receive_json()["body"] == "Hola, ¿venís?"
    finally:
        app.dependency_overrides.clear()
