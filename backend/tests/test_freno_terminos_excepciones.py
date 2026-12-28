"""Las excepciones al freno de los términos (ADR-0035, punto 6).

El servidor frena con 403 `terms_acceptance_required` a quien no aceptó la
versión vigente. Por decisión de la dueña del producto hay un puñado de cosas
que esa persona tiene que poder hacer igual: ver su plan, darlo de baja,
arrepentirse de la compra y escribir a soporte (que es también por donde se
pide borrar la cuenta). Cada una es una excepción deliberada: acá se prueba
que lo de la lista pasa, que lo demás sigue frenado y, sobre todo, que la
lista **falla cerrada**: una excepción nueva no entra sin que alguien
actualice `EXCEPCIONES` y lea por qué.
"""

import re
from datetime import datetime, timedelta, timezone
from uuid import UUID

import pytest
from httpx import AsyncClient
from sqlalchemy import update

from app.main import app
from app.modules.identity.api import dependencies as identity_dependencies
from app.modules.identity.application import services as identity_services
from app.modules.identity.infrastructure.models import (
    EmailVerificationTokenModel,
    TermsAcceptanceModel,
)
from app.modules.notification.api.dependencies import get_email_sender
from app.modules.notification.infrastructure.fake_email_sender import FakeEmailSender
from tests.conftest import DEFAULT_PASSWORD, auth_headers, make_admin

API = "/api/v1"
CODIGO_TERMINOS = "terms_acceptance_required"

TICKET = {"category": "general", "subject": "Una consulta", "body": "Hola, necesito ayuda"}
MENSAJE = {"body": "Sumo un dato"}


async def _versiones_viejas(session_factory) -> None:
    """Deja a todas las cuentas creadas hasta acá sin aceptar la versión
    vigente (y borra lo que el servidor recuerda de la aceptación)."""
    async with session_factory() as session:
        await session.execute(update(TermsAcceptanceModel).values(version="2026-01-01-1"))
        await session.commit()
    identity_services._TERMS_ACCEPTED.clear()


def _slug(ruta: str) -> str:
    return re.sub(r"[^a-z0-9]+", "_", ruta.lower()).strip("_")


def _frenado_por_terminos(response) -> bool:
    if response.status_code != 403:
        return False
    detalle = response.json().get("detail")
    return isinstance(detalle, dict) and detalle.get("code") == CODIGO_TERMINOS


def _pedido(client: AsyncClient, metodo: str, ruta: str, headers: dict):
    cuerpo = None
    if ruta.endswith("/messages"):
        cuerpo = MENSAJE
    elif ruta == "/support/tickets":
        cuerpo = TICKET
    elif ruta.startswith("/subscription/") and metodo == "POST":
        cuerpo = {"plan_code": "no-existe"} if ruta.endswith(("subscribe", "plan-elegido")) else None
    return client.request(metodo, f"{API}{ruta}", json=cuerpo, headers=headers)


# --- Lo que SÍ puede quien no aceptó -------------------------------------------

# (rol, método, ruta). El id de ticket inexistente da 404: lo que importa es que
# el freno no lo paró (el camino feliz con un ticket de verdad está más abajo).
# Fijo, no al azar: va en los parámetros de las pruebas y con pytest-xdist
# cada proceso tiene que juntar exactamente la misma lista.
_FALSO = UUID("00000000-0000-4000-8000-00000000f41f")
EXCEPCIONES_DE_COMERCIO = [
    ("GET", "/subscription"),
    ("GET", "/subscription/plans"),
    ("POST", "/subscription/cancel-renewal"),
    ("POST", "/subscription/withdraw"),
]
EXCEPCIONES_DE_SOPORTE = [
    ("POST", "/support/tickets"),
    ("GET", "/support/reference"),
    ("GET", "/support/tickets/mine"),
    ("GET", f"/support/tickets/{_FALSO}"),
    ("POST", f"/support/tickets/{_FALSO}/messages"),
    ("POST", f"/support/tickets/{_FALSO}/close"),
]
# Lo que ya se podía antes de esta serie: ver la cuenta, aceptar, salir.
EXCEPCIONES_DE_CUENTA = [
    ("GET", "/auth/me"),
    ("POST", "/auth/terms/accept"),
    ("POST", "/auth/logout"),
]


