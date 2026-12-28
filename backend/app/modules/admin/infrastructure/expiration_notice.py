"""Mail a la admin 30 y 7 días antes de que venza algo de un servicio.

Los vencimientos se cargan a mano en `/admin/servicios` (un dominio, una
renovación, el fin de una prueba gratis): ningún proveedor los informa de una
forma que se pueda leer, y enterarse el día que se corta es tarde. Una vez por
día, a las 9 de Argentina, se mira la lista y sale UN mail con lo que entró en
la ventana de 30 días o en la de 7. Cada vencimiento avisa una sola vez por
ventana (si el mail no le sale a nadie, la marca se saca y se reintenta en
una hora, hasta tres intentos fallidos por día; lo que vence hoy se sigue
intentando, porque mañana ya no avisa): la marca vive en `daily_notices` (nombre `vence:<id>:<días>`, con la
fecha de vencimiento como día), así que cambiarle la fecha lo vuelve a avisar
y un reinicio no lo repite.

Lo que se repite avisa por su próxima fecha, no por la primera: como la marca
lleva esa fecha, cada vuelta avisa una vez. Lo mensual avisa sólo 7 días
antes (`domain/servicios.py`).

Es un chequeo del planificador (`shift/application/scheduler.py`), con su
mismo contrato. Lo registra `app/main.py`.
"""

import logging
from dataclasses import replace
from datetime import UTC, date, datetime, time, timedelta
from decimal import Decimal
from html import escape

from sqlalchemy import delete
from sqlalchemy.exc import IntegrityError
from sqlalchemy.ext.asyncio import AsyncSession, async_sessionmaker

from app.core.config import settings
from app.core.database import AsyncSessionLocal
from app.core.tz import now_art
from app.modules.admin.domain.servicios import (
    AVISO_CERCANO,
    Vencimiento,
    aviso_que_toca,
    dias_que_faltan,
    proximo,
)
from app.modules.admin.infrastructure.expirations import SqlAlchemyExpirationRepository
from app.modules.notification.api.dependencies import get_email_sender
from app.modules.notification.domain.email_sender import EmailPriority, EmailSender
from app.modules.notification.infrastructure.models import DailyNoticeModel
from app.modules.notification.infrastructure.notice_retry import (
    MAX_FAILED_ATTEMPTS_PER_DAY,
    failed_attempts_today,
    record_failed_attempt,
)

logger = logging.getLogger(__name__)

NOTICE_HOUR_ART = 9
RETRY_EVERY = timedelta(hours=1)
# Con este nombre se anotan los intentos fallidos del día (`notice_retry.py`).
RETRY_NOTICE = "vencimientos"

# El día (de Argentina) en que este proceso ya miró: evita ir a la base en
# cada pasada del planificador.
_done_day: date | None = None


def reset_done_day() -> None:
    """Para las pruebas."""
    global _done_day
    _done_day = None


def _naive_utc(value: datetime) -> datetime:
    return value.astimezone(UTC).replace(tzinfo=None)


def _cuando(dias: int) -> str:
    if dias == 0:
        return "vence hoy"
    if dias == 1:
        return "vence mañana"
    return f"vence en {dias} días"


def importe_texto(importe: Decimal, moneda: str) -> str:
    """`USD 7`, `USD 7,50`, `$ 12.500`: como se escribe en Argentina."""
    entero, _, centavos = f"{importe:,.2f}".partition(".")
    numero = entero.replace(",", ".") + ("" if centavos == "00" else f",{centavos}")
    return f"{'$' if moneda == 'ARS' else moneda} {numero}"


def aviso_html(vencimientos: list[Vencimiento], hoy: date) -> str:
    """`vence` de cada uno ya es la fecha que se avisa."""
    filas = "".join(
        f"<li><strong>{escape(v.servicio)}: {escape(v.concepto)}</strong> "
        f"{_cuando(dias_que_faltan(v.vence, hoy))} ({v.vence.strftime('%d/%m/%Y')})."
        + (f" {importe_texto(v.importe, v.moneda)}." if v.importe is not None else "")
        + (f" {escape(v.nota)}" if v.nota else "")
        + "</li>"
        for v in vencimientos
    )
    return (
        "<p>Esto está por vencer:</p>"
        f"<ul>{filas}</ul>"
        f'<p><a href="{settings.frontend_url}/admin/servicios">Abrir «Servicios»</a></p>'
    )


async def _marcar(session: AsyncSession, vencimiento: Vencimiento, umbral: int) -> bool:
    """`True` si este proceso es el primero en dar ese aviso."""
    try:
        session.add(
            DailyNoticeModel(name=f"vence:{vencimiento.id.hex}:{umbral}", day=vencimiento.vence)
        )
        await session.commit()
        return True
    except IntegrityError:
        await session.rollback()
        return False


