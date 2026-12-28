"""Cálculo puro del score de matching.

Combina distancia, experiencia, reputación, puntualidad e historial de
desempeño, según el spec del motor de matching de Oído. Con qué peso entra
cada uno depende del carril (ADR-0031, ADR-0060): en el urgente pesa la
distancia y, en vez de los años declarados, los turnos hechos en el puesto
(`URGENTE_WEIGHTS`); en el programado la distancia sólo filtra y pesa la
experiencia comprobada en el puesto (`PROGRAMADO_WEIGHTS`). El aviso de un
turno programado usa los de siempre (`DEFAULT_WEIGHTS`). «Buscar personas» no
pasa por acá: ordena por «Disponible ahora» y distancia.
"""

from collections.abc import Callable

from app.core.geo import haversine_km, is_near
from app.modules.matching.domain.entities import (
    CandidateProfile,
    MatchResult,
    ShiftRequirement,
)
from app.modules.matching.domain.value_objects import (
    DEFAULT_MAX_RADIUS_KM,
    DEFAULT_WEIGHTS,
    EXPERIENCE_CAP_YEARS,
    PROVEN_EXPERIENCE_CAP_SHIFTS,
    MatchWeights,
    ScoreBreakdown,
)


def _distance_score(distance_km: float | None, max_radius_km: float) -> float:
    if distance_km is None:
        return 0.5  # Sin geolocalización en alguna de las dos puntas: neutral.
    if distance_km >= max_radius_km:
        return 0.0
    return 1.0 - (distance_km / max_radius_km)


def _experience_score(years_experience: int) -> float:
    return min(years_experience / EXPERIENCE_CAP_YEARS, 1.0)


def _proven_experience_score(turnos_en_el_puesto: int) -> float:
    return min(max(turnos_en_el_puesto, 0) / PROVEN_EXPERIENCE_CAP_SHIFTS, 1.0)


# ADR-0060: sin turnos hechos, o sin ninguna calificación todavía, no hay dato.
# Vale como neutro (igual que el desempeño sin historial): hasta el 2026-12-28
# valía «cero estrellas», el peor puntaje posible, por no haber hecho nada.
REPUTACION_SIN_DATOS = 0.5


def _reputation_score(rating: float, events_completed: int | None = None) -> float:
    """La calificación, de 0 a 1. Las estrellas van de 1 a 5, así que un
    promedio de 0 es «nadie la calificó»; y una calificación sin turnos hechos
    que la respalden tampoco cuenta (mismo criterio que
    `orden_postulantes.calificacion_respaldada`)."""
    if rating <= 0 or (events_completed is not None and events_completed <= 0):
        return REPUTACION_SIN_DATOS
    return min(rating / 5.0, 1.0)


# ADR-0047: con menos de 3 turnos que cuentan no hay dato de puntualidad (las
# pantallas dicen «sin datos todavía»). Para ordenar vale como neutro, «sin
# llegadas tarde registradas»: nadie queda penalizado por tener pocos datos.
MIN_MUESTRAS_PUNTUALIDAD = 3
PUNTUALIDAD_SIN_DATOS = 1.0


def puntualidad_para_ordenar(punctuality_rate: float, punctuality_samples: int) -> float:
    """La puntualidad que entra al orden de candidatos y postulantes."""
    if punctuality_samples < MIN_MUESTRAS_PUNTUALIDAD:
        return PUNTUALIDAD_SIN_DATOS
    return punctuality_rate


def _punctuality_score(punctuality_rate: float, punctuality_samples: int) -> float:
    return min(max(puntualidad_para_ordenar(punctuality_rate, punctuality_samples), 0.0), 1.0)


# Un no-show (el comercio lo marcó como no presentado, ADR-0007) es una señal
# peor que una cancelación avisada con anticipación: no hay aviso, el
# comercio se entera recién en el turno. Pesa el doble en el denominador del
# desempeño. Valor semilla conservador, ajustable (mismo criterio que las
# suscripciones Fase 1, ver docs/reference/REPUTATION.md).
NO_SHOW_PERFORMANCE_WEIGHT = 2


def _performance_score(events_completed: int, cancellations: int, no_shows: int = 0) -> float:
    """Ratio de eventos completados sobre el total de compromisos asumidos.

    Sin historial (total == 0) devuelve neutral (0.5), para no penalizar ni
    premiar a quien recién empieza.
    """
    negative = cancellations + NO_SHOW_PERFORMANCE_WEIGHT * no_shows
    total = events_completed + negative
    if total == 0:
        return 0.5
    return events_completed / total


