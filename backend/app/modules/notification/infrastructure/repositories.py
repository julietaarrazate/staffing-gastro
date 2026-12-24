"""Adaptadores SQLAlchemy de los repositorios del módulo notification."""

import asyncio
import logging
from collections.abc import Collection
from datetime import datetime, timezone
from uuid import UUID

from sqlalchemy import delete, select, update
from sqlalchemy.ext.asyncio import AsyncSession, async_sessionmaker

from app.core.config import settings as app_settings
from app.core.database import sessions_like
from app.core.ws_manager import ws_manager
from app.modules.identity.domain.value_objects import UserStatus
from app.modules.identity.infrastructure.models import UserModel
from app.modules.notification.domain.entities import Notification, PushSubscription
from app.modules.notification.domain.push_policy import push_policy_for
from app.modules.notification.domain.push_sender import PushSender, PushSendResult
from app.modules.notification.domain.repositories import (
    NotificationRepository,
    PushSubscriptionRepository,
)
from app.modules.notification.domain.value_objects import NotificationType, deep_link_for
from app.modules.notification.infrastructure.models import (
    NotificationModel,
    PushSubscriptionModel,
)
from app.modules.notification.infrastructure.push_tasks import spawn_push_task

logger = logging.getLogger(__name__)


# Cuadro del socket de avisos que NO es un aviso: sin id ni texto, sólo le dice
# a la pantalla que vuelva a pedir lo suyo. El cliente lo reconoce por `type`.
LIVE_REFRESH_FRAME = "live_refresh"


def _tipo(guardado: str) -> NotificationType:
    """El tipo del aviso; `OTHER` si esta versión no lo conoce. Un solo aviso
    de una versión más nueva no puede dejar a la persona sin su lista."""
    try:
        return NotificationType(guardado)
    except ValueError:
        return NotificationType.OTHER


def _to_entity(model: NotificationModel) -> Notification:
    return Notification(
        id=model.id,
        user_id=model.user_id,
        type=_tipo(model.type),
        title=model.title,
        message=model.message,
        read=model.read,
        link=model.link,
        created_at=model.created_at,
    )


def _serialize(notification: Notification) -> dict:
    return {
        "id": str(notification.id),
        "type": notification.type.value,
        "title": notification.title,
        "message": notification.message,
        "read": notification.read,
        "link": notification.link,
        "created_at": notification.created_at.isoformat()
        if notification.created_at
        else None,
    }


