"""El arenero de las cuentas de prueba (ADR-0049).

Una cuenta de prueba (`User.is_test_account`, la marca la admin) sólo se
cruza con otras de prueba, y una real sólo con otras reales: un trabajador de
prueba no ve ni se postula a turnos de un comercio real, y un comercio real
no encuentra, ni recomienda, ni invita a un trabajador de prueba (y al
revés). La admin no está en ningún arenero: ve todo.

Lo de prueba además queda fuera de los números: métricas y tableros del
panel, uso del plan, la referencia de pago y la reputación (puntualidad y
reseñas) de las cuentas reales.
"""


def se_cruzan(prueba_a: bool, prueba_b: bool) -> bool:
    """Si dos cuentas pueden verse y trabajar juntas: las dos de prueba o
    las dos reales."""
    return prueba_a == prueba_b


def arenero_de(is_test_account: bool, *, ve_todo: bool = False) -> bool | None:
    """El arenero con el que se filtra lo que ve una cuenta: `True` (sólo lo
    de prueba), `False` (sólo lo real) o `None` (todo, para la admin)."""
    return None if ve_todo else is_test_account


def cuenta_en_la_reputacion(cuenta_es_prueba: bool, otra_es_prueba: bool) -> bool:
    """Si lo que pasó con la otra parte (una reseña, una llegada, una
    ausencia, una cancelación, un pago) toca los números de esta cuenta. Una
    cuenta real no carga con lo que viene de una de prueba; entre cuentas de
    prueba da igual, y lo real con lo real cuenta siempre."""
    return cuenta_es_prueba or not otra_es_prueba
