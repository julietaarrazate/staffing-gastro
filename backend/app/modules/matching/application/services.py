"""Caso de uso del motor de matching: top de candidatos para un turno."""

from dataclasses import dataclass, replace
from datetime import datetime, timezone
from uuid import UUID

from app.core.geo import fuzz_point, haversine_km
from app.modules.application.domain.entities import EnrichedApplicant
from app.modules.application.domain.repositories import ShiftApplicationRepository
from app.modules.application.domain.value_objects import ApplicationStatus
from app.modules.matching.domain.entities import (
    CandidateProfile,
    MatchResult,
    ShiftRequirement,
    WorkerMapResult,
)
from app.modules.favorite.domain.repositories import FavoriteRepository
from app.modules.matching.domain.orden_postulantes import (
    SenalesPostulante,
    es_carril_urgente,
    es_nuevo_verificado,
    ordenar_postulantes,
)
from app.modules.matching.domain.repositories import CandidateRepository, NearArea
from app.modules.matching.domain.scoring import puntualidad_para_ordenar, rank_candidates
from app.modules.matching.domain.value_objects import (
    DEFAULT_MAX_RADIUS_KM,
    PROGRAMADO_WEIGHTS,
    URGENTE_WEIGHTS,
    MatchWeights,
)
from app.modules.company.domain.repositories import CompanyProfileRepository
from app.modules.shift.application.zones import measuring_zone
from app.modules.shift.domain.exceptions import ShiftNotFoundError
from app.modules.shift.domain.nearby import zone_of
from app.modules.shift.domain.repositories import ShiftRepository
from app.modules.worker.domain.value_objects import WorkerSkill


def _ahora() -> datetime:
    """El instante contra el que se decide el carril del turno (urgente o
    programado). Aparte, para que los tests lo puedan fijar."""
    return datetime.now(timezone.utc)


def _public_distance_km(
    lat: float | None,
    lng: float | None,
    seed: str,
    from_lat: float | None,
    from_lng: float | None,
) -> float | None:
    """Distancia que ve el comercio (ADR-0014 §3: "qué tan lejos, no dónde").

    Se mide desde el MISMO punto desplazado que muestra el mapa, nunca desde el
    domicilio o la posición en vivo exactos: con la distancia real, tres
    búsquedas desde puntos distintos alcanzaban para triangular la casa del
    trabajador (revisión de seguridad 2026-10-20). Así la distancia no dice
    nada que el pin no diga ya. Redondeada a 0,1 km, que es lo que muestra la
    UI."""
    fuzzed_lat, fuzzed_lng = fuzz_point(lat, lng, seed)
    distance = haversine_km(fuzzed_lat, fuzzed_lng, from_lat, from_lng)
    return None if distance is None else round(distance, 1)


@dataclass(frozen=True)
class PostulanteOrdenado:
    """Un postulante en su lugar de la lista, con lo que explica por qué está
    ahí (ADR-0031). Son datos del comercio (sus favoritos, sus turnos) o que
    ya ve en la ficha de la persona."""

    postulante: EnrichedApplicant
    es_favorito: bool
    trabajo_aca: bool
    turnos_en_el_puesto: int
    identidad_verificada: bool
    # Sello «Nuevo en Oído · identidad verificada».
    nuevo_verificado: bool
    # Ya se comprometió con otro turno que se superpone (ADR-0053).
    ocupado_a_esa_hora: bool = False


def _sin_metros_si_es_de_la_zona(match: MatchResult) -> MatchResult:
    """Lo que ve el comercio de un recomendado (ADR-0059): la distancia sólo si
    se midió desde donde la persona está ahora. Si salió de la zona de su
    perfil ya hizo su trabajo (cortar por radio y puntuar) y no se muestra."""
    return match if match.is_live else replace(match, distance_km=None)


