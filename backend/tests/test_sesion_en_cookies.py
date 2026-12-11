"""La sesión en cookies que la página no puede leer (ADR-0035).

Hasta acá el access token vivía en `localStorage` y viajaba en
`Authorization`. Ahora el backend lo emite también como cookie `HttpOnly`, y
como una cookie la adjunta el navegador solo, sola no alcanza: el pedido
tiene que traer la marca de la app y un origen permitido. Además: el pase de
un solo uso para los WebSocket y el freno de los términos del lado del
servidor.

Este PR es el tercero de tres: el servidor cerró lo viejo. El access token ya
no viaja en ningún cuerpo (sólo en la cookie, salvo el de «Ver como»), los
WebSocket abren sólo con el pase, `/auth/refresh` y `/auth/logout` exigen la
marca de la app y el freno de los términos está siempre prendido.
"""

import re
import time
from uuid import uuid4

import pytest
from httpx import AsyncClient
from sqlalchemy import update

from app.core import security
from app.core.config import settings
from app.core.security import create_access_token, decode_token
from app.modules.identity.application import services as identity_services
from app.modules.identity.infrastructure.models import TermsAcceptanceModel
from app.modules.identity.infrastructure.used_ticket_registry import (
    InMemoryUsedTicketRegistry,
)
from tests.conftest import (
    APP_MARK,
    DEFAULT_PASSWORD,
    access_token_of,
    auth_headers,
    login,
    make_admin,
    new_client,
    register_user,
)

ORIGEN = settings.cors_origins_list[0]
# Lo que manda la app nueva en cada pedido: la marca, y el origen que pone el
# navegador.
APP = {"X-Oido-App": "1", "Origin": ORIGEN}


async def _ingresar(client: AsyncClient, email: str, role: str = "worker") -> dict:
    """Registra e ingresa: el jar de `client` queda con las dos cookies, como
    un navegador. Devuelve el cuerpo del ingreso."""
    await register_user(client, email=email, role=role)
    return await login(client, email)


def _set_cookie(response, name: str) -> str:
    """El header `Set-Cookie` de esa cookie, en minúsculas."""
    for value in response.headers.get_list("set-cookie"):
        if value.startswith(f"{name}="):
            return value.lower()
    raise AssertionError(f"la respuesta no trae la cookie {name}")


# --- Las cookies -------------------------------------------------------------


@pytest.mark.asyncio
async def test_el_ingreso_deja_la_sesion_en_cookies_que_la_pagina_no_puede_leer(
    client: AsyncClient,
):
    await register_user(client, email="cookie1@staffya.com")
    response = await client.post(
        "/api/v1/auth/login",
        json={"email": "cookie1@staffya.com", "password": DEFAULT_PASSWORD},
    )
    assert response.status_code == 200

    access = _set_cookie(response, "staffya_access")
    assert "httponly" in access
    assert "samesite=lax" in access
    assert "path=/api/v1;" in access or access.endswith("path=/api/v1")
    assert f"max-age={settings.access_token_expire_minutes * 60}" in access

    refresh = _set_cookie(response, "staffya_refresh")
    assert "httponly" in refresh
    assert "samesite=lax" in refresh
    assert "path=/api/v1/auth" in refresh

    # El token va sólo en la cookie: el cuerpo no lo trae.
    assert "access_token" not in response.json()
    assert access_token_of(response) == client.cookies.get("staffya_access")


@pytest.mark.asyncio
async def test_con_la_cookie_y_la_marca_de_la_app_alcanza(client: AsyncClient):
    cuerpo = await _ingresar(client, "cookie2@staffya.com")

    me = await client.get("/api/v1/auth/me", headers=APP)

    assert me.status_code == 200
    assert me.json()["id"] == cuerpo["user"]["id"]


@pytest.mark.asyncio
async def test_la_cookie_sola_no_autentica(client: AsyncClient):
    """Sin la marca (una navegación directa a la API, un formulario de otro
    sitio) el pedido cuenta como sin credenciales."""
    await _ingresar(client, "cookie3@staffya.com")

    assert (await client.get("/api/v1/auth/me")).status_code == 401
    cambio = await client.patch("/api/v1/auth/me", json={"full_name": "Otro Nombre"})
    assert cambio.status_code == 401


