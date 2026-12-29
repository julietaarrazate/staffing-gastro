"""Qué se puede escribir en los textos libres del perfil de quien trabaja.

La presentación, los idiomas y las certificaciones los lee un comercio antes
de que haya trato con la persona (en «Buscar personas» y en la lista de
postulantes). Van con la regla del chat antes de confirmar un turno: sin
teléfonos, mails, usuarios de redes ni enlaces. El contacto se pasa por el
chat, con el turno confirmado.

Nombrar una red no alcanza para frenar el texto («manejé el Instagram del
bar» es experiencia); pasar el usuario sí («mi insta es juanperez»).

Función pura, sin frameworks. Sólo se mira lo que cambia: el perfil se guarda
entero cada vez (también al cambiar la foto o «Disponible»), y un texto
guardado antes de esta regla no puede trabar esos guardados. Qué cuenta como
contacto está en `app/core/filtro_de_texto.py`.
"""

from collections.abc import Sequence

from app.core.filtro_de_texto import (
    da_su_usuario,
    lleva_contacto_o_enlace,
    normalizar,
    tiene_telefono,
)
from app.modules.worker.domain.exceptions import ProfileTextNotAllowedError

_SIN_CONTACTO = (
    "no puede llevar teléfonos, mails, usuarios de redes ni enlaces. "
    "El contacto se pasa por el chat, con el turno confirmado."
)
# Un número de carnet o de matrícula largo no se distingue de un teléfono.
_SIN_NUMERO_DE_CARNET = " Si pusiste el número del carnet o de la matrícula, sacalo: alcanza con el nombre."


def _lleva_contacto(texto: str) -> bool:
    return lleva_contacto_o_enlace(texto, nombrar_una_red_cuenta=False) or da_su_usuario(
        normalizar(texto)
    )


def verificar_textos_del_perfil(
    *,
    bio: str | None,
    languages: Sequence[str],
    certifications: Sequence[str],
    bio_anterior: str | None = None,
    languages_anteriores: Sequence[str] = (),
    certifications_anteriores: Sequence[str] = (),
) -> None:
    """Levanta `ProfileTextNotAllowedError` con el mensaje para la persona si
    un texto NUEVO trae un contacto o un enlace. Lo que ya estaba guardado
    igual (los `*_anteriores`) no se vuelve a mirar."""
    if bio and bio != bio_anterior and _lleva_contacto(bio):
        raise ProfileTextNotAllowedError(f"La presentación {_SIN_CONTACTO}")
    ya_estaban = set(languages_anteriores)
    if any(i not in ya_estaban and _lleva_contacto(i) for i in languages):
        raise ProfileTextNotAllowedError(f"Un idioma {_SIN_CONTACTO}")
    ya_estaban = set(certifications_anteriores)
    nuevas = [c for c in certifications if c not in ya_estaban and _lleva_contacto(c)]
    if nuevas:
        pista = _SIN_NUMERO_DE_CARNET if tiene_telefono(normalizar(nuevas[0])) else ""
        raise ProfileTextNotAllowedError(f"Una certificación {_SIN_CONTACTO}{pista}")
