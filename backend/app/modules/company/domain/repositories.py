"""Puerto del repositorio de perfiles de comercio."""

from abc import ABC, abstractmethod
from collections.abc import Sequence
from dataclasses import dataclass
from uuid import UUID

from app.modules.company.domain.entities import CompanyProfile
from app.modules.company.domain.locations import CompanyLocation, LocationStatus
from app.modules.company.domain.value_objects import CompanyCategory


@dataclass(frozen=True)
class CompanyProfileBrief:
    """Lo que una lista de personas muestra del perfil de un comercio (panel
    de admin): el logo, el nombre del local, el rubro (si lo cargó) y la
    zona."""

    photo_url: str | None
    name: str
    category: CompanyCategory | None
    city: str | None


class CompanyProfileRepository(ABC):
    """Puerto de persistencia para PerfilComercio."""

    @abstractmethod
    async def add(self, profile: CompanyProfile) -> CompanyProfile:
        """Persiste un nuevo perfil y lo devuelve."""

    @abstractmethod
    async def update(self, profile: CompanyProfile) -> CompanyProfile:
        """Actualiza un perfil existente y lo devuelve."""

    @abstractmethod
    async def get_by_id(self, profile_id: UUID) -> CompanyProfile | None:
        """Busca un perfil por su id."""

    @abstractmethod
    async def list_by_ids(self, profile_ids: list[UUID]) -> dict[UUID, CompanyProfile]:
        """Busca varios perfiles por id en una sola consulta (`WHERE id IN
        (...)`). Devuelve un dict `{id: perfil}` (los ids inexistentes
        simplemente no aparecen). Usado para anotar listados (feed/mis-turnos)
        con nombre/logo de comercio sin 1 query por fila — ver P3,
        docs/audits/PERFORMANCE_REPORT.md."""

    @abstractmethod
    async def get_by_user_id(self, user_id: UUID) -> CompanyProfile | None:
        """Busca el perfil asociado a un usuario."""

    @abstractmethod
    async def exists_by_user_id(self, user_id: UUID) -> bool:
        """Indica si el usuario ya tiene un perfil de comercio."""

    @abstractmethod
    async def briefs_by_user_ids(self, user_ids: list[UUID]) -> dict[UUID, CompanyProfileBrief]:
        """Logo (`logo_url`), nombre, rubro y zona del comercio por id de
        usuario, en una sola consulta (misma idea que
        `VerificationRepository.verified_user_ids`). Para anotar listados que
        no pasan por `get_by_user_id` fila por fila (panel de admin). Quien no
        creó el perfil no viene."""

    @abstractmethod
    async def names_by_user_ids(self, user_ids: list[UUID]) -> dict[UUID, str]:
        """Nombre del comercio por id de usuario, en una sola consulta (mismo
        patrón que `briefs_by_user_ids`).

        Lo usa la cola de revisión del admin (ADR-0013): para decidir sobre
        una constancia de AFIP hay que poder comparar la razón social del PDF
        contra el nombre que el comercio cargó en la app. Sin eso el admin no
        puede hacer la única comprobación que importa."""

    @abstractmethod
    async def user_ids_by_name_search(self, search: str, *, limit: int = 200) -> list[UUID]:
        """Ids de usuario de los comercios cuyo nombre contiene `search` (sin
        distinguir mayúsculas; `%` y `_` van literales). Lo usa el buscador de
        "Personas" del admin: el dueño de un local suele figurar con su nombre
        propio y no con el del local."""

    @abstractmethod
    async def update_rating(self, profile_id: UUID, rating: float) -> None:
        """Actualiza el promedio de reputación calculado a partir de las reseñas."""

    @abstractmethod
    async def record_late_cancellation(self, profile_id: UUID) -> None:
        """Registra que el comercio canceló un turno con el trabajador ya
        confirmado (ADR-0007). Incrementa `late_cancellations` en 1. Nunca es
        un UPDATE manual: siempre pasa por acá, disparado por
        `ShiftService.cancel_shift`."""

    @abstractmethod
    async def record_published_shift(self, profile_id: UUID, count: int = 1) -> None:
        """Incrementa `events_published` en `count` (1 por turno publicado).
        Disparado por `ShiftService.publish_shift` en cada transición
        BORRADOR→PUBLICADO, y por `create_event` con todos sus puestos."""

    @abstractmethod
    async def record_payment(self, profile_id: UUID, *, on_time: bool) -> None:
        """Recalcula `on_time_payment_rate` como promedio móvil simple sobre
        `payments_recorded` (contador; la API lo expone como `payments_recorded`).
        Disparado por `ShiftService.mark_paid` — `on_time` lo decide el
        servicio comparando `paid_at` contra `end_at` con la tolerancia de
        `PAYMENT_TOLERANCE`."""

    @abstractmethod
    async def user_ids_with_profile(self, user_ids: Sequence[UUID]) -> set[UUID]:
        """De esas cuentas, las que ya crearon el perfil de su comercio.
        Una consulta."""

    @abstractmethod
    async def count_total(self, *, exclude_user_emails: frozenset[str] = frozenset()) -> int:
        """Total de comercios registrados (panel de admin, distribución de
        planes de suscripción): incluye a los que todavía no tienen fila en
        `subscriptions` (implícitamente en el plan por defecto, ver
        `SubscriptionRepository.get_or_create`). Sin los comercios de esos emails
        (cuentas de prueba e invitadas)."""


class CompanyLocationRepository(ABC):
    """Puerto de persistencia de los locales del comercio (ADR-0063)."""

    @abstractmethod
    async def add(self, location: CompanyLocation) -> CompanyLocation:
        """Guarda un local nuevo y lo devuelve."""

    @abstractmethod
    async def update(self, location: CompanyLocation) -> CompanyLocation:
        """Guarda los cambios de un local que ya existe."""

    @abstractmethod
    async def delete(self, location_id: UUID) -> None:
        """Borra un local. Los turnos que salieron de ahí conservan su
        dirección copiada; sólo pierden la referencia."""

    @abstractmethod
    async def get(self, location_id: UUID) -> CompanyLocation | None:
        """Un local por id, sin mirar de quién es (lo mira quien llama)."""

    @abstractmethod
    async def list_by_company(self, company_id: UUID) -> list[CompanyLocation]:
        """Los locales de un comercio: el principal primero, después por
        orden de alta."""

    @abstractmethod
    async def list_by_status(
        self, status: LocationStatus, *, limit: int = 200
    ) -> list[CompanyLocation]:
        """Locales en un estado, del que hace más que espera al más nuevo.
        Es la cola de revisión de administración."""

    @abstractmethod
    async def count_by_status(self, status: LocationStatus) -> int:
        """Cuántos locales hay en un estado (el número de la cola)."""

    @abstractmethod
    async def validated_count_by_company(self, company_ids: list[UUID]) -> dict[UUID, int]:
        """Cuántos locales validados tiene cada comercio, en una consulta. El
        que no tiene ninguno no viene. Lo mira quien revisa un local nuevo:
        no es lo mismo el primero de un comercio que el tercero."""
