"""Aviso a la admin cuando un servicio externo se acerca a su cupo (ADR-0030).

Todo corre en planes gratis o de precio fijo y la regla es no pasarse: al
llegar al tope, cada servicio corta (la base se suspende, las subidas se
rechazan, el asistente deja de contestar). Sin aviso previo, la admin se
entera cuando ya se cortó. Este chequeo mira el uso y manda un mail al pasar
el 80 % y otro al pasar el 95 %, una sola vez por servicio y por período,
para decidir con tiempo si se sube de plan.

Qué mira:

- **Gemini**: las llamadas de hoy contra el tope diario propio de cada
  función. La cuenta vive en la memoria del proceso (`core/gemini.py`), así
  que tras un reinicio empieza de cero y puede avisar tarde.
- **Cloudinary**: el porcentaje de créditos del mes, de su API de uso.
- **Neon, espacio**: el tamaño de la base contra el tope del plan.
- **Neon, cómputo**: las horas de cómputo del mes, de la API de Neon. Sólo si
  están `NEON_API_KEY` y `NEON_PROJECT_ID`; sin ellas no se mira.

Los mails tienen su propio tope y aviso (`email_quota.py`).

Es un chequeo del planificador (`shift/application/scheduler.py`), con su
mismo contrato. Gemini se mira en cada pasada (es memoria, no cuesta nada);
los que salen a la red o a la base, cada 6 horas, que es el latido del
planificador: no agrega despertares de la base.
"""

import logging
from collections.abc import Awaitable, Callable, Sequence
from dataclasses import dataclass
from datetime import UTC, date, datetime, timedelta
from html import escape

import httpx
from sqlalchemy import select, text
from sqlalchemy.exc import IntegrityError
from sqlalchemy.ext.asyncio import AsyncSession, async_sessionmaker

from app.core import gemini
from app.core.config import settings
from app.core.database import AsyncSessionLocal
from app.core.tz import now_art
from app.modules.notification.api.dependencies import get_email_sender
from app.modules.notification.domain.email_sender import EmailPriority, EmailSender
from app.modules.notification.infrastructure.models import (
    DailyNoticeModel,
    EmailDailyUsageModel,
)

logger = logging.getLogger(__name__)

EXTERNAL_EVERY = timedelta(hours=6)
HTTP_TIMEOUT = 10.0


@dataclass(frozen=True)
class Lectura:
    """Cuánto lleva usado un servicio en su período."""

    servicio: str  # clave estable, entra en el nombre del aviso
    nombre: str  # como se lo nombra a la admin
    porcentaje: float
    detalle: str
    periodo: date  # inicio del período: el aviso sale una vez por período
    al_tope: str  # qué pasa si llega al 100 %


Lector = Callable[[datetime], Awaitable[Lectura | None]]

# Estado del proceso. Las filas de `daily_notices` son las que mandan entre
# reinicios; esto sólo evita trabajo repetido.
_next_external: datetime | None = None
_externas: list[Lectura] = []
_ultimas: list[Lectura] = []
_ya_avisado: set[tuple[str, date]] = set()


def reset_quota_watch() -> None:
    """Para las pruebas."""
    global _next_external, _panel_externas
    _next_external = None
    _panel_externas = None
    _externas.clear()
    _ultimas.clear()
    _ya_avisado.clear()


def _naive_utc(value: datetime) -> datetime:
    return value.astimezone(UTC).replace(tzinfo=None)


def _niveles() -> tuple[int, int]:
    aviso = settings.quota_alert_percent
    critico = max(settings.quota_alert_percent_critical, aviso)
    return aviso, critico


# --- Lectores -----------------------------------------------------------


def _modelos_en_uso() -> str:
    """«modelo X» o «modelo X, reserva Y, Z», para el detalle de la fila."""
    principal, reserva = gemini.gemini_models_in_use()
    texto = f"modelo {principal}"
    return texto + (f", reserva {', '.join(reserva)}" if reserva else "")


