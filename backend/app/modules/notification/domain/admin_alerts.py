"""Puerto de los avisos a la administración, en el momento (ADR-0054).

Hay cosas que no pueden esperar a que alguien abra el panel: una persona que no
cobró, una consulta a soporte, una identidad que frena un turno, un turno
publicado donde no hay gente. Antes quedaban en una lista del panel y nadie se
enteraba hasta entrar (la de identidad, además, en el mail de las 9).

El texto de un aviso es uno solo para la app, el teléfono y el mail, y no lleva
el nombre de la persona: quien administra lo ve al abrir el enlace.
"""

from abc import ABC, abstractmethod
from dataclasses import dataclass
from datetime import date
from enum import Enum
from uuid import UUID


class AdminAlertKind(str, Enum):
    """El motivo. El orden es el de la urgencia."""

    NO_COBRO = "no_cobro"
    # Un turno en pausa por «hubo un problema» (ADR-0057): lo destraba una
    # persona de la administración.
    PROBLEMA_EN_TURNO = "problema_en_turno"
    SOPORTE = "soporte"
    IDENTIDAD = "identidad"
    SIN_GENTE = "sin_gente"


@dataclass(frozen=True)
class AdminAlert:
    kind: AdminAlertKind
    title: str
    message: str
    # La pantalla que lo resuelve (`/support/<id>`, `/admin/verificacion`).
    link: str
    # Quién lo causó. Si administra la app no se avisa a sí mismo, y si es una
    # cuenta de prueba (ADR-0049) no sale el mail.
    about_user_id: UUID | None = None
    # Para lo que podría repetirse: con la misma marca y el mismo día no sale
    # de nuevo. La marca entra en 60 caracteres (`daily_notices.name`).
    once: tuple[str, date] | None = None


class AdminAlerts(ABC):
    @abstractmethod
    async def send(self, alert: AdminAlert) -> None:
        """Avisa a todas las cuentas de administración activas. Va siempre
        después de guardar lo que lo causó y **nunca lanza**: que falle el aviso
        no puede romper la acción de la persona."""
