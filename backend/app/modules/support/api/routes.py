"""Rutas HTTP del módulo support (tickets de soporte usuario ↔ Oído)."""

from typing import Annotated
from uuid import UUID

from fastapi import APIRouter, Depends, HTTPException, Query, status

from app.core.soltar_conexion import SoltarConexionDep
from app.core.paginacion import OffsetDep
from app.core.gemini import GeminiNotConfiguredError, GeminiRequestError, suggest_ticket_reply
from app.core.idempotency import IdempotencyRecorder, idempotent_allow_pending_terms
from app.core.rate_limit import RateLimiter
from app.modules.identity.api.dependencies import (
    get_current_user_allow_pending_terms,
    require_roles,
)
from app.modules.identity.domain.entities import User
from app.modules.identity.domain.value_objects import UserRole
from app.modules.support.api.dependencies import get_support_service
from app.modules.support.api.schemas import (
    AdminTicketResponse,
    CreateTicketRequest,
    CompanyRefResponse,
    MessageResponse,
    ReferencesResponse,
    SendMessageRequest,
    ShiftRefResponse,
    TicketDetailResponse,
    TicketOpenerResponse,
    TicketResponse,
    TicketSuggestionResponse,
)
from app.modules.support.application.services import SupportService
from app.modules.support.domain.exceptions import (
    EmptyMessageError,
    ReferenceNotFoundError,
    TicketClosedError,
    TicketNotClosedError,
    TicketNotFoundError,
)
from app.modules.support.domain.value_objects import TicketStatus

router = APIRouter(prefix="/support", tags=["support"])

ServiceDep = Annotated[SupportService, Depends(get_support_service)]
# Soporte queda abierto también para quien no aceptó los términos vigentes
# (ADR-0035, punto 6): tiene que poder preguntar, reclamar o pedir que le
# borren la cuenta sin aceptar antes un texto nuevo. Lo que es sólo de la
# admin (`AdminDep`) sigue con todos los frenos.
CurrentUserDep = Annotated[User, Depends(get_current_user_allow_pending_terms)]
RecorderDep = Annotated[IdempotencyRecorder, Depends(idempotent_allow_pending_terms)]
AdminDep = Annotated[User, Depends(require_roles(UserRole.ADMIN))]
LimitDep = Annotated[int, Query(ge=1, le=100)]

# PRODUCTION_HARDENING.md, mismo criterio que chat: autenticado, límite por
# usuario, no por IP.
_create_ticket_rate_limit = RateLimiter(
    max_attempts=10, window_seconds=3600, name="support_create_ticket"
)
# Confirmar qué se va a atar (U110): más holgado que crear, pero con tope.
_reference_rate_limit = RateLimiter(max_attempts=60, window_seconds=3600, name="support_reference")
_send_message_rate_limit = RateLimiter(
    max_attempts=30, window_seconds=60, name="support_send_message"
)
# Por admin, no por IP (mismo criterio que `_parse_shift_text_rate_limit` en
# shift/api/routes.py): protege contra un doble click/loop del frontend, no
# es la cuota real de Gemini (500/día, la aplica Google del lado del
# proveedor y se devuelve como GeminiRequestError si se agota).
_ai_suggestion_rate_limit = RateLimiter(
    max_attempts=15, window_seconds=600, name="support_ai_suggestion"
)

_TICKET_NOT_FOUND = HTTPException(
    status_code=status.HTTP_404_NOT_FOUND, detail="Consulta no encontrada"
)
# U110: mismo texto para el turno/comercio inexistente y para el ajeno.
_REFERENCE_NOT_FOUND = HTTPException(
    status_code=status.HTTP_404_NOT_FOUND, detail="No encontramos ese turno o comercio"
)


def _references_response(refs, *, is_admin: bool) -> ReferencesResponse:
    return ReferencesResponse(
        shift=(
            ShiftRefResponse(
                id=refs.shift.id,
                title=refs.shift.title,
                start_at=refs.shift.start_at,
                company_name=refs.shift.company_name,
            )
            if refs.shift
            else None
        ),
        company=(
            CompanyRefResponse(
                id=refs.company.id,
                name=refs.company.name,
                user_id=refs.company.user_id if is_admin else None,
            )
            if refs.company
            else None
        ),
    )


