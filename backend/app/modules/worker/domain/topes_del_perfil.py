"""Topes de los datos del perfil de quien trabaja: cuántos idiomas y
certificaciones, qué tan largos, y una fecha de nacimiento posible.

La edad es la misma regla del alta (`identity/domain/edad.py`): 18 a 100.

Función pura, sin frameworks ni reloj propio. Igual que
`textos_del_perfil.py`, sólo se mira lo que cambia: la app reenvía el perfil
entero en cada guardado, y un dato viejo fuera de tope no puede impedir
cambiar la foto o «Disponible».
"""

from collections.abc import Sequence
from datetime import date

from app.modules.identity.domain.edad import EDAD_MAXIMA, EDAD_MINIMA, edad_en
from app.modules.worker.domain.exceptions import ProfileDataNotAllowedError

MAX_IDIOMAS = 10
MAX_LETRAS_IDIOMA = 40
MAX_CERTIFICACIONES = 20
MAX_LETRAS_CERTIFICACION = 120


def _verificar_lista(
    nueva: Sequence[str],
    anterior: Sequence[str],
    *,
    maximo: int,
    letras: int,
    de_mas: str,
    muy_largo: str,
) -> None:
    if list(nueva) == list(anterior):
        return
    if len(nueva) > maximo:
        raise ProfileDataNotAllowedError(de_mas)
    ya_estaban = set(anterior)
    if any(i not in ya_estaban and len(i) > letras for i in nueva):
        raise ProfileDataNotAllowedError(muy_largo)


def verificar_topes_del_perfil(
    *,
    hoy: date,
    birth_date: date | None,
    languages: Sequence[str],
    certifications: Sequence[str],
    birth_date_anterior: date | None = None,
    languages_anteriores: Sequence[str] = (),
    certifications_anteriores: Sequence[str] = (),
) -> None:
    """Levanta `ProfileDataNotAllowedError` con el mensaje para la persona si
    un dato NUEVO está fuera de tope. `hoy` es la fecha de Argentina."""
    if birth_date is not None and birth_date != birth_date_anterior:
        if birth_date > hoy or edad_en(birth_date, hoy) > EDAD_MAXIMA:
            raise ProfileDataNotAllowedError("Revisá tu fecha de nacimiento.")
        if edad_en(birth_date, hoy) < EDAD_MINIMA:
            raise ProfileDataNotAllowedError(
                f"Oído es sólo para mayores de {EDAD_MINIMA} años."
            )
    _verificar_lista(
        languages,
        languages_anteriores,
        maximo=MAX_IDIOMAS,
        letras=MAX_LETRAS_IDIOMA,
        de_mas=f"Podés cargar hasta {MAX_IDIOMAS} idiomas.",
        muy_largo=f"Cada idioma puede tener hasta {MAX_LETRAS_IDIOMA} letras.",
    )
    _verificar_lista(
        certifications,
        certifications_anteriores,
        maximo=MAX_CERTIFICACIONES,
        letras=MAX_LETRAS_CERTIFICACION,
        de_mas=f"Podés cargar hasta {MAX_CERTIFICACIONES} certificaciones.",
        muy_largo=(
            f"Cada certificación puede tener hasta {MAX_LETRAS_CERTIFICACION} letras. "
            "Alcanza con el nombre."
        ),
    )
