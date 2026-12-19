"""«Sesiones abiertas» (2026-12-19): la lista de dispositivos de la cuenta,
«cerrar las demás» y el aviso por mail cuando se entra a la cuenta admin
desde un dispositivo nuevo."""

import pytest
from httpx import AsyncClient

from app.main import app
from app.modules.identity.domain.device import UNKNOWN_DEVICE, device_label, is_known_device
from app.modules.notification.api.dependencies import get_email_sender
from app.modules.notification.infrastructure.fake_email_sender import FakeEmailSender
from app.modules.notification.infrastructure.push_tasks import drain_pending_pushes
from tests.conftest import (
    APP_MARK,
    DEFAULT_PASSWORD,
    TEST_GUEST_PIN,
    access_token_of,
    current_totp,
    enroll_admin,
    login,
    new_client,
    refresh_with_cookie,
    register_user,
)

API = "/api/v1"

CHROME_ANDROID = (
    "Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 (KHTML, like Gecko) "
    "Chrome/131.0.0.0 Mobile Safari/537.36"
)
CHROME_ANDROID_VIEJO = CHROME_ANDROID.replace("131.0.0.0", "120.0.0.0")
SAFARI_IPHONE = (
    "Mozilla/5.0 (iPhone; CPU iPhone OS 18_1 like Mac OS X) AppleWebKit/605.1.15 "
    "(KHTML, like Gecko) Version/18.1 Mobile/15E148 Safari/604.1"
)
FIREFOX_WINDOWS = (
    "Mozilla/5.0 (Windows NT 10.0; Win64; x64; rv:133.0) Gecko/20100101 Firefox/133.0"
)
EDGE_WINDOWS = (
    "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) "
    "Chrome/131.0.0.0 Safari/537.36 Edg/131.0.0.0"
)
SAFARI_MAC = (
    "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 "
    "(KHTML, like Gecko) Version/18.1 Safari/605.1.15"
)


def _bearer(token: str) -> dict:
    return {"Authorization": f"Bearer {token}"}


async def _entrar(ac: AsyncClient, email: str, user_agent: str) -> dict:
    """Ingresa desde `ac` como si fuera ese navegador. Devuelve sus headers."""
    ac.headers["user-agent"] = user_agent
    tokens = await login(ac, email)
    return _bearer(tokens["access_token"])


async def _sesiones(ac: AsyncClient, headers: dict) -> list[dict]:
    response = await ac.get(f"{API}/auth/sessions", headers=headers)
    assert response.status_code == 200, response.text
    return response.json()["sessions"]


# --- El nombre del dispositivo ----------------------------------------------


@pytest.mark.parametrize(
    ("user_agent", "esperado"),
    [
        (CHROME_ANDROID, "Chrome en Android"),
        (SAFARI_IPHONE, "Safari en iPhone"),
        (FIREFOX_WINDOWS, "Firefox en Windows"),
        (EDGE_WINDOWS, "Edge en Windows"),
        (SAFARI_MAC, "Safari en Mac"),
        ("curl/8.5.0", UNKNOWN_DEVICE),
        ("", UNKNOWN_DEVICE),
        (None, UNKNOWN_DEVICE),
    ],
)
def test_el_dispositivo_se_lee_del_user_agent(user_agent, esperado):
    assert device_label(user_agent) == esperado


def test_una_version_nueva_del_navegador_no_es_un_dispositivo_nuevo():
    assert is_known_device(CHROME_ANDROID, [CHROME_ANDROID_VIEJO])
    assert not is_known_device(CHROME_ANDROID, [SAFARI_IPHONE, FIREFOX_WINDOWS])
    # Lo que no se puede identificar nunca cuenta como conocido.
    assert not is_known_device("curl/8.5.0", ["curl/8.5.0"])
    assert not is_known_device(None, [])


# --- La lista ---------------------------------------------------------------


async def test_sin_sesion_no_hay_lista_ni_cierre(client: AsyncClient):
    assert (await client.get(f"{API}/auth/sessions")).status_code == 401
    assert (await client.post(f"{API}/auth/sessions/revoke-others")).status_code == 401


