"""Entidad de dominio PerfilTrabajador.

Modela el perfil de un trabajador de forma pura (sin ORM ni HTTP).
Las métricas e insignias son gestionadas por el sistema, no editables por el usuario.
"""

from dataclasses import dataclass, field
from datetime import date, datetime, timedelta, timezone
from uuid import UUID, uuid4

from app.core.dt import naive as _naive
from app.core.tz import hoy_art
from app.modules.worker.domain.value_objects import (
    CvFile,
    GamificationLevel,
    WorkerBadge,
    WorkerSkill,
)

# Cuánto dura "Disponible ahora" desde que se prende o desde que la persona
# elige seguir. Eran 4 horas (ADR-0014); desde el ADR-0062 son 2: con esos
# metros el comercio decide a quién llamar para un turno urgente, y una
# posición de hace cuatro horas ya no dice dónde está la persona.
AVAILABLE_NOW_TTL = timedelta(hours=2)

# ADR-0062: cuánto antes de apagarse se le pregunta «¿Seguís disponible?».
# Antes se apagaba sin avisar y la persona dejaba de salir como disponible
# aunque siguiera libre.
AVAILABLE_NOW_ASK_BEFORE = timedelta(minutes=15)


@dataclass
class WorkerProfile:
    """Raíz de agregado PerfilTrabajador (1:1 con un Usuario de rol worker)."""

    user_id: UUID

    # --- Datos del perfil (editables por el trabajador) ---
    photo_url: str | None = None
    birth_date: date | None = None
    city: str | None = None
    bio: str | None = None
    latitude: float | None = None
    longitude: float | None = None
    skills: list[WorkerSkill] = field(default_factory=list)
    years_experience: int = 0
    languages: list[str] = field(default_factory=list)
    certifications: list[str] = field(default_factory=list)
    # El CV subido, privado (ADR-0021, actualización 2026-11-19). Se ve con
    # un link que vence, nunca con una URL fija.
    cv_file: CvFile | None = None
    # Un link pegado a mano (Drive, LinkedIn: lo controla la persona) o, hasta
    # que corre `scripts/privatize_worker_cvs.py`, la URL pública de un CV
    # subido antes del 2026-11-19. Nunca a la vez que `cv_file`.
    cv_url: str | None = None
    # Nombre de archivo original (F1 auditoría 2026-08-10): el `public_id` es
    # un hash, no el nombre real del archivo — sin esto, la UI no tenía forma
    # de mostrar algo legible. Sólo tiene sentido con un archivo subido (no
    # con un link pegado a mano).
    cv_filename: str | None = None
    is_available: bool = True

    # --- "Disponible ahora" (ADR-0014) ---
    # Una sola posición capturada al prenderlo, vigente por AVAILABLE_NOW_TTL
    # o hasta que se apague — nunca un seguimiento continuo (alternativa
    # descartada explícitamente en el ADR). Reemplaza a latitude/longitude
    # para medir distancia mientras está vigente; fuera de esa ventana, el
    # matching y el mapa vuelven solos a la zona del perfil.
    available_now_latitude: float | None = None
    available_now_longitude: float | None = None
    available_now_until: datetime | None = None
    # ADR-0062: cuándo se le preguntó «¿Seguís disponible?» en esta ventana.
    # Sirve para preguntar una sola vez: se vacía al prender, al seguir y al
    # apagar.
    available_now_asked_at: datetime | None = None

    # --- Métricas (gestionadas por el sistema) ---
    rating: float = 0.0
    events_completed: int = 0
    punctuality_rate: float = 0.0
    # Cuántos turnos cuentan para la puntualidad (ADR-0047). El porcentaje se
    # muestra recién con 3 o más; antes, «sin datos todavía».
    punctuality_samples: int = 0
    cancellations: int = 0
    # Avisos con tiempo que no pesaron en el período en curso, y cuándo
    # empezó ese período (`worker/domain/avisos.py`).
    notice_window_started_at: datetime | None = None
    notice_cancellations_used: int = 0
    # No-show (Parte C, PRIMER_TURNO_REAL_SPEC / ADR-0007): distinto de
    # `cancellations` (el trabajador avisa antes de que el comercio lo
    # necesite) — acá el trabajador quedó CONFIRMADO/EN_CAMINO y el comercio
    # lo marcó manualmente como no presentado. Señal más grave, se pondera
    # aparte (ver `matching/domain/scoring.py` y `worker/domain/rules.py`).
    no_shows: int = 0
    # Cuántas veces avisó que llegó sin ubicación (ADR-0061). No pesa en nada:
    # es para que la administración vea si alguien lo usa seguido.
    arrival_reports: int = 0
    badges: list[WorkerBadge] = field(default_factory=list)
    level: GamificationLevel = GamificationLevel.BRONCE

    id: UUID = field(default_factory=uuid4)
    created_at: datetime | None = None
    updated_at: datetime | None = None

    @property
    def age(self) -> int | None:
        """Edad calculada a partir de la fecha de nacimiento.

        Usa `hoy_art()` (fecha de negocio en Argentina), no `date.today()`:
        el servidor corre en UTC (Render) y `date.today()` puede adelantar
        el cumpleaños un día entre las 21:00 y las 00:00 ART (fix TZ, ver
        `docs/BUGS.md`)."""
        if self.birth_date is None:
            return None
        today = hoy_art()
        return (
            today.year
            - self.birth_date.year
            - ((today.month, today.day) < (self.birth_date.month, self.birth_date.day))
        )

    @property
    def has_cv(self) -> bool:
        return self.cv_file is not None or bool(self.cv_url)

    def change_cv(
        self, file: CvFile | None, url: str | None, filename: str | None
    ) -> CvFile | None:
        """Pone el CV (un archivo subido o un link pegado; el archivo gana) o lo
        saca, y devuelve el archivo subido que dejó de usar, para que se
        borre del storage (ADR-0021, actualización 2026-11-19). Si el archivo
        sigue siendo el mismo, no devuelve nada."""
        released = (
            self.cv_file
            if self.cv_file is not None and not self.cv_file.same_file(file)
            else None
        )
        self.cv_file = file
        self.cv_url = None if file is not None else (url or None)
        self.cv_filename = filename if self.has_cv else None
        return released

    @property
    def is_available_now(self) -> bool:
        """`True` mientras "Disponible ahora" sigue vigente (ADR-0014):
        prendido y todavía no venció su ventana."""
        if self.available_now_until is None:
            return False
        return _naive(datetime.now(timezone.utc)) < _naive(self.available_now_until)

    @property
    def available_now_position(self) -> tuple[float, float] | None:
        """La posición de "Disponible ahora" MIENTRAS sigue vigente; `None` si
        está apagado, si venció o si no hay punto guardado. Es la única puerta
        para leer esa posición fuera de este módulo: quien la use (el feed del
        propio trabajador, ADR-0043) no puede olvidarse del vencimiento."""
        if not self.is_available_now:
            return None
        if self.available_now_latitude is None or self.available_now_longitude is None:
            return None
        return (self.available_now_latitude, self.available_now_longitude)

    @property
    def available_now_ask_from(self) -> datetime | None:
        """Desde cuándo se le pregunta «¿Seguís disponible?» (ADR-0062): los
        últimos `AVAILABLE_NOW_ASK_BEFORE` de la ventana. `None` si está
        apagado o venció."""
        if not self.is_available_now or self.available_now_until is None:
            return None
        return self.available_now_until - AVAILABLE_NOW_ASK_BEFORE

    def available_now_ask_is_due(self, now: datetime) -> bool:
        """¿Toca preguntarle ahora si sigue? Sí en los últimos
        `AVAILABLE_NOW_ASK_BEFORE` de la ventana, y una sola vez."""
        if self.available_now_until is None or self.available_now_asked_at is not None:
            return False
        hasta = _naive(self.available_now_until)
        return hasta - AVAILABLE_NOW_ASK_BEFORE <= _naive(now) < hasta

    def mark_available_now_asked(self, now: datetime) -> None:
        self.available_now_asked_at = now

    def go_available_now(self, latitude: float, longitude: float) -> None:
        """Prende "Disponible ahora": captura ESTA posición, vigente por
        `AVAILABLE_NOW_TTL` o hasta apagarlo. No acumula historial — cada
        activación pisa a la anterior, igual que `Shift.report_en_route_location`.
        Seguir («Sí, 2 horas más», ADR-0062) es volver a prenderlo: la
        persona lo toca y se toma la posición de ese momento.

        Sin guard sobre `is_available`: si está en `False`, `search_workers`
        y el matching ya lo excluyen antes de llegar a usar esta posición
        (filtro `is_available` en SQL) — prenderlo sin estar disponible es un
        no-op inofensivo, no un estado inválido que haya que rechazar."""
        self.available_now_latitude = latitude
        self.available_now_longitude = longitude
        self.available_now_until = datetime.now(timezone.utc) + AVAILABLE_NOW_TTL
        self.available_now_asked_at = None

    def stop_available_now(self) -> None:
        """Apaga "Disponible ahora" ya sea a mano, por vencimiento del TTL
        (scheduler) o al cerrar sesión. Idempotente: no falla si ya estaba
        apagado."""
        self.available_now_latitude = None
        self.available_now_longitude = None
        self.available_now_until = None
        self.available_now_asked_at = None
