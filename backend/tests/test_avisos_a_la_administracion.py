"""Lo que no puede esperar a que alguien abra el panel (ADR-0054): una persona
que no cobró, una consulta a soporte, una identidad que frena un turno y un
turno publicado donde no hay gente. Le llega a la administración en la app, en
el teléfono y por mail, con freno propio para el mail, y nunca rompe lo que la
persona estaba haciendo."""

from datetime import timedelta
from typing import Annotated

import pytest
from fastapi import Depends
from sqlalchemy import select, update
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.config import settings
from app.core.database import get_session
from app.main import app
from app.modules.identity.infrastructure.models import UserModel
from app.modules.notification.api.dependencies import get_admin_alerts
from app.modules.notification.domain.admin_alerts import AdminAlert, AdminAlertKind, AdminAlerts
from app.modules.notification.domain.email_sender import EmailPriority
from app.modules.notification.infrastructure import admin_alerts
from app.modules.notification.infrastructure.admin_alerts import (
    MAILS_POR_DIA,
    SqlAlchemyAdminAlerts,
)
from app.modules.notification.infrastructure.fake_email_sender import FakeEmailSender
from app.modules.notification.infrastructure.models import NotificationModel
from app.modules.notification.infrastructure.push_tasks import drain_pending_pushes
from app.modules.shift.application import scheduler
from app.modules.support.application import services as soporte
from app.modules.support.infrastructure.repositories import SqlAlchemySupportMessageRepository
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
from tests.conftest import make_admin
from tests.test_avisos_de_cercania import _editar
from tests.test_cobro_de_la_persona import _turno_terminado
from tests.test_verification import _doc_payload

pytestmark = pytest.mark.asyncio

CASILLA = "equipo@staffya.com"


@pytest.fixture
def mails(monkeypatch) -> FakeEmailSender:
    """Los mails que saldrían, con una casilla de administración configurada."""
    sender = FakeEmailSender()
    monkeypatch.setattr(settings, "admin_emails", CASILLA)

    # Sólo estos: con un proveedor de verdad para toda la app, cada cuenta de
    # la prueba tendría que confirmar su email antes de publicar.
    def con_estos_mails(session: Annotated[AsyncSession, Depends(get_session)]) -> AdminAlerts:
        return SqlAlchemyAdminAlerts(session, sender)

    app.dependency_overrides[get_admin_alerts] = con_estos_mails
    yield sender
    app.dependency_overrides.pop(get_admin_alerts, None)


async def _a_la_casilla(mails: FakeEmailSender) -> list[str]:
    await drain_pending_pushes(timeout=5)
    return [m.subject for m in mails.sent if m.to == CASILLA]


async def _consultar(client, quien, tema="pagos", asunto="Tengo una duda") -> str:
    resp = await client.post(
        f"{API}/support/tickets",
        headers=quien,
        json={"category": tema, "subject": asunto, "body": "Hola, ¿me ayudan?"},
    )
    assert resp.status_code == 201, resp.text
    return resp.json()["id"]


async def _de_prueba(session_factory, email: str) -> None:
    async with session_factory() as session:
        await session.execute(
            update(UserModel).where(UserModel.email == email).values(is_test_account=True)
        )
        await session.commit()


# --- Soporte ------------------------------------------------------------------


async def test_una_consulta_nueva_le_llega_a_cada_cuenta_de_administracion(
    client, session_factory, mails
):
    una = await make_admin(client, session_factory, "aa_admin1@staffya.com")
    otra = await make_admin(client, session_factory, "aa_admin2@staffya.com")
    ana, _ = await persona(client, "aa_ana@staffya.com", "Ana Gomez")
    consulta = await _consultar(client, ana, asunto="Mi DNI es 30111222")

    for admin in (una, otra):
        [aviso] = await avisos(client, admin, "admin_alert")
        assert aviso["title"] == "Nueva consulta de soporte"
        assert aviso["message"] == "Tema: Pagos. Abrila para contestar."
        assert aviso["link"] == f"/support/{consulta}"
    assert await avisos(client, ana, "admin_alert") == []

    assert await _a_la_casilla(mails) == ["Oído: Nueva consulta de soporte"]
    [mail] = [m for m in mails.sent if m.to == CASILLA]
    # Ni quién es ni lo que escribió: eso se lee al abrir la consulta.
    assert "Ana" not in mail.html
    assert "30111222" not in mail.html
    assert f"{settings.frontend_url}/support/{consulta}" in mail.html


