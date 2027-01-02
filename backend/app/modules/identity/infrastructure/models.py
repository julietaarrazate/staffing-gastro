"""Modelos ORM (SQLAlchemy) del módulo de identidad.

Tabla `users`, que materializa la entidad `Usuario` del spec.
"""

import uuid
from datetime import date, datetime

from sqlalchemy import BigInteger, Boolean, Date, DateTime, ForeignKey, Index, Integer, String, false, func
from sqlalchemy.orm import Mapped, mapped_column

from app.core.database import Base
from app.core.types import GUID
from app.modules.identity.domain.origen_alta import LARGO_MAXIMO_ETIQUETA
from app.modules.identity.domain.value_objects import UserRole, UserStatus


class UserModel(Base):
    __tablename__ = "users"

    id: Mapped[uuid.UUID] = mapped_column(GUID(), primary_key=True, default=uuid.uuid4)
    email: Mapped[str] = mapped_column(String(255), unique=True, index=True, nullable=False)
    hashed_password: Mapped[str] = mapped_column(String(255), nullable=False)
    full_name: Mapped[str] = mapped_column(String(255), nullable=False)
    role: Mapped[str] = mapped_column(String(20), nullable=False, default=UserRole.WORKER.value)
    status: Mapped[str] = mapped_column(
        String(20), nullable=False, default=UserStatus.ACTIVE.value
    )
    is_verified: Mapped[bool] = mapped_column(Boolean, nullable=False, default=False)
    # U101: fecha de nacimiento declarada en el alta. Nula en las cuentas
    # anteriores a la migración 0048 y en las internas.
    birth_date: Mapped[date | None] = mapped_column(Date, nullable=True)
    # Origen del alta (`domain/origen_alta.py`). Nulo en las cuentas
    # anteriores a la migración 0057 y en las internas.
    signup_origin: Mapped[str | None] = mapped_column(
        String(LARGO_MAXIMO_ETIQUETA), nullable=True
    )
    # Generación de sesiones (ADR-0041, migración 0068): sube en la misma
    # transacción que revoca todas las sesiones de la cuenta.
    session_generation: Mapped[int] = mapped_column(
        Integer, nullable=False, default=0, server_default="0"
    )
    # Primera vez que salió el mail de confirmación (migración 0073). Nula =
    # nunca salió o no se sabe: esa cuenta no queda frenada por no confirmar.
    confirmation_sent_at: Mapped[datetime | None] = mapped_column(
        DateTime(timezone=True), nullable=True
    )
    # Recordatorios de confirmación enviados: 0, 1 (3 días) o 2 (7 días).
    confirmation_reminders: Mapped[int] = mapped_column(
        Integer, nullable=False, default=0, server_default="0"
    )
    # Veces que la pasada diaria intentó mandar la confirmación habiendo cupo
    # y el proveedor no la aceptó, y cuándo fue el último intento (0073).
    confirmation_failed_attempts: Mapped[int] = mapped_column(
        Integer, nullable=False, default=0, server_default="0"
    )
    confirmation_last_attempt_at: Mapped[datetime | None] = mapped_column(
        DateTime(timezone=True), nullable=True
    )
    # Versión de la dirección (migración 0090): sube cada vez que una cuenta
    # sin confirmar corrige su email. Un enlace de confirmación sólo sirve
    # si salió a la dirección de esta versión.
    email_version: Mapped[int] = mapped_column(
        Integer, nullable=False, default=0, server_default="0"
    )
    # Recordatorios de verificación (ADR-0065, migración 0094): cuántos se
    # mandaron y cuándo fue el último.
    verification_reminders: Mapped[int] = mapped_column(
        Integer, nullable=False, default=0, server_default="0"
    )
    verification_reminded_at: Mapped[datetime | None] = mapped_column(
        DateTime(timezone=True), nullable=True
    )
    # Cuenta de prueba (ADR-0049, migración 0080): sólo se cruza con otras
    # de prueba y queda fuera de los números. La pone o la saca la admin.
    is_test_account: Mapped[bool] = mapped_column(
        Boolean, nullable=False, default=False, server_default=false()
    )
    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), server_default=func.now(), nullable=False
    )
    updated_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), server_default=func.now(), onupdate=func.now(), nullable=False
    )


# El alta, el ingreso, Google y recuperar la contraseña buscan por
# `lower(email)` (`repositories.py`); el índice de la columna no sirve para
# esa búsqueda y cada una recorría la tabla entera (0070).
Index("ix_users_email_lower", func.lower(UserModel.email))


class RefreshSessionModel(Base):
    """Tabla `refresh_sessions`: whitelist de refresh tokens vivos (R1.2, ADR-0002)."""

    __tablename__ = "refresh_sessions"

    id: Mapped[uuid.UUID] = mapped_column(GUID(), primary_key=True, default=uuid.uuid4)
    user_id: Mapped[uuid.UUID] = mapped_column(
        GUID(), ForeignKey("users.id", ondelete="CASCADE"), nullable=False, index=True
    )
    jti: Mapped[str] = mapped_column(String(36), unique=True, index=True, nullable=False)
    expires_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), nullable=False)
    revoked_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)
    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), server_default=func.now(), nullable=False
    )
    # Cuándo se revocó por rotación, mientras la ventana de gracia del token
    # siga sin usar (migración 0059). Usarla, o `revoke_all_for_user` dentro
    # del plazo, lo borra.
    rotated_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)
    # El `jti` de la sesión que la reemplazó al rotarla (o al usar la ventana).
    replaced_by: Mapped[str | None] = mapped_column(String(36), nullable=True)
    # «Sesiones abiertas» (migración 0076): el navegador de la sesión y
    # cuándo se entró en ese dispositivo. Vacías en las filas de antes.
    user_agent: Mapped[str | None] = mapped_column(String(255), nullable=True)
    started_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)


