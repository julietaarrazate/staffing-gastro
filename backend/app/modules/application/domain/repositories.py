"""Puerto del repositorio de postulaciones."""

from abc import ABC, abstractmethod
from collections.abc import Sequence
from dataclasses import dataclass
from datetime import datetime
from uuid import UUID

from app.modules.application.domain.entities import (
    ApplicantMatch,
    EnrichedApplicant,
    ShiftApplication,
)


@dataclass
class ApplicationStats:
    """Conteos agregados de `applications` para `application_to_acceptance_rate`
    (panel de admin). Agregado en SQL, mismo patrón que `UserCounts`."""

    total: int
    accepted: int


class IdentityReviewNudge(ABC):
    """Puerto hacia `verification`."""

    @abstractmethod
    async def postulacion_nueva(self, worker_user_id: UUID) -> None:
        """Esa persona se acaba de postular. Si su identidad está en revisión,
        la administración se entera: sin el sello el comercio no la puede
        elegir. No lanza."""


class ShiftApplicationRepository(ABC):
    """Puerto de persistencia para las postulaciones."""

    @abstractmethod
    async def add(self, application: ShiftApplication) -> ShiftApplication:
        """Persiste una nueva postulación y la devuelve."""

    @abstractmethod
    async def update(self, application: ShiftApplication) -> ShiftApplication:
        """Actualiza una postulación existente (estado y fecha) y la devuelve."""

    @abstractmethod
    async def get_by_id(self, application_id: UUID) -> ShiftApplication | None:
        """Busca una postulación por su id."""

    @abstractmethod
    async def get_by_shift_and_worker(
        self, shift_id: UUID, worker_profile_id: UUID
    ) -> ShiftApplication | None:
        """Busca la postulación de un trabajador a un turno, si existe."""

    @abstractmethod
    async def list_by_shift(self, shift_id: UUID) -> list[ShiftApplication]:
        """Lista las postulaciones a un turno (más recientes primero)."""

    @abstractmethod
    async def list_by_worker(
        self, worker_profile_id: UUID, *, limit: int = 50, offset: int = 0
    ) -> list[ShiftApplication]:
        """Lista las postulaciones de un trabajador (más recientes primero, paginado)."""

    @abstractmethod
    async def list_by_shift_enriched(self, shift_id: UUID) -> list[EnrichedApplicant]:
        """Postulantes de un turno con datos del trabajador (perfil + usuario),
        en pocas consultas (JOIN) en vez de 2 por postulante. Sin las cuentas
        suspendidas (ADR-0024)."""

    @abstractmethod
    async def find_applicant_by_name(
        self, company_id: UUID, name_query: str
    ) -> ApplicantMatch | None:
        """Busca, entre TODOS los postulantes a turnos de este comercio (no un
        directorio global de trabajadores — sólo gente que ya se postuló acá),
        el primero cuyo nombre contiene `name_query` (sin distinguir
        mayúsculas/acentos). Usado por el asistente de IA para "¿fulano está
        verificado?" sin necesitar una búsqueda de trabajadores por nombre a
        nivel plataforma, que no existe hoy y sería un alcance mayor."""

    @abstractmethod
    async def list_pending_by_worker(self, worker_profile_id: UUID) -> list[ShiftApplication]:
        """Todas las postulaciones PENDIENTE de un trabajador, sin paginar.

        Uso interno (no expuesto por API): detectar solapamiento de horarios
        al confirmar un turno (ver `ShiftService.confirm_assignment`, regla
        de doble turno)."""

    @abstractmethod
    async def count_pending_by_shift_ids(self, shift_ids: list[UUID]) -> dict[UUID, int]:
        """Postulaciones PENDIENTE de cada turno, en UNA consulta agrupada.
        Los turnos sin pendientes no aparecen en el resultado (equivalen a 0).
        No cuenta retiradas, rechazadas ni la aceptada, ni las de cuentas
        suspendidas (ADR-0024): el número coincide con la lista de postulantes."""

    @abstractmethod
    async def pending_applicant_user_ids_by_shift_ids(
        self, shift_ids: list[UUID]
    ) -> dict[UUID, list[UUID]]:
        """Los usuarios con postulación PENDIENTE de cada turno, en UNA
        consulta (mismas filas que `count_pending_by_shift_ids`). Para contar
        cuántos se pueden elegir con la verificación obligatoria."""

    @abstractmethod
    async def count_application_stats(self) -> ApplicationStats:
        """Cuenta postulaciones totales y aceptadas (`application_to_acceptance_rate`,
        panel de admin) — agregado en SQL, no una lista de filas."""

    @abstractmethod
    async def count_active_by_shift_ids(self, shift_ids: list[UUID]) -> dict[UUID, int]:
        """Postulaciones en pie por turno (ni retiradas ni desasignadas), para
        una lista de turnos en UNA consulta (GROUP BY). Los turnos sin
        postulaciones no aparecen."""

    @abstractmethod
    async def count_created_between(
        self, *, start: datetime, end: datetime, exclude_worker_emails: frozenset[str] = frozenset()
    ) -> int:
        """Postulaciones hechas (no las filas de quien fue asignado sin
        postularse) creadas en `[start, end)`, sin las de las cuentas de
        `exclude_worker_emails` (prueba e invitadas)."""

    @abstractmethod
    async def applicant_user_ids(self, user_ids: Sequence[UUID]) -> set[UUID]:
        """De esas cuentas de trabajador, las que alguna vez se postularon a
        un turno. Una consulta."""

    @abstractmethod
    async def user_ids_unassigned_after_confirming(self, user_ids: Sequence[UUID]) -> set[UUID]:
        """De esas cuentas, las que tuvieron un turno confirmado y lo dejaron
        (cancelaron o no se presentaron): la postulación quedó desasignada con
        ese motivo. Complementa lo que dice el turno, que al reabrirse borra
        a quien lo tenía."""

    @abstractmethod
    async def applicant_user_ids_since(self, since: datetime) -> set[UUID]:
        """Las cuentas que se postularon desde `since`."""

    @abstractmethod
    async def last_application_at(self, user_ids: Sequence[UUID]) -> dict[UUID, datetime]:
        """Cuándo fue la última postulación de cada cuenta; sin entrada, quien
        nunca se postuló."""

    @abstractmethod
    async def count_created_by_period(
        self, *, previous_start: datetime, current_start: datetime, end: datetime
    ) -> tuple[int, int]:
        """`(actual, anterior)`: postulaciones creadas en `[current_start,
        end)` y en `[previous_start, current_start)`, en una consulta."""
