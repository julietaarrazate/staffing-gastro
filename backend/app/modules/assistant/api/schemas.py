"""Schemas Pydantic del asistente general de IA del panel del comercio."""

from datetime import date as Date
from datetime import datetime
from decimal import Decimal
from uuid import UUID

from pydantic import BaseModel, Field

from app.modules.worker.domain.value_objects import WorkerSkill


class AssistantQueryRequest(BaseModel):
    # Mismo tope que `ParseShiftTextRequest` (shift/api/schemas.py) — sin
    # esto, el rate limit acota la CANTIDAD de llamadas a Gemini pero no el
    # TAMAÑO de cada una (auditoría 2026-08-15, F4).
    text: str = Field(min_length=1, max_length=500)


class EventRoleDraft(BaseModel):
    position: WorkerSkill
    quantity: int
    # Desde 2026-12-19, cada rol trae su horario y su pago ya resueltos (los
    # del evento si el texto los dio una sola vez), qué le falta y qué se
    # dedujo. Opcionales: quien lea sólo `position`/`quantity` sigue andando.
    start_at: datetime | None = None
    end_at: datetime | None = None
    pay_amount: Decimal | None = None
    missing: list[str] = []
    assumptions: list[str] = []


class AssistantQueryResponse(BaseModel):
    """Un único campo por intent viene poblado; el resto queda en `None`. El
    frontend rama según `intent` — ver `AIAssistantFab.tsx`."""

    intent: str
    message: str | None = None
    # Cuántas consultas le quedan hoy a esta cuenta (tope diario por cuenta),
    # ya descontada esta. Para el «te quedan N consultas hoy» de la pantalla.
    remaining_today: int | None = None

    # `crear_turno`, `crear_evento` y `repetir_turno` (2026-12-19), para el
    # chequeo previo: `missing` es lo que falta definir, en palabras;
    # `assumptions`, lo que el asistente DEDUJO y el pedido no decía tal cual
    # ("Entendí 18:00 (dijiste "a las 6")"). Las dos se arman en código, con
    # textos fijos y datos validados: no las redacta el modelo.
    missing: list[str] | None = None
    assumptions: list[str] | None = None

    # `crear_turno` y `repetir_turno` (un borrador con los datos del turno
    # original; nunca se publica solo)
    position: WorkerSkill | None = None
    start_at: datetime | None = None
    end_at: datetime | None = None
    pay_amount: Decimal | None = None
    urgent: bool | None = None
    meal: bool | None = None
    tips: bool | None = None
    dress_code: str | None = None

    # `crear_evento` (comparte start_at/end_at/pay_amount/urgent/meal/tips/
    # dress_code de arriba, `position` queda en null — cada rol tiene el suyo).
    event_positions: list[EventRoleDraft] | None = None

    # `consultar_turnos`
    query_summary: str | None = None
    query_count: int | None = None
    query_tab: str | None = None

    # `buscar_candidatos`
    search_position: WorkerSkill | None = None

    # `ver_postulantes`
    matched_shift_id: UUID | None = None

    # `repetir_turno`: de qué turno propio salió el borrador.
    repeated_from_shift_id: UUID | None = None

    # `consultar_verificacion`
    verification_full_name: str | None = None
    verification_verified: bool | None = None


class WorkerQueryRequest(BaseModel):
    text: str = Field(min_length=1, max_length=500)


class WorkerQueryResponse(BaseModel):
    """Respuesta del asistente del trabajador: filtros estructurados para
    `GET /shifts/feed`, nunca resultados ya resueltos (ver docstring de
    `interpret_worker_shift_query` en `core/gemini.py`) — el frontend arma la
    búsqueda con esto (zona -> lat/lng via la tabla de barrios que ya tiene,
    radio, fecha) y la ejecuta contra el feed real."""

    intent: str
    message: str | None = None
    # Cuántas consultas le quedan hoy a esta cuenta, ya descontada esta.
    remaining_today: int | None = None
    positions: list[WorkerSkill] | None = None
    zone_name: str | None = None
    radius_km: float | None = None
    # "hoy", "fecha" (un día puntual: viene en `date`) o "todos".
    date_filter: str | None = None
    # Día pedido ("estoy libre el sábado"), calculado en el servidor.
    date: Date | None = None


class AssistantQuotaResponse(BaseModel):
    """Cuánto le queda hoy a la cuenta en su asistente. Sólo lee: preguntar
    no gasta una consulta."""

    remaining_today: int
    daily_limit: int