async def test_varios_mensajes_seguidos_son_un_solo_aviso(
    client, session_factory, mails, monkeypatch
):
    admin = await make_admin(client, session_factory, "aa_admin3@staffya.com")
    ana, _ = await persona(client, "aa_ana3@staffya.com", "Ana Gomez")
    consulta = await _consultar(client, ana)

    async def escribir(texto: str) -> None:
        resp = await client.post(
            f"{API}/support/tickets/{consulta}/messages", headers=ana, json={"body": texto}
        )
        assert resp.status_code == 201, resp.text

    await escribir("Me olvidé de algo")
    await escribir("Y otra cosa")
    assert len(await avisos(client, admin, "admin_alert")) == 1

    # A la hora siguiente, si vuelve a escribir, sí.
    mas_tarde = soporte.now_art() + timedelta(hours=1)
    monkeypatch.setattr(soporte, "now_art", lambda: mas_tarde)
    await escribir("¿Hay novedades?")
    titulos = [a["title"] for a in await avisos(client, admin, "admin_alert")]
    assert sorted(titulos) == [
        "Escribieron en una consulta de soporte",
        "Nueva consulta de soporte",
    ]


async def test_si_contesta_enseguida_lo_que_le_respondieron_tambien_avisa(
    client, session_factory, mails
):
    """El freno es para varios mensajes seguidos. Si en el medio contestó la
    administración, lo que sigue es una respuesta y alguien la tiene que leer."""
    admin = await make_admin(client, session_factory, "aa_admin3b@staffya.com")
    ana, _ = await persona(client, "aa_ana3b@staffya.com", "Ana Gomez")
    consulta = await _consultar(client, ana)

    async def escribir(quien, texto: str) -> int:
        resp = await client.post(
            f"{API}/support/tickets/{consulta}/messages", headers=quien, json={"body": texto}
        )
        assert resp.status_code == 201, resp.text
        return len(await avisos(client, admin, "admin_alert"))

    assert await escribir(ana, "Me olvidé de algo") == 1
    assert await escribir(admin, "Contame") == 1
    assert await escribir(ana, "Es por el turno del sábado") == 2
    assert await escribir(ana, "El de la noche") == 2
    assert await escribir(admin, "Lo miro") == 2
    assert await escribir(ana, "Gracias, ¿hay novedades?") == 3


async def test_si_no_se_puede_leer_el_hilo_lo_que_escribio_queda_guardado(
    client, session_factory, mails, monkeypatch
):
    await make_admin(client, session_factory, "aa_admin3c@staffya.com")
    ana, _ = await persona(client, "aa_ana3c@staffya.com", "Ana Gomez")
    consulta = await _consultar(client, ana)

    async def se_cayo(self, ticket_id):
        raise RuntimeError("la base no contesta")

    with monkeypatch.context() as roto:
        roto.setattr(SqlAlchemySupportMessageRepository, "list_by_ticket", se_cayo)
        resp = await client.post(
            f"{API}/support/tickets/{consulta}/messages", headers=ana, json={"body": "Hola"}
        )
        assert resp.status_code == 201, resp.text
    hilo = await client.get(f"{API}/support/tickets/{consulta}", headers=ana)
    assert [m["body"] for m in hilo.json()["messages"]] == ["Hola, ¿me ayudan?", "Hola"]