async def test_la_lista_trae_solo_las_propias_y_marca_la_de_este_navegador(
    client: AsyncClient,
):
    await register_user(client, email="ana@staffya.com", role="worker")
    telefono = await _entrar(client, "ana@staffya.com", CHROME_ANDROID)
    async with new_client() as compu, new_client() as ajeno:
        await _entrar(compu, "ana@staffya.com", FIREFOX_WINDOWS)
        await register_user(ajeno, email="otra@staffya.com", role="worker")
        await _entrar(ajeno, "otra@staffya.com", SAFARI_IPHONE)

        response = await client.get(f"{API}/auth/sessions", headers=telefono)

    assert response.status_code == 200
    assert response.headers["cache-control"] == "no-store"
    sesiones = response.json()["sessions"]
    # El alta abrió otra sesión de Ana, que el ingreso del mismo navegador
    # reemplazó: no cuenta. La de la otra cuenta no aparece.
    assert [(s["device"], s["current"]) for s in sesiones] == [
        ("Chrome en Android", True),
        ("Firefox en Windows", False),
    ]
    for sesion in sesiones:
        assert set(sesion) == {"id", "device", "started_at", "last_used_at", "current"}
        assert sesion["started_at"] and sesion["last_used_at"]
    # Ni tokens ni el identificador del token.
    assert "eyJ" not in response.text
    assert "jti" not in response.text


async def test_renovar_no_suma_sesiones_y_conserva_cuando_se_entro(client: AsyncClient):
    await register_user(client, email="reno@staffya.com", role="worker")
    await _entrar(client, "reno@staffya.com", CHROME_ANDROID_VIEJO)
    antes = await _sesiones(client, _bearer(client.cookies.get("staffya_access")))

    # El navegador se actualizó entre una renovación y la otra.
    client.headers["user-agent"] = SAFARI_IPHONE
    renovada = await client.post(f"{API}/auth/refresh", headers=APP_MARK)
    assert renovada.status_code == 200
    despues = await _sesiones(client, _bearer(access_token_of(renovada)))

    assert len(antes) == len(despues) == 1
    assert despues[0]["current"] is True
    assert despues[0]["id"] != antes[0]["id"]
    assert despues[0]["started_at"] == antes[0]["started_at"]
    assert despues[0]["device"] == "Safari en iPhone"


async def test_la_cuenta_invitada_compartida_no_muestra_ni_cierra_sesiones(
    client: AsyncClient,
):
    entrada = await client.post(
        f"{API}/auth/guest", json={"pin": TEST_GUEST_PIN, "role": "worker"}
    )
    assert entrada.status_code == 200
    headers = _bearer(access_token_of(entrada))

    assert (await client.get(f"{API}/auth/sessions", headers=headers)).status_code == 403
    cierre = await client.post(f"{API}/auth/sessions/revoke-others", headers=headers)
    assert cierre.status_code == 403
    # Y no cerró nada: la sesión sigue.
    assert (await client.get(f"{API}/auth/me", headers=headers)).status_code == 200


# --- Cerrar las demás -------------------------------------------------------


async def test_cerrar_las_demas_deja_viva_solo_la_de_este_navegador(client: AsyncClient):
    await register_user(client, email="cierra@staffya.com", role="worker")
    telefono = await _entrar(client, "cierra@staffya.com", CHROME_ANDROID)
    async with new_client() as compu:
        en_compu = await _entrar(compu, "cierra@staffya.com", FIREFOX_WINDOWS)
        refresh_de_compu = compu.cookies.get("staffya_refresh")
        refresh_anterior = client.cookies.get("staffya_refresh")

        cierre = await client.post(f"{API}/auth/sessions/revoke-others", headers=telefono)

        assert cierre.status_code == 200, cierre.text
        body = cierre.json()
        assert body["closed"] == 1
        assert [(s["device"], s["current"]) for s in body["sessions"]] == [
            ("Chrome en Android", True)
        ]
        # La otra ya no puede nada: ni con el token de acceso que tenía, ni
        # renovando.
        assert (await compu.get(f"{API}/auth/me", headers=en_compu)).status_code == 401
        assert (await refresh_with_cookie(refresh_de_compu)).status_code == 401

    # Este navegador sigue adentro, con la sesión nueva que le dejó la
    # respuesta; los tokens que tenía antes tampoco sirven más.
    nuevo = _bearer(access_token_of(cierre))
    assert (await client.get(f"{API}/auth/me", headers=nuevo)).status_code == 200
    assert (await client.get(f"{API}/auth/me", headers=telefono)).status_code == 401
    assert client.cookies.get("staffya_refresh") != refresh_anterior
    assert (await refresh_with_cookie(refresh_anterior)).status_code == 401
    renovada = await client.post(f"{API}/auth/refresh", headers=APP_MARK)
    assert renovada.status_code == 200
    assert len(await _sesiones(client, _bearer(access_token_of(renovada)))) == 1


