"""Qué texto libre de un turno sale en su página pública.

La página `/turno/<id>` se abre sin sesión, se comparte por WhatsApp y la leen
los buscadores. El nombre del comercio, la vestimenta, la dirección y la zona
los escribe la cuenta que publica: con un teléfono, un enlace o un usuario de
redes adentro, esa página pasa a ser un aviso para sacar a la gente de Oído
(«Camisa negra. Wsp 11 5555 4444 - www.cobro-adelantado…»).

Funciones puras, sin frameworks. `texto_para_la_vista_publica` no cambia lo
que se guarda ni lo que ve quien tiene sesión: decide sólo lo que sale para
afuera. `verificar_textos_del_turno` (2026-12-29) es la misma regla puesta al
guardar: un turno nuevo o editado no entra con un contacto en sus textos
libres, así que tampoco lo ve quien tiene sesión antes de ser elegida. Los
turnos que ya estaban guardados siguen cubiertos por la primera. Qué cuenta
como enlace o contacto está en `app/core/filtro_de_texto.py`, que comparten
el chat y las reseñas.
"""

from app.core.filtro_de_texto import lleva_contacto_o_enlace
from app.modules.shift.domain.exceptions import ShiftTextNotAllowedError

_SIN_CONTACTO = (
    "no puede llevar teléfonos, mails, usuarios de redes ni enlaces. "
    "El contacto se pasa por el chat, cuando la persona confirma el turno."
)


def texto_para_la_vista_publica(texto: str | None, *, es_nombre: bool = False) -> str | None:
    """El texto tal cual, o `None` si trae un enlace, un mail, un usuario de
    redes o un teléfono: entonces ese dato no sale en la página pública (el
    resto del turno sí). En un nombre no alcanza con nombrar una red: un bar
    se puede llamar «Telegrama» o «Insta Café»."""
    if not texto:
        return texto
    if lleva_contacto_o_enlace(texto, nombrar_una_red_cuenta=not es_nombre):
        return None
    return texto


def verificar_textos_del_turno(
    *,
    vestimenta: str | None = None,
    nombre: str | None = None,
    descripcion: str | None = None,
) -> None:
    """Levanta `ShiftTextNotAllowedError` con el mensaje para quien publica si
    alguno de los textos libres trae un contacto o un enlace. Es la regla del
    chat antes de confirmar: el contacto se pasa adentro, con el turno tomado.
    En el nombre (el de un evento, el título) no alcanza con nombrar una red."""
    if vestimenta and texto_para_la_vista_publica(vestimenta) is None:
        raise ShiftTextNotAllowedError(f"La vestimenta {_SIN_CONTACTO}")
    if nombre and texto_para_la_vista_publica(nombre, es_nombre=True) is None:
        raise ShiftTextNotAllowedError(f"El nombre {_SIN_CONTACTO}")
    if descripcion and texto_para_la_vista_publica(descripcion) is None:
        raise ShiftTextNotAllowedError(f"La descripción {_SIN_CONTACTO}")
