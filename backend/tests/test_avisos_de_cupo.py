"""Aviso a la admin cuando un servicio externo se acerca a su cupo (ADR-0030)."""

from datetime import UTC, date, datetime, timedelta

import httpx
import pytest
from sqlalchemy import select

from app.core import gemini
from app.core.config import settings
from app.core.tz import ARG_TZ
from app.modules.notification.domain.email_sender import EmailPriority
from app.modules.notification.infrastructure import quota_watch
from app.modules.notification.infrastructure.fake_email_sender import FakeEmailSender
from app.modules.notification.infrastructure.models import DailyNoticeModel
from app.modules.notification.infrastructure.quota_watch import Lectura, run_quota_watch

AHORA = datetime(2026, 12, 18, 10, 0, tzinfo=ARG_TZ)


@pytest.fixture(autouse=True)
def limpio(monkeypatch):
    quota_watch.reset_quota_watch()
    gemini.reset_gemini_daily_usage()
    monkeypatch.setattr(settings, "admin_emails", "admin-cupos@oido.test")
    yield
    quota_watch.reset_quota_watch()
    gemini.reset_gemini_daily_usage()
    gemini.set_gemini_threshold_listener(None)


def _lector(porcentaje: float, servicio: str = "prueba", periodo: date | None = None):
    async def leer(ahora: datetime) -> Lectura:
        return Lectura(
            servicio=servicio,
            nombre=f"Servicio {servicio} (de prueba)",
            porcentaje=porcentaje,
            detalle="dato de prueba",
            periodo=periodo or ahora.date().replace(day=1),
            al_tope="se corta",
        )

    return leer


async def _pasada(session_factory, sender, *, externos=(), frecuentes=(), now=AHORA):
    return await run_quota_watch(
        email_sender=sender,
        sessions=session_factory,
        now=now,
        frecuentes=frecuentes,
        externos=externos,
    )


async def test_debajo_del_umbral_no_sale_nada(session_factory):
    sender = FakeEmailSender()
    await _pasada(session_factory, sender, externos=(_lector(79.9),))
    assert sender.sent == []


async def test_al_pasar_el_80_sale_un_solo_mail_urgente(session_factory):
    sender = FakeEmailSender()
    await _pasada(session_factory, sender, frecuentes=(_lector(82),))
    await _pasada(session_factory, sender, frecuentes=(_lector(85),))
    assert len(sender.sent) == 1
    mail = sender.sent[0]
    assert mail.to == "admin-cupos@oido.test"
    assert mail.priority is EmailPriority.URGENTE
    assert "82 %" in mail.subject and "Servicio prueba" in mail.subject
    assert "se corta" in mail.html


async def test_al_pasar_el_95_sale_un_segundo_mail_y_ninguno_mas(session_factory):
    sender = FakeEmailSender()
    await _pasada(session_factory, sender, frecuentes=(_lector(81),))
    await _pasada(session_factory, sender, frecuentes=(_lector(96),))
    await _pasada(session_factory, sender, frecuentes=(_lector(99),))
    assert [("81 %" in m.subject, "96 %" in m.subject) for m in sender.sent] == [
        (True, False),
        (False, True),
    ]


async def test_si_arranca_ya_critico_sale_uno_solo_aunque_despues_baje(session_factory):
    sender = FakeEmailSender()
    await _pasada(session_factory, sender, frecuentes=(_lector(97),))
    await _pasada(session_factory, sender, frecuentes=(_lector(85),))
    assert len(sender.sent) == 1


async def test_el_reinicio_del_backend_no_repite_el_aviso(session_factory):
    sender = FakeEmailSender()
    await _pasada(session_factory, sender, frecuentes=(_lector(90),))
    quota_watch.reset_quota_watch()  # proceso nuevo: sólo queda la base
    await _pasada(session_factory, sender, frecuentes=(_lector(91),))
    assert len(sender.sent) == 1
    async with session_factory() as session:
        filas = (await session.scalars(select(DailyNoticeModel.name))).all()
    assert filas == ["cupo:prueba:80"]


async def test_en_el_periodo_siguiente_vuelve_a_avisar(session_factory):
    sender = FakeEmailSender()
    await _pasada(session_factory, sender, frecuentes=(_lector(90),))
    enero = AHORA + timedelta(days=20)
    await _pasada(session_factory, sender, frecuentes=(_lector(90),), now=enero)
    assert len(sender.sent) == 2


async def test_varios_servicios_van_en_un_mismo_mail(session_factory):
    sender = FakeEmailSender()
    await _pasada(
        session_factory,
        sender,
        frecuentes=(_lector(83, "uno"), _lector(40, "dos"), _lector(91, "tres")),
    )
    assert len(sender.sent) == 1
    html = sender.sent[0].html
    assert "Servicio uno" in html and "Servicio tres" in html and "Servicio dos" not in html
    assert "91 %" in sender.sent[0].subject