async def run_expiration_notices(
    *,
    email_sender: EmailSender | None = None,
    sessions: async_sessionmaker[AsyncSession] | None = None,
    now: datetime | None = None,
) -> datetime | None:
    """Una pasada. Devuelve la próxima vez que hay que mirar (naive UTC): hoy
    a las 9 si todavía no es la hora, o mañana a las 9."""
    global _done_day
    ahora = now or now_art()
    hoy = ahora.date()
    a_las_9 = datetime.combine(hoy, time(NOTICE_HOUR_ART), tzinfo=ahora.tzinfo)
    manana = _naive_utc(a_las_9 + timedelta(days=1))
    if ahora < a_las_9:
        return _naive_utc(a_las_9)
    if _done_day == hoy:
        return manana
    admins = settings.admin_emails_list
    if not admins:
        # Sin a quién avisar no se gasta la marca.
        _done_day = hoy
        return manana

    por_avisar: list[Vencimiento] = []
    async with (sessions or AsyncSessionLocal)() as session:
        # Si la base falla acá, la excepción sube: el planificador reintenta
        # en un rato y `_done_day` no quedó puesto.
        # Ya falló tres veces hoy (lo sabe también un proceso recién
        # arrancado): lo que puede esperar sigue mañana. Lo que vence hoy no
        # puede: mañana ya no avisa, así que se sigue intentando.
        agotado = (
            await failed_attempts_today(session, RETRY_NOTICE, hoy) >= MAX_FAILED_ATTEMPTS_PER_DAY
        )
        for cargado in await SqlAlchemyExpirationRepository(session).list():
            # De acá en más `vence` es la fecha que se avisa: la próxima.
            vencimiento = replace(cargado, vence=proximo(cargado, hoy))
            umbral = aviso_que_toca(vencimiento.vence, hoy, vencimiento.repite)
            if umbral is None:
                continue
            if agotado and vencimiento.vence != hoy:
                continue
            try:
                nuevo = await _marcar(session, vencimiento, umbral)
            except Exception:
                # No se corta: los que ya quedaron marcados tienen que salir
                # en el mail de hoy o no salen nunca. Este se pierde por hoy
                # y lo levanta la ventana siguiente o la pantalla.
                await session.rollback()
                logger.warning("servicios.vencimientos.marca_fallida", exc_info=True)
                continue
            if nuevo:
                por_avisar.append(vencimiento)
    if not por_avisar:
        _done_day = hoy
        return manana

    sender = email_sender or get_email_sender()
    por_avisar.sort(key=lambda v: v.vence)
    primero = por_avisar[0]  # el que vence antes
    dias = dias_que_faltan(primero.vence, hoy)
    subject = f"Oído: {primero.concepto} {_cuando(dias)}"
    if len(por_avisar) > 1:
        subject += f" (y {len(por_avisar) - 1} más)"
    html = aviso_html(por_avisar, hoy)
    # Lo que vence en una semana no puede quedar atrás de un recordatorio.
    priority = (
        EmailPriority.URGENTE
        if any(dias_que_faltan(v.vence, hoy) <= AVISO_CERCANO for v in por_avisar)
        else EmailPriority.IMPORTANTE
    )
    # `send` nunca lanza (contrato del puerto): devuelve si el mail salió.
    salio = [await sender.send(admin, subject, html, priority=priority) for admin in admins]
    if not any(salio):
        # No le llegó a nadie (proveedor caído o cupo de mails agotado): se
        # sacan las marcas de esta pasada y se reintenta en un rato. Un
        # vencimiento que no avisó no puede quedar como avisado. Al tercer
        # fallo del día no se insiste (cada intento ocupa un lugar del cupo
        # de mails), salvo que algo venza hoy: eso mañana ya no avisa.
        async with (sessions or AsyncSessionLocal)() as session:
            for vencimiento in por_avisar:
                umbral = aviso_que_toca(vencimiento.vence, hoy, vencimiento.repite)
                await session.execute(
                    delete(DailyNoticeModel).where(
                        DailyNoticeModel.name == f"vence:{vencimiento.id.hex}:{umbral}",
                        DailyNoticeModel.day == vencimiento.vence,
                    )
                )
            await session.commit()
            intentos = await record_failed_attempt(session, RETRY_NOTICE, hoy)
        logger.warning(
            "servicios.vencimientos.mail_no_salio",
            extra={"cuantos": len(por_avisar), "intentos": intentos},
        )
        if intentos >= MAX_FAILED_ATTEMPTS_PER_DAY and not any(
            v.vence == hoy for v in por_avisar
        ):
            _done_day = hoy
            return manana
        return _naive_utc(ahora + RETRY_EVERY)
    _done_day = hoy
    logger.info("servicios.vencimientos.aviso", extra={"cuantos": len(por_avisar)})
    return manana