@router.post(
    "/tickets",
    response_model=TicketResponse,
    status_code=status.HTTP_201_CREATED,
    summary="Hacer una consulta a soporte",
)
async def create_ticket(
    payload: CreateTicketRequest,
    current_user: CurrentUserDep,
    service: ServiceDep,
    recorder: RecorderDep,
):
    _create_ticket_rate_limit.check(str(current_user.id))
    try:
        ticket, _first_message = await service.create_ticket(
            current_user.id,
            payload.category,
            payload.subject,
            payload.body,
            shift_id=payload.shift_id,
            company_id=payload.company_id,
        )
    except ReferenceNotFoundError as exc:
        raise _REFERENCE_NOT_FOUND from exc
    except EmptyMessageError as exc:
        raise HTTPException(
            status_code=status.HTTP_422_UNPROCESSABLE_CONTENT,
            detail="El asunto y el mensaje no pueden estar vacíos",
        ) from exc
    # Reintento con la misma Idempotency-Key: mismo ticket, sin duplicar (U012).
    response = TicketResponse.model_validate(ticket, from_attributes=True)
    await recorder.save(status.HTTP_201_CREATED, response.model_dump(mode="json"))
    return response


@router.get(
    "/reference",
    response_model=ReferencesResponse,
    summary="Qué turno o comercio se va a atar a una consulta nueva (para confirmarlo)",
)
async def get_reference(
    current_user: CurrentUserDep,
    service: ServiceDep,
    shift_id: UUID | None = None,
    company_id: UUID | None = None,
):
    # Mismas reglas y mismo 404 que al crear el ticket: ajeno = inexistente.
    _reference_rate_limit.check(str(current_user.id))
    try:
        refs = await service.resolve_references(
            current_user.id, shift_id=shift_id, company_id=company_id
        )
    except ReferenceNotFoundError as exc:
        raise _REFERENCE_NOT_FOUND from exc
    return _references_response(refs, is_admin=False)


@router.get(
    "/tickets/mine",
    response_model=list[TicketResponse],
    summary="Mis consultas a soporte",
)
async def list_my_tickets(
    current_user: CurrentUserDep, service: ServiceDep, limit: LimitDep = 50, offset: OffsetDep = 0
):
    return await service.list_my_tickets(current_user.id, limit=limit, offset=offset)


@router.get(
    "/tickets",
    response_model=list[AdminTicketResponse],
    summary="Todas las consultas a soporte (admin)",
)
async def list_all_tickets(
    _admin: AdminDep,
    service: ServiceDep,
    ticket_status: Annotated[TicketStatus | None, Query(alias="status")] = None,
    limit: LimitDep = 50,
    offset: OffsetDep = 0,
):
    return await service.list_all_tickets(status=ticket_status, limit=limit, offset=offset)


@router.get(
    "/tickets/{ticket_id}",
    response_model=TicketDetailResponse,
    summary="Detalle de una consulta (dueño o admin)",
)
async def get_ticket(ticket_id: UUID, current_user: CurrentUserDep, service: ServiceDep):
    try:
        ticket, messages = await service.get_ticket(
            current_user.id, ticket_id, is_admin=current_user.role == UserRole.ADMIN
        )
    except TicketNotFoundError as exc:
        raise _TICKET_NOT_FOUND from exc
    opened_by = None
    if current_user.role == UserRole.ADMIN:
        # Sólo el admin ve quién abrió el ticket (no-disclosure: un usuario
        # común sólo ve sus propios tickets y no necesita ese dato).
        opener = await service.get_opener(ticket.id)
        if opener is not None:
            opened_by = TicketOpenerResponse(
                user_id=opener.user_id, full_name=opener.full_name, role=opener.role
            )
    references = _references_response(
        await service.describe_references(ticket),
        is_admin=current_user.role == UserRole.ADMIN,
    )
    return TicketDetailResponse(
        opened_by=opened_by,
        references=references,
        id=ticket.id,
        user_id=ticket.user_id,
        category=ticket.category,
        subject=ticket.subject,
        status=ticket.status,
        shift_id=ticket.shift_id,
        company_id=ticket.company_id,
        created_at=ticket.created_at,
        updated_at=ticket.updated_at,
        messages=[MessageResponse.model_validate(m, from_attributes=True) for m in messages],
    )