@pytest.mark.asyncio
async def test_un_pedido_que_cambia_algo_tiene_que_decir_de_donde_viene(
    client: AsyncClient,
):
    await _ingresar(client, "cookie4@staffya.com")
    cambio = {"full_name": "Nombre Nuevo"}

    sin_origen = await client.patch(
        "/api/v1/auth/me", json=cambio, headers={"X-Oido-App": "1"}
    )
    assert sin_origen.status_code == 403
    assert sin_origen.json()["detail"]["code"] == "origin_not_allowed"

    # Otro sitio, una página sin origen (`null`: un iframe aislado, un
    # archivo local) y parecidos al permitido.
    for ajeno in (
        "https://sitio-ajeno.example",
        "null",
        ORIGEN.upper(),
        f"{ORIGEN}.sitio-ajeno.example",
        ORIGEN.replace("://", "://otro."),
    ):
        de_otro_sitio = await client.patch(
            "/api/v1/auth/me", json=cambio, headers={"X-Oido-App": "1", "Origin": ajeno}
        )
        assert de_otro_sitio.status_code == 403, ajeno

    de_la_app = await client.patch("/api/v1/auth/me", json=cambio, headers=APP)
    assert de_la_app.status_code == 200
    assert de_la_app.json()["full_name"] == "Nombre Nuevo"


@pytest.mark.asyncio
async def test_una_lectura_desde_otro_sitio_tambien_se_rechaza(client: AsyncClient):
    """Leer no pide `Origin` (el navegador no siempre lo manda), pero si lo
    manda tiene que ser uno permitido."""
    await _ingresar(client, "cookie5@staffya.com")

    ajena = await client.get(
        "/api/v1/auth/me",
        headers={"X-Oido-App": "1", "Origin": "https://sitio-ajeno.example"},
    )
    assert ajena.status_code == 403

    sin_origen = await client.get("/api/v1/auth/me", headers={"X-Oido-App": "1"})
    assert sin_origen.status_code == 200


@pytest.mark.asyncio
async def test_con_authorization_la_cookie_no_se_mira(client: AsyncClient):
    """Un header inválido es 401 aunque la cookie sea buena: los dos caminos
    no se mezclan."""
    await _ingresar(client, "cookie6@staffya.com")

    invalido = await client.get(
        "/api/v1/auth/me", headers={**APP, "Authorization": "Bearer no-es-un-token"}
    )
    assert invalido.status_code == 401

    for raro in ("Basic dXN1YXJpbzpjbGF2ZQ==", "Bearer", "Bearer ", ""):
        respuesta = await client.get(
            "/api/v1/auth/me", headers={**APP, "Authorization": raro}
        )
        assert respuesta.status_code == 401, raro


@pytest.mark.asyncio
async def test_el_token_en_authorization_sigue_andando_como_antes(client: AsyncClient):
    """La app publicada hoy (y «Ver como») manda el token en el header, sin
    marca ni cookie: no se le pide nada nuevo."""
    cuerpo = await _ingresar(client, "cookie7@staffya.com")
    headers = {"Authorization": f"Bearer {cuerpo['access_token']}"}

    async with new_client() as otro:
        cambio = await otro.patch(
            "/api/v1/auth/me", json={"full_name": "Con Header"}, headers=headers
        )
    assert cambio.status_code == 200


@pytest.mark.asyncio
async def test_un_token_que_no_es_de_acceso_no_sirve_en_la_cookie(client: AsyncClient):
    await _ingresar(client, "cookie8@staffya.com")
    refresh = client.cookies.get("staffya_refresh")

    async with new_client(cookies={"staffya_access": refresh}) as otro:
        respuesta = await otro.get("/api/v1/auth/me", headers=APP)
    assert respuesta.status_code == 401


@pytest.mark.asyncio
async def test_renovar_deja_una_cookie_de_acceso_nueva_y_salir_borra_las_dos(
    client: AsyncClient,
):
    await _ingresar(client, "cookie9@staffya.com")

    renovada = await client.post("/api/v1/auth/refresh", headers=APP)
    assert renovada.status_code == 200
    assert "httponly" in _set_cookie(renovada, "staffya_access")
    assert (await client.get("/api/v1/auth/me", headers=APP)).status_code == 200

    salida = await client.post("/api/v1/auth/logout", headers=APP)
    assert salida.status_code == 204
    assert "max-age=0" in _set_cookie(salida, "staffya_access")
    assert "max-age=0" in _set_cookie(salida, "staffya_refresh")
    assert client.cookies.get("staffya_access") is None
    assert (await client.get("/api/v1/auth/me", headers=APP)).status_code == 401


@pytest.mark.asyncio
async def test_salir_con_una_cookie_de_renovacion_que_ya_no_vale_borra_igual_las_dos(
    client: AsyncClient,
):
    """La página no puede borrar una cookie `HttpOnly`: si el servidor no la
    borrara, la de acceso seguiría sirviendo hasta vencer."""
    await _ingresar(client, "cookie10@staffya.com")
    cookies = {
        "staffya_access": client.cookies.get("staffya_access"),
        "staffya_refresh": "no-es-un-token",
    }

    async with new_client(cookies=cookies) as navegador:
        assert (await navegador.get("/api/v1/auth/me", headers=APP)).status_code == 200
        salida = await navegador.post("/api/v1/auth/logout", headers=APP)

        assert salida.status_code == 401
        assert "max-age=0" in _set_cookie(salida, "staffya_access")
        # (El jar de httpx no aplica el borrado a una cookie cargada a mano:
        # lo que se afirma es lo que recibe el navegador.)
        assert "max-age=0" in _set_cookie(salida, "staffya_refresh")


