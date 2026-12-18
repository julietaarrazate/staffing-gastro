"""Puerto de envío de email transaccional (degradación elegante).

`EmailSender` es el punto de extensión para cualquier flujo de negocio que
necesite avisar por email (recuperación de contraseña, aceptación de turno,
etc.). Cero conocimiento de proveedor: las implementaciones concretas viven
en la capa de infraestructura (`ResendEmailSender`, `NullEmailSender`).

Contrato de "nunca romper un flujo de negocio": ninguna implementación debe
dejar que un fallo de envío (red, credenciales, proveedor caído) se propague
como excepción no controlada hacia el caso de uso que la invoca — cada
adaptador atrapa sus propios errores y los loguea. Los call sites, además,
invocan `send` best-effort (try/except) como defensa en profundidad.
"""

from abc import ABC, abstractmethod
from enum import Enum


class EmailPriority(str, Enum):
    """Qué mail sale primero cuando el cupo diario del proveedor no alcanza
    (ADR-0030). El adaptador real corta por nivel: lo de menos prioridad deja
    de salir antes, para que siempre quede lugar para lo urgente.

    - `URGENTE`: sin este mail la persona no puede entrar a su cuenta o no se
      entera de que otro entró (recuperar contraseña, cuenta reclamada con
      Google).
    - `IMPORTANTE`: la persona lo espera para seguir (confirmar el email, la
      decisión sobre su identidad, el turno aceptado).
    - `RESTO`: suma pero no frena a nadie (bienvenida, recordatorios, avisos
      del plan). Es el valor por defecto: un mail nuevo que no declara su
      nivel nunca le saca el lugar a uno urgente.
    """

    URGENTE = "urgente"
    IMPORTANTE = "importante"
    RESTO = "resto"


class EmailSender(ABC):
    """Puerto de envío de email. Cero import de infraestructura ni de proveedor."""

    @abstractmethod
    async def send(
        self,
        to: str,
        subject: str,
        html: str,
        *,
        priority: EmailPriority = EmailPriority.RESTO,
    ) -> None:
        """Envía un email HTML. No debe lanzar en condiciones normales de
        fallo del proveedor (ver contrato de degradación elegante arriba).
        `priority` decide si sale cuando el cupo del día está por agotarse."""
