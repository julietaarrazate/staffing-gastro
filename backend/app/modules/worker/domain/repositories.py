"""Puerto del repositorio de perfiles de trabajador."""

from abc import ABC, abstractmethod
from collections.abc import Sequence
from dataclasses import dataclass
from datetime import datetime
from uuid import UUID

from app.modules.worker.domain.entities import WorkerProfile
from app.modules.worker.domain.value_objects import CvFile


@dataclass
class WorkerEngagementStats:
    """Conteos agregados de `worker_profiles` para `no_show_rate` y
    `worker_completion_repeat_rate` (panel de admin). Agregado en SQL sobre
    columnas ya existentes (`events_completed`/`cancellations`/`no_shows`,
    ver docs/reference/REPUTATION.md) — sin tabla nueva.

    `no_show_rate` = `no_shows_total / (completed_total + cancellations_total
    + no_shows_total)`: mismo denominador que `_performance_score` de
    matching (`matching/domain/scoring.py`), pero agregado a nivel
    plataforma en vez de por trabajador.

    `worker_completion_repeat_rate` = `workers_with_2plus_events /
    workers_with_1plus_events`. OJO: mide repetición de COMPLETACIÓN entre
    quienes ya completaron ≥1 turno — NO es "% de trabajadores que vuelven a
    usar Oído" (retención). Un trabajador que se postuló muchas veces y
    nunca fue elegido (`events_completed == 0`) no entra en ninguno de los
    dos conteos. Ver docs/audits/ETAPA1_QUALITY_REVIEW.md §1.4.
    """

    completed_total: int
    cancellations_total: int
    no_shows_total: int
    workers_with_1plus_events: int
    workers_with_2plus_events: int


@dataclass(frozen=True)
class WorkerProfileBrief:
    """Lo que una lista de personas muestra del perfil de quien trabaja (panel
    de admin): la foto, los oficios en el orden en que los cargó (el primero
    es el principal) y la zona."""

    photo_url: str | None
    skills: tuple[str, ...]
    city: str | None

    @property
    def main_skill(self) -> str | None:
        return self.skills[0] if self.skills else None