@pytest.mark.asyncio
async def test_en_produccion_las_cookies_solo_viajan_por_https(
    client: AsyncClient, monkeypatch
):
    await register_user(client, email="cookie11@staffya.com")
    monkeypatch.setattr(settings, "environment", "production")
    response = await client.post(
        "/api/v1/auth/login",
        json={"email": "cookie11@staffya.com", "password": DEFAULT_PASSWORD},
    )
    assert response.status_code == 200
    for nombre in ("staffya_access", "staffya_refresh"):
        cookie = _set_cookie(response, nombre)
        assert "secure" in cookie and "httponly" in cookie and "samesite=lax" in cookie


# --- Renovar y salir exigen la marca de la app ---------------------------------


def _no_toca_las_cookies(response) -> bool:
    return not response.headers.get_list("set-cookie")


@pytest.mark.asyncio
async def test_renovar_sin_la_marca_es_401_y_no_toca_las_cookies(client: AsyncClient):
    """La cookie de renovación la adjunta el navegador sola: un formulario de
    otro sitio o una navegación directa no pueden rotarla."""
    await _ingresar(client, "marca_refresh@staffya.com")
    renovacion_antes = client.cookies.get("staffya_refresh")
    acceso_antes = client.cookies.get("staffya_access")

    for headers in ({}, {"Origin": ORIGEN}, {"Origin": "https://sitio-ajeno.example"}):
        sin_marca = await client.post("/api/v1/auth/refresh", headers=headers)
        assert sin_marca.status_code == 401, headers
        assert sin_marca.json()["detail"] == "Not authenticated"
        assert _no_toca_las_cookies(sin_marca), headers

    # Nada se rotó: las cookies son las mismas y siguen sirviendo.
    assert client.cookies.get("staffya_refresh") == renovacion_antes
    assert client.cookies.get("staffya_access") == acceso_antes
    assert (await client.get("/api/v1/auth/me", headers=APP)).status_code == 200
    renovada = await client.post("/api/v1/auth/refresh", headers=APP)
    assert renovada.status_code == 200, "la cookie de renovación dejó de servir"


@pytest.mark.asyncio
async def test_salir_no_pide_la_marca_para_que_una_pestana_vieja_salga_de_verdad(
    client: AsyncClient,
):
    """`/auth/logout` pide sólo el origen: una pestaña con una versión vieja de
    la app (sin la marca) tiene que poder cerrar la sesión de verdad."""
    await _ingresar(client, "salir_sin_marca@staffya.com")
    renovacion = client.cookies.get("staffya_refresh")

    salida = await client.post("/api/v1/auth/logout")
    assert salida.status_code == 204
    assert "max-age=0" in _set_cookie(salida, "staffya_access")
    assert "max-age=0" in _set_cookie(salida, "staffya_refresh")

    # La renovación quedó revocada: aunque alguien tenga el valor, no sirve.
    async with new_client(cookies={"staffya_refresh": renovacion}) as otro:
        despues = await otro.post("/api/v1/auth/refresh", headers=APP_MARK)
    assert despues.status_code == 401


@pytest.mark.asyncio
async def test_salir_desde_un_origen_ajeno_es_403_y_no_revoca(client: AsyncClient):
    await _ingresar(client, "salir_ajeno@staffya.com")
    renovacion = client.cookies.get("staffya_refresh")

    for headers in (
        {"Origin": "https://sitio-ajeno.example"},
        {**APP_MARK, "Origin": "https://sitio-ajeno.example"},
    ):
        respuesta = await client.post("/api/v1/auth/logout", headers=headers)
        assert respuesta.status_code == 403, headers
        assert _no_toca_las_cookies(respuesta)
    assert client.cookies.get("staffya_refresh") == renovacion
    assert (await client.post("/api/v1/auth/refresh", headers=APP)).status_code == 200


@pytest.mark.asyncio
async def test_la_cookie_de_renovacion_aislada_no_rota_sin_la_marca(client: AsyncClient):
    """Mismo caso con un cliente sin jar compartido: el valor de la cookie es
    bueno, pero sin la marca no se gasta."""
    await _ingresar(client, "marca_aislada@staffya.com")
    refresh = client.cookies.get("staffya_refresh")

    async with new_client(cookies={"staffya_refresh": refresh}) as otro:
        sin = await otro.post("/api/v1/auth/refresh")
        assert sin.status_code == 401 and _no_toca_las_cookies(sin)
        con = await otro.post("/api/v1/auth/refresh", headers=APP_MARK)
        assert con.status_code == 200


