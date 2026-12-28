"""Excepciones del dominio de identidad.

Son agnósticas del transporte (no saben de HTTP). La capa de API las traduce
a códigos de estado apropiados.
"""

from datetime import datetime


class IdentityError(Exception):
    """Excepción base del módulo de identidad."""


class EmailAlreadyExistsError(IdentityError):
    """Ya existe un usuario registrado con ese email."""


class InvalidCredentialsError(IdentityError):
    """Email o contraseña incorrectos."""


class InvalidGuestPinError(IdentityError):
    """El PIN de acceso de invitado (beta) es incorrecto."""


class GuestAccessDisabledError(IdentityError):
    """El acceso de invitado está apagado (no hay PIN configurado)."""


class UserNotFoundError(IdentityError):
    """No se encontró el usuario solicitado."""


class InactiveUserError(IdentityError):
    """La cuenta del usuario no está activa."""


class InvalidTokenError(IdentityError):
    """El token provisto es inválido, expiró o no es del tipo esperado."""


class SessionsClosedError(IdentityError):
    """Se cerraron todas las sesiones de la cuenta mientras se abría una
    nueva, y la credencial con la que se entró ya no es la vigente
    (ADR-0041). La sesión no se abre."""


class RefreshTokenRevokedError(IdentityError):
    """El refresh token ya estaba revocado (rotado, deslogueado o reusado).

    Si se recibe en `/auth/refresh`, se interpreta como reuso de un token
    rotado: posible robo. Se revocan todas las sesiones del usuario.
    """


class PasswordResetTokenInvalidError(IdentityError):
    """El token de recuperación de contraseña es inválido, expiró o ya se usó.

    Deliberadamente genérico (no distingue "no existe" de "vencido" de "ya
    usado"): la API la traduce siempre al mismo 400 "Enlace inválido o
    vencido" (no-disclosure, mismo criterio que `RefreshTokenRevokedError`).
    """


class EmailAlreadyConfirmedError(IdentityError):
    """La dirección de la cuenta ya está confirmada: no se corrige por acá.
    Vale también para las cuentas que no corrigen su dirección nunca (las de
    administración y las que entran con Google, que nacen confirmadas)."""


class EmailCorrectionPasswordError(IdentityError):
    """La contraseña que acompaña la corrección de la dirección no es la de
    la cuenta."""


class EmailUnchangedError(IdentityError):
    """La dirección nueva es la misma que la cuenta ya tiene."""


class EmailCorrectionLimitError(IdentityError):
    """La cuenta ya pidió todos los mails de confirmación del día: corregir la
    dirección mandaría otro. `retry_at`: cuándo vuelve a haber lugar."""

    def __init__(self, retry_at: datetime | None = None) -> None:
        super().__init__("Límite de mails de confirmación del día")
        self.retry_at = retry_at


class EmailVerificationTokenInvalidError(IdentityError):
    """El token de verificación de email es inválido, expiró o ya se usó.

    Mismo criterio de no-disclosure que `PasswordResetTokenInvalidError`."""


class GoogleAuthNotConfiguredError(IdentityError):
    """`GOOGLE_CLIENT_ID` no está configurado en este servidor (flag por
    ausencia, ver `core/config.py`)."""


class GoogleTokenInvalidError(IdentityError):
    """El ID token de Google es inválido, expiró, tiene firma incorrecta o no
    pertenece a este client_id (audience)."""


class GoogleEmailNotVerifiedError(IdentityError):
    """Google no verificó el email asociado a la cuenta (`email_verified`
    en falso): no alcanza como prueba de identidad."""


# --- Baja de cuenta y exportación de datos (2026-12-19) --------------------


class SharedAccountError(IdentityError):
    """La cuenta es compartida (invitada o de prueba): no es de nadie, así
    que nadie la exporta ni la da de baja."""


class AccountDeletionBlockedError(IdentityError):
    """La cuenta no se puede dar de baja todavía. `message` le dice a la
    persona qué resolver primero."""

    def __init__(self, message: str) -> None:
        super().__init__(message)
        self.message = message


class DeletionConfirmationError(IdentityError):
    """La contraseña (o la palabra de confirmación) no es la correcta."""

    def __init__(self, message: str) -> None:
        super().__init__(message)
        self.message = message


# --- Edad mínima en el alta (U101) -----------------------------------------


class BirthDateRequiredError(IdentityError):
    """El alta pública llegó sin fecha de nacimiento."""


class BirthDateInvalidError(IdentityError):
    """La fecha de nacimiento es futura o de hace más de cien años."""


class UnderageError(IdentityError):
    """La persona tiene menos de 18 años: Oído no le crea la cuenta."""


# --- Verificación en dos pasos (ADR-0023) ---------------------------------


class TwoFactorNotConfiguredError(IdentityError):
    """Falta `TWO_FACTOR_ENCRYPTION_KEY` (o no sirve para descifrar el
    secreto guardado): no se puede dar de alta ni verificar códigos."""


class TwoFactorNotAllowedError(IdentityError):
    """La verificación en dos pasos es sólo para cuentas admin."""


class TwoFactorNotEnabledError(IdentityError):
    """La acción necesita la verificación activa y no lo está."""


class TwoFactorEnrollmentNotStartedError(IdentityError):
    """Se quiso confirmar sin un alta pendiente (o la pisó otra en paralelo)."""


class TwoFactorReauthRequiredError(IdentityError):
    """La verificación está activa pero esta sesión no pasó por el código:
    hay que volver a ingresar (sesión de antes de activarla)."""


class TwoFactorCodeInvalidError(IdentityError):
    """El código (de la app o de recuperación) no es válido o ya se usó."""


class TwoFactorChallengeInvalidError(IdentityError):
    """El desafío del login no existe, venció, ya se usó o se quemó por
    errores. Genérico a propósito (no-disclosure): siempre "volvé a
    ingresar"."""


class TwoFactorTooManyAttemptsError(IdentityError):
    """Demasiados códigos equivocados para esta cuenta en la ventana."""