async def test_cuando_contesta_la_administracion_no_se_avisa_a_si_misma(
    client, session_factory, mails
):
    admin = await make_admin(client, session_factory, "aa_admin4@staffya.com")
    ana, _ = await persona(client, "aa_ana4@staffya.com", "Ana Gomez")
    consulta = await _consultar(client, ana)
    resp = await client.post(
        f"{API}/support/tickets/{consulta}/messages", headers=admin, json={"body": "Listo"}
    )
    assert resp.status_code == 201
    assert len(await avisos(client, admin, "admin_alert")) == 1
    assert len(await avisos(client, ana, "support_reply")) == 1


async def test_una_cuenta_suspendida_de_administracion_no_recibe(client, session_factory, mails):
    await make_admin(client, session_factory, "aa_admin5@staffya.com")
    async with session_factory() as session:
        await session.execute(
            update(UserModel)
            .where(UserModel.email == "aa_admin5@staffya.com")
            .values(status="suspended")
        )
        await session.commit()
    ana, _ = await persona(client, "aa_ana5@staffya.com", "Ana Gomez")
    await _consultar(client, ana)
    async with session_factory() as session:
        guardados = await session.scalars(
            select(NotificationModel.id).where(NotificationModel.type == "admin_alert")
        )
        assert guardados.all() == []


# --- «No cobré» ---------------------------------------------------------------


async def test_no_cobre_avisa_una_sola_vez_y_con_el_turno_a_la_vista(
    client, session_factory, mails
):
    admin = await make_admin(client, session_factory, "aa_admin6@staffya.com")
    turno, _duenio, ana = await _turno_terminado(
        client, "aa6", session_factory=session_factory, horas_desde_el_fin=25
    )
    for _ in range(2):
        resp = await client.post(f"{API}/shifts/{turno}/payment-missing", headers=ana)
        assert resp.status_code == 200, resp.text

    # Uno solo: el de «no cobró», no además el de «nueva consulta».
    recibidos = await avisos(client, admin, "admin_alert")
    [aviso] = [a for a in recibidos if a["link"].startswith("/support/")]
    assert aviso["title"].startswith("No cobraron un turno del ")
    assert "El comercio no marcó el turno como pagado." in aviso["message"]
    assert "La consulta ya está abierta." in aviso["message"]
    consulta = await client.get(
        f"{API}{aviso['link'].replace('/support', '/support/tickets')}", headers=admin
    )
    assert consulta.status_code == 200
    assert consulta.json()["shift_id"] == turno

    assert f"Oído: {aviso['title']}" in await _a_la_casilla(mails)
    [mail] = [m for m in mails.sent if m.subject == f"Oído: {aviso['title']}"]
    # La plata sigue saliendo cuando el cupo del día ya se está recortando.
    assert mail.priority is EmailPriority.IMPORTANTE


# --- Una identidad que frena un turno -----------------------------------------


async def _mandar_documento(client, quien) -> None:
    resp = await client.post(f"{API}/identity/me/document", headers=quien, json=_doc_payload())
    assert resp.status_code == 200, resp.text


@pytest.mark.parametrize("primero_el_documento", [True, False])
async def test_avisa_en_los_dos_ordenes_y_una_vez_por_envio(
    client, session_factory, mails, monkeypatch, primero_el_documento
):
    monkeypatch.setattr(settings, "verificacion_obligatoria", True)
    admin = await make_admin(client, session_factory, "aa_admin7@staffya.com")
    duenio = await comercio(client, "aa_emp7@staffya.com")
    turno = await publicado(client, duenio, en=timedelta(days=2))
    otro = await publicado(client, duenio, en=timedelta(days=4))
    ana, _ = await persona(client, "aa_ana7@staffya.com", "Ana Gomez")

    if primero_el_documento:
        await _mandar_documento(client, ana)
        # Todavía no frena nada: espera su turno en la cola.
        assert await _de_identidad(client, admin) == []
        assert (await postular(client, turno, ana)).status_code == 201
    else:
        assert (await postular(client, turno, ana)).status_code == 201
        assert await _de_identidad(client, admin) == []
        await _mandar_documento(client, ana)

    [aviso] = await _de_identidad(client, admin)
    assert aviso["title"] == "Una identidad frena un turno"
    assert "Ana" not in aviso["message"]

    # Se postula a otro con el mismo documento en revisión: ya se sabe.
    assert (await postular(client, otro, ana)).status_code == 201
    assert len(await _de_identidad(client, admin)) == 1
    assert (await _a_la_casilla(mails)).count("Oído: Una identidad frena un turno") == 1