async def leer_gemini(ahora: datetime) -> Lectura | None:
    uso = gemini.gemini_daily_usage()
    if not uso:
        return None
    # Manda la función más cerca de su tope: agotar una no apaga las otras,
    # pero cualquiera que se corte es algo que alguien deja de poder usar.
    funcion, (usadas, tope) = max(uso.items(), key=lambda par: par[1][0] / par[1][1])
    return Lectura(
        servicio="gemini",
        nombre="Gemini (asistente y «describí el turno»)",
        porcentaje=100 * usadas / tope,
        detalle=f"{usadas} de {tope} llamadas de hoy en «{funcion}» ({_modelos_en_uso()})",
        periodo=ahora.date(),
        al_tope="esa función deja de contestar hasta mañana; no cobra",
    )


async def leer_cloudinary(ahora: datetime) -> Lectura | None:
    cloud = settings.cloudinary_cloud_name
    if not (cloud and settings.cloudinary_api_key and settings.cloudinary_api_secret):
        return None
    async with httpx.AsyncClient(timeout=HTTP_TIMEOUT) as client:
        response = await client.get(
            f"https://api.cloudinary.com/v1_1/{cloud}/usage",
            auth=(settings.cloudinary_api_key, settings.cloudinary_api_secret),
        )
    response.raise_for_status()
    credits = response.json().get("credits") or {}
    porcentaje = credits.get("used_percent")
    if porcentaje is None:
        logger.warning("cupos.cloudinary.sin_dato")
        return None
    return Lectura(
        servicio="cloudinary",
        nombre="Cloudinary (fotos, DNI, selfies y CV)",
        porcentaje=float(porcentaje),
        detalle=f"{credits.get('usage', '?')} de {credits.get('limit', '?')} créditos del mes",
        periodo=ahora.date().replace(day=1),
        al_tope="se rechazan las subidas hasta el mes que viene; no cobra",
    )


def leer_neon_espacio(
    sessions: async_sessionmaker[AsyncSession],
) -> Lector:
    async def leer(ahora: datetime) -> Lectura | None:
        tope_mb = settings.neon_storage_limit_mb
        if tope_mb <= 0:
            return None
        async with sessions() as session:
            usados = await session.scalar(text("select pg_database_size(current_database())"))
        usados_mb = int(usados or 0) / (1024 * 1024)
        return Lectura(
            servicio="neon_espacio",
            nombre="Neon, espacio de la base",
            porcentaje=100 * usados_mb / tope_mb,
            detalle=f"{usados_mb:.0f} de {tope_mb} MB",
            periodo=ahora.date().replace(day=1),
            al_tope="la base deja de aceptar datos nuevos",
        )

    return leer


async def leer_neon_computo(ahora: datetime) -> Lectura | None:
    tope_horas = settings.neon_compute_limit_cu_hours
    if not (settings.neon_api_key and settings.neon_project_id) or tope_horas <= 0:
        return None
    async with httpx.AsyncClient(timeout=HTTP_TIMEOUT) as client:
        response = await client.get(
            f"https://console.neon.tech/api/v2/projects/{settings.neon_project_id}",
            headers={"Authorization": f"Bearer {settings.neon_api_key}"},
        )
    response.raise_for_status()
    project = response.json().get("project") or {}
    segundos = project.get("compute_time_seconds")
    if segundos is None:
        logger.warning("cupos.neon.sin_dato")
        return None
    horas = float(segundos) / 3600
    # El período es el que informa Neon, que puede no ser el mes calendario.
    periodo = ahora.date().replace(day=1)
    inicio = project.get("consumption_period_start")
    if isinstance(inicio, str):
        try:
            periodo = date.fromisoformat(inicio[:10])
        except ValueError:
            pass
    return Lectura(
        servicio="neon_computo",
        nombre="Neon, horas de cómputo de la base",
        porcentaje=100 * horas / tope_horas,
        detalle=f"{horas:.1f} de {tope_horas} horas de cómputo del mes",
        periodo=periodo,
        al_tope="la base se suspende y la app deja de andar hasta el mes que viene; no cobra",
    )