class WorkerProfileRepository(ABC):
    """Puerto de persistencia para PerfilTrabajador."""

    @abstractmethod
    async def add(self, profile: WorkerProfile) -> WorkerProfile:
        """Persiste un nuevo perfil y lo devuelve."""

    @abstractmethod
    async def update(self, profile: WorkerProfile) -> WorkerProfile:
        """Actualiza un perfil existente y lo devuelve."""

    @abstractmethod
    async def get_by_id(self, profile_id: UUID) -> WorkerProfile | None:
        """Busca un perfil por su id."""

    @abstractmethod
    async def lock_agenda(self, profile_id: UUID) -> None:
        """Toma el bloqueo de la agenda de la persona hasta el próximo commit
        o rollback de la sesión, para serializar lo que lee y escribe sobre
        sus turnos comprometidos (regla de doble turno, CON-11). Quien llega
        segundo espera a que el primero confirme. Sin fila, no hace nada."""

    @abstractmethod
    async def get_by_user_id(self, user_id: UUID) -> WorkerProfile | None:
        """Busca el perfil asociado a un usuario."""

    @abstractmethod
    async def exists_by_user_id(self, user_id: UUID) -> bool:
        """Indica si el usuario ya tiene un perfil de trabajador."""

    @abstractmethod
    async def briefs_by_user_ids(self, user_ids: list[UUID]) -> dict[UUID, WorkerProfileBrief]:
        """Foto, oficios y zona por id de usuario, en una sola consulta (misma
        idea que `VerificationRepository.verified_user_ids`). Para anotar
        listados que no pasan por `get_by_user_id` fila por fila (panel de
        admin). Quien no cargó el perfil no viene."""

    @abstractmethod
    async def count_by_main_skill(
        self, *, exclude_emails: frozenset[str] = frozenset()
    ) -> dict[str | None, int]:
        """Cuántas cuentas de trabajador activas hay por oficio principal (el
        primero de la lista del perfil). Bajo `None`, las que no cargaron el
        perfil o no tienen ningún oficio. Sin las cuentas de prueba ni las de
        `exclude_emails` (invitadas y de «Ver como»), como el resto de los
        números del panel. Una consulta."""

    @abstractmethod
    async def names_by_profile_ids(self, profile_ids: list[UUID]) -> dict[UUID, str]:
        """Nombre del trabajador por id de PERFIL, en una sola consulta (mismo
        criterio batch que `briefs_by_user_ids`: quien anota un listado no
        puede permitirse una consulta por fila). Va por id de perfil y no de
        usuario porque es lo que guardan los turnos (`Shift.worker_profile_id`).
        El nombre vive en `User.full_name`, así que la implementación hace el
        join; quien llama no necesita saberlo."""

    @abstractmethod
    async def update_rating(self, profile_id: UUID, rating: float) -> None:
        """Actualiza el promedio de reputación calculado a partir de las reseñas."""

    @abstractmethod
    async def record_completed_shift(
        self, profile_id: UUID, *, punctual: bool | None
    ) -> None:
        """Registra un turno finalizado con éxito para el trabajador.

        Incrementa `events_completed` en 1 y, si el turno cuenta para la
        puntualidad, suma una muestra (`punctuality_samples`) y recalcula
        `punctuality_rate` = turnos a horario / turnos que cuentan
        (ADR-0047). También recalcula `badges`/`level` (ADR-0004).

        `punctual=None`: el turno no cuenta para la puntualidad (sin llegada
        marcada, o lo tomó ya empezado, U080): suma como completado y la
        puntualidad queda como estaba.
        """

    @abstractmethod
    async def record_punctuality(
        self, profile_id: UUID, *, punctual: bool, previous: bool | None = None
    ) -> None:
        """Lo que respondió el comercio a «¿Llegó a horario?» al calificar
        (ADR-0047) entra en la puntualidad. `previous` es lo que el turno ya
        sumaba al cerrarse: `None` si no contaba (se suma una muestra nueva) o
        `False` si contaba como tarde (se corrige esa misma muestra, sin
        duplicarla). No toca `events_completed`: el turno ya se contó.
        Atómico: suma en la base, sin leer y reescribir."""

    @abstractmethod
    async def use_notice_allowance(self, profile_id: UUID, ahora: datetime) -> bool:
        """Gasta uno de los avisos sin peso del período (`domain/avisos.py`).
        `True` si quedaba uno (la cancelación no suma); `False` si ya gastó
        los del período: ahí el caso de uso la registra como cualquier otra.
        """

    @abstractmethod
    async def record_cancellation(self, profile_id: UUID) -> None:
        """Registra que el trabajador canceló una asignación ya confirmada
        (ADR-0004). Incrementa `cancellations` en 1 y recalcula `badges`/
        `level`, igual que `record_completed_shift`.
        """

    @abstractmethod
    async def record_arrival_report(self, profile_id: UUID) -> None:
        """Suma un aviso de llegada sin ubicación (ADR-0061). No toca la
        reputación ni las insignias: es sólo un contador para la
        administración."""

    @abstractmethod
    async def record_no_show(self, profile_id: UUID) -> None:
        """Registra que el comercio marcó al trabajador como no presentado
        en un turno ya confirmado (ADR-0007). Incrementa `no_shows` en 1 y
        recalcula `badges`/`level`, igual que `record_cancellation`. Nunca es
        un UPDATE manual: siempre pasa por acá, disparado por
        `ShiftService.mark_no_show`.
        """

    @abstractmethod
    async def claim_available_now_ask(
        self, profile_id: UUID, until: datetime, asked_at: datetime
    ) -> bool:
        """Anota que se le preguntó «¿Seguís disponible?» (ADR-0062) y dice si
        le toca a quien llama mandar la pregunta. `True` una sola vez por
        ventana: sólo si «Disponible ahora» sigue venciendo en `until` (la
        persona no lo apagó ni lo renovó mientras tanto) y todavía no se le
        había preguntado. Toca un solo dato: no pisa el resto del perfil."""

    @abstractmethod
    async def save_available_now(self, profile: WorkerProfile) -> WorkerProfile:
        """Guarda lo que la persona hizo con «Disponible ahora» (prenderlo,
        seguir o apagarlo): la posición, hasta cuándo, y la pregunta en blanco.
        Escribe esos cuatro datos SIEMPRE y nada más del perfil, para que una
        pregunta anotada por el reloj en el mismo instante no quede pegada a la
        ventana nueva. Devuelve el perfil como quedó."""

    @abstractmethod
    async def expire_available_now(self, profile_id: UUID, until: datetime) -> bool:
        """Apaga «Disponible ahora» porque venció, y dice si lo apagó. Sólo si
        sigue venciendo en `until`: si la persona tocó «Sí, 2 horas más» entre
        que la pasada la listó y este momento, no se toca nada (ADR-0062)."""

    @abstractmethod
    async def list_with_available_now_set(self) -> list[WorkerProfile]:
        """Perfiles con "Disponible ahora" (ADR-0014) alguna vez prendido y
        todavía no limpiado — sea que siga vigente o que ya haya vencido su
        TTL. Usado por el scheduler para borrar la posición de los que ya
        vencieron (`WorkerProfile.is_available_now`/`stop_available_now`);
        no filtra por vencimiento en SQL para no duplicar esa regla fuera del
        dominio (mismo criterio que los chequeos de `shift/scheduler.py`)."""

    @abstractmethod
    async def count_engagement_stats(self) -> WorkerEngagementStats:
        """Cuenta agregados de compromiso de trabajadores (`no_show_rate`,
        `worker_repeat_rate`, panel de admin) — agregado en SQL, no una
        lista de filas."""

    @abstractmethod
    async def user_ids_with_complete_profile(self, user_ids: Sequence[UUID]) -> set[UUID]:
        """De esas cuentas, las que tienen el perfil «completo»: zona
        (latitud y longitud) y al menos un oficio cargados. Es la misma
        regla con la que la app muestra «Te falta completar…» al
        trabajador. Una consulta."""