async def _de_identidad(client, admin) -> list[dict]:
    todos = await avisos(client, admin, "admin_alert")
    return [a for a in todos if a["link"] == "/admin/verificacion"]


async def test_si_el_sello_no_hace_falta_no_frena_a_nadie(
    client, session_factory, mails, monkeypatch
):
    monkeypatch.setattr(settings, "verificacion_obligatoria", False)
    admin = await make_admin(client, session_factory, "aa_admin8@staffya.com")
    duenio = await comercio(client, "aa_emp8@staffya.com")
    turno = await publicado(client, duenio, en=timedelta(days=2))
    ana, _ = await persona(client, "aa_ana8@staffya.com", "Ana Gomez")
    await _mandar_documento(client, ana)
    assert (await postular(client, turno, ana)).status_code == 201
    assert await _de_identidad(client, admin) == []


# --- Nadie cerca --------------------------------------------------------------


async def _sin_gente(client, admin) -> list[dict]:
    return [a for a in await avisos(client, admin, "admin_alert") if "en-vivo" in a["link"]]


async def test_publicar_donde_no_hay_gente_avisa(client, session_factory, mails):
    admin = await make_admin(client, session_factory, "aa_admin9@staffya.com")
    duenio = await comercio(client, "aa_emp9@staffya.com")
    await publicado(client, duenio, en=timedelta(days=2))
    [aviso] = await _sin_gente(client, admin)
    assert aviso["title"] == "No hay gente cerca para Mozo/a"
    assert aviso["message"].startswith("Bar Palermo busca a alguien para ")
    assert aviso["link"] == "/admin/en-vivo?filtro=sin-gente"
    assert await _a_la_casilla(mails) == ["Oído: No hay gente cerca para Mozo/a"]


async def test_con_una_persona_cerca_no_hay_nada_que_avisar(client, session_factory, mails):
    admin = await make_admin(client, session_factory, "aa_admin10@staffya.com")
    duenio = await comercio(client, "aa_emp10@staffya.com")
    await persona(client, "aa_ana10@staffya.com", "Ana Gomez")
    await publicado(client, duenio, en=timedelta(days=2))
    assert await _sin_gente(client, admin) == []
    assert await _a_la_casilla(mails) == []


async def test_de_un_evento_sale_uno_solo_y_dice_que_puestos(client, session_factory, mails):
    admin = await make_admin(client, session_factory, "aa_admin11@staffya.com")
    duenio = await comercio(client, "aa_emp11@staffya.com")
    await persona(client, "aa_ana11@staffya.com", "Ana Gomez")  # sólo de mozo
    empieza = a_las(20, dia=5).replace(tzinfo=None)
    resp = await client.post(
        f"{API}/shifts/events",
        headers=duenio,
        json={
            "name": "Casamiento",
            "city": "Palermo",
            **EN_EL_LOCAL,
            "start_at": empieza.isoformat(),
            "end_at": (empieza + timedelta(hours=6)).isoformat(),
            "roles": [
                {"position": "mozo", "count": 1, "pay_amount": "60000.00"},
                {"position": "bartender", "count": 2, "pay_amount": "70000.00"},
                {"position": "cocinero", "count": 1, "pay_amount": "80000.00"},
            ],
        },
    )
    assert resp.status_code == 201, resp.text
    # El total del evento es de personas distintas, no la suma de los puestos.
    assert resp.json()["notified_count"] == 1
    [aviso] = await _sin_gente(client, admin)
    assert aviso["title"] == "No hay gente cerca para un evento de Bar Palermo"
    assert aviso["message"].endswith("a quién avisarle para: Bartender (2), Cocinero/a.")


