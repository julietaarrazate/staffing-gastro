"""Esquemas HTTP (Pydantic) del módulo company."""

from datetime import datetime
from uuid import UUID

from pydantic import BaseModel, ConfigDict, Field

from app.core.url import HttpsUrl
from app.modules.company.domain.locations import MAX_MOTIVO, MAX_NOMBRE, LocationStatus
from app.modules.company.domain.value_objects import CompanyCategory


class CompanyProfileInput(BaseModel):
    """Payload de alta/edición del perfil del comercio (sólo campos editables)."""

    name: str = Field(min_length=1, max_length=255)
    logo_url: HttpsUrl | None = None
    # Actualización parcial: `cover_photo_url`, `category`, `description`,
    # `capacity` y `opening_hours` son «sólo si vienen»: omitirlos NO los borra
    # (ver `CompanyProfileData`); mandarlos en null sí los vacía.
    cover_photo_url: HttpsUrl | None = None
    category: CompanyCategory | None = None
    description: str | None = Field(default=None, max_length=1000)
    address: str | None = Field(default=None, max_length=255)
    city: str | None = Field(default=None, max_length=120)
    latitude: float | None = Field(default=None, ge=-90, le=90)
    longitude: float | None = Field(default=None, ge=-180, le=180)
    # Con tope: un número que no entra en la columna daba error 500.
    capacity: int | None = Field(default=None, ge=0, le=100_000)
    opening_hours: str | None = Field(default=None, max_length=255)


class CompanyProfileResponse(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: UUID
    user_id: UUID
    owner_full_name: str | None = None
    name: str
    logo_url: str | None
    cover_photo_url: str | None = None
    category: CompanyCategory | None
    description: str | None
    address: str | None
    city: str | None
    latitude: float | None
    longitude: float | None
    capacity: int | None
    opening_hours: str | None
    # métricas
    rating: float
    events_published: int
    on_time_payment_rate: float
    payments_recorded: int = 0
    late_cancellations: int
    created_at: datetime | None = None


class CompanyLocationInput(BaseModel):
    """Alta o edición de un local del comercio (ADR-0063)."""

    name: str = Field(min_length=1, max_length=MAX_NOMBRE)
    address: str = Field(min_length=1, max_length=255)
    city: str = Field(min_length=1, max_length=120)
    latitude: float = Field(ge=-90, le=90)
    longitude: float = Field(ge=-180, le=180)


class CompanyLocationResponse(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: UUID
    name: str
    address: str
    city: str
    latitude: float
    longitude: float
    is_main: bool
    status: LocationStatus
    # Sólo cuando está rechazado: qué tiene que corregir el comercio.
    rejection_reason: str | None = None
    reviewed_at: datetime | None = None
    created_at: datetime | None = None
    updated_at: datetime | None = None


class PendingLocationResponse(BaseModel):
    """Un local de la cola «Para validar» de administración."""

    id: UUID
    company_id: UUID
    company_user_id: UUID
    company_name: str
    # Negocio verificado (constancia revisada, ADR-0013). Un local de un
    # negocio sin verificar se mira con más cuidado.
    business_verified: bool
    # Cuántos locales ya tiene validados ese comercio: el primero se mira con
    # más cuidado que el tercero.
    company_validated_locations: int = 0
    name: str
    address: str
    city: str
    latitude: float
    longitude: float
    is_main: bool
    status: LocationStatus
    updated_at: datetime | None = None


class PendingLocationsResponse(BaseModel):
    # Los listos para decidir (negocio verificado): lo que cuenta el panel.
    total: int
    # Los que esperan la constancia del negocio, aparte.
    waiting_verification: int = 0
    items: list[PendingLocationResponse]


class PendingLocationsSummary(BaseModel):
    total: int
    waiting_verification: int = 0


class ReviewedPlace(BaseModel):
    """Lo que quien revisa tenía a la vista. Si el comercio cambió el lugar
    mientras tanto, no se decide nada: se vuelve a mirar."""

    address: str
    city: str
    latitude: float
    longitude: float


class RejectLocationInput(ReviewedPlace):
    reason: str = Field(min_length=3, max_length=MAX_MOTIVO)