@pytest.mark.asyncio
@pytest.mark.parametrize("metodo,ruta", EXCEPCIONES_DE_COMERCIO)
async def test_el_comercio_sin_aceptar_puede_ver_su_plan_darlo_de_baja_y_arrepentirse(
    client: AsyncClient, session_factory, metodo, ruta
):
    headers = await auth_headers(client, "employer", f"exc_{metodo}_{_slug(ruta)}@staffya.com")
    await _versiones_viejas(session_factory)

    respuesta = await _pedido(client, metodo, ruta, headers)

    assert not _frenado_por_terminos(respuesta), respuesta.text
    # Sin perfil de comercio todavía: 404 de «no hay suscripción», no el freno.
    assert respuesta.status_code != 401


@pytest.mark.asyncio
@pytest.mark.parametrize("rol", ["worker", "employer"])
@pytest.mark.parametrize("metodo,ruta", EXCEPCIONES_DE_SOPORTE)
async def test_quien_no_acepto_puede_escribir_a_soporte_trabajador_o_comercio(
    client: AsyncClient, session_factory, rol, metodo, ruta
):
    headers = await auth_headers(
        client, rol, f"sop_{rol}_{metodo}_{_slug(ruta)}@staffya.com"
    )
    await _versiones_viejas(session_factory)

    respuesta = await _pedido(client, metodo, ruta, headers)

    assert not _frenado_por_terminos(respuesta), respuesta.text
    assert respuesta.status_code in (200, 201, 204, 404, 409, 422), respuesta.text


@pytest.mark.asyncio
@pytest.mark.parametrize("rol", ["worker", "employer"])
async def test_el_dueno_de_un_ticket_lo_atiende_de_punta_a_punta_sin_aceptar(
    client: AsyncClient, session_factory, rol
):
    """Con un ticket de verdad (abierto antes de que cambien los términos): lo
    lista, lo lee, responde y lo cierra."""
    headers = await auth_headers(client, rol, f"sop_ciclo_{rol}@staffya.com")
    creado = await client.post(f"{API}/support/tickets", json=TICKET, headers=headers)
    assert creado.status_code == 201, creado.text
    ticket_id = creado.json()["id"]
    await _versiones_viejas(session_factory)

    nuevo = await client.post(f"{API}/support/tickets", json=TICKET, headers=headers)
    assert nuevo.status_code == 201, nuevo.text
    mios = await client.get(f"{API}/support/tickets/mine", headers=headers)
    assert mios.status_code == 200 and len(mios.json()) == 2
    detalle = await client.get(f"{API}/support/tickets/{ticket_id}", headers=headers)
    assert detalle.status_code == 200
    mensaje = await client.post(
        f"{API}/support/tickets/{ticket_id}/messages", json=MENSAJE, headers=headers
    )
    assert mensaje.status_code == 201, mensaje.text
    cierre = await client.post(f"{API}/support/tickets/{ticket_id}/close", headers=headers)
    assert cierre.status_code == 200, cierre.text
    assert (await client.get(f"{API}/support/reference", headers=headers)).status_code == 200


@pytest.mark.asyncio
@pytest.mark.parametrize("rol", ["worker", "employer"])
@pytest.mark.parametrize("metodo,ruta", EXCEPCIONES_DE_CUENTA)
async def test_ver_la_cuenta_aceptar_y_salir_siguen_abiertos(
    client: AsyncClient, session_factory, rol, metodo, ruta
):
    headers = await auth_headers(client, rol, f"cta_{rol}_{_slug(ruta)}@staffya.com")
    await _versiones_viejas(session_factory)

    respuesta = await client.request(
        metodo, f"{API}{ruta}", headers={**headers, "X-Oido-App": "1"}
    )

    assert not _frenado_por_terminos(respuesta), respuesta.text
    assert respuesta.status_code in (200, 204), respuesta.text