async def test_un_lector_que_falla_no_frena_a_los_otros(session_factory):
    async def roto(ahora):
        raise httpx.ConnectError("sin red")

    sender = FakeEmailSender()
    await _pasada(session_factory, sender, externos=(roto, _lector(88)))
    assert len(sender.sent) == 1


async def test_los_externos_se_leen_cada_6_horas_y_los_frecuentes_siempre(session_factory):
    llamadas = {"externo": 0, "frecuente": 0}

    def contar(clave):
        async def leer(ahora):
            llamadas[clave] += 1
            return None

        return leer

    sender = FakeEmailSender()
    kwargs = dict(externos=(contar("externo"),), frecuentes=(contar("frecuente"),))
    proxima = await _pasada(session_factory, sender, **kwargs)
    await _pasada(session_factory, sender, now=AHORA + timedelta(hours=1), **kwargs)
    assert llamadas == {"externo": 1, "frecuente": 2}
    assert proxima == datetime(2026, 12, 18, 19, 0)  # 16:00 ART, en UTC sin zona
    await _pasada(session_factory, sender, now=AHORA + timedelta(hours=6), **kwargs)
    assert llamadas["externo"] == 2


async def test_sin_admins_no_manda_ni_rompe(session_factory, monkeypatch):
    monkeypatch.setattr(settings, "admin_emails", "")
    sender = FakeEmailSender()
    await _pasada(session_factory, sender, frecuentes=(_lector(99),))
    assert sender.sent == []


async def test_el_resumen_para_el_mail_diario(session_factory):
    assert quota_watch.resumen_de_cupos_html() == ""
    await _pasada(session_factory, FakeEmailSender(), frecuentes=(_lector(12, "uno"),))
    assert "Servicio uno (de prueba) 12 %" in quota_watch.resumen_de_cupos_html()


# --- Lectores -------------------------------------------------------------------


async def test_gemini_avisa_por_la_funcion_mas_cerca_del_tope(monkeypatch):
    monkeypatch.setattr(settings, "gemini_daily_limit_soporte", 10)
    monkeypatch.setattr(settings, "gemini_daily_limit_parse_text", 100)
    despertares = []
    gemini.set_gemini_threshold_listener(lambda: despertares.append(1))
    assert await quota_watch.leer_gemini(AHORA) is None
    gemini._reserve_daily_call("parse_text")
    for _ in range(7):
        gemini._reserve_daily_call("soporte")
    assert despertares == []
    gemini._reserve_daily_call("soporte")  # la 8.ª de 10: cruza el 80 %
    gemini._reserve_daily_call("soporte")
    assert despertares == [1]
    gemini._reserve_daily_call("soporte")  # la 10.ª: cruza el 95 %
    assert despertares == [1, 1]
    gemini._daily_usage["soporte"] = (gemini._daily_usage["soporte"][0], 9)
    lectura = await quota_watch.leer_gemini(gemini.now_art())
    assert lectura.porcentaje == 90 and "soporte" in lectura.detalle


def _cliente_falso(monkeypatch, respuesta):
    pedidos = []

    def handler(request: httpx.Request) -> httpx.Response:
        pedidos.append(request)
        return respuesta

    real = httpx.AsyncClient
    monkeypatch.setattr(
        quota_watch.httpx,
        "AsyncClient",
        lambda **kwargs: real(transport=httpx.MockTransport(handler), **kwargs),
    )
    return pedidos


async def test_cloudinary_lee_el_porcentaje_de_creditos(monkeypatch):
    assert await quota_watch.leer_cloudinary(AHORA) is None  # sin credenciales
    monkeypatch.setattr(settings, "cloudinary_cloud_name", "nube")
    monkeypatch.setattr(settings, "cloudinary_api_key", "k")
    monkeypatch.setattr(settings, "cloudinary_api_secret", "s")
    pedidos = _cliente_falso(
        monkeypatch,
        httpx.Response(200, json={"credits": {"usage": 21.5, "limit": 25, "used_percent": 86}}),
    )
    lectura = await quota_watch.leer_cloudinary(AHORA)
    assert lectura.porcentaje == 86 and lectura.periodo == date(2026, 12, 1)
    assert pedidos[0].url.path == "/v1_1/nube/usage"
    assert pedidos[0].headers["authorization"].startswith("Basic ")