class SqlAlchemyNotificationRepository(NotificationRepository):
    def __init__(self, session: AsyncSession) -> None:
        self._session = session

    async def _commit_or_reset(self) -> None:
        """Guarda el aviso; si la base lo rechaza, deja la sesión usable y
        propaga el error.

        Un INSERT rechazado (fila inválida, usuario borrado) deja la sesión
        con la transacción rota: todo lo que venga después por esa misma
        sesión falla con `PendingRollbackError`. Y esa sesión es la del
        pedido: la usan el resto del caso de uso y la idempotencia al guardar
        la respuesta. Quien avisa sin dejar que el aviso rompa su acción
        (cancelar un turno, publicar) atrapaba el error y terminaba igual en
        500, con la acción ya hecha (revisión del 2026-11-13).

        El `rollback` no deshace nada de quien llama: la base ya descartó esa
        transacción al fallar, y lo anterior está confirmado (cada repositorio
        confirma su propia escritura). Sólo devuelve la sesión a un estado en
        el que se puede seguir trabajando."""
        try:
            await self._session.commit()
        except Exception:
            try:
                await self._session.rollback()
            except Exception:
                logger.exception("Aviso: no se pudo recuperar la sesión tras el fallo")
            raise

    async def add(self, notification: Notification) -> Notification:
        model = NotificationModel(
            id=notification.id,
            user_id=notification.user_id,
            type=notification.type.value,
            title=notification.title,
            message=notification.message,
            read=notification.read,
            link=notification.link,
        )
        self._session.add(model)
        await self._commit_or_reset()
        await self._session.refresh(model)
        entity = _to_entity(model)
        await ws_manager.broadcast_notification(entity.user_id, _serialize(entity))
        # Best-effort: además del in-app (ws) de arriba, si el usuario tiene
        # algún dispositivo suscripto a Web Push le mandamos push también.
        # Nunca debe romper la creación de la notificación (ver contrato de
        # `PushSender`/docs/reference/ACCESO_MODERNO.md), y el request no
        # espera el envío: sale después de responder (`_schedule_pushes`).
        try:
            await _schedule_pushes(self._session, [entity])
        except Exception:
            logger.exception(
                "Push best-effort: fallo inesperado, no se propaga (user_id=%s)",
                entity.user_id,
            )
        return entity

    async def request_live_refresh(self, user_id: UUID) -> None:
        await ws_manager.broadcast_notification(user_id, {"type": LIVE_REFRESH_FRAME})

    async def add_many(self, notifications: list[Notification]) -> list[Notification]:
        if not notifications:
            return []
        # `created_at` se fija acá y no con el default del servidor: así no
        # hace falta releer cada fila después del commit. Antes, avisar un
        # turno nuevo hacía un INSERT, un COMMIT y una relectura por cada
        # trabajador (N+1, medido el 2026-10-22).
        now = datetime.now(timezone.utc)
        models = [
            NotificationModel(
                id=n.id,
                user_id=n.user_id,
                type=n.type.value,
                title=n.title,
                message=n.message,
                read=n.read,
                link=n.link,
                created_at=now,
            )
            for n in notifications
        ]
        self._session.add_all(models)
        await self._commit_or_reset()
        entities = [_to_entity(m) for m in models]
        for entity in entities:
            await ws_manager.broadcast_notification(entity.user_id, _serialize(entity))
        try:
            await _schedule_pushes(self._session, entities)
        except Exception:
            logger.exception("Push best-effort: fallo inesperado en un aviso masivo")
        return entities

    async def list_by_user(
        self, user_id: UUID, *, limit: int = 50, offset: int = 0
    ) -> list[Notification]:
        stmt = (
            select(NotificationModel)
            .where(NotificationModel.user_id == user_id)
            .order_by(NotificationModel.created_at.desc())
            .limit(limit)
            .offset(offset)
        )
        result = await self._session.execute(stmt)
        return [_to_entity(m) for m in result.scalars().all()]

    async def mark_read(self, notification_id: UUID, user_id: UUID) -> Notification | None:
        model = await self._session.get(NotificationModel, notification_id)
        if model is None or model.user_id != user_id:
            return None
        model.read = True
        await self._session.commit()
        await self._session.refresh(model)
        return _to_entity(model)

    async def mark_all_read(
        self, user_id: UUID, ids: Collection[UUID] | None = None
    ) -> int:
        # Un solo UPDATE: la campanita quedaba en "9+" para siempre porque
        # cada aviso se marcaba de a uno (había cuentas con 86 sin leer).
        stmt = update(NotificationModel).where(
            NotificationModel.user_id == user_id,
            NotificationModel.read.is_(False),
        )
        if ids is not None:
            if not ids:
                return 0
            stmt = stmt.where(NotificationModel.id.in_(ids))
        result = await self._session.execute(stmt.values(read=True))
        await self._session.commit()
        return result.rowcount or 0

    async def delete_read_before(self, cutoff: datetime) -> int:
        result = await self._session.execute(
            delete(NotificationModel).where(
                NotificationModel.read.is_(True),
                NotificationModel.created_at < cutoff,
            )
        )
        await self._session.commit()
        return result.rowcount or 0


def _push_to_entity(model: PushSubscriptionModel) -> PushSubscription:
    return PushSubscription(
        id=model.id,
        user_id=model.user_id,
        endpoint=model.endpoint,
        p256dh_key=model.p256dh_key,
        auth_key=model.auth_key,
        created_at=model.created_at,
    )


