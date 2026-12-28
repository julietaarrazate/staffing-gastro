"""Con qué nombre ve un comercio a una persona que todavía no tuvo trato con él.

Auditoría antes de la beta (W1, decisión C20): «Buscar personas» mostraba
nombre y apellido de todas las personas disponibles a cualquier cuenta de
comercio. Con nombre, apellido, foto y zona se encuentra a alguien fuera de
la app. Desde ahora, quien busca ve el nombre de pila; el nombre completo
aparece cuando hay trato: la persona se postuló a un turno de ese comercio,
el comercio la invitó o la tiene asignada (las dos últimas le avisan a la
persona y tienen tope por día).
"""


def nombre_de_pila(full_name: str | None) -> str:
    """La primera palabra del nombre: «Ana María Mozo» → «Ana»."""
    partes = (full_name or "").split()
    return partes[0] if partes else ""


def nombre_visible(full_name: str | None, *, hay_trato: bool) -> str:
    """El nombre completo si hay trato; si no, el de pila."""
    return (full_name or "") if hay_trato else nombre_de_pila(full_name)
