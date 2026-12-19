"""Pantalla «Servicios» del panel de admin: uso y cupo con semáforo,
vencimientos cargados a mano y mail 30 y 7 días antes (ADR-0030)."""

from datetime import date, datetime, timedelta
from uuid import uuid4

import pytest
from httpx import AsyncClient
from sqlalchemy import select

from app.core.config import settings
from app.core.tz import ARG_TZ, hoy_art
from app.main import app
from app.modules.admin.api.dependencies import get_service_usage_reader
from app.modules.admin.application.servicios import ServiceUsageReader
from app.modules.admin.domain.servicios import (
    CATALOGO,
    Medicion,
    aviso_que_toca,
    peor,
    semaforo_de_uso,
    semaforo_de_vencimiento,
)
from app.modules.admin.infrastructure import expiration_notice
from app.modules.admin.infrastructure.expiration_notice import run_expiration_notices
from app.modules.admin.infrastructure.models import ServiceExpirationModel
from app.modules.notification.domain.email_sender import EmailPriority
from app.modules.notification.infrastructure import quota_watch
from app.modules.notification.infrastructure.fake_email_sender import FakeEmailSender
from app.modules.notification.infrastructure.models import EmailDailyUsageModel
from tests.conftest import auth_headers, make_admin

API = "/api/v1"
HOY = date(2026, 12, 19)
A_LAS_10 = datetime(2026, 12, 19, 10, 0, tzinfo=ARG_TZ)


class _UsoFijo(ServiceUsageReader):
    def __init__(self, mediciones: list[Medicion]) -> None:
        self._mediciones = mediciones

    async def read(self) -> list[Medicion]:
        return self._mediciones


def _medicion(servicio: str, porcentaje: float) -> Medicion:
    return Medicion(servicio, f"Cupo de {servicio}", porcentaje, "dato de prueba", "se corta")


@pytest.fixture
def uso():
    """Fija el uso que ve la pantalla. Devuelve la lista para llenarla."""
    mediciones: list[Medicion] = []
    app.dependency_overrides[get_service_usage_reader] = lambda: _UsoFijo(mediciones)
    yield mediciones
    app.dependency_overrides.pop(get_service_usage_reader, None)


@pytest.fixture(autouse=True)
def limpio(monkeypatch):
    expiration_notice.reset_done_day()
    quota_watch.reset_quota_watch()
    monkeypatch.setattr(settings, "admin_emails", "admin-servicios@oido.test")
    yield
    expiration_notice.reset_done_day()
    quota_watch.reset_quota_watch()


# --- Reglas ---------------------------------------------------------------


def test_el_semaforo_de_uso_corta_donde_cortan_los_mails():
    assert semaforo_de_uso(79.9, 80, 95) == "verde"
    assert semaforo_de_uso(80, 80, 95) == "amarillo"
    assert semaforo_de_uso(94.9, 80, 95) == "amarillo"
    assert semaforo_de_uso(95, 80, 95) == "rojo"
    # Un crítico mal configurado, debajo del aviso, no deja el rojo antes.
    assert semaforo_de_uso(85, 80, 50) == "rojo"
    assert semaforo_de_uso(79, 80, 50) == "verde"


def test_el_peor_semaforo_manda_y_sin_lecturas_no_hay_dato():
    assert peor(["verde", "rojo", "amarillo"]) == "rojo"
    assert peor(["verde", "verde"]) == "verde"
    assert peor([]) == "sin_dato"


def test_que_aviso_toca_segun_los_dias_que_faltan():
    assert aviso_que_toca(HOY + timedelta(days=31), HOY) is None
    assert aviso_que_toca(HOY + timedelta(days=30), HOY) == 30
    assert aviso_que_toca(HOY + timedelta(days=8), HOY) == 30
    assert aviso_que_toca(HOY + timedelta(days=7), HOY) == 7
    assert aviso_que_toca(HOY, HOY) == 7
    assert aviso_que_toca(HOY - timedelta(days=1), HOY) is None
    assert semaforo_de_vencimiento(HOY + timedelta(days=31), HOY) == "verde"
    assert semaforo_de_vencimiento(HOY + timedelta(days=30), HOY) == "amarillo"
    assert semaforo_de_vencimiento(HOY + timedelta(days=7), HOY) == "rojo"
    assert semaforo_de_vencimiento(HOY - timedelta(days=3), HOY) == "rojo"


