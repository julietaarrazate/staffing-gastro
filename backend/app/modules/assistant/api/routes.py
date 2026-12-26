"""Rutas HTTP del módulo assistant (asistente general de IA del panel del
comercio: crear turno/evento, consultar turnos, buscar candidatos, ver
postulantes, consultar verificación de un postulante puntual — todo a partir
de una descripción en texto libre o dictada).
"""

from typing import Annotated
from uuid import UUID

from fastapi import APIRouter, Depends, HTTPException, Request, status

from app.core.soltar_conexion import SoltarConexionDep
from app.core.dt import parse_iso_datetime
from app.core.gemini import (
    AssistantQueryResult,
    GeminiBlockedError,
    GeminiNotConfiguredError,
    GeminiRequestError,
    GeminiUnavailableError,
    interpret_assistant_query,
    texto_sin_contenido,
    interpret_worker_shift_query,
)
from app.core.config import settings
from app.core.rate_limit import RateLimiter
from app.modules.assistant.api.dependencies import get_assistant_service
from app.modules.assistant.api.schemas import (
    AssistantQueryRequest,
    AssistantQuotaResponse,
    AssistantQueryResponse,
    EventRoleDraft,
    WorkerQueryRequest,
    WorkerQueryResponse,
)
from app.modules.assistant.application.services import AssistantService
from app.modules.identity.api.dependencies import per_account_quota_key, require_roles
from app.modules.identity.domain.entities import User
from app.modules.identity.domain.value_objects import UserRole
from app.modules.shift.api.dependencies import get_my_company_id
from app.modules.verification.api.dependencies import get_verification_service
from app.modules.verification.application.services import VerificationService

router = APIRouter(prefix="/assistant", tags=["assistant"])

# Texto FIJO cuando el pedido no es de Oído (o pide algo que el asistente no
# hace): no lo redacta el modelo, así no hay forma de hacerlo decir otra cosa.
FUERA_DE_TEMA_COMERCIO = (
    "Sólo puedo ayudarte con cosas de Oído: publicar turnos, buscar personal, "
    "ver tus postulantes y cómo usar la app."
)
FUERA_DE_TEMA_TRABAJADOR = (
    "Sólo puedo ayudarte con cosas de Oído: buscar turnos, tu perfil y cómo usar la app."
)

# Texto FIJO cuando Google no devolvió contenido (pedido o respuesta
# bloqueados por sus filtros, respuesta vacía): no es una caída del servicio
# ni un error nuestro, así que no sale como 5xx.
NO_PUDE_INTERPRETAR = "No pude interpretar ese pedido. Probá decirlo de otra forma."
SIN_TURNO_PARA_REPETIR = (
    "No encontré un turno tuyo así para repetir. Contame el puesto, el día, el horario "
    "y el pago, y lo armo de cero."
)

ServiceDep = Annotated[AssistantService, Depends(get_assistant_service)]
# Sólo el comercio (dueño de sus turnos/postulantes) usa el asistente; ya
# fuerza rol EMPLOYER internamente (ver `get_my_company_id`).
CompanyIdDep = Annotated[UUID, Depends(get_my_company_id)]
VerificationDep = Annotated[VerificationService, Depends(get_verification_service)]
WorkerUserDep = Annotated[User, Depends(require_roles(UserRole.WORKER))]
EmployerUserDep = Annotated[User, Depends(require_roles(UserRole.EMPLOYER))]

# Por comercio, no por IP (mismo criterio que parse-shift-text/ai-suggestion
# de soporte — protege contra un doble click/loop del frontend, no es la
# cuota real de Gemini). La cuenta invitada compartida cuenta por IP
# (`per_account_quota_key`, revisión 2026-10-21).
_assistant_query_rate_limit = RateLimiter(
    max_attempts=5, window_seconds=600, name="assistant_query"
)

# Por trabajador (mismo criterio que `_assistant_query_rate_limit` arriba).
_worker_query_rate_limit = RateLimiter(
    max_attempts=5, window_seconds=600, name="worker_assistant_query"
)

