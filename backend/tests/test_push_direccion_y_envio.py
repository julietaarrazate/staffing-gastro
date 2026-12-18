"""Avisos push: forma de la dirección del dispositivo, cómo sale el envío y
cuántos dispositivos guarda una cuenta."""

import threading
from datetime import datetime, timedelta, timezone
from http.server import BaseHTTPRequestHandler, HTTPServer
from urllib.parse import urlencode
from uuid import UUID

import pytest
from httpx import AsyncClient
from sqlalchemy import select, update
from sqlalchemy.ext.asyncio import AsyncSession, async_sessionmaker

from app.modules.notification.domain.entities import PushSubscription
from app.modules.notification.domain.push_sender import PushSendResult
from app.modules.notification.domain.value_objects import (
    MAX_PUSH_DEVICES_PER_ACCOUNT,
    is_known_push_endpoint,
    is_push_service_host,
)
from app.modules.notification.infrastructure.models import PushSubscriptionModel
from app.modules.notification.infrastructure.webpush_sender import (
    WebPushSender,
    _endpoint_enviable,
    _SesionSinRedirecciones,
)
from tests.conftest import auth_headers

_SUBSCRIBE_PATH = "/api/v1/push/subscribe"

_DIRECCIONES_REALES = [
    "https://fcm.googleapis.com/fcm/send/ejemplo:aaaa_bbbb-cccc",
    "https://fcm.googleapis.com/wp/ejemplo:aaaa_bbbb-cccc",
    "https://updates.push.services.mozilla.com/wpush/v2/ejemplo_aaaa-bbbb",
    "https://web.push.apple.com/ejemplo_aaaa-bbbb",
    # Windows (WNS) manda el identificador en la consulta, con `%2b` y `%3d`.
    "https://wns2-par02p.notify.windows.com/w/?" + urlencode({"token": "a+b="}),
    "https://db5p.notify.windows.com/w/?" + urlencode({"token": "a", "x": "1"}),
]

_DIRECCIONES_MALFORMADAS = [
    "",
    "https://",
    "http://fcm.googleapis.com/fcm/send/abc",
    "HTTPS://fcm.googleapis.com/fcm/send/abc",
    "https://fcm.googleapis.com",
    "https://fcm.googleapis.com:8443/fcm/send/abc",
    "https://fcm.googleapis.com:443/fcm/send/abc",
    "https://fcm.googleapis.com:/fcm/send/abc",
    "https://FCM.googleapis.com/fcm/send/abc",
    "https://fcm.googleapis.com./fcm/send/abc",
    "https://fcm..googleapis.com/fcm/send/abc",
    "https://.fcm.googleapis.com/fcm/send/abc",
    "https://otro.example/fcm/send/abc",
    "https://fcm.googleapis.com.otro.example/fcm/send/abc",
    "https://otrofcm.googleapis.com.example/x",
    "https://xfcm.googleapis.com/fcm/send/abc".replace("xfcm.googleapis", "xfcm-googleapis"),
    "https://usuario@fcm.googleapis.com/fcm/send/abc",
    "https://usuario" + ":" + "x@fcm.googleapis.com/fcm/send/abc",
    "https://otro.example@fcm.googleapis.com/fcm/send/abc",
    "https://otro.example\\@fcm.googleapis.com/fcm/send/abc",
    "https://otro.example\\fcm.googleapis.com/fcm/send/abc",
    "https://otro.example#@fcm.googleapis.com/fcm/send/abc",
    "https://otro.example?@fcm.googleapis.com/fcm/send/abc",
    "https://otro.example/@fcm.googleapis.com/fcm/send/abc",
    "https://fcm.googleapis.com/fcm/send/abc#fragmento",
    "https://fcm.googleapis.com/fcm/send/a\\b",
    "https://fcm.googleapis.com/fcm/send/a b",
    "https://fcm.googleapis.com/fcm/send/abc\n",
    "https://fcm.googleapis.com/fcm/send/abc\r\nHost: otro.example",
    "https://fcm.googleapis.com/fcm/send/a\tb",
    "https://fcm.googleapis.com/fcm/send/a\x00b",
    " https://fcm.googleapis.com/fcm/send/abc",
    "https://fcm.googleapis.com/fcm/send/abc ",
    "https://[::1]/fcm/send/abc",
    "https://[fcm.googleapis.com]/fcm/send/abc",
    "https://127.0.0.1/fcm.googleapis.com",
    "https://fcm.googleapis.com\u3002otro.example/x",
    "https://fcm.googleapis.com\uff0fx.otro.example/x",
    "https://fcm.googleapis.c\u043em/fcm/send/abc",
    "https://fcm.googleapis.com/fcm/send/\u00e1",
    "https:/fcm.googleapis.com/fcm/send/abc",
    "https:///fcm.googleapis.com/fcm/send/abc",
    "https:\\\\fcm.googleapis.com/fcm/send/abc",
    "//fcm.googleapis.com/fcm/send/abc",
    "javascript://fcm.googleapis.com/%0aalert(1)",
]