@pytest.mark.asyncio
async def test_renovar_con_la_marca_desde_un_origen_ajeno_es_403(client: AsyncClient):
    await _ingresar(client, "ajeno_refresh@staffya.com")
    renovacion_antes = client.cookies.get("staffya_refresh")

    for ajeno in (
        "https://sitio-ajeno.example",
        "null",
        f"{ORIGEN}.sitio-ajeno.example",
        ORIGEN.replace("://", "://otro."),
    ):
        respuesta = await client.post(
            "/api/v1/auth/refresh", headers={**APP_MARK, "Origin": ajeno}
        )
        assert respuesta.status_code == 403, ajeno
        assert _no_toca_las_cookies(respuesta), ajeno

    assert client.cookies.get("staffya_refresh") == renovacion_antes
    # Desde el origen de la app, con la marca, sí.
    assert (await client.post("/api/v1/auth/refresh", headers=APP)).status_code == 200


# --- Ningún cuerpo trae un token --------------------------------------------------

_FORMA_DE_JWT = re.compile(r"[A-Za-z0-9_-]{6,}\.[A-Za-z0-9_-]{6,}\.[A-Za-z0-9_-]{6,}")


def _valores_con_forma_de_jwt(cuerpo, ruta: str = "$") -> list[str]:
    """Camino de todo texto del JSON (claves y valores, a cualquier
    profundidad) que tenga tres tramos base64url separados por puntos."""
    encontrados = []
    if isinstance(cuerpo, dict):
        for clave, valor in cuerpo.items():
            if _FORMA_DE_JWT.search(str(clave)):
                encontrados.append(f"{ruta}.{clave} (clave)")
            encontrados += _valores_con_forma_de_jwt(valor, f"{ruta}.{clave}")
    elif isinstance(cuerpo, list):
        for i, valor in enumerate(cuerpo):
            encontrados += _valores_con_forma_de_jwt(valor, f"{ruta}[{i}]")
    elif isinstance(cuerpo, str) and _FORMA_DE_JWT.search(cuerpo):
        encontrados.append(ruta)
    return encontrados


def _sin_ningun_token(response, nombre: str) -> None:
    cuerpo = response.json()
    assert _valores_con_forma_de_jwt(cuerpo) == [], f"{nombre}: {response.text}"
    for clave in ("access_token", "refresh_token", "token_type"):
        assert clave not in cuerpo, f"{nombre} trae {clave}"
    # Ni de pasada: ningún valor de las cookies que emitió aparece en el texto.
    for header in response.headers.get_list("set-cookie"):
        valor = header.split(";", 1)[0].split("=", 1)[1]
        if valor:
            assert valor not in response.text, nombre


def test_el_detector_de_tokens_distingue_un_jwt_de_lo_que_no_lo_es():
    """Que la regla de abajo mire algo: un JWT de verdad se encuentra a
    cualquier profundidad, un id o una fecha no."""
    jwt = create_access_token("00000000-0000-0000-0000-000000000000")
    assert _valores_con_forma_de_jwt({"a": [{"b": jwt}]}) == ["$.a[0].b"]
    assert _valores_con_forma_de_jwt({jwt: 1}) == [f"$.{jwt} (clave)"]
    assert _valores_con_forma_de_jwt(
        {"id": "7b1c2d3e-0000-4000-8000-123456789abc", "t": "2026-12-11T10:00:00.000Z"}
    ) == []


