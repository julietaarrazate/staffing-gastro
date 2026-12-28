"""Entidades y DTOs puros del dominio de matching.

El motor de matching no depende de las entidades de `worker`/`shift`: recibe
estos objetos livianos, que la capa de aplicación construye a partir de ellas.
Esto mantiene el cálculo del score testeable de forma aislada.
"""

from dataclasses import dataclass
from datetime import datetime
from uuid import UUID

from app.modules.worker.domain.value_objects import GamificationLevel, WorkerBadge, WorkerSkill


@dataclass(frozen=True)
class CandidateProfile:
    """Datos del trabajador relevantes para calcular el score de matching."""

    profile_id: UUID
    user_id: UUID
    full_name: str
    photo_url: str | None
    skills: tuple[WorkerSkill, ...]
    years_experience: int
    rating: float
    punctuality_rate: float
    events_completed: int
    cancellations: int
    # No-show (ADR-0007): pesa más que una cancelación avisada en el score de
    # desempeño (ver `scoring._performance_score`).
    no_shows: int
    is_available: bool
    latitude: float | None
    longitude: float | None
    # ADR-0014: "Disponible ahora" resuelto — `latitude`/`longitude` arriba
    # YA son la posición vigente cuando `is_live_position` es True, no la del
    # perfil. `position_updated_at` es cuándo se prendió (`None` si viene del
    # perfil): lo que arma la frescura ("hace X min" vs. "zona del perfil").
    # Se resuelve una sola vez, en el borde infraestructura→dominio
    # (`matching/infrastructure/repositories.py::_to_candidate`), para que ni
    # el scoring ni el armado del mapa tengan que saber que existen dos
    # fuentes posibles de posición.
    is_live_position: bool = False
    position_updated_at: datetime | None = None
    # F1 (auditoría de producto 2026-08-10): señales de reputación ya
    # calculadas (ADR-0004) que el comercio no podía ver al elegir entre
    # candidatos — sólo se muestran, no alteran el score (`scoring.py` sigue
    # sin leerlas).
    badges: tuple[WorkerBadge, ...] = ()
    level: GamificationLevel = GamificationLevel.BRONCE
    # Ciudad del perfil. Sólo decide si el candidato está «cerca» cuando no
    # hay distancia que medir (él o el turno sin coordenadas, ver
    # `scoring.is_within_radius`); no entra al puntaje.
    city: str | None = None
    # Turnos terminados en Oído en el puesto del turno que se está cubriendo
    # (ADR-0031). Lo completa el servicio; el repositorio no lo sabe.
    turnos_en_el_puesto: int = 0
    # ADR-0047: cuántos turnos cuentan para la puntualidad.
    punctuality_samples: int = 0
    # ADR-0059: abrió la app en los últimos `SIN_ABRIR_LA_APP`. El repositorio
    # sólo trae a quien no lo hizo si se le pide (los avisos): al comercio no
    # se le muestra ni se le cuenta.
    activa: bool = True


@dataclass(frozen=True)
class ShiftRequirement:
    """Datos del turno relevantes para calcular el score de matching."""

    position: WorkerSkill
    latitude: float | None
    longitude: float | None
    # Ciudad del turno: con qué se compara cuando no hay distancia que medir.
    city: str | None = None


@dataclass(frozen=True)
class MatchResult:
    """Resultado del matching para un candidato: score total y su desglose.

    Incluye las señales legibles que sostienen la recomendación (turnos
    completados, puntualidad, experiencia): el comercio ve *por qué* le
    recomendamos a alguien, no un score opaco. Salen de `CandidateProfile`, ya
    cargado para scorear, sin ninguna consulta extra.
    """

    profile_id: UUID
    user_id: UUID
    full_name: str
    photo_url: str | None
    rating: float
    score: float
    distance_km: float | None
    events_completed: int
    punctuality_rate: float
    years_experience: int
    badges: tuple[WorkerBadge, ...] = ()
    level: GamificationLevel = GamificationLevel.BRONCE
    # ADR-0047: cuántos turnos cuentan para la puntualidad.
    punctuality_samples: int = 0
    # ADR-0059: `is_live` es que la distancia se midió desde donde la persona
    # está ahora («Disponible ahora» vigente). Si no, se midió desde la zona
    # que eligió al registrarse (`zone`): sirve para ordenar y para el radio,
    # y al comercio se le dice la zona, no los metros.
    is_live: bool = False
    zone: str | None = None
    activa: bool = True


@dataclass(frozen=True)
class WorkerMapResult:
    """Trabajador disponible ubicado en el mapa de búsqueda por rol/distancia."""

    profile_id: UUID
    user_id: UUID
    full_name: str
    photo_url: str | None
    rating: float
    skills: tuple[WorkerSkill, ...]
    latitude: float | None
    longitude: float | None
    distance_km: float | None
    # ADR-0014: si la posición usada es "Disponible ahora" (vigente) en vez
    # de la del perfil, y desde cuándo — el frontend arma la frescura
    # ("hace X min" / "zona del perfil") a partir de esto.
    is_live: bool = False
    position_updated_at: datetime | None = None
    # ADR-0059: la zona del perfil. A quien no está en vivo se lo muestra por
    # su zona («Zona: Palermo») y sin distancia (`distance_km` va vacía).
    zone: str | None = None
