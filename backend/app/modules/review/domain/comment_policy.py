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
    compilar_reglas,
    cumple_alguna,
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

# «Documento» solo si lo que sigue es el número: «firmé un documento el
# 24-12-2026» no es un DNI.
_DOCUMENTO = re.compile(
    r"\b(?:(?:dni|cuit|cuil)\b\D{0,12}|documento(?: es(?: el)?)?[ :]*(?:n\S{0,5} )?)"
    r"\d(?:[\s.\-]?\d){6,}"
)
# «Mi insta es juanperez», sin arroba. WhatsApp no va: su dato es un teléfono, y
# «no contestó mi WhatsApp: me dejó esperando» se puede contar.
_MI_USUARIO = re.compile(
    r"\bmi (?:insta(?:gram)?|ig|facebook|face|tiktok|telegram)(?:,? es\b| ?:)"
    r"|\b(?:insta|ig) ?: ?\w"
)
# «Muy bueno.es puntual»: falta el espacio, no es una página de España.
_ORACION_PEGADA = re.compile(r"\.es(?=\s+\w)")
_DISCRIMINACION = compilar_reglas((
    # La palabra sola no alcanza: «negro» es también un color.
    r"\b(?:negr|bolit|bolivian|paraguay|peruan|venezolan|chilen|indi|judi|viller|"
    r"put|trol|trav|mogolic|enan)[oa]s? de mierda\b",
    # Con estas, sólo si se habla de alguien: «un viejo de mierda» no va, «el
    # horno viejo de mierda» es una queja del horno.
    r"(?:^|[.,;:!?¡¿] ?|\b(?:un|una|el|la|los|las|ese|esa|sos|que|por) )"
    r"(?:viej|gord)[oa]s? de mierda\b",
))


def _tiene_contacto(normal: str) -> bool:
    return bool(
        tiene_mail_o_usuario(normal)
        or tiene_telefono(normal)
        or _DOCUMENTO.search(normal)
        or _MI_USUARIO.search(normal)
    )


def _tiene_insulto(normal: str) -> bool:
    return tiene_agresion(normal) or cumple_alguna(normal, _DISCRIMINACION)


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