@pytest.mark.asyncio
@pytest.mark.parametrize("rol", ["worker", "employer"])
async def test_corregir_el_mail_mal_escrito_no_espera_a_los_terminos(
    client: AsyncClient, session_factory, rol
):
    """La banda «Confirmá tu email» se ve con los términos pendientes, y la
    dirección que muestra se toca para corregirla. Con el freno puesto,
    corregirla daba 403 y la persona seguía con una dirección que no existe.
    Igual que «Reenviar mail»: es poner la cuenta en regla."""
    fake = FakeEmailSender()
    app.dependency_overrides[get_email_sender] = lambda: fake
    try:
        headers = await auth_headers(client, rol, f"corrige_terminos_{rol}@gmial.com")
        await _versiones_viejas(session_factory)

        respuesta = await client.post(
            f"{API}/auth/me/email",
            headers={**headers, "X-Oido-App": "1"},
            json={"email": f"corrige_terminos_{rol}@gmail.com", "password": DEFAULT_PASSWORD},
        )

        assert not _frenado_por_terminos(respuesta), respuesta.text
        assert respuesta.status_code == 200, respuesta.text
        assert fake.sent[-1].to == f"corrige_terminos_{rol}@gmail.com"
    finally:
        app.dependency_overrides.pop(get_email_sender, None)


@pytest.mark.asyncio
@pytest.mark.parametrize("rol", ["worker", "employer"])
async def test_pedir_de_nuevo_el_mail_de_confirmacion_no_espera_a_los_terminos(
    client: AsyncClient, session_factory, rol
):
    """La banda «Confirmá tu email» se ve también en las pantallas que quedan
    abiertas con los términos pendientes (soporte, la suscripción). Con el
    freno puesto, «Reenviar mail» daba 403 y no salía nada. Confirmar el mail
    es poner la cuenta en regla, no usar el servicio."""
    fake = FakeEmailSender()
    app.dependency_overrides[get_email_sender] = lambda: fake
    try:
        headers = await auth_headers(client, rol, f"conf_terminos_{rol}@staffya.com")
        await _versiones_viejas(session_factory)
        # Fuera de la espera de 5 minutos desde el enlace del alta.
        async with session_factory() as session:
            await session.execute(
                update(EmailVerificationTokenModel).values(
                    created_at=datetime.now(timezone.utc) - timedelta(minutes=10)
                )
            )
            await session.commit()
        antes = len(fake.sent)

        respuesta = await client.post(
            f"{API}/auth/me/resend-verification", headers={**headers, "X-Oido-App": "1"}
        )

        assert not _frenado_por_terminos(respuesta), respuesta.text
        assert respuesta.status_code == 202, respuesta.text
        assert len(fake.sent) == antes + 1
    finally:
        app.dependency_overrides.pop(get_email_sender, None)


@pytest.mark.asyncio
async def test_un_trabajador_no_entra_a_la_suscripcion_aunque_no_haya_aceptado(
    client: AsyncClient, session_factory
):
    """La excepción es de terminos, no de rol: el rol se sigue exigiendo y el
    403 es el de permisos, no el de los términos."""
    headers = await auth_headers(client, "worker", "exc_rol@staffya.com")
    await _versiones_viejas(session_factory)

    for metodo, ruta in EXCEPCIONES_DE_COMERCIO:
        respuesta = await _pedido(client, metodo, ruta, headers)
        assert respuesta.status_code == 403, (ruta, respuesta.text)
        assert respuesta.json()["detail"] == "Permisos insuficientes", ruta


# --- Lo que SIGUE frenado --------------------------------------------------------