async def test_cerrar_las_demas_no_alcanza_a_otra_cuenta(client: AsyncClient):
    await register_user(client, email="una@staffya.com", role="worker")
    await register_user(client, email="vecina@staffya.com", role="worker")
    async with new_client() as ajeno:
        de_la_vecina = await _entrar(ajeno, "vecina@staffya.com", SAFARI_IPHONE)
        propia = await _entrar(client, "una@staffya.com", CHROME_ANDROID)

        cierre = await client.post(f"{API}/auth/sessions/revoke-others", headers=propia)

        assert cierre.status_code == 200
        assert (await ajeno.get(f"{API}/auth/me", headers=de_la_vecina)).status_code == 200
        assert (await ajeno.post(f"{API}/auth/refresh", headers=APP_MARK)).status_code == 200


# --- La cuenta admin --------------------------------------------------------


@pytest.fixture
def mails():
    fake = FakeEmailSender()
    app.dependency_overrides[get_email_sender] = lambda: fake
    yield fake
    app.dependency_overrides.pop(get_email_sender, None)


async def _admin(client: AsyncClient, session_factory, email: str) -> dict:
    """Una admin con la verificación activa, dada de alta desde Chrome en
    Android (el navegador de `client`)."""
    client.headers["user-agent"] = CHROME_ANDROID
    return await enroll_admin(client, session_factory, email)


async def _ingreso_admin(ac: AsyncClient, email: str, user_agent: str, code: str):
    """Los dos pasos del ingreso de admin desde ese navegador."""
    ac.headers["user-agent"] = user_agent
    primero = await ac.post(
        f"{API}/auth/login", json={"email": email, "password": DEFAULT_PASSWORD}
    )
    assert primero.status_code == 200, primero.text
    segundo = await ac.post(
        f"{API}/auth/2fa/verify",
        json={"challenge_token": primero.json()["challenge_token"], "code": code},
    )
    await drain_pending_pushes()
    return segundo


def _avisos(mails: FakeEmailSender) -> list:
    return [m for m in mails.sent if "dispositivo nuevo" in m.subject]


async def test_la_admin_recibe_un_mail_al_entrar_desde_un_dispositivo_nuevo(
    client: AsyncClient, session_factory, mails
):
    email = "jefa@oido.com.ar"
    admin = await _admin(client, session_factory, email)
    codigos = admin["recovery_codes"]
    assert _avisos(mails) == []

    async with new_client() as compu:
        entrada = await _ingreso_admin(compu, email, FIREFOX_WINDOWS, codigos[0])
        assert entrada.status_code == 200, entrada.text
        avisos = _avisos(mails)
        assert len(avisos) == 1
        aviso = avisos[0]
        assert aviso.to == email
        assert "Firefox en Windows" in aviso.html
        assert "hora de Argentina" in aviso.html
        assert "cerrá las demás" in aviso.html
        assert "cambiá tu contraseña" in aviso.html
        assert "/profile/settings" in aviso.html
        # Ni el `User-Agent` entero ni nada de la sesión.
        assert "Mozilla" not in aviso.html
        assert "eyJ" not in aviso.html

        # Otra vez desde el mismo: ya es conocido.
        otra = await _ingreso_admin(compu, email, FIREFOX_WINDOWS, codigos[1])
        assert otra.status_code == 200
        assert len(_avisos(mails)) == 1

    # Y desde el navegador con el que se dio de alta, con otra versión.
    async with new_client() as telefono:
        vuelta = await _ingreso_admin(telefono, email, CHROME_ANDROID_VIEJO, codigos[2])
        assert vuelta.status_code == 200
    assert len(_avisos(mails)) == 1


async def test_el_aviso_de_dispositivo_nuevo_es_solo_para_admin(client: AsyncClient, mails):
    await register_user(client, email="comun@staffya.com", role="worker")
    async with new_client() as compu:
        await _entrar(compu, "comun@staffya.com", FIREFOX_WINDOWS)
    await drain_pending_pushes()
    assert _avisos(mails) == []