# --- Pantalla ---------------------------------------------------------------


async def test_solo_la_admin_ve_y_toca_servicios(client: AsyncClient, uso):
    persona = await auth_headers(client, "worker", "srv_persona@test.com")
    cuerpo = {"servicio": "NIC", "concepto": "Dominio", "vence": "2027-06-01"}
    for headers in (persona, {}):
        esperado = 403 if headers else 401
        assert (await client.get(f"{API}/admin/servicios", headers=headers)).status_code == esperado
        assert (
            await client.post(f"{API}/admin/servicios/vencimientos", headers=headers, json=cuerpo)
        ).status_code == esperado
        assert (
            await client.delete(f"{API}/admin/servicios/vencimientos/{uuid4()}", headers=headers)
        ).status_code == esperado


async def test_cada_servicio_sale_con_su_semaforo(client: AsyncClient, session_factory, uso):
    admin = await make_admin(client, session_factory, "srv_admin@test.com")
    uso.extend(
        [
            _medicion("neon", 40),
            _medicion("neon", 96),
            _medicion("resend", 81),
            _medicion("gemini", 0),
        ]
    )
    respuesta = await client.get(f"{API}/admin/servicios", headers=admin)
    assert respuesta.status_code == 200, respuesta.text
    cuerpo = respuesta.json()
    assert (cuerpo["aviso_porcentaje"], cuerpo["critico_porcentaje"]) == (80, 95)
    por_clave = {s["clave"]: s for s in cuerpo["servicios"]}
    # Están todos los del catálogo, también los que no tienen lectura.
    assert list(por_clave) == [s.clave for s in CATALOGO]
    # Neon tiene dos cupos: manda el peor.
    assert por_clave["neon"]["semaforo"] == "rojo"
    assert [m["semaforo"] for m in por_clave["neon"]["mediciones"]] == ["verde", "rojo"]
    assert por_clave["resend"]["semaforo"] == "amarillo"
    assert por_clave["gemini"]["semaforo"] == "verde"
    # Se mide pero ahora no hay lectura: no se pinta de verde.
    assert por_clave["cloudinary"]["semaforo"] == "sin_dato"
    # Cloudflare es pago y se mira en su panel.
    assert por_clave["cloudflare"]["semaforo"] == "a_mano"
    assert "Paid" in por_clave["cloudflare"]["plan"]
    assert por_clave["cloudflare"]["que_mirar"]
    assert cuerpo["vencimientos"] == []


async def test_cargar_corregir_y_borrar_un_vencimiento_queda_en_el_registro(
    client: AsyncClient, session_factory, uso
):
    admin = await make_admin(client, session_factory, "srv_admin2@test.com")
    lejos = (hoy_art() + timedelta(days=200)).isoformat()
    cerca = (hoy_art() + timedelta(days=5)).isoformat()
    creado = await client.post(
        f"{API}/admin/servicios/vencimientos",
        headers=admin,
        json={"servicio": "  NIC Argentina ", "concepto": "Dominio oido.com.ar", "vence": lejos},
    )
    assert creado.status_code == 201, creado.text
    fila = creado.json()
    assert (fila["servicio"], fila["dias"], fila["semaforo"], fila["nota"]) == (
        "NIC Argentina",
        200,
        "verde",
        None,
    )

    editado = await client.put(
        f"{API}/admin/servicios/vencimientos/{fila['id']}",
        headers=admin,
        json={
            "servicio": "NIC Argentina",
            "concepto": "Dominio oido.com.ar",
            "vence": cerca,
            "nota": "Se renueva con la clave fiscal",
        },
    )
    assert editado.status_code == 200, editado.text
    assert (editado.json()["dias"], editado.json()["semaforo"]) == (5, "rojo")

    listado = (await client.get(f"{API}/admin/servicios", headers=admin)).json()["vencimientos"]
    assert [(v["concepto"], v["nota"]) for v in listado] == [
        ("Dominio oido.com.ar", "Se renueva con la clave fiscal")
    ]

    borrado = await client.delete(
        f"{API}/admin/servicios/vencimientos/{fila['id']}", headers=admin
    )
    assert borrado.status_code == 204
    assert (await client.get(f"{API}/admin/servicios", headers=admin)).json()["vencimientos"] == []

    registro = (await client.get(f"{API}/admin/actions", headers=admin)).json()
    assert [(r["action"], r["target_type"]) for r in registro] == [
        ("borrar_vencimiento", "vencimiento"),
        ("editar_vencimiento", "vencimiento"),
        ("cargar_vencimiento", "vencimiento"),
    ]
    assert registro[2]["reason"] == "NIC Argentina: Dominio oido.com.ar"


