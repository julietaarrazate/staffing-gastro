"""Puerto del repositorio de reseñas."""

from abc import ABC, abstractmethod
from collections.abc import Sequence
from datetime import datetime
from uuid import UUID

from app.modules.review.domain.entities import Review


class ReviewRepository(ABC):
    """Puerto de persistencia para las reseñas."""

    @abstractmethod
    async def add(self, review: Review) -> Review:
        """Persiste una nueva reseña y la devuelve."""

    @abstractmethod
    async def get_by_shift_and_reviewer(
        self, shift_id: UUID, reviewer_user_id: UUID
    ) -> Review | None:
        """Busca la reseña que un usuario ya dejó en un turno, si existe."""

    @abstractmethod
    async def get_by_id(self, review_id: UUID) -> Review | None:
        """Busca una reseña."""

    @abstractmethod
    async def by_reviewer_in_shifts(
        self, reviewer_user_id: UUID, shift_ids: Sequence[UUID]
    ) -> dict[UUID, Review]:
        """La reseña que esa persona dejó en cada uno de esos turnos, en una
        sola consulta. Los turnos sin su reseña no están."""

    @abstractmethod
    async def list_involving(self, user_id: UUID, *, limit: int, offset: int) -> list[Review]:
        """Las que recibió y las que dejó una persona, las más nuevas primero.
        Para la administración: incluye las de cuentas de prueba."""

    @abstractmethod
    async def set_comment_hidden(
        self, review_id: UUID, *, by: UUID | None, at: datetime | None
    ) -> None:
        """Oculta el comentario (con quién y cuándo) o lo vuelve a mostrar
        (los dos en `None`)."""

    @abstractmethod
    async def list_by_shift(self, shift_id: UUID) -> list[Review]:
        """Lista las reseñas dejadas en un turno."""

    @abstractmethod
    async def list_received_by_user(self, user_id: UUID) -> list[Review]:
        """Lista las reseñas recibidas por un usuario, de más reciente a más vieja.
        Sin las que una cuenta de prueba le dejó a una real (ADR-0049)."""

    @abstractmethod
    async def average_rating(self, user_id: UUID) -> float:
        """Promedio de las calificaciones recibidas por un usuario (0.0 si no
        tiene). Sin las que una cuenta de prueba le dejó a una real (ADR-0049)."""

    @abstractmethod
    async def publish(self, review_id: UUID, at: datetime) -> bool:
        """Marca una reseña como publicada. `True` si la publicó esta
        llamada; `False` si ya lo estaba (dos envíos a la vez)."""

    @abstractmethod
    async def list_due_for_publication(self, now: datetime) -> list[Review]:
        """Las que siguen sin publicar y ya les toca: cerró su plazo, o la
        otra parte del turno también calificó (dos envíos a la vez que no se
        vieron)."""

    @abstractmethod
    async def next_window_close(self) -> datetime | None:
        """El cierre de plazo más cercano entre las que siguen sin publicar."""

    @abstractmethod
    async def reviewee_ids_by_reviewer(self, reviewer_user_id: UUID) -> set[UUID]:
        """A quiénes calificó un usuario (ADR-0049: si la cuenta cambia de
        marca de prueba, sus promedios se recalculan)."""