async def test_si_cambia_el_puesto_y_tampoco_hay_nadie_vuelve_a_avisar(
    client, session_factory, mails
):
    """El mismo día y el mismo turno, pero ahora falta otra cosa. Reenviar el
    turno igual no avisa de nuevo."""
    admin = await make_admin(client, session_factory, "aa_admin13@staffya.com")
    duenio = await comercio(client, "aa_emp13@staffya.com")
    turno = await publicado(client, duenio, en=timedelta(days=2))
    for puesto in ("cocinero", "cocinero", "bachero"):
        assert (await _editar(client, turno, duenio, position=puesto)).status_code == 200
    assert sorted(a["title"] for a in await _sin_gente(client, admin)) == [
        "No hay gente cerca para Bachero/a",
        "No hay gente cerca para Cocinero/a",
        "No hay gente cerca para Mozo/a",
    ]


async def test_si_la_tanda_la_manda_el_reloj_y_no_hay_nadie_tambien_avisa(
    client, session_factory, mails, monkeypatch
):
    """Una corrección que espera al reloj, y el último llamado de un turno que
    se publicó días antes."""
    monkeypatch.setattr(scheduler, "AsyncSessionLocal", session_factory)
    son(monkeypatch, a_las(15))
    admin = await make_admin(client, session_factory, "aa_admin14@staffya.com")
    duenio = await comercio(client, "aa_emp14@staffya.com")
    await persona(client, "aa_ana14@staffya.com", "Ana Gomez")  # sólo de mozo
    turno = await publicado(client, duenio, en=timedelta(days=4))
    for puesto in ("cocinero", "mozo", "bachero"):
        assert (await _editar(client, turno, duenio, position=puesto)).status_code == 200

    async def titulos() -> list[str]:
        return sorted(a["title"] for a in await _sin_gente(client, admin))

    # De cocina no había nadie, y se supo en el momento. De bacha lo ve el reloj.
    assert await titulos() == ["No hay gente cerca para Cocinero/a"]
    await scheduler.run_escalation_check()
    await scheduler.run_escalation_check()
    de_bacha = "No hay gente cerca para Bachero/a"
    assert await titulos() == [de_bacha, "No hay gente cerca para Cocinero/a"]

    # Sigue sin nadie y faltan menos de 6 horas: es otro día y hay que saberlo.
    await lleva_buscando(
        session_factory,
        monkeypatch,
        turno,
        hace=timedelta(days=3),
        empieza_en=timedelta(hours=5),
        ahora=a_las(15, dia=3),
    )
    await scheduler.run_escalation_check()
    assert await titulos() == [de_bacha, de_bacha, "No hay gente cerca para Cocinero/a"]


async def test_con_alguien_postulado_no_dice_que_no_hay_nadie(
    client, session_factory, mails, monkeypatch
):
    """El aviso sirvió: la administración consiguió a Ana. Desde que se postula,
    el turno deja de figurar sin gente, y el último llamado no lo repite."""
    monkeypatch.setattr(scheduler, "AsyncSessionLocal", session_factory)
    son(monkeypatch, a_las(15))
    admin = await make_admin(client, session_factory, "aa_admin15@staffya.com")
    duenio = await comercio(client, "aa_emp15@staffya.com")
    turno = await publicado(client, duenio, en=timedelta(days=4))
    assert len(await _sin_gente(client, admin)) == 1

    async def sin_gente_en_vivo() -> int:
        en_vivo = await client.get(f"{API}/admin/live-shifts", headers=admin)
        return en_vivo.json()["nobody_near"]

    assert await sin_gente_en_vivo() == 1
    ana, _ = await persona(client, "aa_ana15@staffya.com", "Ana Gomez")
    postulacion = await postular(client, turno, ana)
    assert postulacion.status_code == 201
    assert await sin_gente_en_vivo() == 0

    async def ultimo_llamado(dia: int) -> None:
        await lleva_buscando(
            session_factory,
            monkeypatch,
            turno,
            hace=timedelta(days=dia),
            empieza_en=timedelta(hours=5),
            ahora=a_las(15, dia=dia),
        )
        await scheduler.run_escalation_check()

    await ultimo_llamado(3)
    assert len(await _sin_gente(client, admin)) == 1
    assert await sin_gente_en_vivo() == 0

    # Si se retira ya no queda nadie: eso sí hay que saberlo.
    retiro = await client.post(
        f"{API}/applications/{postulacion.json()['id']}/withdraw", headers=ana
    )
    assert retiro.status_code == 200, retiro.text
    await ultimo_llamado(5)
    assert len(await _sin_gente(client, admin)) == 2
    assert await sin_gente_en_vivo() == 1


