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
    - `RECORDATORIO`: lo último de la fila. Insistencias que pueden esperar
      a mañana sin que nadie pierda nada (recordar que falta confirmar el
      email). Con el cupo del día justo no salen.
    """

    URGENTE = "urgente"
    IMPORTANTE = "importante"
    RESTO = "resto"
    RECORDATORIO = "recordatorio"


class SendOutcome(str, Enum):
    """Por qué un envío salió o no (lo mira quien decide si «esta dirección
    está mal» o «hoy no se pudo»).

    - `SENT`: el proveedor aceptó el mail.
    - `REJECTED`: el proveedor respondió y rechazó este mail por algo propio
      de la dirección o del contenido (4xx de validación). Es la única razón
      que cuenta como fallo de la dirección.
    - `UNAVAILABLE`: no se pudo saber o no es culpa de la dirección: sin
      cupo, sin proveedor configurado, excepción de red, timeout, 5xx, 429,
      credenciales, o envío diferido. Se intenta otro día.
    """

    SENT = "sent"
    REJECTED = "rejected"
    UNAVAILABLE = "unavailable"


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
    ) -> bool:
        """Envía un email HTML. No debe lanzar en condiciones normales de
        fallo del proveedor (ver contrato de degradación elegante arriba).
        `priority` decide si sale cuando el cupo del día está por agotarse.

        Devuelve `True` sólo si el proveedor aceptó el mail. `False` es «no
        salió, o no se sabe»: sin lugar en el cupo, el proveedor falló, no
        hay proveedor configurado, o el envío quedó para después de responder
        (`BackgroundEmailSender`). Quien necesita saber si a alguien se le
        pudo mandar algo (la confirmación del email) mira este valor; el
        resto lo ignora."""

    async def has_room(self, priority: EmailPriority) -> bool:
        """Si hoy queda lugar en el cupo para un mail de esta prioridad, sin
        gastarlo. Sirve para distinguir, después de un `send` que devolvió
        `False`, «no había lugar» (se intenta mañana) de «el proveedor no lo
        aceptó» (esa dirección puede estar mal). Por defecto no hay cupo que
        mirar: siempre hay lugar."""
        return True

    async def send_with_outcome(
        self,
        to: str,
        subject: str,
        html: str,
        *,
        priority: EmailPriority = EmailPriority.RESTO,
    ) -> SendOutcome:
        """Igual que `send` pero dice por qué no salió. Mismo contrato: no
        lanza en condiciones normales de fallo. Por defecto, sin más datos,
        un `False` es `UNAVAILABLE` (no se le cuenta un fallo a nadie); los
        adaptadores que ven la respuesta del proveedor lo afinan."""
        sent = await self.send(to, subject, html, priority=priority)
        return SendOutcome.SENT if sent else SendOutcome.UNAVAILABLE
