"""Excepciones del dominio de perfil del trabajador."""


class WorkerError(Exception):
    """Excepción base del módulo worker."""


class WorkerProfileAlreadyExistsError(WorkerError):
    """El usuario ya tiene un perfil de trabajador."""


class WorkerProfileNotFoundError(WorkerError):
    """No se encontró el perfil de trabajador solicitado."""


class CvNotFoundError(WorkerError):
    """El perfil no tiene CV (o quien pregunta no lo puede ver: se responde
    igual, para no revelar qué existe)."""


class CvFileNotAcceptedError(WorkerError):
    """El archivo que se quiere poner como CV no lo subió esta cuenta con la
    firma del CV, o es un link público de un archivo de Cloudinary (ADR-0021,
    actualización 2026-11-19)."""


class CvFileReleasedError(WorkerError):
    """El CV que se quiere poner ya se mandó a borrar: la persona lo cambió o
    lo sacó desde otro lado y este pedido viene de un formulario abierto
    desde antes."""


class ProfileDataNotAllowedError(WorkerError):
    """Un dato del perfil no se puede guardar. El mensaje se le muestra a la
    persona."""


class ProfileTextNotAllowedError(ProfileDataNotAllowedError):
    """La presentación, un idioma o una certificación trae un teléfono, un
    mail, un usuario de redes o un enlace. El mensaje se le muestra a la
    persona."""


class PhotoNotAcceptedError(WorkerError):
    """La foto nueva no es un archivo que subió la app a nuestra cuenta."""