class SqlAlchemyPushSubscriptionRepository(PushSubscriptionRepository):
    def __init__(self, session: AsyncSession) -> None:
        self._session = session

    async def add(self, subscription: PushSubscription) -> PushSubscription:
        stmt = select(PushSubscriptionModel).where(
            PushSubscriptionModel.endpoint == subscription.endpoint
        )
        result = await self._session.execute(stmt)
        existing = result.scalar_one_or_none()
        if existing is not None:
            # Un endpoint es un navegador, no una persona: queda a nombre de
            # quien lo suscribe ahora. Para la misma cuenta es idempotente
            # (tocó "Activar" dos veces, o el frontend lo registró solo al
            # iniciar sesión); si era de otra cuenta (navegador compartido,
            # dos cuentas en un dispositivo), deja de recibir los avisos de la
            # anterior. Sólo si es el mismo navegador, que manda las claves
            # que ya estaban guardadas: con otras no se toca nada.
            current = _push_to_entity(existing)
            if (
                current.is_same_browser_as(subscription)
                and existing.user_id != subscription.user_id
            ):
                existing.user_id = subscription.user_id
                await self._session.commit()
                await self._session.refresh(existing)
                current = _push_to_entity(existing)
            return current

        model = PushSubscriptionModel(
            id=subscription.id,
            user_id=subscription.user_id,
            endpoint=subscription.endpoint,
            p256dh_key=subscription.p256dh_key,
            auth_key=subscription.auth_key,
        )
        self._session.add(model)
        await self._session.commit()
        await self._session.refresh(model)
        return _push_to_entity(model)

    async def keep_most_recent(self, user_id: UUID, *, keep: int, protect_id: UUID) -> int:
        sobran = (
            (
                await self._session.execute(
                    select(PushSubscriptionModel.id)
                    .where(
                        PushSubscriptionModel.user_id == user_id,
                        PushSubscriptionModel.id != protect_id,
                    )
                    .order_by(
                        PushSubscriptionModel.created_at.desc(),
                        PushSubscriptionModel.id.desc(),
                    )
                    .offset(max(keep - 1, 0))
                )
            )
            .scalars()
            .all()
        )
        if not sobran:
            return 0
        await self._session.execute(
            delete(PushSubscriptionModel).where(PushSubscriptionModel.id.in_(sobran))
        )
        await self._session.commit()
        return len(sobran)

    async def remove_by_endpoint(self, endpoint: str, *, user_id: UUID) -> None:
        stmt = select(PushSubscriptionModel).where(
            PushSubscriptionModel.endpoint == endpoint,
            PushSubscriptionModel.user_id == user_id,
        )
        result = await self._session.execute(stmt)
        model = result.scalar_one_or_none()
        if model is not None:
            await self._session.delete(model)
            await self._session.commit()

    async def get_by_endpoint(self, endpoint: str) -> PushSubscription | None:
        stmt = select(PushSubscriptionModel).where(PushSubscriptionModel.endpoint == endpoint)
        model = (await self._session.execute(stmt)).scalar_one_or_none()
        return _push_to_entity(model) if model is not None else None

    async def remove_all_for_users(self, user_ids: list[UUID]) -> int:
        if not user_ids:
            return 0
        result = await self._session.execute(
            delete(PushSubscriptionModel).where(PushSubscriptionModel.user_id.in_(user_ids))
        )
        await self._session.commit()
        return result.rowcount or 0

    async def list_user_ids(self) -> list[UUID]:
        stmt = select(PushSubscriptionModel.user_id).distinct()
        return list((await self._session.execute(stmt)).scalars().all())

    async def list_by_user(self, user_id: UUID) -> list[PushSubscription]:
        stmt = select(PushSubscriptionModel).where(PushSubscriptionModel.user_id == user_id)
        result = await self._session.execute(stmt)
        return [_push_to_entity(m) for m in result.scalars().all()]

    async def list_by_users(self, user_ids: list[UUID]) -> list[PushSubscription]:
        if not user_ids:
            return []
        stmt = select(PushSubscriptionModel).where(PushSubscriptionModel.user_id.in_(user_ids))
        result = await self._session.execute(stmt)
        return [_push_to_entity(m) for m in result.scalars().all()]

    async def remove_many_by_id(self, subscription_ids: list[UUID]) -> None:
        if not subscription_ids:
            return
        stmt = select(PushSubscriptionModel).where(
            PushSubscriptionModel.id.in_(subscription_ids)
        )
        result = await self._session.execute(stmt)
        for model in result.scalars().all():
            await self._session.delete(model)
        await self._session.commit()