async def test_neon_computo_solo_con_clave_y_en_horas(monkeypatch):
    assert await quota_watch.leer_neon_computo(AHORA) is None  # sin clave no se mira
    monkeypatch.setattr(settings, "neon_api_key", "clave")
    monkeypatch.setattr(settings, "neon_project_id", "proyecto-1")
    pedidos = _cliente_falso(
        monkeypatch,
        httpx.Response(
            200,
            json={
                "project": {
                    "compute_time_seconds": 306000,
                    "consumption_period_start": "2026-12-10T00:00:00Z",
                }
            },
        ),
    )
    lectura = await quota_watch.leer_neon_computo(AHORA)
    assert lectura.porcentaje == 85  # 85 horas de 100
    assert lectura.periodo == date(2026, 12, 10)  # el período que informa Neon
    assert pedidos[0].url.path == "/api/v2/projects/proyecto-1"
    assert pedidos[0].headers["authorization"] == "Bearer clave"


async def test_un_servicio_caido_no_tira_la_pasada(session_factory, monkeypatch):
    monkeypatch.setattr(settings, "neon_api_key", "clave")
    monkeypatch.setattr(settings, "neon_project_id", "proyecto-1")
    _cliente_falso(monkeypatch, httpx.Response(500))
    sender = FakeEmailSender()
    await _pasada(session_factory, sender, externos=(quota_watch.leer_neon_computo,))
    assert sender.sent == []


async def test_si_la_base_falla_al_marcar_uno_el_otro_igual_sale(session_factory, monkeypatch):
    real = quota_watch._marcar
    fallas = {"quedan": 1}

    async def marcar(sessions, nombre, periodo):
        if ":b:" in nombre and fallas["quedan"]:
            fallas["quedan"] -= 1
            raise RuntimeError("base caída")
        return await real(sessions, nombre, periodo)

    monkeypatch.setattr(quota_watch, "_marcar", marcar)
    sender = FakeEmailSender()
    lectores = (_lector(90, "a"), _lector(90, "b"))
    await _pasada(session_factory, sender, frecuentes=lectores)
    await _pasada(session_factory, sender, frecuentes=lectores)
    assert ["Servicio a" in m.subject for m in sender.sent] == [True, False]
    assert "Servicio b" in sender.sent[1].subject


async def test_sin_admins_la_marca_no_se_gasta(session_factory, monkeypatch):
    monkeypatch.setattr(settings, "admin_emails", "")
    sender = FakeEmailSender()
    await _pasada(session_factory, sender, frecuentes=(_lector(90),))
    monkeypatch.setattr(settings, "admin_emails", "admin-cupos@oido.test")
    await _pasada(session_factory, sender, frecuentes=(_lector(90),))
    assert len(sender.sent) == 1


# --- Un mail que no sale no deja el aviso por dado (auditoría previa a la beta) ---


async def _filas(session_factory) -> set[str]:
    async with session_factory() as session:
        return set((await session.execute(select(DailyNoticeModel.name))).scalars())


async def _marcas(session_factory) -> set[str]:
    """Los avisos que quedaron por dados (sin las filas de intentos fallidos)."""
    return {nombre for nombre in await _filas(session_factory) if ":fallo:" not in nombre}


async def _fallos(session_factory) -> set[str]:
    return {nombre for nombre in await _filas(session_factory) if ":fallo:" in nombre}


def _utc(momento: datetime) -> datetime:
    return momento.astimezone(UTC).replace(tzinfo=None)


async def test_si_el_mail_no_sale_el_aviso_no_queda_dado_y_se_reintenta_en_una_hora(
    session_factory,
):
    """La marca «ya avisé» vale todo el período (un mes): si justo ese mail
    no salía (proveedor caído, cupo de mails gastado), nadie se enteraba de
    que Neon o Cloudinary llegaban a su tope."""
    caido = FakeEmailSender(provider_down=True)
    proxima = await _pasada(session_factory, caido, frecuentes=(_lector(82),))
    assert caido.sent == []
    assert await _marcas(session_factory) == set()
    assert proxima == _utc(AHORA + timedelta(hours=1))

    # Antes de la hora no se insiste: el reloj pasa seguido cuando hay
    # movimiento, y cada intento es una espera al proveedor.
    antes = AHORA + timedelta(minutes=10)
    proxima = await _pasada(session_factory, caido, frecuentes=(_lector(82),), now=antes)
    assert len(caido.down_attempts) == 1
    assert proxima == _utc(AHORA + timedelta(hours=1))

    # A la hora, con el proveedor de vuelta, sale.
    sender = FakeEmailSender()
    despues = AHORA + timedelta(hours=1)
    await _pasada(session_factory, sender, frecuentes=(_lector(82),), now=despues)
    assert len(sender.sent) == 1
    assert await _marcas(session_factory) == {"cupo:prueba:80"}


