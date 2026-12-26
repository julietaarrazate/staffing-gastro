"""Esquemas HTTP (Pydantic) del módulo company."""

from datetime import datetime
from uuid import UUID

from pydantic import BaseModel, ConfigDict, Field

from app.core.url import HttpsUrl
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