@pytest.mark.asyncio
async def test_ningun_cuerpo_de_ingreso_invitado_google_renovacion_o_dos_pasos_trae_un_token(
    client: AsyncClient, session_factory
):
    from app.main import app
    from app.modules.identity.api.dependencies import get_google_verifier
    from app.modules.identity.domain.google_verifier import GoogleIdentity, GoogleTokenVerifier
    from tests.conftest import TEST_GUEST_PIN, current_totp, promote_to_admin

    # Registro e ingreso.
    registro = await register_user(client, email="sintoken1@staffya.com")
    _sin_ningun_token(registro, "register")
    ingreso = await client.post(
        "/api/v1/auth/login",
        json={"email": "sintoken1@staffya.com", "password": DEFAULT_PASSWORD},
    )
    assert ingreso.status_code == 200
    _sin_ningun_token(ingreso, "login")
    assert ingreso.json()["user"]["email"] == "sintoken1@staffya.com"

    # Renovación.
    renovada = await client.post("/api/v1/auth/refresh", headers=APP)
    assert renovada.status_code == 200
    _sin_ningun_token(renovada, "refresh")
    assert renovada.json()["user"]["email"] == "sintoken1@staffya.com"

    # Invitado.
    async with new_client() as visitante:
        invitado = await visitante.post(
            "/api/v1/auth/guest", json={"pin": TEST_GUEST_PIN, "role": "worker"}
        )
        assert invitado.status_code == 200
        _sin_ningun_token(invitado, "guest")

    # Google: cuenta existente, y alta con rol.
    class _Google(GoogleTokenVerifier):
        def __init__(self, email: str) -> None:
            self.email = email

        async def verify(self, id_token: str) -> GoogleIdentity:
            return GoogleIdentity(email=self.email, email_verified=True, full_name="Persona G")

    try:
        for email, extra in (
            ("sintoken1@staffya.com", {}),
            (
                "sintoken_g@staffya.com",
                {"role": "worker", "accepted_terms": True, "birth_date": "1995-05-20"},
            ),
        ):
            app.dependency_overrides[get_google_verifier] = lambda email=email: _Google(email)
            async with new_client() as visitante:
                google = await visitante.post(
                    "/api/v1/auth/google", json={"id_token": "tok", **extra}
                )
                assert google.status_code == 200, google.text
                assert "user" in google.json()
                _sin_ningun_token(google, f"google {email}")
    finally:
        app.dependency_overrides.pop(get_google_verifier, None)

    # Admin: alta de los dos pasos (confirm), desafío del login y verify.
    await register_user(client, email="sintoken_admin@staffya.com", role="employer")
    await promote_to_admin(session_factory, "sintoken_admin@staffya.com")
    sesion = await login(client, "sintoken_admin@staffya.com")
    pendiente = {"Authorization": f"Bearer {sesion['access_token']}"}
    setup = await client.post("/api/v1/auth/2fa/setup", json={}, headers=pendiente)
    assert setup.status_code == 200, setup.text
    secreto = setup.json()["secret"]
    confirmado = await client.post(
        "/api/v1/auth/2fa/confirm", json={"code": current_totp(secreto)}, headers=pendiente
    )
    assert confirmado.status_code == 200, confirmado.text
    assert confirmado.json()["recovery_codes"]
    _sin_ningun_token(confirmado, "2fa confirm")

    async with new_client() as dispositivo:
        desafio = await dispositivo.post(
            "/api/v1/auth/login",
            json={"email": "sintoken_admin@staffya.com", "password": DEFAULT_PASSWORD},
        )
        assert desafio.status_code == 200
        # El desafío trae su `challenge_token` (un pase de un solo uso del
        # paso intermedio, no una sesión): es lo único con forma de token.
        assert desafio.json()["two_factor_required"] is True
        for clave in ("access_token", "refresh_token"):
            assert clave not in desafio.json()
        verificado = await dispositivo.post(
            "/api/v1/auth/2fa/verify",
            json={
                "challenge_token": desafio.json()["challenge_token"],
                "code": current_totp(secreto, 1),
            },
        )
        assert verificado.status_code == 200, verificado.text
        _sin_ningun_token(verificado, "2fa verify")
        assert verificado.json()["user"]["role"] == "admin"


# --- La pestaña dice de qué cuenta cree ser -----------------------------------


@pytest.mark.asyncio
async def test_si_el_navegador_cambio_de_cuenta_la_pestana_vieja_no_opera_como_la_nueva(
    client: AsyncClient,
):
    """La cookie es una sola para todo el navegador. Una pestaña que quedó
    mostrando a A, después de que otra ingresó como B, manda el id de A: el
    servidor no la deja escribir (ni leer) como B."""
    a = await _ingresar(client, "cuenta_a@staffya.com")
    b = await _ingresar(client, "cuenta_b@staffya.com")  # la cookie pasa a ser de B

    vieja = await client.patch(
        "/api/v1/auth/me",
        json={"full_name": "Escrito Por A"},
        headers={**APP, "X-Oido-Cuenta": a["user"]["id"]},
    )
    assert vieja.status_code == 409
    assert vieja.json()["detail"]["code"] == "session_account_mismatch"

    lectura = await client.get(
        "/api/v1/auth/me", headers={**APP, "X-Oido-Cuenta": a["user"]["id"]}
    )
    assert lectura.status_code == 409

    actual = await client.get(
        "/api/v1/auth/me", headers={**APP, "X-Oido-Cuenta": b["user"]["id"]}
    )
    assert actual.status_code == 200
    assert actual.json()["full_name"] != "Escrito Por A"


# --- El pase de un solo uso para los WebSocket --------------------------------


def test_el_registro_de_pases_deja_usar_cada_uno_una_sola_vez():
    registro = InMemoryUsedTicketRegistry()
    vence = time.time() + 30

    assert registro.consume("pase-1", vence) is True
    assert registro.consume("pase-1", vence) is False
    assert registro.consume("pase-2", vence) is True
    # Uno ya vencido no vale ni se anota.
    assert registro.consume("vencido", time.time() - 1) is False
    assert "vencido" not in registro._used
    # Lo que venció se olvida: el registro no crece sin límite.
    registro._used["pase-1"] = time.time() - 1
    registro.consume("pase-3", vence)
    assert "pase-1" not in registro._used