async def test_lo_que_no_existe_es_404_y_lo_mal_cargado_422(
    client: AsyncClient, session_factory, uso
):
    admin = await make_admin(client, session_factory, "srv_admin3@test.com")
    cuerpo = {"servicio": "NIC", "concepto": "Dominio", "vence": "2027-06-01"}
    url = f"{API}/admin/servicios/vencimientos"
    assert (await client.put(f"{url}/{uuid4()}", headers=admin, json=cuerpo)).status_code == 404
    assert (await client.delete(f"{url}/{uuid4()}", headers=admin)).status_code == 404
    for malo in (
        {**cuerpo, "servicio": "   "},
        {**cuerpo, "concepto": "x" * 121},
        {**cuerpo, "vence": "2206-06-01"},
        {**cuerpo, "vence": "mañana"},
        {**cuerpo, "nota": "x" * 301},
    ):
        assert (await client.post(url, headers=admin, json=malo)).status_code == 422, malo


async def test_los_vencimientos_salen_del_que_vence_antes(
    client: AsyncClient, session_factory, uso
):
    admin = await make_admin(client, session_factory, "srv_admin4@test.com")
    for concepto, dias in (("Tercero", 90), ("Primero", -2), ("Segundo", 20)):
        vence = (hoy_art() + timedelta(days=dias)).isoformat()
        await client.post(
            f"{API}/admin/servicios/vencimientos",
            headers=admin,
            json={"servicio": "X", "concepto": concepto, "vence": vence},
        )
    listado = (await client.get(f"{API}/admin/servicios", headers=admin)).json()["vencimientos"]
    assert [(v["concepto"], v["dias"], v["semaforo"]) for v in listado] == [
        ("Primero", -2, "rojo"),
        ("Segundo", 20, "amarillo"),
        ("Tercero", 90, "verde"),
    ]


# --- Lectura de los mails para el panel ---------------------------------------


async def test_los_mails_de_hoy_se_leen_contra_el_tope_propio(session_factory, monkeypatch):
    monkeypatch.setattr(settings, "email_daily_limit_urgente", 50)
    monkeypatch.setattr(settings, "gemini_daily_limit_asistente", 40)  # el conftest los apaga
    ahora = datetime(2026, 12, 19, 22, 30, tzinfo=ARG_TZ)  # ya es el 20 en UTC
    async with session_factory() as session:
        session.add(EmailDailyUsageModel(day=date(2026, 12, 19), sent=49, notified=0))
        session.add(EmailDailyUsageModel(day=date(2026, 12, 20), sent=20, notified=0))
        await session.commit()
    lecturas = await quota_watch.lecturas_para_panel(
        sessions=session_factory, now=ahora, externos=()
    )
    por_servicio = {lectura.servicio: lectura for lectura in lecturas}
    assert por_servicio["resend"].porcentaje == 40
    assert "20 de 50" in por_servicio["resend"].detalle
    # Gemini sin llamadas hoy se muestra en cero, no desaparece.
    assert por_servicio["gemini"].porcentaje == 0

    # Sin ningún tope de Gemini configurado no hay cupo que mostrar.
    monkeypatch.setattr(settings, "gemini_daily_limit_asistente", 0)
    lecturas = await quota_watch.lecturas_para_panel(
        sessions=session_factory, now=ahora, externos=()
    )
    assert "gemini" not in {lectura.servicio for lectura in lecturas}