FRENADOS_DE_COMERCIO = [
    ("POST", "/subscription/subscribe"),
    ("POST", "/subscription/plan-elegido"),
    ("GET", "/shifts/mine"),
    ("GET", "/notifications"),
    ("POST", "/auth/ws-ticket"),
    ("PATCH", "/auth/me"),
]
FRENADOS_DE_TRABAJADOR = [
    ("GET", "/notifications"),
    ("POST", "/auth/ws-ticket"),
    ("PATCH", "/auth/me"),
    ("GET", "/workers/me/profile"),
]


def _cuerpo_de_frenado(metodo: str, ruta: str) -> dict | None:
    if ruta.startswith("/subscription"):
        return {"plan_code": "no-existe"}
    if ruta == "/auth/me":
        return {"full_name": "Sin Aceptar"}
    return None


@pytest.mark.asyncio
@pytest.mark.parametrize("metodo,ruta", FRENADOS_DE_COMERCIO)
async def test_el_comercio_sin_aceptar_sigue_frenado_en_todo_lo_demas(
    client: AsyncClient, session_factory, metodo, ruta
):
    headers = await auth_headers(client, "employer", f"fre_e_{metodo}_{_slug(ruta)}@staffya.com")
    await _versiones_viejas(session_factory)

    respuesta = await client.request(
        metodo, f"{API}{ruta}", json=_cuerpo_de_frenado(metodo, ruta), headers=headers
    )

    assert _frenado_por_terminos(respuesta), (respuesta.status_code, respuesta.text)


@pytest.mark.asyncio
@pytest.mark.parametrize("metodo,ruta", FRENADOS_DE_TRABAJADOR)
async def test_el_trabajador_sin_aceptar_sigue_frenado_en_todo_lo_demas(
    client: AsyncClient, session_factory, metodo, ruta
):
    headers = await auth_headers(client, "worker", f"fre_w_{metodo}_{_slug(ruta)}@staffya.com")
    await _versiones_viejas(session_factory)

    respuesta = await client.request(
        metodo, f"{API}{ruta}", json=_cuerpo_de_frenado(metodo, ruta), headers=headers
    )

    assert _frenado_por_terminos(respuesta), (respuesta.status_code, respuesta.text)


@pytest.mark.asyncio
async def test_pagar_o_elegir_plan_sigue_frenado_aunque_ver_el_plan_no(
    client: AsyncClient, session_factory
):
    """La línea que trazó la dueña: lo que no depende de aceptar un texto
    nuevo (ver, dar de baja, arrepentirse) pasa; comprometerse a algo, no."""
    headers = await auth_headers(client, "employer", "exc_linea@staffya.com")
    await _versiones_viejas(session_factory)

    assert not _frenado_por_terminos(await client.get(f"{API}/subscription", headers=headers))
    for ruta in ("/subscription/subscribe", "/subscription/plan-elegido"):
        respuesta = await client.post(
            f"{API}{ruta}", json={"plan_code": "no-existe"}, headers=headers
        )
        assert _frenado_por_terminos(respuesta), ruta


# --- Soporte con Idempotency-Key y los términos pendientes -----------------------


@pytest.mark.asyncio
@pytest.mark.parametrize("rol", ["worker", "employer"])
async def test_abrir_un_ticket_sin_aceptar_anda_con_y_sin_idempotency_key(
    client: AsyncClient, session_factory, rol
):
    """`Depends(idempotent)` resolvía la sesión con `get_current_user` y
    frenaba por términos aunque la ruta fuera excepción."""
    headers = await auth_headers(client, rol, f"idem_abrir_{rol}@staffya.com")
    await _versiones_viejas(session_factory)

    sin_key = await client.post(f"{API}/support/tickets", json=TICKET, headers=headers)
    assert sin_key.status_code == 201, sin_key.text

    con_key = {**headers, "Idempotency-Key": f"abrir-{rol}-pendiente"}
    primera = await client.post(f"{API}/support/tickets", json=TICKET, headers=con_key)
    repetida = await client.post(f"{API}/support/tickets", json=TICKET, headers=con_key)
    assert primera.status_code == 201, primera.text
    assert repetida.status_code == 201, repetida.text
    assert repetida.json() == primera.json()
    assert primera.json()["id"] != sin_key.json()["id"]
    mios = await client.get(f"{API}/support/tickets/mine", headers=headers)
    assert len(mios.json()) == 2  # el reintento no duplicó