def _get_push_sender() -> PushSender:
    """Flag por ausencia (mismo patrón que `get_email_sender`): sin ambas
    claves VAPID configuradas, `NullPushSender` (no-op). Función privada,
    pensada para poder pisarse con `monkeypatch` en tests que necesiten
    forzar un envío real/fallido sin credenciales verdaderas."""
    if app_settings.vapid_public_key and app_settings.vapid_private_key:
        from app.modules.notification.infrastructure.webpush_sender import WebPushSender

        return WebPushSender(app_settings)
    from app.modules.notification.infrastructure.null_push_sender import NullPushSender

    return NullPushSender()


async def _schedule_pushes(session: AsyncSession, notifications: list[Notification]) -> None:
    """Busca las suscripciones push dentro del request (una consulta, barata)
    y deja los envíos para una tarea de fondo (`push_tasks.spawn_push_task`):
    el request ya no espera los POST al servicio de push, que pueden tardar
    hasta 10 s cada uno. Un solo aviso (`add`) o muchos (`add_many`), igual."""
    by_user = {n.user_id: n for n in notifications}
    # Una cuenta que no está activa (suspendida, ADR-0024) no recibe push. El
    # aviso dentro de la app se guardó igual.
    active = (
        await session.execute(
            select(UserModel.id).where(
                UserModel.id.in_(list(by_user)),
                UserModel.status == UserStatus.ACTIVE.value,
            )
        )
    ).scalars().all()
    by_user = {user_id: n for user_id, n in by_user.items() if user_id in set(active)}
    if not by_user:
        return
    subscriptions = await SqlAlchemyPushSubscriptionRepository(session).list_by_users(list(by_user))
    if not subscriptions:
        return
    # El sender se resuelve acá y no en la tarea: es lo que pisan los tests.
    sender = _get_push_sender()
    spawn_push_task(
        _deliver_pushes(
            sender,
            [(s, by_user[s.user_id]) for s in subscriptions],
            sessions_like(session),
        )
    )


async def _deliver_pushes(
    sender: PushSender,
    deliveries: list[tuple[PushSubscription, Notification]],
    sessions: async_sessionmaker[AsyncSession],
) -> None:
    """Corre después de la respuesta. Manda los push en paralelo (cada uno ya
    corre en su hilo, ver `WebPushSender`) y purga las suscripciones que el
    proveedor dio de baja (404/410) con una sesión propia y corta: la del
    request ya está cerrada. Nunca lanza; todo error queda en el log."""
    try:
        results = await asyncio.gather(
            *(
                sender.send(
                    subscription,
                    title=notification.title,
                    body=notification.message,
                    # Destino del push: el enlace concreto del aviso (el turno,
                    # los candidatos de ese turno) y, si no lo tiene, la
                    # pantalla genérica del tipo.
                    url=notification.link or deep_link_for(notification.type),
                    # Vigencia y urgencia según el tipo (`push_policy`): sin
                    # esto el servicio push descarta el aviso si el celular
                    # no está conectado en ese instante.
                    policy=push_policy_for(notification.type),
                )
                for subscription, notification in deliveries
            ),
            return_exceptions=True,
        )
        gone_ids: list[UUID] = []
        for (subscription, notification), result in zip(deliveries, results, strict=True):
            if isinstance(result, BaseException):
                logger.error(
                    "Push: falló el envío, no se reintenta (user_id=%s)",
                    notification.user_id,
                    exc_info=result,
                )
            elif result == PushSendResult.GONE:
                gone_ids.append(subscription.id)
        if gone_ids:
            async with sessions() as cleanup_session:
                await SqlAlchemyPushSubscriptionRepository(cleanup_session).remove_many_by_id(
                    gone_ids
                )
    except Exception:
        logger.exception("Push: fallo inesperado en el envío de fondo")