@pytest.mark.parametrize("endpoint", _DIRECCIONES_REALES)
def test_las_direcciones_de_los_servicios_reales_pasan(endpoint: str):
    assert is_known_push_endpoint(endpoint)
    assert _endpoint_enviable(endpoint)


@pytest.mark.parametrize("endpoint", _DIRECCIONES_MALFORMADAS)
def test_una_direccion_con_otra_forma_no_pasa(endpoint: str):
    assert not is_known_push_endpoint(endpoint)
    assert not _endpoint_enviable(endpoint)


@pytest.mark.parametrize("endpoint", _DIRECCIONES_MALFORMADAS)
async def test_el_alta_del_dispositivo_la_rechaza(client: AsyncClient, endpoint: str):
    headers = await auth_headers(client, "worker", "push_forma@staffya.com")
    response = await client.post(
        _SUBSCRIBE_PATH,
        json={"endpoint": endpoint, "keys": {"p256dh": "p", "auth": "a"}},
        headers=headers,
    )
    assert response.status_code == 422


@pytest.mark.parametrize("host", [None, "", "otro.example", "googleapis.com", "a..push.apple.com"])
def test_host_que_no_es_de_un_servicio_push(host: str | None):
    assert not is_push_service_host(host)


@pytest.mark.parametrize("endpoint", _DIRECCIONES_MALFORMADAS)
async def test_un_dispositivo_guardado_con_otra_forma_no_recibe_envio(
    monkeypatch: pytest.MonkeyPatch, endpoint: str
):
    llamadas: list[object] = []
    monkeypatch.setattr("pywebpush.webpush", lambda **kw: llamadas.append(kw))
    sub = PushSubscription(user_id=UUID(int=1), endpoint=endpoint, p256dh_key="p", auth_key="a")
    assert await _sender().send(sub, title="t", body="b") == PushSendResult.GONE
    assert llamadas == []


def _sender() -> WebPushSender:
    from app.core.config import get_settings

    async def dormir(_: float) -> None:
        return None

    return WebPushSender(get_settings(), dormir=dormir, jitter=lambda a, b: b)


async def test_el_envio_usa_una_sesion_que_no_sigue_redirecciones_y_un_hilo_propio(
    monkeypatch: pytest.MonkeyPatch,
):
    visto: dict[str, object] = {}

    def falso(**kwargs: object) -> None:
        visto["sesion"] = kwargs.get("requests_session")
        visto["hilo"] = threading.current_thread().name

    monkeypatch.setattr("pywebpush.webpush", falso)
    sub = PushSubscription(
        user_id=UUID(int=1), endpoint=_DIRECCIONES_REALES[0], p256dh_key="p", auth_key="a"
    )
    assert await _sender().send(sub, title="t", body="b") == PushSendResult.SENT
    assert isinstance(visto["sesion"], _SesionSinRedirecciones)
    assert str(visto["hilo"]).startswith("push")


class _Destino(BaseHTTPRequestHandler):
    pedidos: list[str] = []

    def do_POST(self) -> None:  # noqa: N802
        type(self).pedidos.append(self.path)
        self.send_response(201)
        self.end_headers()

    do_GET = do_POST  # noqa: N815

    def log_message(self, *_: object) -> None:
        return None


def _servidor(handler: type[BaseHTTPRequestHandler]) -> HTTPServer:
    servidor = HTTPServer(("127.0.0.1", 0), handler)
    threading.Thread(target=servidor.serve_forever, daemon=True).start()
    return servidor


@pytest.mark.parametrize("status", [301, 302, 303, 307, 308])
def test_la_sesion_no_sigue_una_redireccion(status: int):
    _Destino.pedidos = []
    destino = _servidor(_Destino)

    class Redirige(BaseHTTPRequestHandler):
        def do_POST(self) -> None:  # noqa: N802
            self.send_response(status)
            self.send_header("Location", f"http://127.0.0.1:{destino.server_port}/otro")
            self.end_headers()

        def log_message(self, *_: object) -> None:
            return None

    origen = _servidor(Redirige)
    try:
        sesion = _SesionSinRedirecciones()
        sesion.trust_env = False
        # Aunque quien llama pida seguirlas.
        respuesta = sesion.post(
            f"http://127.0.0.1:{origen.server_port}/x", data=b"x", allow_redirects=True, timeout=5
        )
        assert respuesta.status_code == status
        assert respuesta.history == []
        assert _Destino.pedidos == []
    finally:
        origen.shutdown()
        destino.shutdown()


