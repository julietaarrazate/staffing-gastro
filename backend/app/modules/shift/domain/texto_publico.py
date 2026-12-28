"""Qué texto libre de un turno sale en su página pública.

La página `/turno/<id>` se abre sin sesión, se comparte por WhatsApp y la leen
los buscadores. El nombre del comercio, la vestimenta, la dirección y la zona
los escribe la cuenta que publica: con un teléfono, un enlace o un usuario de
redes adentro, esa página pasa a ser un aviso para sacar a la gente de Oído
(«Camisa negra. Wsp 11 5555 4444 - www.cobro-adelantado…»).

Función pura, sin frameworks. No cambia lo que se guarda ni lo que ve quien
tiene sesión: decide sólo lo que sale para afuera. Qué cuenta como enlace o
contacto está en `app/core/filtro_de_texto.py`, que comparten el chat y las
reseñas.
"""

from app.core.filtro_de_texto import (
    nombra_una_red,
    normalizar,
    tiene_link,
    tiene_mail_o_usuario,
    tiene_telefono,
)


def texto_para_la_vista_publica(texto: str | None, *, es_nombre: bool = False) -> str | None:
    """El texto tal cual, o `None` si trae un enlace, un mail, un usuario de
    redes o un teléfono: entonces ese dato no sale en la página pública (el
    resto del turno sí). En un nombre no alcanza con nombrar una red: un bar
    se puede llamar «Telegrama» o «Insta Café»."""
    if not texto:
        return texto
    normal = normalizar(texto)
    if tiene_link(normal) or tiene_mail_o_usuario(normal) or tiene_telefono(normal):
        return None
    if not es_nombre and nombra_una_red(normal):
        return None
    return texto