async def test_se_baja_la_unica_persona_que_habia_y_avisa(
    client, session_factory, mails, monkeypatch
):
    son(monkeypatch, a_las(15))
    admin = await make_admin(client, session_factory, "aa_admin16@staffya.com")
    duenio = await comercio(client, "aa_emp16@staffya.com")
    ana, perfil = await persona(client, "aa_ana16@staffya.com", "Ana Gomez")
    turno = await confirmado(client, duenio, ana, perfil, en=timedelta(days=2))
    assert await _sin_gente(client, admin) == []

    assert (await accion(client, turno, "worker-cancel", ana)).status_code == 200
    [aviso] = await _sin_gente(client, admin)
    assert aviso["title"] == "No hay gente cerca para Mozo/a"
    # Tampoco al comercio le decimos que ya le avisamos a una persona.
    assert (await ver(client, turno, duenio))["notified_count"] == 0


async def test_si_el_comercio_prefiere_a_otra_persona_y_no_hay_se_sabe(
    client, session_factory, mails, monkeypatch
):
    """«Elegir a otra persona» reabre el turno sin salir a buscar en el momento:
    lo hace el reloj. A quien soltó no se le avisa, y no hay nadie más."""
    monkeypatch.setattr(scheduler, "AsyncSessionLocal", session_factory)
    admin = await make_admin(client, session_factory, "aa_admin17@staffya.com")
    duenio = await comercio(client, "aa_emp17@staffya.com")
    ana, perfil = await persona(client, "aa_ana17@staffya.com", "Ana Gomez")
    turno = await publicado(client, duenio, en=timedelta(days=2))
    assert (await ver(client, turno, duenio))["notified_count"] == 1
    assert (await elegir(client, turno, duenio, perfil)).status_code == 200
    assert (await accion(client, turno, "unassign", duenio)).status_code == 200
    # «Le avisamos a 1 persona» era de la búsqueda anterior.
    assert (await ver(client, turno, duenio))["notified_count"] is None

    await lleva_buscando(session_factory, monkeypatch, turno)
    await scheduler.run_escalation_check()
    assert (await ver(client, turno, duenio))["notified_count"] == 0
    assert len(await _sin_gente(client, admin)) == 1


async def test_de_un_comercio_de_prueba_no_sale(client, session_factory, mails):
    admin = await make_admin(client, session_factory, "aa_admin12@staffya.com")
    duenio = await comercio(client, "aa_emp12@staffya.com")
    await _de_prueba(session_factory, "aa_emp12@staffya.com")
    await publicado(client, duenio, en=timedelta(days=2))
    assert await _sin_gente(client, admin) == []


# --- El mail tiene freno propio -----------------------------------------------