# Tope por día y por cuenta (revisión de seguridad 2026-10-20): los de arriba
# frenan un loop, pero dejaban 2.000 consultas por día a una sola cuenta. Son
# 20 por cuenta y por día en cada asistente (`ASSISTANT_DAILY_LIMIT_PER_ACCOUNT`),
# bien debajo del tope global de Gemini (100 y 120): una cuenta no puede gastar
# el cupo de todos (2026-12-19). La cuenta invitada compartida cuenta por IP
# (`per_account_quota_key`). El tope global de toda la app está en
# `app/core/gemini.py`. Se lee al importar: cambiarlo es una variable de entorno.
_TOPE_DIARIO_MENSAJE = "Llegaste al máximo de consultas por día. Probá más tarde."
_assistant_query_daily_limit = RateLimiter(
    max_attempts=settings.assistant_daily_limit_per_account,
    window_seconds=86_400,
    name="assistant_query_daily",
    exceeded_message=_TOPE_DIARIO_MENSAJE,
)
_worker_query_daily_limit = RateLimiter(
    max_attempts=settings.assistant_daily_limit_per_account,
    window_seconds=86_400,
    name="worker_assistant_query_daily",
    exceeded_message=_TOPE_DIARIO_MENSAJE,
)


@router.post(
    "/query",
    response_model=AssistantQueryResponse,
    summary="Asistente general del panel: interpreta el pedido en texto libre y arma la respuesta",
)
async def query(
    payload: AssistantQueryRequest,
    company_id: CompanyIdDep,
    current_user: EmployerUserDep,
    service: ServiceDep,
    verification: VerificationDep,
    request: Request,
    soltar_conexion: SoltarConexionDep,
) -> AssistantQueryResponse:
    quota_key = per_account_quota_key(current_user, request, account_key=str(company_id))
    # Vacío o sólo símbolos: se contesta sin gastar cupo ni llamar a Gemini.
    if texto_sin_contenido(payload.text):
        return AssistantQueryResponse(
            intent="desconocido",
            message="No entendí bien qué necesitás. ¿Podés reformularlo?",
            remaining_today=_assistant_query_daily_limit.remaining(quota_key),
        )
    _assistant_query_rate_limit.check(quota_key)
    _assistant_query_daily_limit.check(quota_key)
    # Ya descontada esta consulta. Sólo lee el limitador.
    remaining_today = _assistant_query_daily_limit.remaining(quota_key)
    # P2 (Julieta: "la IA tiene que aprender cosas de cada persona, está muy
    # genérica"): contexto de turnos anteriores de ESTE comercio, para que
    # el asistente complete campos que el texto no menciona (puesto más
    # pedido, horario típico, pago típico) en vez de dejarlos siempre en
    # null. `None` si no hay suficiente historial — Gemini ignora el bloque
    # de contexto cuando no se lo mandamos.
    company_context = await service.build_context_summary(company_id)
    # La IA puede tardar: mientras tanto no se retiene la conexión a la base.
    await soltar_conexion()
    try:
        result = await interpret_assistant_query(payload.text, company_context)
    except GeminiBlockedError:
        return AssistantQueryResponse(
            intent="desconocido", message=NO_PUDE_INTERPRETAR, remaining_today=remaining_today
        )
    except GeminiNotConfiguredError as exc:
        raise HTTPException(
            status_code=status.HTTP_503_SERVICE_UNAVAILABLE,
            detail="El asistente no está configurado en este servidor",
        ) from exc
    except GeminiUnavailableError as exc:
        raise HTTPException(
            status_code=status.HTTP_503_SERVICE_UNAVAILABLE,
            detail="El asistente no está disponible en este momento. Probá de nuevo en unos minutos.",
        ) from exc
    except GeminiRequestError as exc:
        raise HTTPException(
            status_code=status.HTTP_502_BAD_GATEWAY,
            detail="No pudimos interpretar el texto. Probá reformularlo.",
        ) from exc

    response = await _resolve(result, company_id, service, verification)
    response.remaining_today = remaining_today
    # Señal de uso (P2, Julieta: "que vaya aprendiendo") — se loguea el
    # intent FINAL (post-degrade, ej. `ver_postulantes` sin turno encontrado
    # ya llega acá como `desconocido`), que es la señal honesta de qué tan
    # seguido el asistente resuelve algo útil, no sólo qué clasificó Gemini.
    # Lo ajeno a Oído no se guarda con su texto: sólo qué fue y cuánto medía.
    logged_text = (
        f"[fuera de tema, {len(payload.text)} caracteres]"
        if response.intent == "fuera_de_tema"
        else payload.text
    )
    await service.log_query(company_id, logged_text, response.intent)
    return response


