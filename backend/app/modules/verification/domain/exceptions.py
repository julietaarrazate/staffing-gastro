"""Excepciones del dominio de verificación de identidad.

Son errores de **regla de negocio** (violaciones de la máquina de estados o de
las invariantes del claim). La capa `api` las mapea a códigos HTTP; el dominio
no sabe de HTTP.
"""


class VerificationError(Exception):
    """Base de los errores del dominio de verificación."""


class ClaimAlreadyVerifiedError(VerificationError):
    """Se intentó reenviar evidencia para un claim que ya está verificado."""


class EvidenceRequiredError(VerificationError):
    """Se intentó presentar un claim sin la evidencia mínima requerida."""


class ClaimNotPendingError(VerificationError):
    """Se intentó decidir (aprobar/rechazar) un claim que no está pendiente."""


class ClaimChangedError(VerificationError):
    """El claim cambió desde que se leyó: la persona volvió a mandar los
    documentos (o se decidió) entre la lectura y el guardado. Lo levanta el
    repositorio cuando la fila ya no está como se leyó, y la decisión del
    admin cuando el envío que revisó no es el pendiente (ESC-01)."""


class ReviewedNameChangedError(VerificationError):
    """La persona cambió su nombre entre que la admin vio el claim y lo
    aprobó: el nombre que se iba a dejar verificado no es el que se comparó
    con el documento."""


class ClaimNotFoundError(VerificationError):
    """No existe el claim buscado (para el sujeto / id dados)."""


class EvidenceNotFoundError(VerificationError):
    """No hay archivo para mostrar: la evidencia no existe, ya se purgó, o su
    claim ya no está pendiente (ADR-0021: sólo se mira mientras se revisa)."""


class ClaimAlreadyExistsError(VerificationError):
    """Se intentó crear un claim del mismo tipo para un sujeto que ya tiene
    uno: otro envío casi simultáneo ganó la carrera. El caso de uso lo
    resuelve releyendo el claim existente y reenviando sobre él."""


class UploadExpiredError(VerificationError):
    """Los archivos del envío se subieron hace demasiado y ya se borraron (o
    están por borrarse): hay que subirlos de nuevo
    (`domain/unsent_uploads.py`)."""