@router.post(
    "/tickets/{ticket_id}/ai-suggestion",
    response_model=TicketSuggestionResponse,
    summary="Resumen + respuesta sugerida por IA para una consulta (admin)",
)
async def get_ticket_ai_suggestion(
    ticket_id: UUID, admin: AdminDep, service: ServiceDep, soltar_conexion: SoltarConexionDep
):
    # Sugerencia interna para el admin — nunca le contesta directo al
    # usuario, sólo precarga el campo de respuesta para que la persona de
    # soporte la revise/edite antes de mandar (mismo criterio "la IA sólo
    # precarga" que el turno por texto libre en shift/api/routes.py).
    _ai_suggestion_rate_limit.check(str(admin.id))
    try:
        ticket, messages = await service.get_ticket(admin.id, ticket_id, is_admin=True)
    except TicketNotFoundError as exc:
        raise _TICKET_NOT_FOUND from exc
    transcript = "\n".join(
        f"{'Usuario' if m.sender_user_id == ticket.user_id else 'Soporte'}: {m.body}"
        for m in messages
    )
    # La memoria: cómo resolvió el equipo los últimos casos de esta categoría.
    precedentes = await service.precedents_for(ticket)
    # La IA puede tardar: mientras tanto no se retiene la conexión a la base.
    await soltar_conexion()
    try:
        suggestion = await suggest_ticket_reply(
            ticket.subject,
            ticket.category.value,
            transcript,
            [(c.subject, c.question, c.reply) for c in precedentes],
        )
    except GeminiNotConfiguredError as exc:
        raise HTTPException(
            status_code=status.HTTP_503_SERVICE_UNAVAILABLE,
            detail="La sugerencia por IA no está configurada en este servidor",
        ) from exc
    except GeminiRequestError as exc:
        raise HTTPException(
            status_code=status.HTTP_502_BAD_GATEWAY,
            detail="No pudimos generar una sugerencia. Respondé a mano.",
        ) from exc
    return TicketSuggestionResponse(
        summary=suggestion.summary,
        suggested_reply=suggestion.suggested_reply,
        precedents_used=len(precedentes),
    )


@router.post(
    "/tickets/{ticket_id}/messages",
    response_model=MessageResponse,
    status_code=status.HTTP_201_CREATED,
    summary="Responder en una consulta (dueño, si está abierta, o admin)",
)
async def send_message(
    ticket_id: UUID,
    payload: SendMessageRequest,
    current_user: CurrentUserDep,
    service: ServiceDep,
    recorder: RecorderDep,
):
    _send_message_rate_limit.check(str(current_user.id))
    is_admin = current_user.role == UserRole.ADMIN
    try:
        message = await service.add_message(
            current_user.id, ticket_id, payload.body, is_admin=is_admin
        )
    except TicketNotFoundError as exc:
        raise _TICKET_NOT_FOUND from exc
    except TicketClosedError as exc:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Esta consulta ya está cerrada",
        ) from exc
    except EmptyMessageError as exc:
        raise HTTPException(
            status_code=status.HTTP_422_UNPROCESSABLE_CONTENT,
            detail="El mensaje no puede estar vacío",
        ) from exc
    response = MessageResponse.model_validate(message, from_attributes=True)
    await recorder.save(status.HTTP_201_CREATED, response.model_dump(mode="json"))
    return response


@router.post(
    "/tickets/{ticket_id}/close",
    response_model=TicketResponse,
    summary="Cerrar una consulta (dueño o admin)",
)
async def close_ticket(ticket_id: UUID, current_user: CurrentUserDep, service: ServiceDep):
    is_admin = current_user.role == UserRole.ADMIN
    try:
        return await service.close_ticket(current_user.id, ticket_id, is_admin=is_admin)
    except TicketNotFoundError as exc:
        raise _TICKET_NOT_FOUND from exc
    except TicketClosedError as exc:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Esta consulta ya está cerrada",
        ) from exc


@router.post(
    "/tickets/{ticket_id}/reopen",
    response_model=TicketResponse,
    summary="Reabrir una consulta cerrada (admin)",
)
async def reopen_ticket(ticket_id: UUID, _admin: AdminDep, service: ServiceDep):
    # La persona no reabre sola (decisión 12): sólo el admin, con este botón
    # o escribiéndole en el ticket cerrado.
    try:
        return await service.reopen_ticket(ticket_id)
    except TicketNotFoundError as exc:
        raise _TICKET_NOT_FOUND from exc
    except TicketNotClosedError as exc:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Esta consulta ya está abierta",
        ) from exc