@pytest.mark.asyncio
@pytest.mark.parametrize("rol", ["worker", "employer"])
async def test_responder_en_el_ticket_propio_sin_aceptar_con_idempotency_key(
    client: AsyncClient, session_factory, rol
):
    headers = await auth_headers(client, rol, f"idem_msg_{rol}@staffya.com")
    ticket_id = (
        await client.post(f"{API}/support/tickets", json=TICKET, headers=headers)
    ).json()["id"]
    await _versiones_viejas(session_factory)

    con_key = {**headers, "Idempotency-Key": f"mensaje-{rol}-pendiente"}
    ruta = f"{API}/support/tickets/{ticket_id}/messages"
    primera = await client.post(ruta, json=MENSAJE, headers=con_key)
    repetida = await client.post(ruta, json=MENSAJE, headers=con_key)
    assert primera.status_code == 201, primera.text
    assert repetida.status_code == 201, repetida.text
    assert repetida.json() == primera.json()
    detalle = await client.get(f"{API}/support/tickets/{ticket_id}", headers=headers)
    assert len(detalle.json()["messages"]) == 2  # el del alta y uno solo de acá

    # Misma key con otro cuerpo: sigue siendo 422 (pedido distinto), no un freno de términos.
    distinto = await client.post(ruta, json={"body": "Otra cosa"}, headers=con_key)
    assert distinto.status_code == 422
    assert not _frenado_por_terminos(distinto)


@pytest.mark.asyncio
async def test_lo_frenado_que_usa_idempotency_key_sigue_dando_403_de_terminos(
    client: AsyncClient, session_factory
):
    """La excepción de soporte no abre `idempotent` en general: lo que lo usa
    y no es excepción (suscribirse, publicar un turno) sigue frenado."""
    headers = await auth_headers(client, "employer", "idem_frenado@staffya.com")
    await _versiones_viejas(session_factory)

    for ruta, cuerpo in (
        ("/subscription/subscribe", {"plan_code": "no-existe"}),
        ("/shifts/00000000-0000-0000-0000-000000000001/publish", None),
    ):
        respuesta = await client.post(
            f"{API}{ruta}",
            json=cuerpo,
            headers={**headers, "Idempotency-Key": "frenado-por-terminos"},
        )
        assert _frenado_por_terminos(respuesta), (ruta, respuesta.status_code, respuesta.text)


# --- La admin con los términos pendientes ----------------------------------------


@pytest.mark.asyncio
async def test_una_admin_sin_aceptar_no_ve_ni_atiende_tickets_ajenos(
    client: AsyncClient, session_factory
):
    """Soporte quedó abierto para «el dueño del ticket», pero las rutas que
    comparten dueño y admin (`get_ticket`, `send_message`, `close_ticket`)
    deciden por el ROL: una admin con términos pendientes entraría a los
    tickets de cualquiera. Lo de la admin sigue con todos los frenos."""
    persona = await auth_headers(client, "worker", "sop_ajeno@staffya.com")
    creado = await client.post(f"{API}/support/tickets", json=TICKET, headers=persona)
    assert creado.status_code == 201, creado.text
    ticket_id = creado.json()["id"]
    admin = await make_admin(client, session_factory, "admin_pendiente@staffya.com")
    # Con los términos al día, la admin lo ve (línea de base).
    assert (await client.get(f"{API}/support/tickets/{ticket_id}", headers=admin)).status_code == 200

    await _versiones_viejas(session_factory)

    lectura = await client.get(f"{API}/support/tickets/{ticket_id}", headers=admin)
    respuesta = await client.post(
        f"{API}/support/tickets/{ticket_id}/messages", json=MENSAJE, headers=admin
    )
    cierre = await client.post(f"{API}/support/tickets/{ticket_id}/close", headers=admin)
    assert _frenado_por_terminos(lectura), f"lee el ticket ajeno: {lectura.status_code}"
    assert _frenado_por_terminos(respuesta), f"responde en el ajeno: {respuesta.status_code}"
    assert _frenado_por_terminos(cierre), f"cierra el ajeno: {cierre.status_code}"