@pytest.mark.asyncio
async def test_pedir_el_pase_necesita_sesion(client: AsyncClient):
    assert (await client.post("/api/v1/auth/ws-ticket")).status_code == 401
    # Con la cookie pero desde otro sitio, tampoco.
    await _ingresar(client, "pase0@staffya.com")
    ajeno = await client.post(
        "/api/v1/auth/ws-ticket",
        headers={"X-Oido-App": "1", "Origin": "https://sitio-ajeno.example"},
    )
    assert ajeno.status_code == 403


@pytest.mark.asyncio
async def test_el_pase_es_corto_y_no_sirve_como_sesion(client: AsyncClient):
    cuerpo = await _ingresar(client, "pase1@staffya.com")

    respuesta = await client.post("/api/v1/auth/ws-ticket", headers=APP)
    assert respuesta.status_code == 200
    assert respuesta.headers["cache-control"] == "no-store"
    pase = respuesta.json()
    assert pase["expires_in"] == security.WS_TICKET_TTL_SECONDS

    datos = decode_token(pase["ticket"])
    assert datos["type"] == "ws_ticket"
    assert datos["sub"] == cuerpo["user"]["id"]
    assert datos["exp"] - datos["iat"] == security.WS_TICKET_TTL_SECONDS
    # El socket se corta cuando vence la sesión que pidió el pase (PRI-04).
    assert datos["sexp"] == decode_token(cuerpo["access_token"])["exp"]

    como_sesion = await client.get(
        "/api/v1/auth/me", headers={"Authorization": f"Bearer {pase['ticket']}"}
    )
    assert como_sesion.status_code == 401


def _ws_client():
    """`TestClient` sync de Starlette sobre una base en memoria: el
    `AsyncClient` de conftest no abre WebSockets."""
    from fastapi.testclient import TestClient

    from app.main import app
    from tests.test_chat import _setup_in_memory_db

    _setup_in_memory_db()
    return TestClient(app), app


def _ingresar_sync(client, email: str) -> dict:
    registro = client.post(
        "/api/v1/auth/register",
        json={
            "email": email,
            "password": DEFAULT_PASSWORD,
            "full_name": "Persona De Prueba",
            "role": "worker",
            "accepted_terms": True,
            "birth_date": "1995-05-20",
        },
    )
    assert registro.status_code == 201, registro.text
    ingreso = client.post(
        "/api/v1/auth/login", json={"email": email, "password": DEFAULT_PASSWORD}
    )
    # El cuerpo no trae el token (ADR-0035): se saca de la cookie.
    return {**ingreso.json(), "access_token": access_token_of(ingreso)}


def _pase(client) -> str:
    respuesta = client.post("/api/v1/auth/ws-ticket", headers=APP)
    assert respuesta.status_code == 200, respuesta.text
    return respuesta.json()["ticket"]


def test_el_socket_abre_con_el_pase_una_sola_vez():
    from starlette.websockets import WebSocketDisconnect

    client, app = _ws_client()
    try:
        with client:
            _ingresar_sync(client, "ws_pase1@staffya.com")
            pase = _pase(client)
            url = f"/api/v1/notifications/ws?ticket={pase}"

            with client.websocket_connect(url, headers={"Origin": ORIGEN}) as ws:
                ws.send_text("ping")

            # El mismo pase, otra vez: ya se gastó.
            with pytest.raises(WebSocketDisconnect):
                with client.websocket_connect(url, headers={"Origin": ORIGEN}):
                    pass
    finally:
        app.dependency_overrides.clear()


def test_el_socket_no_abre_desde_otro_sitio_ni_con_un_pase_vencido_o_trucho(monkeypatch):
    from starlette.websockets import WebSocketDisconnect

    client, app = _ws_client()
    try:
        with client:
            cuerpo = _ingresar_sync(client, "ws_pase2@staffya.com")
            ws_url = "/api/v1/notifications/ws"

            # Una página ajena abre el socket con un pase bueno (el handshake
            # no pasa por CORS): se rechaza por el origen.
            with pytest.raises(WebSocketDisconnect):
                with client.websocket_connect(
                    f"{ws_url}?ticket={_pase(client)}",
                    headers={"Origin": "https://sitio-ajeno.example"},
                ):
                    pass

            # El access token no sirve como pase.
            with pytest.raises(WebSocketDisconnect):
                with client.websocket_connect(f"{ws_url}?ticket={cuerpo['access_token']}"):
                    pass
            # Ni uno con todo lo que lleva un pase, si no es de ese tipo.
            casi_pase = create_access_token(
                cuerpo["user"]["id"],
                extra_claims={"jti": "un-jti", "sexp": time.time() + 600},
            )
            with pytest.raises(WebSocketDisconnect):
                with client.websocket_connect(f"{ws_url}?ticket={casi_pase}"):
                    pass
            # Ni un pase bueno acompañado de un token bueno, ya gastado.
            gastado = _pase(client)
            with client.websocket_connect(f"{ws_url}?ticket={gastado}"):
                pass
            with pytest.raises(WebSocketDisconnect):
                with client.websocket_connect(
                    f"{ws_url}?ticket={gastado}&token={cuerpo['access_token']}"
                ):
                    pass

            # Ni un pase vencido.
            monkeypatch.setattr(security, "WS_TICKET_TTL_SECONDS", -5)
            vencido = _pase(client)
            monkeypatch.undo()
            with pytest.raises(WebSocketDisconnect):
                with client.websocket_connect(f"{ws_url}?ticket={vencido}"):
                    pass

            # Sin nada, tampoco.
            with pytest.raises(WebSocketDisconnect):
                with client.websocket_connect(ws_url):
                    pass
    finally:
        app.dependency_overrides.clear()