class PasswordResetTokenModel(Base):
    """Tabla `password_reset_tokens`: tokens de un solo uso para recuperar
    contraseña. Sólo se guarda el hash (sha256) del token, nunca el valor en
    claro que viaja en el link del email."""

    __tablename__ = "password_reset_tokens"

    id: Mapped[uuid.UUID] = mapped_column(GUID(), primary_key=True, default=uuid.uuid4)
    user_id: Mapped[uuid.UUID] = mapped_column(
        GUID(), ForeignKey("users.id", ondelete="CASCADE"), nullable=False, index=True
    )
    token_hash: Mapped[str] = mapped_column(String(64), unique=True, index=True, nullable=False)
    expires_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), nullable=False)
    used_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)
    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), server_default=func.now(), nullable=False
    )
    # La versión de la dirección a la que salió este enlace
    # (`UserModel.email_version`): si la cuenta corrigió su dirección después,
    # el enlace ya no sirve.
    email_version: Mapped[int] = mapped_column(
        Integer, nullable=False, default=0, server_default="0"
    )


class EmailVerificationTokenModel(Base):
    """Tabla `email_verification_tokens`: tokens de un solo uso para
    confirmar la propiedad del email al registrarse (PRODUCTION_HARDENING.md).
    Mismo diseño que `PasswordResetTokenModel`: sólo se guarda el hash."""

    __tablename__ = "email_verification_tokens"

    id: Mapped[uuid.UUID] = mapped_column(GUID(), primary_key=True, default=uuid.uuid4)
    user_id: Mapped[uuid.UUID] = mapped_column(
        GUID(), ForeignKey("users.id", ondelete="CASCADE"), nullable=False, index=True
    )
    token_hash: Mapped[str] = mapped_column(String(64), unique=True, index=True, nullable=False)
    expires_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), nullable=False)
    used_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)
    # La versión de la dirección a la que salió este enlace (0090): ver
    # `UserModel.email_version`.
    email_version: Mapped[int] = mapped_column(
        Integer, nullable=False, default=0, server_default="0"
    )
    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), server_default=func.now(), nullable=False
    )


class TermsAcceptanceModel(Base):
    """Tabla `terms_acceptances`: constancia de quién aceptó los términos y
    la privacidad, qué versión, desde dónde y cuándo. Sólo se agregan filas."""

    __tablename__ = "terms_acceptances"

    id: Mapped[uuid.UUID] = mapped_column(GUID(), primary_key=True, default=uuid.uuid4)
    user_id: Mapped[uuid.UUID] = mapped_column(
        GUID(), ForeignKey("users.id", ondelete="CASCADE"), nullable=False, index=True
    )
    version: Mapped[str] = mapped_column(String(20), nullable=False)
    channel: Mapped[str] = mapped_column(String(20), nullable=False)
    accepted_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), server_default=func.now(), nullable=False
    )


class UserTwoFactorModel(Base):
    """Tabla `user_two_factor`: la verificación en dos pasos de una cuenta
    admin (ADR-0023). Los secretos van cifrados (Fernet, clave
    `TWO_FACTOR_ENCRYPTION_KEY`); `last_used_step` es el anti-replay."""

    __tablename__ = "user_two_factor"

    user_id: Mapped[uuid.UUID] = mapped_column(
        GUID(), ForeignKey("users.id", ondelete="CASCADE"), primary_key=True
    )
    secret_encrypted: Mapped[str | None] = mapped_column(String(512), nullable=True)
    pending_secret_encrypted: Mapped[str | None] = mapped_column(String(512), nullable=True)
    enabled_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)
    last_used_step: Mapped[int | None] = mapped_column(BigInteger, nullable=True)
    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), server_default=func.now(), nullable=False
    )
    updated_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), server_default=func.now(), onupdate=func.now(), nullable=False
    )


class TwoFactorRecoveryCodeModel(Base):
    """Tabla `two_factor_recovery_codes`: sólo el sha256 de cada código de
    recuperación; `used_at` lo vuelve de un solo uso."""

    __tablename__ = "two_factor_recovery_codes"

    id: Mapped[uuid.UUID] = mapped_column(GUID(), primary_key=True, default=uuid.uuid4)
    user_id: Mapped[uuid.UUID] = mapped_column(
        GUID(), ForeignKey("users.id", ondelete="CASCADE"), nullable=False, index=True
    )
    code_hash: Mapped[str] = mapped_column(String(64), nullable=False)
    used_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)
    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), server_default=func.now(), nullable=False
    )


class TwoFactorChallengeModel(Base):
    """Tabla `two_factor_challenges`: el paso entre la contraseña y el
    código del login de un admin. Sólo el hash del token; vence a los 5 min."""

    __tablename__ = "two_factor_challenges"

    id: Mapped[uuid.UUID] = mapped_column(GUID(), primary_key=True, default=uuid.uuid4)
    user_id: Mapped[uuid.UUID] = mapped_column(
        GUID(), ForeignKey("users.id", ondelete="CASCADE"), nullable=False, index=True
    )
    token_hash: Mapped[str] = mapped_column(String(64), unique=True, index=True, nullable=False)
    expires_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), nullable=False)
    used_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)
    failed_attempts: Mapped[int] = mapped_column(Integer, nullable=False, default=0)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), nullable=False)
    # La generación de sesiones que vio el ingreso (migración 0068).
    session_generation: Mapped[int] = mapped_column(
        Integer, nullable=False, default=0, server_default="0"
    )