async def test_si_el_mail_falla_la_admin_entra_igual(
    client: AsyncClient, session_factory, mails
):
    email = "jefa2@oido.com.ar"
    admin = await _admin(client, session_factory, email)
    mails.raise_on_send = True

    async with new_client() as compu:
        entrada = await _ingreso_admin(
            compu, email, SAFARI_MAC, current_totp(admin["secret"], steps_ahead=1)
        )
        assert entrada.status_code == 200, entrada.text
        headers = _bearer(access_token_of(entrada))
        assert (await compu.get(f"{API}/admin/stats", headers=headers)).status_code == 200
    assert _avisos(mails) == []


async def test_la_admin_cierra_las_demas_y_sigue_con_los_dos_pasos(
    client: AsyncClient, session_factory, mails
):
    email = "jefa3@oido.com.ar"
    admin = await _admin(client, session_factory, email)
    async with new_client() as compu:
        entrada = await _ingreso_admin(compu, email, FIREFOX_WINDOWS, admin["recovery_codes"][0])
        en_compu = _bearer(access_token_of(entrada))
        sesiones = await _sesiones(compu, en_compu)
        assert [(s["device"], s["current"]) for s in sesiones] == [
            ("Firefox en Windows", True),
            ("Chrome en Android", False),
        ]

        cierre = await compu.post(f"{API}/auth/sessions/revoke-others", headers=en_compu)

        assert cierre.status_code == 200, cierre.text
        assert cierre.json()["closed"] == 1
        # La sesión nueva no perdió el código: sigue entrando al panel.
        nuevo = _bearer(access_token_of(cierre))
        assert (await compu.get(f"{API}/admin/stats", headers=nuevo)).status_code == 200
        # La del teléfono, no.
        assert (
            await client.get(f"{API}/admin/stats", headers=admin["headers"])
        ).status_code == 401
        # Y quedó en el registro de acciones de admin.
        registro = await compu.get(f"{API}/admin/actions", headers=nuevo)
        assert registro.status_code == 200
        assert "cerrar_otras_sesiones" in [fila["action"] for fila in registro.json()]


async def test_una_admin_sin_los_dos_pasos_no_ve_las_sesiones(
    client: AsyncClient, session_factory
):
    from tests.conftest import promote_to_admin

    await register_user(client, email="pend@oido.com.ar", role="employer")
    await promote_to_admin(session_factory, "pend@oido.com.ar")
    headers = _bearer((await login(client, "pend@oido.com.ar"))["access_token"])

    assert (await client.get(f"{API}/auth/sessions", headers=headers)).status_code == 403
    cierre = await client.post(f"{API}/auth/sessions/revoke-others", headers=headers)
    assert cierre.status_code == 403


async def test_mirando_una_cuenta_ajena_no_se_ven_sus_sesiones(
    client: AsyncClient, session_factory
):
    await register_user(client, email="mirada@staffya.com", role="worker")
    async with new_client() as de_ella:
        ella = await _entrar(de_ella, "mirada@staffya.com", SAFARI_IPHONE)
        user_id = (await de_ella.get(f"{API}/auth/me", headers=ella)).json()["id"]
        admin = await _admin(client, session_factory, "jefa4@oido.com.ar")
        ver_como = await client.post(
            f"{API}/admin/users/{user_id}/impersonate", headers=admin["headers"]
        )
        assert ver_como.status_code == 200, ver_como.text
        mirando = _bearer(ver_como.json()["access_token"])

        assert (await client.get(f"{API}/auth/sessions", headers=mirando)).status_code == 403
        cierre = await client.post(f"{API}/auth/sessions/revoke-others", headers=mirando)
        assert cierre.status_code == 403
        assert (await de_ella.get(f"{API}/auth/me", headers=ella)).status_code == 200


async def test_un_token_de_acceso_suelto_no_cierra_nada(client: AsyncClient):
    """Sin la cookie de sesión del navegador el pedido se rechaza y las
    sesiones siguen como estaban: un token filtrado no echa a la dueña."""
    await register_user(client, email="suelto@staffya.com", role="worker")
    telefono = await _entrar(client, "suelto@staffya.com", CHROME_ANDROID)
    async with new_client() as ajeno:
        cierre = await ajeno.post(f"{API}/auth/sessions/revoke-others", headers=telefono)
        assert cierre.status_code == 401
    assert (await client.get(f"{API}/auth/me", headers=telefono)).status_code == 200
    assert len(await _sesiones(client, telefono)) == 1
