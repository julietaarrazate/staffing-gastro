"""Avisos a la administración: en la app, en el teléfono y por mail.

El aviso en la app y en el teléfono sale siempre: no cuesta nada. El mail sale
de un cupo de 100 por día que se comparte con quien espera confirmar su cuenta
(ADR-0030), así que tiene freno propio: por cada motivo, uno por hora y hasta
`MAILS_POR_DIA`. Quien abre ese mail encuentra en el panel todo lo que entró
después. La cuenta vive en `daily_notices`, como los demás avisos de una vez.
"""

import logging
from datetime import date
from uuid import UUID

from sqlalchemy import func, select
from sqlalchemy.exc import IntegrityError
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.config import settings
from app.core.tz import now_art
from app.modules.identity.domain.value_objects import UserRole, UserStatus
from app.modules.identity.infrastructure.models import UserModel
from app.modules.notification.domain.admin_alerts import AdminAlert, AdminAlertKind, AdminAlerts
from app.modules.notification.domain.email_sender import EmailPriority, EmailSender
from app.modules.notification.domain.email_templates import render_admin_alert_email_html
from app.modules.notification.domain.entities import Notification
from app.modules.notification.domain.value_objects import NotificationType
from app.modules.notification.infrastructure.background_email_sender import BackgroundEmailSender
from app.modules.notification.infrastructure.models import DailyNoticeModel
from app.modules.notification.infrastructure.repositories import SqlAlchemyNotificationRepository

logger = logging.getLogger(__name__)

MAILS_POR_DIA = {
    AdminAlertKind.NO_COBRO: 8,
    AdminAlertKind.PROBLEMA_EN_TURNO: 8,
    AdminAlertKind.SOPORTE: 8,
    AdminAlertKind.IDENTIDAD: 8,
    AdminAlertKind.SIN_GENTE: 3,
}

# Con el cupo del día por agotarse, lo único que sigue saliendo es la plata y
# el turno que quedó en pausa esperando a la administración: el resto espera al
# aviso en la app y le deja el lugar a quien confirma su cuenta.
_PRIORIDAD = {
    AdminAlertKind.NO_COBRO: EmailPriority.IMPORTANTE,
    AdminAlertKind.PROBLEMA_EN_TURNO: EmailPriority.IMPORTANTE,
}


class SqlAlchemyAdminAlerts(AdminAlerts):
    def __init__(self, session: AsyncSession, email_sender: EmailSender) -> None:
        self._session = session
        self._notifications = SqlAlchemyNotificationRepository(session)
        # Después de responder: quien pide ayuda no espera al proveedor de mail.
        self._mails = BackgroundEmailSender(email_sender)

    async def send(self, alert: AdminAlert) -> None:
        try:
            if alert.once is not None and await self._ya_salio(*alert.once):
                return
            await self._avisar_en_la_app(alert)
            # La marca y los avisos se guardan juntos (lo confirma `add_many`):
            # si algo falla, el próximo intento puede avisar.
            await self._session.commit()
            if await self._toca_mail(alert):
                await self._mandar_mail(alert)
        except IntegrityError:
            # Otro pedido igual anotó la marca recién: ya avisó él.
            await self._session.rollback()
        except Exception:
            logger.exception("admin.aviso.fallo", extra={"motivo": alert.kind.value})
            # Una consulta que falla deja la transacción rota y la sesión es la
            # del pedido. Lo de la persona ya está confirmado: no deshace nada.
            try:
                await self._session.rollback()
            except Exception:
                logger.exception("admin.aviso.sesion")
        else:
            logger.info("admin.aviso", extra={"motivo": alert.kind.value})

    async def _ya_salio(self, marca: str, dia: date) -> bool:
        """Si la marca no estaba, queda lista para guardar: la confirma quien
        llama. Entre dos a la vez decide la clave de la tabla."""
        anotada = await self._session.scalar(
            select(DailyNoticeModel.name).where(
                DailyNoticeModel.name == marca, DailyNoticeModel.day == dia
            )
        )
        if anotada is None:
            self._session.add(DailyNoticeModel(name=marca, day=dia))
        return anotada is not None

    async def _avisar_en_la_app(self, alert: AdminAlert) -> None:
        cuentas = await self._session.scalars(
            select(UserModel.id).where(
                UserModel.role == UserRole.ADMIN.value,
                UserModel.status == UserStatus.ACTIVE.value,
            )
        )
        await self._notifications.add_many(
            [
                Notification(
                    user_id=admin_id,
                    type=NotificationType.ADMIN_ALERT,
                    title=alert.title,
                    message=alert.message,
                    link=alert.link,
                )
                for admin_id in cuentas.all()
                if admin_id != alert.about_user_id
            ]
        )

    async def _mandar_mail(self, alert: AdminAlert) -> None:
        html = render_admin_alert_email_html(
            title=alert.title,
            message=alert.message,
            link=f"{settings.frontend_url}{alert.link}",
        )
        for destino in settings.admin_emails_list:
            await self._mails.send(
                destino,
                f"Oído: {alert.title}",
                html,
                priority=_PRIORIDAD.get(alert.kind, EmailPriority.RESTO),
            )

    async def _es_de_prueba(self, user_id: UUID | None) -> bool:
        if user_id is None:
            return False
        return bool(
            await self._session.scalar(
                select(UserModel.is_test_account).where(UserModel.id == user_id)
            )
        )

    async def _toca_mail(self, alert: AdminAlert) -> bool:
        if not settings.admin_emails_list or await self._es_de_prueba(alert.about_user_id):
            return False
        ahora = now_art()
        prefijo = f"mail_admin:{alert.kind.value}:"
        usados = await self._session.scalar(
            select(func.count())
            .select_from(DailyNoticeModel)
            .where(
                DailyNoticeModel.day == ahora.date(),
                DailyNoticeModel.name.startswith(prefijo, autoescape=True),
            )
        )
        if (usados or 0) >= MAILS_POR_DIA[alert.kind]:
            return False
        if await self._ya_salio(f"{prefijo}{ahora:%H}", ahora.date()):
            return False
        await self._session.commit()
        return True