@router.post(
    "/worker-query",
    response_model=WorkerQueryResponse,
    summary="Asistente del trabajador: interpreta una búsqueda de turnos en texto libre",
)
async def worker_query(
    payload: WorkerQueryRequest,
    current_user: WorkerUserDep,
    request: Request,
    soltar_conexion: SoltarConexionDep,
) -> WorkerQueryResponse:
    quota_key = per_account_quota_key(current_user, request)
    if texto_sin_contenido(payload.text):
        return WorkerQueryResponse(
            intent="desconocido",
            message="No entendí bien qué turno buscás. ¿Podés reformularlo?",
            remaining_today=_worker_query_daily_limit.remaining(quota_key),
        )
    _worker_query_rate_limit.check(quota_key)
    _worker_query_daily_limit.check(quota_key)
    remaining_today = _worker_query_daily_limit.remaining(quota_key)
    await soltar_conexion()
    try:
        result = await interpret_worker_shift_query(payload.text)
    except GeminiBlockedError:
        return WorkerQueryResponse(
            intent="desconocido", message=NO_PUDE_INTERPRETAR, remaining_today=remaining_today
        )
    except GeminiNotConfiguredError as exc:
        raise HTTPException(
            status_code=status.HTTP_503_SERVICE_UNAVAILABLE,
            detail="El asistente no está configurado en este servidor",
        ) from exc
    except GeminiUnavailableError as exc:
        raise HTTPException(
            status_code=status.HTTP_503_SERVICE_UNAVAILABLE,
            detail="El asistente no está disponible en este momento. Probá de nuevo en unos minutos.",
        ) from exc
    except GeminiRequestError as exc:
        raise HTTPException(
            status_code=status.HTTP_502_BAD_GATEWAY,
            detail="No pudimos interpretar el texto. Probá reformularlo.",
        ) from exc

    # Sin logging de esta consulta a propósito (a diferencia de `query` de
    # arriba): `AssistantQueryLogEntry` está atado a `company_id` (no
    # nullable) — sumarle una señal del trabajador es una migración de
    # esquema aparte, no algo para colar en esta PR.
    if result.intent == "fuera_de_tema":
        return WorkerQueryResponse(
            intent="fuera_de_tema",
            message=FUERA_DE_TEMA_TRABAJADOR,
            remaining_today=remaining_today,
        )
    if result.intent != "buscar_turnos":
        return WorkerQueryResponse(
            intent="desconocido",
            message="No entendí bien qué turno buscás. ¿Podés reformularlo?",
            remaining_today=remaining_today,
        )

    return WorkerQueryResponse(
        intent=result.intent,
        remaining_today=remaining_today,
        positions=result.positions,
        zone_name=result.zone_name,
        radius_km=result.radius_km,
        date_filter=result.date_filter,
        date=result.date,
    )


@router.get(
    "/quota",
    response_model=AssistantQuotaResponse,
    summary="Cuántas consultas al asistente le quedan hoy a la cuenta (no gasta ninguna)",
)
async def quota(
    current_user: EmployerUserDep,
    company_id: CompanyIdDep,
    request: Request,
) -> AssistantQuotaResponse:
    key = per_account_quota_key(current_user, request, account_key=str(company_id))
    return AssistantQuotaResponse(
        remaining_today=_assistant_query_daily_limit.remaining(key),
        daily_limit=_assistant_query_daily_limit.max_attempts,
    )


@router.get(
    "/worker-quota",
    response_model=AssistantQuotaResponse,
    summary="Cuántas consultas al asistente le quedan hoy al trabajador (no gasta ninguna)",
)
async def worker_quota(current_user: WorkerUserDep, request: Request) -> AssistantQuotaResponse:
    key = per_account_quota_key(current_user, request)
    return AssistantQuotaResponse(
        remaining_today=_worker_query_daily_limit.remaining(key),
        daily_limit=_worker_query_daily_limit.max_attempts,
    )