def leer_mails(sessions: async_sessionmaker[AsyncSession]) -> Lector:
    """Los mails de hoy contra el tope propio más alto (el de lo urgente).
    Sólo para el panel: el aviso de los mails lo da `email_quota.py`."""

    async def leer(ahora: datetime) -> Lectura | None:
        tope = settings.email_daily_limit_urgente
        if tope <= 0:
            return None
        hoy_utc = ahora.astimezone(UTC).date()
        async with sessions() as session:
            enviados = await session.scalar(
                select(EmailDailyUsageModel.sent).where(EmailDailyUsageModel.day == hoy_utc)
            )
        return Lectura(
            servicio="resend",
            nombre="Mails de hoy",
            porcentaje=100 * int(enviados or 0) / tope,
            detalle=f"{int(enviados or 0)} de {tope} mails de hoy (tope propio)",
            periodo=hoy_utc,
            al_tope="dejan de salir los mails hasta mañana, primero los menos urgentes; no cobra",
        )

    return leer


# --- Panel ---------------------------------------------------------------


async def leer_gemini_para_panel(ahora: datetime) -> Lectura | None:
    """Como `leer_gemini`, pero sin llamadas hoy muestra 0 en vez de nada."""
    lectura = await leer_gemini(ahora)
    if lectura is not None:
        return lectura
    if not any(
        getattr(settings, f"gemini_daily_limit_{funcion}", 0) > 0
        for funcion in gemini.DAILY_BUDGETS
    ):
        return None
    return Lectura(
        servicio="gemini",
        nombre="Gemini (asistente y «describí el turno»)",
        porcentaje=0.0,
        detalle=f"sin llamadas hoy ({_modelos_en_uso()}; la cuenta vuelve a cero si el backend se reinicia)",
        periodo=ahora.date(),
        al_tope="esa función deja de contestar hasta mañana; no cobra",
    )


PANEL_EVERY = timedelta(minutes=10)
PANEL_RETRY = timedelta(minutes=1)
_panel_externas: tuple[datetime, list[Lectura]] | None = None


async def lecturas_para_panel(
    *,
    sessions: async_sessionmaker[AsyncSession] | None = None,
    now: datetime | None = None,
    externos: Sequence[Lector] | None = None,
) -> list[Lectura]:
    """El uso de ahora de cada servicio, para `/admin/servicios`. No avisa ni
    marca nada. Lo que sale a la red (Cloudinary, Neon) se guarda 10 minutos:
    recargar la pantalla no gasta pedidos de sus APIs. Gemini y los mails se
    leen cada vez."""
    global _panel_externas
    ahora = now or now_art()
    fabrica = sessions or AsyncSessionLocal
    if externos is None:
        externos = (leer_cloudinary, leer_neon_espacio(fabrica), leer_neon_computo)
    if _panel_externas is None or ahora >= _panel_externas[0]:
        leidas = [await _leer(lector, ahora) for lector in externos]
        # Si alguna no se pudo leer, se vuelve a probar pronto: una falla de
        # un momento no deja la tarjeta «Sin dato» por 10 minutos.
        espera = PANEL_RETRY if None in leidas else PANEL_EVERY
        _panel_externas = (ahora + espera, [lectura for lectura in leidas if lectura])
    frecuentes = [
        lectura
        for lector in (leer_gemini_para_panel, leer_mails(fabrica))
        if (lectura := await _leer(lector, ahora)) is not None
    ]
    return frecuentes + _panel_externas[1]


# --- Aviso ---------------------------------------------------------------


def aviso_html(lecturas: Sequence[Lectura]) -> str:
    filas = "".join(
        f"<li><strong>{escape(lectura.nombre)}: {lectura.porcentaje:.0f} %</strong> "
        f"({escape(lectura.detalle)}). Si llega al tope, {escape(lectura.al_tope)}.</li>"
        for lectura in lecturas
    )
    return (
        "<p>Estos servicios se están acercando a su cupo:</p>"
        f"<ul>{filas}</ul>"
        "<p>No hay que hacer nada para que no cobren de más: cortan solos. "
        "El aviso es para decidir con tiempo si conviene subir de plan.</p>"
    )


def resumen_de_cupos_html() -> str:
    """Una línea con el último uso leído de cada servicio, para el mail diario
    de la admin. Vacío si este proceso todavía no leyó nada."""
    if not _ultimas:
        return ""
    partes = ", ".join(
        f"{escape(lectura.nombre)} {lectura.porcentaje:.0f} %" for lectura in _ultimas
    )
    return f"<p>Uso de los cupos: {partes}.</p>"


