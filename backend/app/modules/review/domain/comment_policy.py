"""Qué se puede escribir en el comentario de una reseña.

Una reseña la lee cualquiera que abra el perfil. No lleva links ni datos para
contactar o identificar a una persona, ni insultos, amenazas o contenido
sexual. Donde hace falta para contar qué pasó es más permisiva que el chat
(«avisó por WhatsApp» y «pagó por adelantado» se pueden escribir), y con la
discriminación es más estricta: queda publicada en el perfil de alguien.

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

_DOCUMENTO = re.compile(r"\b(?:dni|cuit|cuil|documento)\b\D{0,12}\d(?:[\s.\-]?\d){6,}")
# «Mi insta es juanperez», sin arroba. «No contestó mi WhatsApp» no es un usuario.
_MI_USUARIO = re.compile(
    r"\bmi (?:insta(?:gram)?|ig|facebook|face|tiktok|telegram|whats ?app|wasap|wsp|wpp)(?: es\b| ?:)"
)
# «Muy bueno.es puntual»: falta el espacio, no es una página de España.
_ORACION_PEGADA = re.compile(r"\.es(?=\s+\w)")
_DISCRIMINACION = (
    # La palabra sola no alcanza: «negro» es también un color.
    re.compile(
        r"\b(?:negr|bolit|bolivian|paraguay|peruan|venezolan|chilen|indi|judi|viller|"
        r"put|trol|trav|mogolic|enan)[oa]s? de mierda\b"
    ),
    # Con estas, sólo si se habla de alguien: «un viejo de mierda» no va, «el
    # horno viejo de mierda» es una queja del horno.
    re.compile(
        r"(?:^|[.,;:!?¡¿] ?|\b(?:un|una|el|la|los|las|ese|esa|sos|que|por) )"
        r"(?:viej|gord)[oa]s? de mierda\b"
    ),
)


def _tiene_contacto(normal: str) -> bool:
    return bool(
        tiene_mail_o_usuario(normal)
        or tiene_telefono(normal)
        or _DOCUMENTO.search(normal)
        or _MI_USUARIO.search(normal)
    )


def _tiene_insulto(normal: str) -> bool:
    unido = " ".join(normal.split())
    return tiene_agresion(normal) or any(p.search(unido) for p in _DISCRIMINACION)


def verificar_comentario(texto: str) -> None:
    """Levanta `CommentNotAllowedError(motivo)` si no se puede publicar."""
    normal = normalizar(texto)
    # Un mail tiene forma de dominio: va antes que los links para explicarlo bien.
    if _tiene_contacto(normal):
        raise CommentNotAllowedError(MOTIVO_CONTACTO)
    if tiene_link(_ORACION_PEGADA.sub(". es", normal)):
        raise CommentNotAllowedError(MOTIVO_LINK)
    if _tiene_insulto(normal):
        raise CommentNotAllowedError(MOTIVO_CONTENIDO)