class MatchingService:
    """Servicio de aplicación para calcular el top de candidatos de un turno."""

    def __init__(
        self,
        shifts: ShiftRepository,
        candidates: CandidateRepository,
        companies: CompanyProfileRepository | None = None,
        applications: ShiftApplicationRepository | None = None,
        favorites: FavoriteRepository | None = None,
    ) -> None:
        self._shifts = shifts
        self._candidates = candidates
        # Para medir desde el local un turno que no dice dónde es.
        self._companies = companies
        # Para no recomendar a quien ya tuvo este turno y lo dejó (G4).
        self._applications = applications
        # Para el orden de los postulantes: los favoritos del comercio.
        self._favorites = favorites

    async def get_top_candidates(
        self,
        shift_id: UUID,
        company_id: UUID,
        *,
        limit: int = 10,
        weights: MatchWeights | None = None,
        max_radius_km: float = DEFAULT_MAX_RADIUS_KM,
        arenero: bool | None = None,
    ) -> list[MatchResult]:
        """Calcula el top de candidatos recomendados para un turno propio.

        Sin `weights`, los del carril del turno (ADR-0031): en el programado
        la distancia sólo filtra y pesa la experiencia comprobada en el
        puesto; en el urgente pesa la distancia y, en vez de los años
        declarados, los turnos hechos en el puesto (ADR-0060)."""
        shift = await self._shifts.get_by_id(shift_id)
        # No revelamos turnos de otros comercios: se tratan como inexistentes.
        if shift is None or shift.company_id != company_id:
            raise ShiftNotFoundError(str(shift_id))

        # El turno se mide desde el mismo lugar que en el aviso y en el feed:
        # su zona o, si no tiene ninguna, el local del comercio.
        zone = (
            await measuring_zone(shift, self._companies)
            if self._companies is not None
            else zone_of(shift)
        )
        requirement = ShiftRequirement(
            position=shift.position,
            latitude=zone.latitude,
            longitude=zone.longitude,
            city=zone.city,
        )
        candidates = await self._candidates.list_available(
            shift.position,
            near=NearArea.around(zone.latitude, zone.longitude, max_radius_km),
            arenero=arenero,
        )
        # Quien ya tuvo este turno y lo rechazó, canceló o faltó no vuelve como
        # «Recomendado»: está al final de los postulantes, con su marca, y
        # desde ahí se le puede volver a asignar (G4).
        if self._applications is not None:
            unassigned = {
                a.worker_profile_id
                for a in await self._applications.list_by_shift(shift_id)
                if a.status == ApplicationStatus.DESASIGNADA
            }
            candidates = [c for c in candidates if c.profile_id not in unassigned]
        # Ni a quien ya se comprometió con otro turno a esa hora (ADR-0053): no
        # se la puede elegir ni invitar, y ocupaba el lugar de quien sí puede.
        ocupados = await self._shifts.busy_worker_ids(
            [c.profile_id for c in candidates], shift
        )
        candidates = [c for c in candidates if c.profile_id not in ocupados]
        if weights is None:
            urgente = es_carril_urgente(
                shift.urgent, shift.start_at, _ahora()
            )
            weights = URGENTE_WEIGHTS if urgente else PROGRAMADO_WEIGHTS
        if weights.proven_experience > 0 and candidates:
            terminados = await self._shifts.count_finished_by_workers(
                [c.profile_id for c in candidates],
                position=shift.position,
                company_id=company_id,
            )
            candidates = [
                replace(
                    c,
                    turnos_en_el_puesto=terminados[c.profile_id].en_el_puesto,
                )
                if c.profile_id in terminados
                else c
                for c in candidates
            ]
        # Fuera del radio no se sugiere a nadie (`rank_candidates` lo corta).
        # El puntaje (y su tope por radio) usa la MISMA distancia pública que
        # se muestra: con la real, el `score` la filtraba igual — tres turnos
        # con lat/lng elegidas y Δdist = Δscore·radio/peso triangulaban el
        # domicilio (revisión de seguridad 2026-10-21). Así el score no dice
        # nada que `distance_km` no diga ya.
        def public_distance(
            candidate: CandidateProfile, req: ShiftRequirement
        ) -> float | None:
            return _public_distance_km(
                candidate.latitude,
                candidate.longitude,
                str(candidate.profile_id),
                req.latitude,
                req.longitude,
            )

        ranked = rank_candidates(
            candidates,
            requirement,
            weights,
            max_radius_km,
            distance_fn=public_distance,
        )
        return [_sin_metros_si_es_de_la_zona(m) for m in ranked[:limit]]

    async def ordenar_postulantes(
        self,
        shift_id: UUID,
        company_id: UUID,
        postulantes: list[EnrichedApplicant],
        verificados: set[UUID],
    ) -> list[PostulanteOrdenado]:
        """Los postulantes de un turno propio en el orden en que el comercio
        los tiene que mirar (ADR-0031): un solo lugar para la lista y para el
        «Mejor candidato». `verificados` son los usuarios con la identidad
        verificada (lo resuelve quien llama, por el puerto de Identity)."""
        shift = await self._shifts.get_by_id(shift_id)
        if shift is None or shift.company_id != company_id:
            raise ShiftNotFoundError(str(shift_id))
        if not postulantes:
            return []
        favoritos = (
            await self._favorites.list_worker_ids_by_company(company_id)
            if self._favorites is not None
            else set()
        )
        terminados = await self._shifts.count_finished_by_workers(
            [p.worker_profile_id for p in postulantes],
            position=shift.position,
            company_id=company_id,
        )
        ocupados = await self._shifts.busy_worker_ids(
            [p.worker_profile_id for p in postulantes], shift
        )

        senales: dict[UUID, SenalesPostulante] = {}
        for p in postulantes:
            hechos = terminados.get(p.worker_profile_id)
            senales[p.application_id] = SenalesPostulante(
                desasignada=p.status == ApplicationStatus.DESASIGNADA,
                es_favorito=p.worker_profile_id in favoritos,
                trabajo_aca=hechos is not None and hechos.en_el_comercio > 0,
                ausencias=p.no_shows,
                turnos_en_el_puesto=hechos.en_el_puesto if hechos else 0,
                turnos_hechos=p.events_completed,
                cancelaciones=p.cancellations,
                puntualidad=puntualidad_para_ordenar(
                    p.punctuality_rate, p.punctuality_samples
                ),
                calificacion=p.rating,
                identidad_verificada=p.user_id in verificados,
                postulado_en=p.created_at,
            )

        urgente = es_carril_urgente(
            shift.urgent, shift.start_at, _ahora()
        )
        ordenados = ordenar_postulantes(
            postulantes, lambda p: senales[p.application_id], urgente=urgente
        )
        return [
            PostulanteOrdenado(
                postulante=p,
                es_favorito=senales[p.application_id].es_favorito,
                trabajo_aca=senales[p.application_id].trabajo_aca,
                turnos_en_el_puesto=senales[p.application_id].turnos_en_el_puesto,
                identidad_verificada=senales[p.application_id].identidad_verificada,
                nuevo_verificado=es_nuevo_verificado(senales[p.application_id]),
                ocupado_a_esa_hora=p.worker_profile_id in ocupados,
            )
            for p in ordenados
        ]

    # --- Buscar personas ------------------------------------------------------

    async def search_workers(
        self,
        *,
        skill: WorkerSkill | None = None,
        latitude: float | None = None,
        longitude: float | None = None,
        radius_km: float | None = None,
        limit: int = 50,
        offset: int = 0,
        arenero: bool | None = None,
    ) -> list[WorkerMapResult]:
        """Busca trabajadores disponibles para mostrar en el mapa, por rol y distancia."""
        # `list_available` ya filtra is_available+skill en SQL (P3/P4 de
        # PERFORMANCE_REPORT.md); el orden final por distancia es Haversine en
        # Python (no hay PostGIS todavía), así que el límite/offset (R2.1) se
        # aplica DESPUÉS de ordenar, no como LIMIT/OFFSET de SQL: paginar antes
        # de ordenar por distancia devolvería una página con los trabajadores
        # equivocados. Ver decisión documentada en docs/reference/API.md#paginación.
        candidates = await self._candidates.list_available(
            skill, near=NearArea.around(latitude, longitude, radius_km), arenero=arenero
        )
        results = []
        for candidate in candidates:
            # TECH_DEBT.md S4 / ADR-0014 §3: ni el pin ni la distancia que ve el
            # comercio (y el admin, mismo endpoint) salen del domicilio exacto.
            # El filtro por radio y el orden usan la misma distancia pública:
            # si filtraran con la real, achicar el radio de a poco la
            # revelaría igual.
            distance_km = _public_distance_km(
                candidate.latitude,
                candidate.longitude,
                str(candidate.profile_id),
                latitude,
                longitude,
            )
            if radius_km is not None and (distance_km is None or distance_km > radius_km):
                continue
            fuzzed_lat, fuzzed_lng = fuzz_point(
                candidate.latitude, candidate.longitude, str(candidate.profile_id)
            )
            en_vivo = candidate.is_live_position
            results.append(
                (
                    # Primero quien está disponible ahora, por su distancia;
                    # después la gente de la zona, por la de su zona (ADR-0059).
                    (not en_vivo, distance_km is None, distance_km or 0.0),
                    WorkerMapResult(
                        profile_id=candidate.profile_id,
                        user_id=candidate.user_id,
                        full_name=candidate.full_name,
                        photo_url=candidate.photo_url,
                        rating=candidate.rating,
                        skills=candidate.skills,
                        # El punto (desplazado) también: el de quien no está
                        # ahora es el de la zona que eligió, y con él se saca la
                        # misma distancia que no se dice. El mapa la ubica por
                        # el nombre de su zona.
                        latitude=fuzzed_lat if en_vivo else None,
                        longitude=fuzzed_lng if en_vivo else None,
                        # La distancia sólo se dice cuando es desde donde la
                        # persona está ahora. La de la zona que eligió al
                        # registrarse filtra y ordena, pero no se muestra:
                        # leída como «a 400 m», prometía a alguien que puede
                        # estar en otra ciudad.
                        distance_km=distance_km if en_vivo else None,
                        is_live=en_vivo,
                        position_updated_at=candidate.position_updated_at,
                        zone=candidate.city,
                    ),
                )
            )
        ordered = [r for _, r in sorted(results, key=lambda par: par[0])]
        return ordered[offset : offset + limit]