async def _resolve(
    result: AssistantQueryResult,
    company_id: UUID,
    service: AssistantService,
    verification: VerificationService,
) -> AssistantQueryResponse:
    if result.intent == "fuera_de_tema":
        return AssistantQueryResponse(intent="fuera_de_tema", message=FUERA_DE_TEMA_COMERCIO)

    if result.intent == "crear_turno":
        return AssistantQueryResponse(
            intent=result.intent,
            position=result.position,
            start_at=parse_iso_datetime(result.start_at),
            end_at=parse_iso_datetime(result.end_at),
            pay_amount=result.pay_amount,
            urgent=result.urgent,
            meal=result.meal,
            tips=result.tips,
            dress_code=result.dress_code,
            missing=result.missing,
            assumptions=result.assumptions,
        )

    if result.intent == "repetir_turno":
        draft = await service.draft_repeat_shift(
            company_id,
            result.repeat_position,
            result.repeat_date_hint,
            result.repeat_new_date,
            result.repeat_new_time,
        )
        if draft is None:
            return AssistantQueryResponse(intent="desconocido", message=SIN_TURNO_PARA_REPETIR)
        # Es un BORRADOR: vuelve para que la persona lo confirme, igual que
        # `crear_turno`. Acá no se crea ni se publica nada.
        return AssistantQueryResponse(
            intent=result.intent,
            message=draft.message,
            position=draft.position,
            start_at=draft.start_at,
            end_at=draft.end_at,
            pay_amount=draft.pay_amount,
            urgent=False,
            meal=draft.meal,
            tips=draft.tips,
            dress_code=draft.dress_code,
            missing=[],
            assumptions=draft.assumptions,
            repeated_from_shift_id=draft.source_shift_id,
        )

    if result.intent == "crear_evento":
        return AssistantQueryResponse(
            intent=result.intent,
            event_positions=[
                EventRoleDraft(
                    position=role.position,
                    quantity=role.quantity,
                    start_at=parse_iso_datetime(role.start_at),
                    end_at=parse_iso_datetime(role.end_at),
                    pay_amount=role.pay_amount,
                    missing=role.missing,
                    assumptions=role.assumptions,
                )
                for role in result.event_positions
            ],
            start_at=parse_iso_datetime(result.start_at),
            end_at=parse_iso_datetime(result.end_at),
            pay_amount=result.pay_amount,
            urgent=result.urgent,
            meal=result.meal,
            tips=result.tips,
            dress_code=result.dress_code,
            missing=result.missing,
            assumptions=result.assumptions,
        )

    if result.intent == "consultar_turnos":
        summary = await service.summarize_shifts(company_id, result.query_filter or "todos")
        return AssistantQueryResponse(
            intent=result.intent,
            query_summary=summary.summary,
            query_count=summary.count,
            query_tab=summary.tab,
        )

    if result.intent == "buscar_candidatos":
        return AssistantQueryResponse(intent=result.intent, search_position=result.search_position)

    if result.intent == "ver_postulantes":
        shift = await service.find_shift_for_applicants(
            company_id, result.applicants_position, result.applicants_date_hint
        )
        if shift is None:
            return AssistantQueryResponse(
                intent="desconocido",
                message="No encontré un turno tuyo así — revisalo en el panel.",
            )
        return AssistantQueryResponse(intent=result.intent, matched_shift_id=shift.id)

    if result.intent == "consultar_verificacion":
        match = await service.find_applicant_by_name(company_id, result.verification_name or "")
        if match is None:
            return AssistantQueryResponse(
                intent="desconocido",
                message="No encontré ningún postulante con ese nombre entre tus turnos.",
            )
        verified_ids = await verification.verified_user_ids([match.user_id])
        return AssistantQueryResponse(
            intent=result.intent,
            verification_full_name=match.full_name,
            verification_verified=match.user_id in verified_ids,
        )

    return AssistantQueryResponse(
        intent="desconocido",
        message="No entendí bien qué necesitás. ¿Podés reformularlo?",
    )
