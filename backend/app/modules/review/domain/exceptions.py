"""Excepciones del dominio de reseñas."""


class ReviewError(Exception):
    """Excepción base del módulo review."""


class ShiftNotReviewableError(ReviewError):
    """El turno no existe, no es accesible o todavía no se puede calificar.

    No-disclosure: el mismo error cubre "no existe", "no es tuyo" y "todavía
    no está cerrado", para no revelar turnos ajenos.
    """


class DuplicateReviewError(ReviewError):
    """El usuario ya dejó una reseña para ese turno."""


class InvalidRatingError(ReviewError):
    """La calificación debe ser un entero entre 1 y 5."""


class CommentNotAllowedError(ReviewError):
    """El comentario no se puede publicar (ver `comment_policy`)."""

    def __init__(self, motivo: str) -> None:
        super().__init__(motivo)
        self.motivo = motivo


class ReviewNotFoundError(ReviewError):
    """No hay una reseña con ese id."""


class ReviewWindowClosedError(ReviewError):
    """Pasó el plazo para calificar ese turno (`domain/plazo.py`)."""