def test_el_access_token_en_la_direccion_ya_no_abre_ningun_socket():
    """`?token=` se retiró: el token en la dirección queda en historiales y
    registros. Ni el de avisos ni el del chat lo aceptan, aunque sea válido."""
    from starlette.websockets import WebSocketDisconnect

    client, app = _ws_client()
    try:
        with client:
            cuerpo = _ingresar_sync(client, "ws_pase3@staffya.com")
            token = cuerpo["access_token"]
            # Es un access token bueno: sirve en `Authorization`.
            propia = client.get(
                "/api/v1/auth/me", headers={"Authorization": f"Bearer {token}"}
            )
            assert propia.status_code == 200

            for url in (
                f"/api/v1/notifications/ws?token={token}",
                f"/api/v1/chats/{uuid4()}/ws?token={token}",
            ):
                with pytest.raises(WebSocketDisconnect):
                    with client.websocket_connect(url, headers={"Origin": ORIGEN}):
                        pass
    finally:
        app.dependency_overrides.clear()


# --- «Ver como» ----------------------------------------------------------------


async def _ver_como(client: AsyncClient, session_factory, email: str) -> dict:
    """Header de una admin mirando la cuenta de `email`."""
    admin = await make_admin(client, session_factory, f"admin_{email}")
    usuarios = await client.get("/api/v1/admin/users", headers=admin)
    target = next(u["id"] for u in usuarios.json() if u["email"] == email)
    entrada = await client.post(f"/api/v1/admin/users/{target}/impersonate", headers=admin)
    assert entrada.status_code == 200, entrada.text
    return {"Authorization": f"Bearer {entrada.json()['access_token']}"}


@pytest.mark.asyncio
async def test_ver_como_puede_pedir_el_pase_y_nada_mas_que_cambie_algo(
    client: AsyncClient, session_factory
):
    await auth_headers(client, "worker", "mirada@staffya.com")
    mirando = await _ver_como(client, session_factory, "mirada@staffya.com")

    pase = await client.post("/api/v1/auth/ws-ticket", headers=mirando)
    assert pase.status_code == 200
    # El pase lleva la marca: el socket sabe que es una admin mirando.
    assert "imp" in decode_token(pase.json()["ticket"])

    cambio = await client.patch(
        "/api/v1/auth/me", json={"full_name": "No Debería"}, headers=mirando
    )
    assert cambio.status_code == 403
    assert cambio.json()["detail"]["code"] == "impersonation_read_only"


# --- Los términos, del lado del servidor ---------------------------------------


async def _aceptacion_vieja(session_factory) -> None:
    async with session_factory() as session:
        await session.execute(update(TermsAcceptanceModel).values(version="2026-01-01-1"))
        await session.commit()


@pytest.mark.asyncio
async def test_quien_no_acepto_los_terminos_vigentes_no_opera_hasta_aceptar(
    client: AsyncClient, session_factory
):
    headers = await auth_headers(client, "worker", "terminos1@staffya.com")
    assert (await client.get("/api/v1/notifications", headers=headers)).status_code == 200
    await _aceptacion_vieja(session_factory)
    # Lo que ya se sabía de la versión vigente no tapa el cambio.
    identity_services._TERMS_ACCEPTED.clear()

    frenado = await client.get("/api/v1/notifications", headers=headers)
    assert frenado.status_code == 403
    assert frenado.json()["detail"]["code"] == "terms_acceptance_required"
    assert (await client.post("/api/v1/auth/ws-ticket", headers=headers)).status_code == 403
    cambio = await client.patch(
        "/api/v1/auth/me", json={"full_name": "Sin Aceptar"}, headers=headers
    )
    assert cambio.status_code == 403

    # Lo que sí puede: ver su cuenta (ahí se entera), aceptar y salir.
    me = await client.get("/api/v1/auth/me", headers=headers)
    assert me.status_code == 200
    assert me.json()["terms_acceptance_required"] is True
    assert (await client.post("/api/v1/auth/terms/accept", headers=headers)).status_code == 204

    assert (await client.get("/api/v1/notifications", headers=headers)).status_code == 200


