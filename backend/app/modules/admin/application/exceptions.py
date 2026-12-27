"""Excepciones del módulo de administración (agnósticas del transporte)."""


class AdminError(Exception):
    """Excepción base del módulo de administración."""


class TargetUserNotFoundError(AdminError):
    """No se encontró el usuario destino de la acción administrativa."""


class CannotModifySelfError(AdminError):
    """Un administrador no puede aplicarse a sí mismo esta acción (ej. suspenderse)."""


class CannotImpersonateAdminError(AdminError):
    """No se puede "ver como" otra cuenta administradora (evita escalada y
    confusión de sesiones entre admins)."""


class TargetCompanyNotFoundError(AdminError):
    """El usuario destino no existe o no es un comercio con perfil."""


class TargetNotAdminError(AdminError):
    """La cuenta no es administradora: no hay rol que quitar."""


class ConfiguredAdminError(AdminError):
    """La cuenta está en `ADMIN_EMAILS`: se volvería a promover al reiniciar."""


class LastAdminError(AdminError):
    """No quedaría ninguna cuenta administradora activa."""


class CannotPromoteError(AdminError):
    """Esta cuenta no puede ser administradora. El mensaje dice por qué, en
    palabras de quien lo intenta."""


class NotATestAccountError(AdminError):
    """La acción sólo vale para una cuenta de prueba (ADR-0049): marcar
    verificada la identidad sin documentos nunca se hace en una cuenta real."""


class TestAccountRoleError(AdminError):
    """Sólo una cuenta de trabajador o de comercio puede ser de prueba: la
    admin ve todo y no vive en ningún arenero (ADR-0049)."""


class AlreadyVerifiedIdentityError(AdminError):
    """La identidad de la cuenta ya está verificada."""