async def test_el_reintento_no_se_pierde_si_el_servidor_se_reinicia(session_factory):
    sin_cupo = FakeEmailSender(blocked={EmailPriority.URGENTE})
    await _pasada(session_factory, sin_cupo, frecuentes=(_lector(82),))
    assert sin_cupo.sent == []

    quota_watch.reset_quota_watch()  # proceso nuevo: sólo queda lo de la base
    sender = FakeEmailSender()
    await _pasada(
        session_factory, sender, frecuentes=(_lector(82),), now=AHORA + timedelta(minutes=5)
    )
    assert len(sender.sent) == 1


async def test_con_el_del_80_ya_dado_si_falla_el_del_95_se_reintenta_solo_ese(session_factory):
    sender = FakeEmailSender()
    await _pasada(session_factory, sender, frecuentes=(_lector(82),))
    assert len(sender.sent) == 1

    sender.provider_down = True
    await _pasada(
        session_factory, sender, frecuentes=(_lector(96),), now=AHORA + timedelta(minutes=5)
    )
    assert len(sender.sent) == 1
    assert await _marcas(session_factory) == {"cupo:prueba:80"}

    sender.provider_down = False
    await _pasada(
        session_factory,
        sender,
        frecuentes=(_lector(96),),
        now=AHORA + timedelta(hours=1, minutes=5),
    )
    assert len(sender.sent) == 2
    assert "96 %" in sender.sent[1].subject
    assert await _marcas(session_factory) == {"cupo:prueba:80", "cupo:prueba:95"}


async def test_si_le_llega_a_una_sola_admin_el_aviso_queda_dado(session_factory, monkeypatch):
    monkeypatch.setattr(settings, "admin_emails", "una@oido.test,otra@oido.test")
    sender = FakeEmailSender(rejected={"otra@oido.test"})
    proxima = await _pasada(session_factory, sender, frecuentes=(_lector(82),))
    assert [mail.to for mail in sender.sent] == ["una@oido.test"]
    assert await _marcas(session_factory) == {"cupo:prueba:80"}
    assert proxima == _utc(AHORA + quota_watch.EXTERNAL_EVERY)


async def test_sin_proveedor_de_mails_no_se_reintenta_sin_fin(session_factory, monkeypatch):
    """Sin clave del proveedor el mail nunca va a salir: la marca queda, como
    antes, y no se vuelve a probar cada hora."""
    monkeypatch.setattr(settings, "resend_api_key", "")
    proxima = await run_quota_watch(
        sessions=session_factory, now=AHORA, frecuentes=(_lector(82),), externos=()
    )
    assert await _marcas(session_factory) == {"cupo:prueba:80"}
    assert proxima == _utc(AHORA + quota_watch.EXTERNAL_EVERY)


async def test_tras_tres_fallos_en_el_dia_no_se_insiste_hasta_manana(session_factory):
    """Cada intento que llega al proveedor ocupa un lugar del cupo de mails
    aunque falle. Un fallo que no se arregla solo (una dirección de admin mal
    escrita) no puede comerse el cupo de las confirmaciones: tres intentos
    por día, anotados en la base para que valga entre reinicios."""
    caido = FakeEmailSender(provider_down=True)
    for horas in range(3):
        proxima = await _pasada(
            session_factory, caido, frecuentes=(_lector(82),), now=AHORA + timedelta(hours=horas)
        )
    assert len(caido.down_attempts) == 3
    assert await _fallos(session_factory) == {"cupo:fallo:1", "cupo:fallo:2", "cupo:fallo:3"}
    assert await _marcas(session_factory) == set()
    # Lo próximo que pide es mirar los servicios; el aviso, recién mañana.
    assert proxima == _utc(AHORA + quota_watch.EXTERNAL_EVERY)

    # Ni a la hora siguiente ni después de un reinicio se vuelve a probar hoy.
    await _pasada(
        session_factory, caido, frecuentes=(_lector(82),), now=AHORA + timedelta(hours=3)
    )
    quota_watch.reset_quota_watch()
    await _pasada(
        session_factory, caido, frecuentes=(_lector(82),), now=AHORA + timedelta(hours=4)
    )
    assert len(caido.down_attempts) == 3
    assert "cupo:prueba:80" not in await _marcas(session_factory)

    # Al día siguiente, con el proveedor de vuelta, sale.
    sender = FakeEmailSender()
    await _pasada(
        session_factory, sender, frecuentes=(_lector(82),), now=AHORA + timedelta(days=1)
    )
    assert len(sender.sent) == 1
    assert "cupo:prueba:80" in await _marcas(session_factory)