async def test_lo_que_sale_a_la_red_se_lee_una_vez_cada_diez_minutos(session_factory):
    veces = 0

    async def externo(ahora):
        nonlocal veces
        veces += 1
        return quota_watch.Lectura("cloudinary", "Cloudinary", 10.0, "x", ahora.date(), "se corta")

    for minutos in (0, 5, 9, 11):
        await quota_watch.lecturas_para_panel(
            sessions=session_factory, now=A_LAS_10 + timedelta(minutes=minutos), externos=(externo,)
        )
    assert veces == 2


# --- Mail de vencimientos -----------------------------------------------------


async def _cargar(session_factory, concepto: str, vence: date, nota: str | None = None):
    async with session_factory() as session:
        fila = ServiceExpirationModel(
            id=uuid4(), service="NIC Argentina", concept=concepto, expires_on=vence, note=nota
        )
        session.add(fila)
        await session.commit()
        return fila.id


async def _pasada(session_factory, sender, now=A_LAS_10):
    expiration_notice.reset_done_day()  # como si fuera un proceso nuevo
    return await run_expiration_notices(email_sender=sender, sessions=session_factory, now=now)


async def test_avisa_a_los_30_y_a_los_7_dias_una_vez_cada_uno(session_factory):
    sender = FakeEmailSender()
    await _cargar(
        session_factory, "Dominio <oido>", HOY + timedelta(days=30), "Renovar con tarjeta"
    )
    await _cargar(session_factory, "Algo lejano", HOY + timedelta(days=90))

    await _pasada(session_factory, sender)
    await _pasada(session_factory, sender)  # reinicio el mismo día
    assert len(sender.sent) == 1
    mail = sender.sent[0]
    assert mail.to == "admin-servicios@oido.test"
    assert mail.subject == "Oído: Dominio <oido> vence en 30 días"
    assert "Dominio &lt;oido&gt;" in mail.html and "18/01/2027" in mail.html
    assert "Renovar con tarjeta" in mail.html and "Algo lejano" not in mail.html
    assert mail.priority is EmailPriority.IMPORTANTE

    # Entre los 30 y los 7 no insiste.
    for dias in (1, 10, 22):
        await _pasada(session_factory, sender, A_LAS_10 + timedelta(days=dias))
    assert len(sender.sent) == 1

    await _pasada(session_factory, sender, A_LAS_10 + timedelta(days=23))
    await _pasada(session_factory, sender, A_LAS_10 + timedelta(days=24))
    assert len(sender.sent) == 2
    assert sender.sent[1].subject == "Oído: Dominio <oido> vence en 7 días"
    assert sender.sent[1].priority is EmailPriority.URGENTE

    # Ya vencido no avisa más.
    await _pasada(session_factory, sender, A_LAS_10 + timedelta(days=31))
    assert len(sender.sent) == 2


async def test_varios_van_en_un_mail_y_lo_cargado_tarde_recibe_solo_el_de_7(session_factory):
    sender = FakeEmailSender()
    await _cargar(session_factory, "Prueba gratis", HOY + timedelta(days=3))
    await _cargar(session_factory, "Dominio", HOY + timedelta(days=25))
    await _cargar(session_factory, "Hoy mismo", HOY)
    await _pasada(session_factory, sender)
    assert len(sender.sent) == 1
    assert sender.sent[0].subject == "Oído: Hoy mismo vence hoy (y 2 más)"
    assert sender.sent[0].priority is EmailPriority.URGENTE
    # Al día siguiente ninguno repite.
    await _pasada(session_factory, sender, A_LAS_10 + timedelta(days=1))
    assert len(sender.sent) == 1