@pytest.mark.asyncio
async def test_una_admin_sin_aceptar_tampoco_abre_ni_lista_tickets_propios(
    client: AsyncClient, session_factory
):
    admin = await make_admin(client, session_factory, "admin_pendiente3@staffya.com")
    await _versiones_viejas(session_factory)

    abrir = await client.post(f"{API}/support/tickets", json=TICKET, headers=admin)
    mios = await client.get(f"{API}/support/tickets/mine", headers=admin)
    referencia = await client.get(f"{API}/support/reference", headers=admin)
    for respuesta in (abrir, mios, referencia):
        assert _frenado_por_terminos(respuesta), (respuesta.status_code, respuesta.text)


@pytest.mark.asyncio
async def test_una_admin_que_si_acepto_atiende_tickets_ajenos(
    client: AsyncClient, session_factory
):
    persona = await auth_headers(client, "worker", "sop_ajeno2@staffya.com")
    ticket_id = (
        await client.post(f"{API}/support/tickets", json=TICKET, headers=persona)
    ).json()["id"]
    admin = await make_admin(client, session_factory, "admin_al_dia@staffya.com")

    detalle = await client.get(f"{API}/support/tickets/{ticket_id}", headers=admin)
    assert detalle.status_code == 200
    assert detalle.json()["opened_by"] is not None  # ve quién lo abrió
    assert (await client.get(f"{API}/support/tickets", headers=admin)).status_code == 200
    mensaje = await client.post(
        f"{API}/support/tickets/{ticket_id}/messages", json=MENSAJE, headers=admin
    )
    assert mensaje.status_code == 201, mensaje.text
    cierre = await client.post(f"{API}/support/tickets/{ticket_id}/close", headers=admin)
    assert cierre.status_code == 200, cierre.text
    reabrir = await client.post(f"{API}/support/tickets/{ticket_id}/reopen", headers=admin)
    assert reabrir.status_code == 200, reabrir.text


@pytest.mark.asyncio
async def test_una_admin_sin_aceptar_puede_aceptar_y_despues_usa_el_panel(
    client: AsyncClient, session_factory
):
    """Aceptar es la única salida del freno: si el freno también para el
    «Acepto», la admin queda encerrada en el cartel (le pasó a Abril el
    2026-12-14: «acepto los términos pero sale error y no me deja usarlo»).
    A la admin se le frena todo lo demás, no esto."""
    admin = await make_admin(client, session_factory, "admin_acepta@staffya.com")
    await _versiones_viejas(session_factory)
    assert _frenado_por_terminos(await client.get(f"{API}/admin/stats", headers=admin))

    aceptar = await client.post(
        f"{API}/auth/terms/accept", headers={**admin, "X-Oido-App": "1"}
    )

    assert not _frenado_por_terminos(aceptar), aceptar.text
    assert aceptar.status_code == 204, aceptar.text
    yo = await client.get(f"{API}/auth/me", headers=admin)
    assert yo.json()["terms_acceptance_required"] is False
    assert (await client.get(f"{API}/admin/stats", headers=admin)).status_code == 200


