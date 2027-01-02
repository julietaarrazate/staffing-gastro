"""La cuenta en la exportación de datos y en la baja (2026-12-19).

- `IdentityAccountData`: lo que identity guarda de una cuenta (la fila del
  usuario y sus aceptaciones de términos) para «Descargar mis datos», y el
  borrado de lo que es sólo suyo (links de un solo uso, verificación en dos
  pasos, pedidos repetidos guardados).
- `SqlAlchemyAccountCloser`: deja la fila sin datos personales y confirma la
  transacción de la baja.
"""

from datetime import datetime
from typing import Any

from sqlalchemy import delete, select, update
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.idempotency import IdempotencyKeyModel
from app.modules.identity.application.account_data import (
    AccountCloser,
    AccountDataEraser,
    AccountDataSection,
    iso,
)
from app.modules.identity.domain.entities import User
from app.modules.identity.domain.value_objects import (
    DELETED_ACCOUNT_NAME,
    NO_PASSWORD_HASH,
    UserStatus,
    deleted_account_email,
)
from app.modules.identity.infrastructure.models import (
    EmailVerificationTokenModel,
    PasswordResetTokenModel,
    TermsAcceptanceModel,
    TwoFactorChallengeModel,
    TwoFactorRecoveryCodeModel,
    UserModel,
    UserTwoFactorModel,
)
from app.modules.identity.infrastructure.repositories import _close_all_sessions

_ROLES = {"worker": "trabajador", "employer": "comercio", "admin": "administración"}


class IdentityAccountData(AccountDataSection, AccountDataEraser):
    def __init__(self, session: AsyncSession) -> None:
        self._session = session

    async def export(self, user: User) -> dict[str, Any]:
        row = (
            await self._session.execute(select(UserModel).where(UserModel.id == user.id))
        ).scalar_one()
        acceptances = (
            await self._session.execute(
                select(TermsAcceptanceModel)
                .where(TermsAcceptanceModel.user_id == user.id)
                .order_by(TermsAcceptanceModel.accepted_at)
            )
        ).scalars().all()
        return {
            "cuenta": {
                "email": row.email,
                "nombre": row.full_name,
                "rol": _ROLES.get(row.role, row.role),
                "email_confirmado": row.is_verified,
                "fecha_de_nacimiento": iso(row.birth_date),
                "entra_con_contrasena": row.hashed_password != NO_PASSWORD_HASH,
                "origen_del_alta": row.signup_origin,
                "creada_el": iso(row.created_at),
                "ultimo_cambio_el": iso(row.updated_at),
                "terminos_aceptados": [
                    {
                        "version": a.version,
                        "desde": a.channel,
                        "aceptados_el": iso(a.accepted_at),
                    }
                    for a in acceptances
                ],
            }
        }

    async def erase(self, user: User) -> None:
        """Lo que sólo le servía a esta cuenta para entrar. Las aceptaciones
        de términos quedan: son la constancia de que los aceptó (versión y
        fecha, atadas a una fila que ya no dice de quién era)."""
        for model in (
            PasswordResetTokenModel,
            EmailVerificationTokenModel,
            TwoFactorChallengeModel,
            TwoFactorRecoveryCodeModel,
            UserTwoFactorModel,
            # Las respuestas guardadas de sus pedidos repetidos pueden llevar
            # datos suyos (ADR de idempotencia: viven 24 h).
            IdempotencyKeyModel,
        ):
            await self._session.execute(
                delete(model)
                .where(model.user_id == user.id)
                .execution_options(synchronize_session=False)
            )


class SqlAlchemyAccountCloser(AccountCloser):
    def __init__(self, session: AsyncSession) -> None:
        self._session = session

    async def close(self, user: User, now: datetime) -> bool:
        closed = await self._session.execute(
            update(UserModel)
            .where(
                UserModel.id == user.id,
                # Sólo si sigue como se leyó: activa y con la credencial que
                # se acaba de comprobar.
                UserModel.status == UserStatus.ACTIVE.value,
                UserModel.hashed_password == user.hashed_password,
                UserModel.email == user.email,
            )
            .values(
                email=deleted_account_email(user.id),
                full_name=DELETED_ACCOUNT_NAME,
                hashed_password=NO_PASSWORD_HASH,
                status=UserStatus.DELETED.value,
                is_verified=False,
                birth_date=None,
                signup_origin=None,
                confirmation_sent_at=None,
                confirmation_reminders=0,
                confirmation_failed_attempts=0,
                confirmation_last_attempt_at=None,
                verification_reminders=0,
                verification_reminded_at=None,
            )
            .execution_options(synchronize_session=False)
        )
        if (closed.rowcount or 0) != 1:
            return False
        # Sube la generación y revoca las sesiones (ADR-0041): los tokens de
        # acceso que anden dando vueltas dejan de servir en el acto.
        if await _close_all_sessions(self._session, user.id, now) is None:
            return False
        # La copia que la sesión tiene en memoria vuelve a leerse: lo que
        # corra después en este pedido ya ve la cuenta cerrada.
        await self._session.get(UserModel, user.id, populate_existing=True)
        return True

    async def commit(self) -> None:
        await self._session.commit()

    async def rollback(self) -> None:
        await self._session.rollback()
