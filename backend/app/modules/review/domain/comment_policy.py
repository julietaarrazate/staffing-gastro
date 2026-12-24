"""Qué se puede escribir en el comentario de una reseña.

Una reseña la lee cualquiera que abra el perfil. No lleva links ni datos para
contactar o identificar a una persona, ni insultos, amenazas o contenido
sexual. Es más permisiva que el chat donde hace falta para contar qué pasó:
«avisó por WhatsApp» y «pagó por adelantado» se pueden escribir.

La nota no pasa por acá: se guarda igual que siempre.
"""

import re

from app.core.filtro_de_texto import (
    normalizar,
    tiene_agresion,
    tiene_link,
    tiene_mail_o_usuario,
    tiene_telefono,
)
from app.modules.review.domain.exceptions import CommentNotAllowedError

MOTIVO_CONTACTO = "contacto"
MOTIVO_LINK = "link"
MOTIVO_CONTENIDO = "contenido"

_DOCUMENTO = re.compile(r"\b(?:dni|cuit|cuil)\b\D{0,12}\d[\d.\-]{6,}")


def verificar_comentario(texto: str) -> None:
    """Levanta `CommentNotAllowedError(motivo)` si no se puede publicar."""
    normal = normalizar(texto)
    # Un mail tiene forma de dominio: va antes que los links para explicarlo bien.
    if tiene_mail_o_usuario(normal) or tiene_telefono(normal) or _DOCUMENTO.search(normal):
        raise CommentNotAllowedError(MOTIVO_CONTACTO)
    if tiene_link(normal):
        raise CommentNotAllowedError(MOTIVO_LINK)
    if tiene_agresion(normal):
        raise CommentNotAllowedError(MOTIVO_CONTENIDO)