@pytest.mark.asyncio
async def test_lo_que_es_solo_de_la_admin_sigue_frenado_sin_aceptar(
    client: AsyncClient, session_factory
):
    admin = await make_admin(client, session_factory, "admin_pendiente2@staffya.com")
    await _versiones_viejas(session_factory)

    for metodo, ruta in (
        ("GET", "/support/tickets"),
        ("POST", f"/support/tickets/{_FALSO}/ai-suggestion"),
        ("POST", f"/support/tickets/{_FALSO}/reopen"),
        ("GET", "/admin/stats"),
    ):
        respuesta = await client.request(metodo, f"{API}{ruta}", headers=admin)
        assert _frenado_por_terminos(respuesta), (ruta, respuesta.status_code, respuesta.text)


# --- Falla cerrado: la lista de excepciones es esta y no otra ----------------------

# Toda ruta cuyo árbol de dependencias incluye `get_current_user_allow_pending_terms`
# (ya sea directo o por `require_roles(..., allow_pending_terms=True)`). Una
# excepción nueva no entra sin editar esta lista, y quien la edita tiene que
# escribir además su prueba arriba.
EXCEPCIONES = {
    *{(metodo, f"{API}{ruta}") for metodo, ruta in EXCEPCIONES_DE_COMERCIO},
    ("POST", f"{API}/support/tickets"),
    ("GET", f"{API}/support/reference"),
    ("GET", f"{API}/support/tickets/mine"),
    ("GET", f"{API}/support/tickets/{{ticket_id}}"),
    ("POST", f"{API}/support/tickets/{{ticket_id}}/messages"),
    ("POST", f"{API}/support/tickets/{{ticket_id}}/close"),
    # Llevarse lo suyo e irse (2026-12-19): probadas en
    # `test_baja_y_exportacion.py::test_eliminar_se_puede_sin_aceptar_los_terminos_nuevos`.
    # Pedir de nuevo el mail de confirmación desde adentro (2026-12-27): probada en
    # `test_pedir_de_nuevo_el_mail_de_confirmacion_no_espera_a_los_terminos`.
    ("POST", f"{API}/auth/me/resend-verification"),
    # Corregir una dirección mal escrita, desde la misma banda (2026-12-28): probada en
    # `test_corregir_el_mail_mal_escrito_no_espera_a_los_terminos`.
    ("POST", f"{API}/auth/me/email"),
    ("GET", f"{API}/auth/me/export"),
    ("GET", f"{API}/auth/me/delete"),
    ("POST", f"{API}/auth/me/delete"),
}

# Rutas que llegan a la sesión SIN pasar por un freno de términos de HTTP.
# Los sockets lo aplican adentro (`get_current_ws_session`, probado en
# `test_sesion_en_cookies.py`); `/auth/me` es por donde la persona se entera;
# aceptar los términos es la salida del freno, para cualquier rol
# (`get_current_user_to_accept_terms`: a la admin, que tiene el freno puesto
# hasta en las excepciones, no la puede frenar su propio «Acepto»);
# lo de dos pasos es el alta de la verificación de una admin.
SOLO_SESION = {
    ("GET", f"{API}/auth/me"),
    ("POST", f"{API}/auth/terms/accept"),
    ("GET", f"{API}/auth/2fa"),
    ("POST", f"{API}/auth/2fa/setup"),
    ("POST", f"{API}/auth/2fa/confirm"),
    ("WS", f"{API}/notifications/ws"),
    ("WS", f"{API}/chats/{{shift_id}}/ws"),
}


def _llamados(dependant) -> set:
    """Todo lo que cuelga de un `Dependant`, a cualquier profundidad."""
    encontrados = set()
    for sub in dependant.dependencies:
        encontrados.add(sub.call)
        encontrados |= _llamados(sub)
    return encontrados


