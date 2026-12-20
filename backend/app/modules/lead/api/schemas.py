"""Esquemas HTTP (Pydantic) del módulo lead."""

from datetime import datetime
from uuid import UUID

from pydantic import BaseModel, Field, field_validator

from app.modules.lead.domain.value_objects import LeadKind, LeadStatus


class LeadResponse(BaseModel):
    id: UUID
    osm_ref: str
    name: str
    kind: LeadKind
    barrio: str
    latitude: float
    longitude: float
    address: str | None = None
    phone: str | None = None
    website: str | None = None
    instagram: str | None = None
    email: str | None = None
    status: LeadStatus
    notes: str = ""
    priority: int
    contacted_at: datetime | None = None
    updated_at: datetime | None = None


class LeadUpdateRequest(BaseModel):
    status: LeadStatus | None = None
    notes: str | None = Field(default=None, max_length=2000)


class LeadCreateRequest(BaseModel):
    """Alta a mano de un comercio (sólo el nombre es obligatorio)."""

    name: str = Field(min_length=1, max_length=200)
    kind: LeadKind = LeadKind.RESTAURANTE
    barrio: str = Field(default="", max_length=60)
    address: str | None = Field(default=None, max_length=200)
    phone: str | None = Field(default=None, max_length=60)
    email: str | None = Field(default=None, max_length=200)
    website: str | None = Field(default=None, max_length=300)
    instagram: str | None = Field(default=None, max_length=300)
    notes: str = Field(default="", max_length=2000)

    @field_validator("name", "barrio", "notes", mode="before")
    @classmethod
    def _strip(cls, v):
        return v.strip() if isinstance(v, str) else v

    @field_validator("address", "phone", "email", "website", "instagram", mode="before")
    @classmethod
    def _blank_to_none(cls, v):
        if isinstance(v, str):
            v = v.strip()
            return v or None
        return v


class LeadImportRequest(BaseModel):
    barrio: str = Field(min_length=1, max_length=60)


class LeadImportResponse(BaseModel):
    barrio: str
    found: int
    created: int
    updated: int
    # De cuándo es la copia de OpenStreetMap que se importó (UTC).
    fetched_at: datetime | None = None


class LeadSummaryResponse(BaseModel):
    counts: dict[LeadStatus, int]
    total: int
    # De cuándo es la copia de OpenStreetMap de cada barrio que tiene una
    # (UTC). Un barrio que no está todavía no tiene copia (ADR-0029).
    snapshots: dict[str, datetime] = {}