class CvFileStorage(ABC):
    """Dónde vive el archivo del CV (ADR-0021, actualización 2026-11-19). El
    adaptador es Cloudinary con entrega privada; el dominio sólo sabe que
    hay un link que vence, que un archivo lo subió alguien, y que una URL
    puede ser de un archivo del storage o un link pegado a mano."""

    @abstractmethod
    def link_for(self, file: CvFile, expires_at: datetime, download: bool = False) -> str:
        """Link que abre el archivo hasta `expires_at` (y lo baja con
        `download`)."""

    @abstractmethod
    def was_uploaded_by(self, file: CvFile, user_id: UUID) -> bool:
        """¿Lo subió esa cuenta, con la firma del CV? Un archivo que no pasa
        esto no entra a un perfil: si no, quien vio el link de otro (y con él
        su nombre de archivo) se lo podía poner en su propio perfil."""

    @abstractmethod
    def file_from_url(self, url: str) -> CvFile | None:
        """Si `url` es de un archivo de este storage, su referencia (un CV
        viejo subido público, o lo que manda una versión vieja de la app
        después de subir uno privado). Un link pegado a mano da `None`."""


class CvFileDeletionQueue(ABC):
    """Manda a borrar los archivos de CV que se dejaron de usar, con
    reintentos si el storage falla (la cola del ADR-0021, «Borrado al
    decidir»)."""

    @abstractmethod
    async def enqueue(self, files: list[CvFile]) -> None:
        """El pedido entra en la misma transacción que el perfil: se confirma
        con el próximo commit del repositorio (si el perfil no se guarda, el
        archivo no se borra) y el borrado corre después de responder."""

    @abstractmethod
    async def was_released(self, file: CvFile) -> bool:
        """¿Ese archivo ya se mandó a borrar (pendiente o ya borrado)? Un
        archivo así no vuelve a entrar a un perfil."""
