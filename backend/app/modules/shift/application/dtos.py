"""DTOs de la capa de aplicación del módulo shift."""

from dataclasses import dataclass, field
from datetime import datetime
from decimal import Decimal
from uuid import UUID

from app.modules.shift.domain.entities import Shift
from app.modules.worker.domain.value_objects import WorkerSkill


@dataclass
class ShiftData:
    """Datos editables de un turno (alta y edición)."""

    position: WorkerSkill
    quantity: int
    start_at: datetime
    end_at: datetime
    pay_amount: Decimal
    currency: str = "ARS"
    tips: bool = False
    meal: bool = False
    dress_code: str | None = None
    urgent: bool = False
    address: str | None = None
    city: str | None = None
    latitude: float | None = None
    longitude: float | None = None
    # El local del comercio (ADR-0063). Si viene, la dirección sale de ahí.
    location_id: UUID | None = None
    title: str | None = None
    description: str | None = None
    # Sólo lo completa `ShiftService.create_event` (publicación masiva); un
    # alta de turno individual nunca los manda.
    event_id: UUID | None = None
    event_name: str | None = None


@dataclass
class EventRoleData:
    """Un rol dentro de una publicación masiva: "necesito 3 mozos a $50000"."""

    position: WorkerSkill
    count: int
    pay_amount: Decimal
    # Horario propio del rol (2026-12-19: «los bartenders desde las 18»). Sin
    # él, el del evento.
    start_at: datetime | None = None
    end_at: datetime | None = None


@dataclass
class EventData:
    """Datos compartidos de una publicación masiva para un evento (catering,
    boda, etc.): un solo formulario, varios roles, cada uno se publica como
    turno individual (ver `ShiftService.create_event`)."""

    name: str
    start_at: datetime
    end_at: datetime
    roles: list[EventRoleData]
    currency: str = "ARS"
    tips: bool = False
    meal: bool = False
    dress_code: str | None = None
    urgent: bool = False
    address: str | None = None
    city: str | None = None
    latitude: float | None = None
    longitude: float | None = None
    description: str | None = None


@dataclass
class EventResult:
    """Resultado de publicar un evento. Se publica entero o no se publica
    nada, así que `requested` es siempre `len(shifts)`; el campo queda porque
    la respuesta de la API lo trae."""

    event_id: UUID
    requested: int
    shifts: list[Shift] = field(default_factory=list)
    # A cuántas personas distintas les llegó el aviso, contando todos los
    # puestos. `None` si no se pudo saber.
    notified_count: int | None = None
    # De esas, cuántas estaban «Disponible ahora» (ADR-0059).
    notified_live_count: int | None = None