@pytest.mark.asyncio
async def test_una_version_nueva_de_los_terminos_frena_a_quien_ya_habia_aceptado_la_anterior(
    client: AsyncClient, monkeypatch
):
    """La aceptación se recuerda en memoria por versión: al subir la versión
    legal, lo recordado de la anterior no deja pasar a nadie."""
    headers = await auth_headers(client, "employer", "terminos2@staffya.com")
    assert (await client.get("/api/v1/notifications", headers=headers)).status_code == 200

    monkeypatch.setattr(identity_services, "LEGAL_TERMS_VERSION", "2099-01-01-1")

    assert (await client.get("/api/v1/notifications", headers=headers)).status_code == 403
    assert (await client.post("/api/v1/auth/terms/accept", headers=headers)).status_code == 204
    assert (await client.get("/api/v1/notifications", headers=headers)).status_code == 200


@pytest.mark.asyncio
async def test_ver_como_puede_mirar_a_quien_todavia_no_acepto(
    client: AsyncClient, session_factory
):
    """Aceptar es de la persona: la admin que mira no queda trabada (ni
    puede aceptar por ella, la sesión es de sólo lectura)."""
    await auth_headers(client, "worker", "terminos3@staffya.com")
    mirando = await _ver_como(client, session_factory, "terminos3@staffya.com")
    await _aceptacion_vieja(session_factory)
    identity_services._TERMS_ACCEPTED.clear()

    assert (await client.get("/api/v1/notifications", headers=mirando)).status_code == 200
    aceptar = await client.post("/api/v1/auth/terms/accept", headers=mirando)
    assert aceptar.status_code == 403
    # Que la admin haya mirado no cuenta como que la persona aceptó.
    persona = await login(client, "terminos3@staffya.com")
    propia = {"Authorization": f"Bearer {persona['access_token']}"}
    assert (await client.get("/api/v1/notifications", headers=propia)).status_code == 403


def test_con_los_terminos_sin_aceptar_no_se_abre_un_socket_ni_se_pide_el_pase():
    """El freno no tiene modo apagado: ni con un pase pedido antes de que
    cambiaran los términos, ni pidiendo uno nuevo."""
    from sqlalchemy import update as sql_update
    from starlette.websockets import WebSocketDisconnect

    from app.core.database import get_session

    client, app = _ws_client()
    try:
        with client:
            cuerpo = _ingresar_sync(client, "ws_terminos@staffya.com")
            ws_url = "/api/v1/notifications/ws"
            pase_de_antes = _pase(client)
            otro_pase_de_antes = _pase(client)
            # Con los términos al día, el pase abre.
            with client.websocket_connect(f"{ws_url}?ticket={otro_pase_de_antes}"):
                pass

            async def _vieja() -> None:
                async for session in app.dependency_overrides[get_session]():
                    await session.execute(
                        sql_update(TermsAcceptanceModel).values(version="2026-01-01-1")
                    )
                    await session.commit()

            client.portal.call(_vieja)
            identity_services._TERMS_ACCEPTED.clear()

            with pytest.raises(WebSocketDisconnect):
                with client.websocket_connect(f"{ws_url}?ticket={pase_de_antes}"):
                    pass
            nuevo = client.post("/api/v1/auth/ws-ticket", headers=APP)
            assert nuevo.status_code == 403
            assert nuevo.json()["detail"]["code"] == "terms_acceptance_required"
            # Aceptar los reabre.
            aceptar = client.post("/api/v1/auth/terms/accept", headers=APP)
            assert aceptar.status_code == 204
            with client.websocket_connect(f"{ws_url}?ticket={_pase(client)}"):
                pass
            assert cuerpo["user"]["id"]
    finally:
        app.dependency_overrides.clear()


@pytest.mark.asyncio
async def test_un_token_con_la_marca_de_ver_como_rota_no_vale_por_ninguno_de_los_dos_caminos(
    client: AsyncClient,
):
    cuerpo = await _ingresar(client, "roto@staffya.com")
    trucho = create_access_token(cuerpo["user"]["id"], extra_claims={"imp": "no-es-un-id"})

    por_header = await client.get(
        "/api/v1/auth/me", headers={"Authorization": f"Bearer {trucho}"}
    )
    assert por_header.status_code == 401
    async with new_client(cookies={"staffya_access": trucho}) as otro:
        por_cookie = await otro.get("/api/v1/auth/me", headers=APP)
    assert por_cookie.status_code == 401