def _rutas_con_sus_dependencias(router, prefijo="", heredadas=()):
    """(métodos, ruta completa, dependencias) de TODAS las rutas.

    FastAPI reciente no aplana `app.routes`: cada `include_router` queda como
    un `_IncludedRouter` con su `original_router` y su `include_context`
    (prefijo y dependencias del include). Se recorre eso; si una versión
    futura lo cambia, `test_el_recorrido_de_rutas_ve_la_app_entera` falla en
    vez de dejar pasar una prueba que no mira nada."""
    from fastapi.dependencies.utils import get_dependant

    for ruta in router.routes:
        if hasattr(ruta, "original_router"):
            contexto = ruta.include_context
            yield from _rutas_con_sus_dependencias(
                ruta.original_router,
                prefijo + contexto.prefix,
                heredadas + tuple(contexto.dependencies),
            )
        elif hasattr(ruta, "dependant"):
            llamados = _llamados(ruta.dependant)
            for heredada in heredadas:
                llamados.add(heredada.dependency)
                llamados |= _llamados(get_dependant(path="", call=heredada.dependency))
            metodos = getattr(ruta, "methods", None) or {"WS"}
            for metodo in sorted(metodos - {"HEAD"}):
                yield metodo, prefijo + ruta.path, llamados


def _todas_las_rutas():
    from app.main import app

    return list(_rutas_con_sus_dependencias(app))


def test_el_recorrido_de_rutas_ve_la_app_entera():
    """Guarda del recorrido: si no ve lo que tiene que ver, las dos pruebas de
    abajo no prueban nada."""
    rutas = _todas_las_rutas()
    vistas = {(metodo, ruta) for metodo, ruta, _ in rutas}
    assert len(rutas) > 100
    assert ("POST", f"{API}/auth/login") in vistas
    assert ("GET", f"{API}/auth/me") in vistas
    assert ("WS", f"{API}/notifications/ws") in vistas
    estrictas = [
        r for _, r, llamados in rutas if identity_dependencies.get_current_user in llamados
    ]
    assert len(estrictas) > 80, "el recorrido ya no ve `get_current_user` en las rutas"


def test_las_unicas_rutas_que_pasan_el_freno_de_terminos_son_las_de_la_lista():
    con_excepcion = {
        (metodo, ruta)
        for metodo, ruta, llamados in _todas_las_rutas()
        if identity_dependencies.get_current_user_allow_pending_terms in llamados
    }

    sobran = con_excepcion - EXCEPCIONES
    faltan = EXCEPCIONES - con_excepcion
    assert not sobran, f"excepciones nuevas al freno sin lista ni prueba: {sorted(sobran)}"
    assert not faltan, f"la lista nombra rutas que ya no son excepción: {sorted(faltan)}"


def test_ninguna_ruta_llega_a_la_sesion_sin_un_freno_de_terminos_fuera_de_la_lista():
    """El otro lado de la misma puerta: una ruta nueva que dependa de
    `get_current_session` a secas se saltea el freno sin que figure como
    excepción."""
    sin_freno = {
        (metodo, ruta)
        for metodo, ruta, llamados in _todas_las_rutas()
        if (
            identity_dependencies.get_current_session in llamados
            or identity_dependencies.get_authenticated_session in llamados
            or identity_dependencies.get_current_ws_session in llamados
        )
        and identity_dependencies.get_current_user not in llamados
        and identity_dependencies.get_ws_ticket_session not in llamados
        and identity_dependencies.get_current_user_allow_pending_terms not in llamados
    }

    assert sin_freno == SOLO_SESION


def test_la_puerta_para_aceptar_solo_la_usa_aceptar():
    """`get_current_user_to_accept_terms` no frena por los términos a nadie,
    ni a la admin: si otra ruta la usara, se saltearía el freno."""
    con_la_puerta = {
        (metodo, ruta)
        for metodo, ruta, llamados in _todas_las_rutas()
        if identity_dependencies.get_current_user_to_accept_terms in llamados
    }

    assert con_la_puerta == {("POST", f"{API}/auth/terms/accept")}
