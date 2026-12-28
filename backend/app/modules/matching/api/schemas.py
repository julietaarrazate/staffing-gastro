"""Esquemas HTTP (Pydantic) del módulo matching."""

from datetime import datetime
from uuid import UUID

from pydantic import BaseModel, ConfigDict

from app.modules.worker.domain.value_objects import GamificationLevel, WorkerBadge, WorkerSkill


class CandidateMatchResponse(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    profile_id: UUID
    user_id: UUID
    full_name: str
    photo_url: str | None
    rating: float
    score: float
    distance_km: float | None
    events_completed: int
    punctuality_rate: float
    punctuality_samples: int = 0
    years_experience: int
    badges: list[WorkerBadge] = []
    level: GamificationLevel = GamificationLevel.BRONCE
    # ADR-0059: `distance_km` viene sólo si `is_live` (se midió desde donde la
    # persona está ahora). Si no, se la muestra por su zona («Zona: Palermo»).
    is_live: bool = False
    zone: str | None = None
    # Identidad (EPIC-001, ADR-0010): lo que el comercio ve del candidato. Se
    # enriquece en el route vía el servicio de verificación; nunca son evidencias.
    identidad_verificada: bool = False
    # Con la verificación obligatoria prendida no se la puede elegir todavía.
    falta_verificar: bool = False


class WorkerMapResponse(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    profile_id: UUID
    user_id: UUID
    full_name: str
    photo_url: str | None
    rating: float
    skills: list[WorkerSkill]
    latitude: float | None
    longitude: float | None
    distance_km: float | None
    # ADR-0014: si esta posición es "Disponible ahora" (vigente) y desde
    # cuándo — el frontend arma "actualizado hace X min" vs. "zona del
    # perfil" a partir de esto, nunca de la hora en que llegó la respuesta.
    is_live: bool = False
    position_updated_at: datetime | None = None
    # ADR-0059: la zona del perfil. Sin `is_live`, `distance_km` va vacía y la
    # persona se muestra por su zona, en el grupo «De la zona».
    zone: str | None = None
    # «Invitar a mi turno» (ADR-0046): con la verificación obligatoria
    # prendida no se puede invitar a quien no verificó su identidad.
    identidad_verificada: bool = False
    falta_verificar: bool = False