DistanceFn = Callable[[CandidateProfile, ShiftRequirement], float | None]


def real_distance_km(
    candidate: CandidateProfile, requirement: ShiftRequirement
) -> float | None:
    """Distancia exacta entre la ubicación del candidato y la del turno."""
    return haversine_km(
        candidate.latitude,
        candidate.longitude,
        requirement.latitude,
        requirement.longitude,
    )


def score_candidate(
    candidate: CandidateProfile,
    requirement: ShiftRequirement,
    weights: MatchWeights = DEFAULT_WEIGHTS,
    max_radius_km: float = DEFAULT_MAX_RADIUS_KM,
    distance_fn: DistanceFn = real_distance_km,
) -> ScoreBreakdown:
    """Calcula el desglose del score de un candidato para un turno.

    `distance_fn` decide QUÉ distancia entra al puntaje. Por defecto la real
    (aviso a trabajadores cercanos: no sale hacia nadie). Lo que el comercio
    ve pasa la distancia pública (pin desplazado, redondeada): si el puntaje
    usara la real, la diferencia de score entre turnos la despejaría igual
    (revisión de seguridad 2026-10-21)."""
    distance_km = distance_fn(candidate, requirement)
    return ScoreBreakdown(
        distance_score=_distance_score(distance_km, max_radius_km),
        experience_score=_experience_score(candidate.years_experience),
        reputation_score=_reputation_score(candidate.rating, candidate.events_completed),
        punctuality_score=_punctuality_score(
            candidate.punctuality_rate, candidate.punctuality_samples
        ),
        performance_score=_performance_score(
            candidate.events_completed, candidate.cancellations, candidate.no_shows
        ),
        distance_km=distance_km,
        proven_experience_score=_proven_experience_score(
            candidate.turnos_en_el_puesto
        ),
    )


def is_eligible(candidate: CandidateProfile, requirement: ShiftRequirement) -> bool:
    """Un candidato es elegible si está disponible y tiene la habilidad pedida."""
    return candidate.is_available and requirement.position in candidate.skills


def is_within_radius(
    candidate: CandidateProfile,
    requirement: ShiftRequirement,
    distance_km: float | None,
    max_radius_km: float,
) -> bool:
    """¿Está el candidato «cerca» del turno? El radio es un límite duro.

    Antes el radio sólo puntuaba (fuera de él la cercanía valía 0), así que
    con pocos candidatos quien estaba a más de 1.000 km recibía «Turno cerca
    tuyo» igual (prueba de punta a punta, 2026-11).

    - Con distancia medible: adentro del radio, borde incluido.
    - Sin distancia (el candidato no tiene ubicación conocida o el turno no
      tiene coordenadas): cuenta sólo si su ciudad es la del turno. Sin
      ciudad en alguna de las dos puntas, no cuenta.

    Es la misma regla que usa el feed del trabajador (`app.core.geo.is_near`).
    `distance_km` es la MISMA distancia con la que se puntúa (`distance_fn`):
    para lo que ve el comercio es la pública, así que el corte tampoco dice
    nada que la distancia mostrada no diga ya.
    """
    return is_near(distance_km, max_radius_km, candidate.city, requirement.city)


def rank_candidates(
    candidates: list[CandidateProfile],
    requirement: ShiftRequirement,
    weights: MatchWeights = DEFAULT_WEIGHTS,
    max_radius_km: float = DEFAULT_MAX_RADIUS_KM,
    distance_fn: DistanceFn = real_distance_km,
) -> list[MatchResult]:
    """Filtra por elegibilidad y por radio, calcula el score y ordena de
    mayor a menor."""
    results = []
    for candidate in candidates:
        if not is_eligible(candidate, requirement):
            continue
        breakdown = score_candidate(
            candidate, requirement, weights, max_radius_km, distance_fn
        )
        if not is_within_radius(
            candidate, requirement, breakdown.distance_km, max_radius_km
        ):
            continue
        results.append(
            MatchResult(
                profile_id=candidate.profile_id,
                user_id=candidate.user_id,
                full_name=candidate.full_name,
                photo_url=candidate.photo_url,
                rating=candidate.rating,
                score=breakdown.total(weights),
                distance_km=breakdown.distance_km,
                events_completed=candidate.events_completed,
                punctuality_rate=candidate.punctuality_rate,
                punctuality_samples=candidate.punctuality_samples,
                years_experience=candidate.years_experience,
                badges=candidate.badges,
                level=candidate.level,
                is_live=candidate.is_live_position,
                zone=candidate.city,
                activa=candidate.activa,
            )
        )
    return sorted(results, key=lambda r: r.score, reverse=True)
