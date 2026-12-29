"""Qué se puede escribir en el chat de un turno.

El chat sirve para coordinar UN turno entre el comercio y la persona elegida.
Esta política es una función pura (sin frameworks, sin base): el caso de uso la
aplica antes de guardar, así vale igual para cualquier entrada. Qué cuenta como
link, contacto o contenido que no va está en `app/core/filtro_de_texto.py`, que
comparte con las reseñas.

Reglas, en este orden:
1. Largo máximo (`MAX_MESSAGE_LENGTH`).
2. Links: siempre prohibidos. «Llego tarde.Es por el tren» no es un link
   (la misma excepción que las reseñas, `sin_oracion_pegada`).
3. Contenido que no va: siempre prohibido.
4. Teléfonos y usuarios de redes: sólo cuando la persona ya confirmó
   (`contacto_permitido`); antes, no. Un mail tiene forma de dominio: da
   `link` siempre, antes y después de confirmar.
"""

from app.core.filtro_de_texto import (
    nombra_una_red,
    normalizar,
    pide_plata_o_claves,
    sin_oracion_pegada,
    tiene_agresion,
    tiene_link,
    tiene_mail,
    tiene_mail_o_usuario,
    tiene_telefono,
)
from app.modules.chat.domain.exceptions import MessageNotAllowedError

MAX_MESSAGE_LENGTH = 500

MOTIVO_LARGO = "largo"
MOTIVO_LINK = "link"
MOTIVO_CONTACTO = "contacto_antes_de_asignar"
MOTIVO_CONTENIDO = "contenido"


def _tiene_contacto(normal: str) -> bool:
    return tiene_mail_o_usuario(normal) or nombra_una_red(normal) or tiene_telefono(normal)


def _tiene_enlace(normal: str) -> bool:
    # La excepción de la oración pegada no vale para un mail: «ana@correo.es
    # escribime» sigue siendo un enlace, también con el turno confirmado.
    return tiene_link(sin_oracion_pegada(normal)) or (tiene_link(normal) and tiene_mail(normal))


def verificar_mensaje(texto: str, *, contacto_permitido: bool) -> None:
    """Levanta `MessageNotAllowedError(motivo)` si el mensaje no puede
    enviarse. `contacto_permitido`: la persona del hilo ya confirmó el turno."""
    if len(texto) > MAX_MESSAGE_LENGTH:
        raise MessageNotAllowedError(MOTIVO_LARGO)
    normal = normalizar(texto)
    if _tiene_enlace(normal):
        raise MessageNotAllowedError(MOTIVO_LINK)
    if tiene_agresion(normal) or pide_plata_o_claves(normal):
        raise MessageNotAllowedError(MOTIVO_CONTENIDO)
    if not contacto_permitido and _tiene_contacto(normal):
        raise MessageNotAllowedError(MOTIVO_CONTACTO)