async def test_un_mail_por_hora_y_por_motivo_y_en_la_app_todos(
    client, session_factory, mails, monkeypatch
):
    admin = await make_admin(client, session_factory, "aa_admin13@staffya.com")
    ana, _ = await persona(client, "aa_ana13@staffya.com", "Ana Gomez")
    son_las_9 = a_las(9).astimezone(admin_alerts.now_art().tzinfo)
    monkeypatch.setattr(admin_alerts, "now_art", lambda: son_las_9)
    for i in range(3):
        await _consultar(client, ana, asunto=f"Duda {i}")
    assert len(await avisos(client, admin, "admin_alert")) == 3
    assert len(await _a_la_casilla(mails)) == 1

    # A la hora siguiente vuelve a salir uno; en el día, hasta el tope.
    for hora in range(1, 14):
        monkeypatch.setattr(
            admin_alerts, "now_art", lambda h=hora: son_las_9 + timedelta(hours=h)
        )
        async with session_factory() as session:
            await SqlAlchemyAdminAlerts(session, mails).send(
                AdminAlert(kind=AdminAlertKind.SOPORTE, title="Otra", message="Otra", link="/x")
            )
    assert len(await _a_la_casilla(mails)) == MAILS_POR_DIA[AdminAlertKind.SOPORTE]
    # Otro motivo tiene su propia cuenta.
    async with session_factory() as session:
        await SqlAlchemyAdminAlerts(session, mails).send(
            AdminAlert(kind=AdminAlertKind.NO_COBRO, title="Plata", message="Plata", link="/x")
        )
    assert (await _a_la_casilla(mails))[-1] == "Oído: Plata"


async def test_lo_de_una_cuenta_de_prueba_llega_a_la_app_sin_mail(client, session_factory, mails):
    admin = await make_admin(client, session_factory, "aa_admin14@staffya.com")
    ana, _ = await persona(client, "aa_ana14@staffya.com", "Ana Gomez")
    await _de_prueba(session_factory, "aa_ana14@staffya.com")
    await _consultar(client, ana)
    assert len(await avisos(client, admin, "admin_alert")) == 1
    assert await _a_la_casilla(mails) == []


# --- Nunca rompe lo que la persona estaba haciendo ----------------------------


@pytest.mark.parametrize("que_falla", ["_avisar_en_la_app", "_toca_mail", "_mandar_mail"])
async def test_si_el_aviso_falla_la_consulta_queda_hecha(
    client, session_factory, mails, monkeypatch, que_falla
):
    await make_admin(client, session_factory, "aa_admin15@staffya.com")
    ana, _ = await persona(client, "aa_ana15@staffya.com", "Ana Gomez")

    async def romper(self, *_args):
        # Una consulta mal hecha deja la transacción rota de verdad.
        await self._session.execute(select(UserModel).where(UserModel.id == "no-es-un-id"))

    monkeypatch.setattr(SqlAlchemyAdminAlerts, que_falla, romper)
    consulta = await _consultar(client, ana)
    mia = await client.get(f"{API}/support/tickets/{consulta}", headers=ana)
    assert mia.status_code == 200


async def test_si_falla_se_puede_volver_a_avisar(client, session_factory, mails, monkeypatch):
    """La marca de «ya salió» y los avisos se guardan juntos: una falla a mitad
    de camino no deja la marca puesta sin que nadie se haya enterado."""
    admin = await make_admin(client, session_factory, "aa_admin16@staffya.com")
    alerta = AdminAlert(
        kind=AdminAlertKind.IDENTIDAD,
        title="Una identidad frena un turno",
        message="Revisala.",
        link="/admin/verificacion",
        once=("identidad:prueba", a_las(12).date()),
    )
    bien = SqlAlchemyAdminAlerts._avisar_en_la_app

    async def romper(self, _alert):
        raise RuntimeError("se cortó la base")

    monkeypatch.setattr(SqlAlchemyAdminAlerts, "_avisar_en_la_app", romper)
    async with session_factory() as session:
        await SqlAlchemyAdminAlerts(session, mails).send(alerta)
    assert await avisos(client, admin, "admin_alert") == []

    monkeypatch.setattr(SqlAlchemyAdminAlerts, "_avisar_en_la_app", bien)
    for _ in range(2):
        async with session_factory() as session:
            await SqlAlchemyAdminAlerts(session, mails).send(alerta)
    assert len(await avisos(client, admin, "admin_alert")) == 1