async def test_cambiarle_la_fecha_lo_vuelve_a_avisar(session_factory):
    sender = FakeEmailSender()
    fila_id = await _cargar(session_factory, "Dominio", HOY + timedelta(days=5))
    await _pasada(session_factory, sender)
    async with session_factory() as session:
        fila = await session.get(ServiceExpirationModel, fila_id)
        fila.expires_on = HOY + timedelta(days=366)
        await session.commit()
    un_anio = A_LAS_10 + timedelta(days=336)  # faltan 30 para la fecha nueva
    await _pasada(session_factory, sender, un_anio)
    assert [m.subject for m in sender.sent] == [
        "Oído: Dominio vence en 5 días",
        "Oído: Dominio vence en 30 días",
    ]


async def test_antes_de_las_9_espera_y_sin_admins_no_gasta_la_marca(session_factory, monkeypatch):
    sender = FakeEmailSender()
    await _cargar(session_factory, "Dominio", HOY + timedelta(days=7))
    temprano = datetime(2026, 12, 19, 8, 0, tzinfo=ARG_TZ)
    proxima = await _pasada(session_factory, sender, temprano)
    assert sender.sent == []
    assert proxima == datetime(2026, 12, 19, 12, 0)  # las 9 de Argentina, en UTC

    monkeypatch.setattr(settings, "admin_emails", "")
    await _pasada(session_factory, sender)
    assert sender.sent == []
    monkeypatch.setattr(settings, "admin_emails", "admin-servicios@oido.test")
    await _pasada(session_factory, sender)
    assert len(sender.sent) == 1


async def test_el_mismo_proceso_no_vuelve_a_la_base_en_el_dia(session_factory):
    sender = FakeEmailSender()
    await _cargar(session_factory, "Dominio", HOY + timedelta(days=7))
    await _pasada(session_factory, sender)

    def sin_base():
        raise AssertionError("no tenía que abrir una sesión")

    proxima = await run_expiration_notices(email_sender=sender, sessions=sin_base, now=A_LAS_10)
    assert proxima == datetime(2026, 12, 20, 12, 0)
    async with session_factory() as session:
        assert len((await session.scalars(select(ServiceExpirationModel))).all()) == 1


async def test_si_el_mail_no_sale_no_queda_como_avisado(session_factory):
    sender = FakeEmailSender(provider_down=True)
    await _cargar(session_factory, "Dominio", HOY + timedelta(days=30))
    proxima = await run_expiration_notices(
        email_sender=sender, sessions=session_factory, now=A_LAS_10
    )
    assert sender.sent == []
    assert proxima == datetime(2026, 12, 19, 14, 0)  # reintenta en una hora
    # El mismo proceso, una hora después y con el proveedor de vuelta.
    sender.provider_down = False
    await run_expiration_notices(
        email_sender=sender, sessions=session_factory, now=A_LAS_10 + timedelta(hours=1)
    )
    assert [m.subject for m in sender.sent] == ["Oído: Dominio vence en 30 días"]
    await _pasada(session_factory, sender, A_LAS_10 + timedelta(hours=2))
    assert len(sender.sent) == 1


async def test_una_lectura_que_falla_se_reintenta_al_minuto(session_factory):
    veces = 0

    async def a_veces(ahora):
        nonlocal veces
        veces += 1
        if veces == 1:
            raise RuntimeError("no contesta")
        return quota_watch.Lectura("cloudinary", "Cloudinary", 10.0, "x", ahora.date(), "se corta")

    async def leer(minutos):
        lecturas = await quota_watch.lecturas_para_panel(
            sessions=session_factory, now=A_LAS_10 + timedelta(minutes=minutos), externos=(a_veces,)
        )
        return "cloudinary" in {lectura.servicio for lectura in lecturas}

    assert await leer(0) is False
    assert await leer(0.5) is False  # todavía no reintenta
    assert await leer(1) is True
    assert veces == 2
