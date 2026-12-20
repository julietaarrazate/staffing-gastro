"""Las condiciones SQL del arenero de las cuentas de prueba (ADR-0049).

Las usan los repositorios de otros módulos que ya cruzan con `users` (el
mismo patrón que la cuenta activa del comercio): la regla vive en
`domain/cuentas_de_prueba.py`, acá sólo cómo se escribe en una consulta.
"""

from sqlalchemy import ColumnElement, Select, or_, select

from app.modules.identity.infrastructure.models import UserModel


def ids_de_cuentas_de_prueba() -> Select:
    """Subconsulta con los ids de las cuentas marcadas de prueba."""
    return select(UserModel.id).where(UserModel.is_test_account.is_(True))


def fuera_de_los_numeros(emails: frozenset[str] = frozenset()) -> ColumnElement[bool]:
    """Condición sobre `UserModel`: la cuenta no cuenta en los números del
    panel. Las marcadas de prueba siempre, y además las de `emails` (las
    invitadas y las de «Ver como», que se sacaban por su email)."""
    condiciones = [UserModel.is_test_account.is_(True)]
    if emails:
        condiciones.append(UserModel.email.in_(emails))
    return or_(*condiciones)


def del_arenero(arenero: bool | None) -> ColumnElement[bool] | None:
    """Condición sobre `UserModel` para quedarse con un arenero: `True` las de
    prueba, `False` las reales y `None` (la admin) ninguna condición."""
    if arenero is None:
        return None
    return UserModel.is_test_account.is_(arenero)