async def test_una_redireccion_del_servicio_push_es_un_envio_fallido_sin_reintento(
    monkeypatch: pytest.MonkeyPatch,
):
    """Con la sesión que no sigue redirecciones, `pywebpush` recibe el 3xx y lo
    informa como error: el envío falla y no se repite."""
    from pywebpush import WebPushException

    class Respuesta:
        status_code = 302
        headers: dict[str, str] = {"Location": "https://otro.example/"}
        text = ""

    llamadas: list[int] = []

    def falso(**_: object) -> None:
        llamadas.append(1)
        raise WebPushException("Push failed: 302 Found", response=Respuesta())

    monkeypatch.setattr("pywebpush.webpush", falso)
    sub = PushSubscription(
        user_id=UUID(int=1), endpoint=_DIRECCIONES_REALES[0], p256dh_key="p", auth_key="a"
    )
    assert await _sender().send(sub, title="t", body="b") == PushSendResult.FAILED
    assert llamadas == [1]


async def _suscribir(client: AsyncClient, headers: dict[str, str], n: int) -> str:
    endpoint = f"https://fcm.googleapis.com/fcm/send/dispositivo-{n}"
    response = await client.post(
        _SUBSCRIBE_PATH,
        json={"endpoint": endpoint, "keys": {"p256dh": f"p{n}", "auth": f"a{n}"}},
        headers=headers,
    )
    assert response.status_code == 201
    return endpoint


async def _endpoints_de(
    session_factory: async_sessionmaker[AsyncSession], prefijo: str
) -> set[str]:
    async with session_factory() as session:
        filas = await session.execute(
            select(PushSubscriptionModel.endpoint).where(
                PushSubscriptionModel.endpoint.like(f"%{prefijo}%")
            )
        )
        return set(filas.scalars().all())


async def test_una_cuenta_guarda_diez_dispositivos_y_el_siguiente_saca_al_mas_viejo(
    client: AsyncClient, session_factory: async_sessionmaker[AsyncSession]
):
    headers = await auth_headers(client, "worker", "push_tope@staffya.com")
    otra = await auth_headers(client, "worker", "push_tope_otra@staffya.com")
    ajeno = await _suscribir(client, otra, 9000)

    base = datetime(2026, 1, 1, tzinfo=timezone.utc)
    endpoints: list[str] = []
    for n in range(MAX_PUSH_DEVICES_PER_ACCOUNT + 2):
        endpoint = await _suscribir(client, headers, n)
        endpoints.append(endpoint)
        # La base de prueba guarda la hora al segundo: se fija a mano para
        # que el orden de alta sea el de la lista.
        async with session_factory() as session:
            await session.execute(
                update(PushSubscriptionModel)
                .where(PushSubscriptionModel.endpoint == endpoint)
                .values(created_at=base + timedelta(minutes=n))
            )
            await session.commit()

    guardados = await _endpoints_de(session_factory, "/dispositivo-")
    # Los dos primeros (los más viejos) salieron; el de la otra cuenta sigue.
    assert guardados == set(endpoints[2:]) | {ajeno}

    # Volver a registrar uno que ya está no saca a nadie.
    await _suscribir(client, headers, 5)
    assert await _endpoints_de(session_factory, "/dispositivo-") == guardados


async def test_el_dispositivo_recien_registrado_nunca_es_el_que_sale(
    client: AsyncClient, session_factory: async_sessionmaker[AsyncSession]
):
    """Un navegador que ya estaba a nombre de otra cuenta (fila vieja) pasa a
    una cuenta que ya tiene el máximo: se queda, y sale el más viejo del
    resto."""
    de_a = await auth_headers(client, "worker", "push_tope_a@staffya.com")
    de_b = await auth_headers(client, "worker", "push_tope_b@staffya.com")
    compartido = await _suscribir(client, de_a, 7000)
    base = datetime(2026, 1, 1, tzinfo=timezone.utc)
    async with session_factory() as session:
        await session.execute(
            update(PushSubscriptionModel)
            .where(PushSubscriptionModel.endpoint == compartido)
            .values(created_at=base - timedelta(days=30))
        )
        await session.commit()
    propios = []
    for n in range(100, 100 + MAX_PUSH_DEVICES_PER_ACCOUNT):
        endpoint = await _suscribir(client, de_b, n)
        propios.append(endpoint)
        async with session_factory() as session:
            await session.execute(
                update(PushSubscriptionModel)
                .where(PushSubscriptionModel.endpoint == endpoint)
                .values(created_at=base + timedelta(minutes=n))
            )
            await session.commit()

    await _suscribir(client, de_b, 7000)

    guardados = await _endpoints_de(session_factory, "/dispositivo-")
    assert guardados == set(propios[1:]) | {compartido}