async def _leer(lector: Lector, ahora: datetime) -> Lectura | None:
    """Un lector que falla no frena a los otros ni al planificador."""
    try:
        return await lector(ahora)
    except Exception:
        logger.warning(
            "cupos.lectura_fallida",
            extra={"lector": getattr(lector, "__name__", str(lector))},
            exc_info=True,
        )
        return None


async def _marcar(
    sessions: async_sessionmaker[AsyncSession], nombre: str, periodo: date
) -> bool:
    """`True` si este proceso es el primero en dar ese aviso en el período."""
    if (nombre, periodo) in _ya_avisado:
        return False
    async with sessions() as session:
        try:
            session.add(DailyNoticeModel(name=nombre, day=periodo))
            await session.commit()
            nuevo = True
        except IntegrityError:
            await session.rollback()
            nuevo = False
    _ya_avisado.add((nombre, periodo))
    return nuevo


async def run_quota_watch(
    *,
    email_sender: EmailSender | None = None,
    sessions: async_sessionmaker[AsyncSession] | None = None,
    now: datetime | None = None,
    frecuentes: Sequence[Lector] | None = None,
    externos: Sequence[Lector] | None = None,
) -> datetime | None:
    """Una pasada. Devuelve cuándo quiere volver a mirar los servicios que
    salen a la red o a la base (naive UTC)."""
    global _next_external
    ahora = now or now_art()
    fabrica = sessions or AsyncSessionLocal
    if frecuentes is None:
        frecuentes = (leer_gemini,)
    if externos is None:
        externos = (leer_cloudinary, leer_neon_espacio(fabrica), leer_neon_computo)

    if _next_external is None or ahora >= _next_external:
        _next_external = ahora + EXTERNAL_EVERY
        _externas[:] = [
            lectura for lector in externos if (lectura := await _leer(lector, ahora)) is not None
        ]
    lecturas = [
        lectura for lector in frecuentes if (lectura := await _leer(lector, ahora)) is not None
    ] + _externas
    _ultimas[:] = lecturas

    admins = settings.admin_emails_list
    if not admins:
        # Sin a quién avisar no se gasta la marca: si después se configura
        # `ADMIN_EMAILS`, el aviso del período todavía sale.
        return _naive_utc(_next_external)

    aviso, critico = _niveles()
    por_avisar: list[Lectura] = []
    for lectura in lecturas:
        if lectura.porcentaje < aviso:
            continue
        try:
            nuevo = await _marcar(fabrica, f"cupo:{lectura.servicio}:{aviso}", lectura.periodo)
            if lectura.porcentaje >= critico and critico > aviso:
                nuevo = (
                    await _marcar(fabrica, f"cupo:{lectura.servicio}:{critico}", lectura.periodo)
                    or nuevo
                )
        except Exception:
            # La base falló al marcar esta lectura: se reintenta en la pasada
            # siguiente. No se corta acá, porque las que ya quedaron marcadas
            # tienen que salir en el mail de esta pasada o no salen nunca.
            logger.warning(
                "cupos.marca_fallida", extra={"servicio": lectura.servicio}, exc_info=True
            )
            continue
        if nuevo:
            por_avisar.append(lectura)

    if por_avisar:
        sender = email_sender or get_email_sender()
        peor = max(por_avisar, key=lambda lectura: lectura.porcentaje)
        subject = (
            f"Oído: {peor.nombre.split(' (')[0]} llegó al "
            f"{peor.porcentaje:.0f} % de su cupo"
        )
        html = aviso_html(por_avisar)
        for admin in admins:
            # `send` nunca lanza (contrato del puerto). Va como urgente: son
            # pocos al mes y sin él nadie se entera antes del corte.
            await sender.send(admin, subject, html, priority=EmailPriority.URGENTE)
    for lectura in por_avisar:
        logger.warning(
            "cupos.aviso",
            extra={"servicio": lectura.servicio, "porcentaje": round(lectura.porcentaje)},
        )
    return _naive_utc(_next_external)
