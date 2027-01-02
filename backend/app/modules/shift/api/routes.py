"""Rutas HTTP del módulo shift (publicación y ciclo de vida del turno)."""

from datetime import datetime, timezone
from typing import Annotated
from uuid import UUID

from fastapi import APIRouter, Depends, HTTPException, Query, Request, Response, status

from app.core.soltar_conexion import SoltarConexionDep
from app.core.paginacion import OffsetDep
from app.core.dt import parse_iso_datetime
from app.core.gemini import (
    GeminiBlockedError,
    GeminiNotConfiguredError,
    GeminiRequestError,
    GeminiUnavailableError,
    parse_shift_text,
    texto_sin_contenido,
)
from app.core.idempotency import IdempotencyRecorder, idempotent
from app.core.config import settings
from app.core.rate_limit import RateLimiter
from app.modules.company.api.dependencies import get_company_repository
from app.modules.company.domain.repositories import CompanyProfileRepository
from app.modules.identity.domain.cuentas_de_prueba import arenero_de, se_cruzan
from app.modules.identity.api.dependencies import (
    get_current_user,
    require_confirmed_email,
    per_account_quota_key,
    require_roles,
)
from app.modules.identity.domain.entities import User
from app.modules.identity.domain.value_objects import UserRole
from app.modules.review.api.dependencies import get_review_repository
from app.modules.review.domain.repositories import ReviewRepository
from app.modules.shift.api.dependencies import (
    FeedOriginDep,
    get_my_company_id,
    get_my_worker_profile_id,
    get_my_worker_skills,
    get_shift_service,
    turno_cambio,
)
from app.modules.shift.api.schemas import (
    AssignWorkerRequest,
    ArrivalAtCloseRequest,
    CheckOutRequest,
    InvitationStatus,
    InviteWorkerRequest,
    MyInvitationResponse,
    MyReviewResponse,
    ShiftInvitationResponse,
    CompanyCheckInRequest,
    EventInput,
    EventCancelResponse,
    EventResponse,
    FeedScope,
    GeoCheckRequest,
    ParsedShiftDraftResponse,
    ParseShiftTextRequest,
    PublishRulesResponse,
    SeenTermsRequest,
    ShiftInput,
    ShiftPublicIndexItem,
    ShiftPublicResponse,
    ShiftResponse,
    for_worker,
    without_worker_data,
)
from app.modules.shift.application.dtos import EventData, EventRoleData, ShiftData
from app.modules.shift.application.services import ShiftService
from app.modules.shift.domain.entities import Shift
from app.modules.shift.domain.exceptions import (
    AssigneeNotFoundError,
    AssigneeBusyError,
    AssigneeNotVerifiedError,
    AssigneeUnavailableError,
    InvalidShiftScheduleError,
    InvalidShiftTransitionError,
    OverlappingShiftError,
    PaymentReportNotAllowedError,
    ShiftNotAssignedToWorkerError,
    ShiftNotEditableError,
    ShiftPlaceNotAllowedError,
    ShiftTextNotAllowedError,
    ShiftNotFoundError,
    TurnoCambioError,
    WorkerTooFarFromShiftError,
)
from app.modules.shift.domain.invitacion import (
    MAX_INVITACIONES_POR_COMERCIO_POR_DIA,
    MAX_INVITACIONES_VIGENTES_POR_TURNO,
    InvitacionDuplicadaError,
    InvitacionNoEncontradaError,
    InvitacionVencidaError,
    InvitacionYaRespondidaError,
    PersonaNoInvitableError,
    TopeDeInvitacionesError,
    TurnoEmpezadoNoInvitableError,
    TurnoNoInvitableError,
)
from app.modules.shift.domain.texto_publico import texto_para_la_vista_publica
from app.modules.shift.domain.value_objects import COMPLETED_STATUSES, OPEN_STATUSES
from app.modules.subscription.domain.exceptions import PublishingNotAllowedError
from app.modules.verification.api.dependencies import get_verification_service
from app.modules.verification.application.services import VerificationService
from app.modules.worker.api.dependencies import get_worker_repository
from app.modules.worker.domain.repositories import WorkerProfileRepository
from app.modules.worker.domain.value_objects import WorkerSkill

router = APIRouter(prefix="/shifts", tags=["shifts"])

ServiceDep = Annotated[ShiftService, Depends(get_shift_service)]
CompanyIdDep = Annotated[UUID, Depends(get_my_company_id)]
WorkerProfileIdDep = Annotated[UUID, Depends(get_my_worker_profile_id)]
AuthUserDep = Annotated[User, Depends(get_current_user)]
CompaniesDep = Annotated[CompanyProfileRepository, Depends(get_company_repository)]
VerificationDep = Annotated[VerificationService, Depends(get_verification_service)]
WorkersDep = Annotated[WorkerProfileRepository, Depends(get_worker_repository)]
ReviewsDep = Annotated[ReviewRepository, Depends(get_review_repository)]
# Paginación (R2.1, docs/reference/API.md#paginación): límite generoso por defecto para
# no romper pantallas existentes, tope duro de 100 para no exponer tablas
# completas cuando la plataforma crezca.
LimitDep = Annotated[int, Query(ge=1, le=100)]
# Idempotencia (product/IDEMPOTENCIA_SPEC.md): sólo en las mutaciones de
# cambio de estado listadas en el spec. Se declara SIEMPRE como el último
# parámetro de dependencia de cada endpoint, después de `company_id`/
# `worker_profile_id`, para que un 403 de rol falle antes de reservar la key.
RecorderDep = Annotated[IdempotencyRecorder, Depends(idempotent)]
EmployerDep = Annotated[User, Depends(require_roles(UserRole.EMPLOYER))]
# Publicar pide el email confirmado (403 `email_not_confirmed`). Va después
# de `CompanyIdDep` en la firma: primero se sabe que es un comercio.
ConfirmedEmailDep = Annotated[User, Depends(require_confirmed_email)]

# Por usuario, no por IP (mismo criterio que `_send_message_rate_limit` en
# chat/api/routes.py): protege contra un doble click/loop del frontend, no
# es la cuota real de Gemini (500/día, la aplica Google del lado del
# proveedor y se devuelve como GeminiRequestError si se agota).
_parse_shift_text_rate_limit = RateLimiter(
    max_attempts=15, window_seconds=600, name="parse-shift-text"
)
# Tope por día y por cuenta (revisión de seguridad 2026-10-20; la cuenta
# invitada compartida cuenta por IP, ver `per_account_quota_key`); el global
# de toda la app está en `app/core/gemini.py`.
_parse_shift_text_daily_limit = RateLimiter(
    max_attempts=60, window_seconds=86_400, name="parse-shift-text-daily"
)
# El listado público para el mapa del sitio no pide sesión: tope por IP para
# que nadie lo use de martillo contra la base. Quien lo lee de verdad es el
# Worker del frontend, que guarda la respuesta 10 minutos.
PUBLIC_INDEX_LIMIT = 1000
_public_index_rate_limit = RateLimiter(
    max_attempts=30, window_seconds=60, name="shift-public-index"
)
# Topes por comercio (revisión previa a la beta): cada publicación avisa a
# decenas de personas y cada asignación le manda un mail y le abre el chat a
# alguien que quizás no se postuló. Sin tope, una sola cuenta de comercio
# molestaba a quien quisiera y se gastaba el cupo diario de mails. Son
# amplios para un local real y están en memoria: un reinicio los pone en
# cero, alcanza para frenar un abuso sostenido.
#
# Se cuenta lo que salió bien, no los intentos: un 409 («esa persona ya tomó
# otro turno») o un 402 no le gastan el cupo al comercio. Por eso se mira el
# tope antes (`_reject_if_over`) y se anota después (`_count`).
_publish_hourly_limit = RateLimiter(max_attempts=40, window_seconds=3600, name="shift-publish-hour")
_publish_daily_limit = RateLimiter(max_attempts=120, window_seconds=86_400, name="shift-publish-day")
_assign_hourly_limit = RateLimiter(max_attempts=30, window_seconds=3600, name="shift-assign-hour")
_assign_daily_limit = RateLimiter(max_attempts=100, window_seconds=86_400, name="shift-assign-day")
# Por par comercio → persona: elegir a la misma persona una y otra vez (la
# persona rechaza, el comercio la vuelve a asignar) es insistirle a alguien
# que ya dijo que no.
_assign_same_person_daily_limit = RateLimiter(
    max_attempts=3, window_seconds=86_400, name="shift-assign-same-person-day"
)


# Invitar a un turno (ADR-0046): cada invitación es un push a alguien que no
# se postuló. El tope que importa es el de 10 esperando por turno (dominio);
# éste es anti-abuso, por comercio y por día.
_invite_daily_limit = RateLimiter(
    max_attempts=MAX_INVITACIONES_POR_COMERCIO_POR_DIA,
    window_seconds=86_400,
    name="shift-invite-day",
)


def _reject_if_over(*pairs: tuple[RateLimiter, str]) -> None:
    if not settings.rate_limit_enabled:
        return
    for limiter, key in pairs:
        if limiter.is_exceeded(key):
            limiter.reject(key)


def _count(*pairs: tuple[RateLimiter, str], times: int = 1) -> None:
    for limiter, key in pairs:
        for _ in range(times):
            limiter.record(key)


def _publish_limits(company_id: UUID) -> list[tuple[RateLimiter, str]]:
    return [(_publish_hourly_limit, str(company_id)), (_publish_daily_limit, str(company_id))]


def _assign_limits(company_id: UUID, worker_profile_id: UUID) -> list[tuple[RateLimiter, str]]:
    return [
        (_assign_hourly_limit, str(company_id)),
        (_assign_daily_limit, str(company_id)),
        (_assign_same_person_daily_limit, f"{company_id}:{worker_profile_id}"),
    ]


def _to_data(payload: ShiftInput) -> ShiftData:
    return ShiftData(**payload.model_dump())


async def _comercios_verificados(
    company_ids: set[UUID],
    companies: CompanyProfileRepository,
    verification: VerificationService,
) -> set[UUID]:
    """De esos comercios, los que Oído verificó (ADR-0011). Dos consultas en
    total, sin importar cuántos sean."""
    if not company_ids:
        return set()
    por_id = await companies.list_by_ids(list(company_ids))
    duenios = await verification.verified_business_user_ids(
        [c.user_id for c in por_id.values()]
    )
    return {company_id for company_id, c in por_id.items() if c.user_id in duenios}


async def _with_company_info(
    shifts: list[Shift],
    companies: CompanyProfileRepository,
    verification: VerificationService | None = None,
) -> list[ShiftResponse]:
    """Suma el nombre/logo del comercio a cada turno (resuelto vía company,
    sin acoplar el dominio de shift a company).

    P3 (docs/audits/PERFORMANCE_REPORT.md): antes hacía 1 `get_by_id` por comercio
    DISTINTO en la página (con caché local sólo para no repetir el mismo
    comercio dos veces) — un feed de 40 turnos de 40 comercios distintos
    disparaba 40 queries secuenciales. Ahora arma la lista de ids únicos y
    hace UN `list_by_ids` (`WHERE id IN (...)`) antes del loop: 1 query
    total, sin importar cuántos comercios distintos aparezcan en la página.

    `verification` es opcional (ADR-0011): `my_shifts`/otras llamadas del
    propio comercio no necesitan el chequeo de "comercio verificado" (ya
    saben quiénes son) — sólo las vistas del trabajador lo pasan, mismo
    patrón de un solo `verified_business_user_ids` batch (no N+1)."""
    unique_ids = list({shift.company_id for shift in shifts})
    companies_by_id = await companies.list_by_ids(unique_ids)
    verified_owner_ids: set = set()
    if verification is not None:
        owner_ids = [c.user_id for c in companies_by_id.values()]
        if owner_ids:
            verified_owner_ids = await verification.verified_business_user_ids(owner_ids)
    responses = []
    for shift in shifts:
        company = companies_by_id.get(shift.company_id)
        response = ShiftResponse.model_validate(shift)
        if company:
            response.company_name = company.name
            response.company_logo_url = company.logo_url
            response.company_cover_url = company.cover_photo_url
            response.company_verified = company.user_id in verified_owner_ids
        responses.append(response)
    return responses


async def _is_party_to(
    shift: Shift,
    user: User,
    companies: CompanyProfileRepository,
    workers: WorkerProfileRepository,
) -> bool:
    """¿Es `user` parte de este turno? El comercio que lo publicó, el
    trabajador asignado, o admin."""
    if user.role == UserRole.ADMIN:
        return True
    if user.role == UserRole.EMPLOYER:
        company = await companies.get_by_id(shift.company_id)
        return company is not None and company.user_id == user.id
    if user.role == UserRole.WORKER and shift.worker_profile_id is not None:
        profile = await workers.get_by_user_id(user.id)
        return profile is not None and profile.id == shift.worker_profile_id
    return False


async def _with_pay_band(
    shifts: list[Shift], responses: list[ShiftResponse], service: ShiftService
) -> list[ShiftResponse]:
    """Anota la banda de pago (ADR-0012) sobre respuestas ya armadas.

    Va acá y no dentro de `_with_company_info` porque el panel del comercio
    (`/shifts/me`) no pasa por ese helper y necesita la banda igual — es
    justamente para quien publica el turno, que hoy no tiene forma de saber
    que su pago está fuera de mercado."""
    bands = await service.pay_bands(shifts)
    for response in responses:
        response.pay_band = bands.get(response.id)
    return responses


async def _with_equal_places(
    shifts: list[Shift], responses: list[ShiftResponse], service: ShiftService
) -> list[ShiftResponse]:
    """Anota cuántos lugares iguales abiertos hay (ADR-0064), con una sola
    consulta para toda la página."""
    places = await service.equal_places_open(shifts)
    for response in responses:
        response.equal_places_open = places.get(response.id)
    return responses


def _bad_request(detail: str) -> HTTPException:
    return HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail=detail)


def _not_found() -> HTTPException:
    return HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Turno no encontrado")


def _no_longer_available() -> HTTPException:
    """«Ya no disponible» de la página pública: el turno fue público y dejó de
    estar abierto. `no-cache` explícito: un 410 se puede guardar por defecto
    en cachés intermedias, y un turno asignado puede volver a abrirse."""
    return HTTPException(
        status_code=status.HTTP_410_GONE,
        detail="Este turno ya no está disponible",
        headers={"Cache-Control": "no-cache"},
    )


@router.post(
    "",
    response_model=ShiftResponse,
    status_code=status.HTTP_201_CREATED,
    summary="Publicar un turno (crea en estado BORRADOR)",
)
async def create_shift(
    payload: ShiftInput,
    company_id: CompanyIdDep,
    _confirmed: ConfirmedEmailDep,
    service: ServiceDep,
    recorder: RecorderDep,
):
    try:
        shift = await service.create_shift(company_id, _to_data(payload))
    except (
        InvalidShiftScheduleError,
        ShiftTextNotAllowedError,
        ShiftPlaceNotAllowedError,
    ) as exc:
        raise _bad_request(str(exc)) from exc
    response = ShiftResponse.model_validate(shift)
    # Idempotencia (D3, auditoría de producto/UI 2026-08-09): sin esto, un
    # reintento tras un timeout/corte de red que sí llegó a crear el turno en
    # el backend crea un segundo turno duplicado al reintentar desde el
    # wizard.
    await recorder.save(status.HTTP_201_CREATED, response.model_dump(mode="json"))
    return response


@router.post(
    "/parse-text",
    response_model=ParsedShiftDraftResponse,
    summary="Interpretar una descripción en texto libre y precargar el wizard de turno",
)
async def parse_text(
    payload: ParseShiftTextRequest,
    current_user: EmployerDep,
    request: Request,
    soltar_conexion: SoltarConexionDep,
) -> ParsedShiftDraftResponse:
    # Sólo PRECARGA el wizard — el comercio revisa y confirma cada paso a
    # mano en /shifts/new antes de publicar nada (la IA interpreta
    # intención, el motor de turnos/matching decide resultados).
    # Vacío o sólo símbolos: sin gastar cupo ni llamar a Gemini; el wizard
    # arranca vacío y pregunta lo que falta.
    if texto_sin_contenido(payload.text):
        return ParsedShiftDraftResponse(
            position=None,
            start_at=None,
            end_at=None,
            pay_amount=None,
            urgent=False,
            meal=False,
            tips=False,
            dress_code=None,
            missing=["qué turno necesitás"],
        )
    _parse_shift_text_rate_limit.check(per_account_quota_key(current_user, request))
    _parse_shift_text_daily_limit.check(per_account_quota_key(current_user, request))
    # La IA puede tardar: mientras tanto no se retiene la conexión a la base.
    await soltar_conexion()
    try:
        draft = await parse_shift_text(payload.text)
    except GeminiBlockedError as exc:
        # Google no devolvió contenido (filtros, respuesta vacía): no es una
        # caída, es un pedido que no se pudo leer. Mensaje fijo, sin 5xx.
        raise HTTPException(
            status_code=status.HTTP_422_UNPROCESSABLE_ENTITY,
            detail="No pude interpretar ese pedido. Probá decirlo de otra forma.",
        ) from exc
    except GeminiNotConfiguredError as exc:
        raise HTTPException(
            status_code=status.HTTP_503_SERVICE_UNAVAILABLE,
            detail="La interpretación por IA no está configurada en este servidor",
        ) from exc
    except GeminiUnavailableError as exc:
        raise HTTPException(
            status_code=status.HTTP_503_SERVICE_UNAVAILABLE,
            detail="La IA no está disponible en este momento. Completá los datos a mano.",
        ) from exc
    except GeminiRequestError as exc:
        raise HTTPException(
            status_code=status.HTTP_502_BAD_GATEWAY,
            detail="No pudimos interpretar el texto. Completá los datos a mano.",
        ) from exc

    return ParsedShiftDraftResponse(
        position=draft.position,
        start_at=parse_iso_datetime(draft.start_at),
        end_at=parse_iso_datetime(draft.end_at),
        pay_amount=draft.pay_amount,
        urgent=draft.urgent,
        meal=draft.meal,
        tips=draft.tips,
        dress_code=draft.dress_code,
        missing=draft.missing,
        assumptions=draft.assumptions,
        dia_nombrado=draft.dia_nombrado,
    )


@router.get(
    "/publish-rules",
    response_model=PublishRulesResponse,
    summary="Qué pide el servidor para publicar un turno (comercio)",
)
async def publish_rules(_current_user: EmployerDep) -> PublishRulesResponse:
    # Sólo lectura: la pantalla de publicar lo usa para saber si tiene que
    # exigir un local validado antes de dejar seguir (ADR-0063). La regla la
    # sigue aplicando el servidor al crear, editar y publicar.
    return PublishRulesResponse(
        locales_validados_obligatorio=settings.locales_validados_obligatorio
    )


@router.get(
    "/feed",
    response_model=list[ShiftResponse],
    summary="Feed de turnos abiertos (para trabajadores)",
)
async def feed(
    service: ServiceDep,
    companies: CompaniesDep,
    verification: VerificationDep,
    current_user: AuthUserDep,
    my_skills: Annotated[list[WorkerSkill] | None, Depends(get_my_worker_skills)],
    # Desde dónde se mide «cerca»: la zona del perfil, o el punto de búsqueda
    # (`latitude`/`longitude` en la query). Ver `get_feed_origin`.
    origin: FeedOriginDep,
    city: Annotated[str | None, Query()] = None,
    position: Annotated[WorkerSkill | None, Query()] = None,
    # Varios puestos a la vez (asistente de IA del trabajador: "turno de
    # mozo, barista o cajero") — `list_open` ya soportaba esto internamente
    # para el fallback de `my_skills`, sólo faltaba exponerlo como filtro
    # explícito. `position` (uno solo) sigue ganando si se manda junto.
    positions: Annotated[list[WorkerSkill] | None, Query()] = None,
    urgent: Annotated[bool | None, Query()] = None,
    # «Cerca» es cerca: por defecto sólo se devuelve lo que queda dentro del
    # radio (el Inicio y el Mapa). Buscar pide `scope=all` para ver todo.
    scope: Annotated[FeedScope, Query()] = FeedScope.NEARBY,
    limit: LimitDep = 50,
    offset: OffsetDep = 0,
):
    # Sin filtro explícito de `position`/`positions`, el feed sólo muestra
    # los rubros que el trabajador eligió en su perfil — antes le llegaban
    # ofertas de cualquier rubro (a un cajero/bartender le aparecía una de
    # cocinero), ruido puro (Julieta, 2026-07-30). Si no tiene perfil o no
    # eligió ninguno todavía, no se filtra (mismo comportamiento de siempre).
    effective_positions = positions if positions else my_skills
    shifts = await service.list_feed(
        city=city,
        position=position,
        positions=None if position is not None else effective_positions,
        urgent=urgent,
        limit=limit,
        offset=offset,
        origin=origin,
        nearby_only=scope is FeedScope.NEARBY,
        # Arenero (ADR-0049): una cuenta de prueba sólo ve turnos de prueba y
        # una real sólo reales; la admin, todos.
        arenero=arenero_de(
            current_user.is_test_account, ve_todo=current_user.role == UserRole.ADMIN
        ),
    )
    responses = await _with_company_info(shifts, companies, verification)
    responses = await _with_pay_band(shifts, responses, service)
    responses = await _with_equal_places(shifts, responses, service)
    # Un turno reabierto por un no-show vuelve al feed con la marca de quién
    # faltó (`last_no_show_worker_profile_id`): otro trabajador no tiene por
    # qué verla.
    return [without_worker_data(r) for r in responses]


@router.get(
    "/me",
    response_model=list[ShiftResponse],
    summary="Mis turnos publicados (comercio)",
)
async def my_shifts(
    company_id: CompanyIdDep,
    current_user: AuthUserDep,
    service: ServiceDep,
    workers: WorkersDep,
    reviews: ReviewsDep,
    limit: LimitDep = 50,
    offset: OffsetDep = 0,
):
    """Los turnos activos van siempre completos y por fecha; `limit` y `offset`
    son del historial (`list_company_panel`). Con un tope sobre todos, un evento
    de 50 puestos sacaba del panel a los turnos de mañana.

    Anota el nombre del trabajador asignado, que el comercio necesita para
    leer su propio panel ("Juan va en camino", no "Va en camino"). Va acá y no
    en `_with_company_info` a propósito: esta ruta está acotada al
    `company_id` del que pregunta, mientras que el feed y `/shifts/mine` los
    leen trabajadores — ahí el nombre de quien tomó cada turno no corresponde.
    Un solo `names_by_profile_ids` para toda la página, no uno por turno."""
    shifts = await service.list_company_shifts(company_id, limit=limit, offset=offset)
    assigned_ids = list({s.worker_profile_id for s in shifts if s.worker_profile_id})
    names = await workers.names_by_profile_ids(assigned_ids)
    # Postulaciones pendientes de toda la página en UNA consulta agrupada.
    pending = await service.pending_applicant_counts(shifts)
    eligible = await service.eligible_applicant_counts(shifts, pending)
    invitations = await service.resumen_de_invitaciones(shifts)
    my_reviews = await reviews.by_reviewer_in_shifts(
        current_user.id, [s.id for s in shifts if s.status in COMPLETED_STATUSES]
    )
    responses = []
    for shift in shifts:
        response = ShiftResponse.model_validate(shift)
        response.pending_applicants_count = pending.get(shift.id, 0)
        response.eligible_applicants_count = eligible.get(shift.id, 0)
        resumen = invitations.get(shift.id)
        response.invitations_waiting_count = resumen.esperando if resumen else 0
        response.invitations_declined_count = resumen.dijeron_que_no if resumen else 0
        response.invitations_expired_count = resumen.vencidas if resumen else 0
        response.covered_by_invitation = resumen.cubierto_por_invitacion if resumen else False
        if shift.id in my_reviews:
            response.my_review = MyReviewResponse.model_validate(my_reviews[shift.id])
        if shift.worker_profile_id:
            response.worker_name = names.get(shift.worker_profile_id)
        responses.append(response)
    return await _with_pay_band(shifts, responses, service)


@router.get(
    "/mine",
    response_model=list[ShiftResponse],
    summary="Mis turnos asignados (trabajador)",
)
async def my_assigned_shifts(
    worker_profile_id: WorkerProfileIdDep,
    service: ServiceDep,
    companies: CompaniesDep,
    verification: VerificationDep,
    limit: LimitDep = 50,
    offset: OffsetDep = 0,
):
    shifts = await service.list_worker_shifts(worker_profile_id, limit=limit, offset=offset)
    responses = await _with_company_info(shifts, companies, verification)
    queda_aviso = await service.notice_allowance_left(worker_profile_id)
    return [for_worker(r, worker_profile_id, queda_aviso=queda_aviso) for r in responses]


# --- Invitar a un turno (ADR-0046) ------------------------------------------


def _conflict(detail: str) -> HTTPException:
    return HTTPException(status_code=status.HTTP_409_CONFLICT, detail=detail)


_YA_SE_CUBRIO = "Este turno ya se cubrió"
_INVITACION_VENCIDA = "Esta invitación venció"


def _invitation_response(invitacion, estado, worker_name: str | None) -> ShiftInvitationResponse:
    return ShiftInvitationResponse(
        id=invitacion.id,
        shift_id=invitacion.shift_id,
        worker_profile_id=invitacion.worker_profile_id,
        worker_name=worker_name,
        status=InvitationStatus(estado.value),
        created_at=invitacion.created_at,
        expires_at=invitacion.expires_at,
        responded_at=invitacion.responded_at,
    )


@router.get(
    "/invitations/mine",
    response_model=list[MyInvitationResponse],
    summary="Mis invitaciones a turnos (trabajador)",
)
async def my_invitations(
    worker_profile_id: WorkerProfileIdDep,
    service: ServiceDep,
    companies: CompaniesDep,
    verification: VerificationDep,
):
    """Las invitaciones de los últimos 14 días, las más nuevas primero, con
    el turno visto como alguien que no es parte (sin datos de otras
    personas), salvo que ya sea suyo."""
    rows = await service.mis_invitaciones(worker_profile_id)
    shifts = [shift for _, shift, _ in rows]
    shift_responses = await _with_company_info(shifts, companies, verification)
    return [
        MyInvitationResponse(
            id=invitacion.id,
            status=InvitationStatus(estado.value),
            created_at=invitacion.created_at,
            expires_at=invitacion.expires_at,
            responded_at=invitacion.responded_at,
            shift=for_worker(shift_response, worker_profile_id),
        )
        for (invitacion, _, estado), shift_response in zip(rows, shift_responses, strict=True)
    ]


@router.post(
    "/invitations/{invitation_id}/accept",
    response_model=ShiftResponse,
    summary="«Voy»: aceptar una invitación (queda confirmado)",
)
async def accept_invitation(
    invitation_id: UUID,
    worker_profile_id: WorkerProfileIdDep,
    service: ServiceDep,
    recorder: RecorderDep,
    seen: SeenTermsRequest | None = None,
):
    try:
        shift = await service.aceptar_invitacion(
            worker_profile_id, invitation_id, seen.to_domain() if seen else None
        )
    except TurnoCambioError as exc:
        raise turno_cambio(exc) from exc
    except (InvitacionNoEncontradaError, ShiftNotFoundError) as exc:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND, detail="Invitación no encontrada"
        ) from exc
    except InvitacionVencidaError as exc:
        raise _conflict(_INVITACION_VENCIDA) from exc
    except InvitacionYaRespondidaError as exc:
        raise _conflict("Ya respondiste esta invitación") from exc
    except (TurnoNoInvitableError, InvalidShiftTransitionError) as exc:
        raise _conflict(_YA_SE_CUBRIO) from exc
    except OverlappingShiftError as exc:
        raise _conflict(str(exc)) from exc
    except AssigneeNotVerifiedError as exc:
        raise _conflict(
            "Para tomar turnos primero tenés que verificar tu identidad desde tu perfil."
        ) from exc
    except AssigneeUnavailableError as exc:
        raise _conflict("Tu cuenta no puede tomar turnos por ahora.") from exc
    response = for_worker(ShiftResponse.model_validate(shift), worker_profile_id)
    await recorder.save(status.HTTP_200_OK, response.model_dump(mode="json"))
    return response


@router.post(
    "/invitations/{invitation_id}/decline",
    status_code=status.HTTP_204_NO_CONTENT,
    summary="«No puedo»: rechazar una invitación",
)
async def decline_invitation(
    invitation_id: UUID,
    worker_profile_id: WorkerProfileIdDep,
    service: ServiceDep,
):
    try:
        await service.rechazar_invitacion(worker_profile_id, invitation_id)
    except InvitacionNoEncontradaError as exc:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND, detail="Invitación no encontrada"
        ) from exc
    except InvitacionYaRespondidaError as exc:
        raise _conflict("Ya respondiste esta invitación") from exc
    return Response(status_code=status.HTTP_204_NO_CONTENT)


@router.get(
    "/{shift_id}/invitations",
    response_model=list[ShiftInvitationResponse],
    summary="A quién invitó el comercio a este turno",
)
async def shift_invitations(
    shift_id: UUID,
    company_id: CompanyIdDep,
    service: ServiceDep,
    workers: WorkersDep,
):
    try:
        rows = await service.invitaciones_del_turno(company_id, shift_id)
    except ShiftNotFoundError as exc:
        raise _not_found() from exc
    names = await workers.names_by_profile_ids(list({i.worker_profile_id for i, _ in rows}))
    return [
        _invitation_response(invitacion, estado, names.get(invitacion.worker_profile_id))
        for invitacion, estado in rows
    ]


@router.post(
    "/{shift_id}/invitations",
    response_model=ShiftInvitationResponse,
    status_code=status.HTTP_201_CREATED,
    summary="Invitar a una persona a este turno",
)
async def invite_worker(
    shift_id: UUID,
    payload: InviteWorkerRequest,
    company_id: CompanyIdDep,
    service: ServiceDep,
    workers: WorkersDep,
):
    """El comercio elige a mano a quién invita, de a una persona. Lo que
    dice cada 409 es lo mismo que ya dice «Elegir»; si la persona no recibe
    turnos ahora o ya tiene muchas invitaciones hoy, no se dice cuál de las
    dos (es de ella, no del comercio)."""
    _reject_if_over((_invite_daily_limit, str(company_id)))
    try:
        invitacion = await service.invitar(company_id, shift_id, payload.worker_profile_id)
    except ShiftNotFoundError as exc:
        raise _not_found() from exc
    except AssigneeNotFoundError as exc:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND, detail="Trabajador no encontrado"
        ) from exc
    except TurnoEmpezadoNoInvitableError as exc:
        raise _conflict(
            "Este turno ya empezó: ya no se puede invitar. "
            "Podés elegir entre quienes se postulen."
        ) from exc
    except TurnoNoInvitableError as exc:
        raise _conflict("Este turno ya no está buscando a nadie.") from exc
    except InvitacionDuplicadaError as exc:
        raise _conflict("Ya invitaste a esta persona a este turno.") from exc
    except TopeDeInvitacionesError as exc:
        raise _conflict(
            f"Ya hay {MAX_INVITACIONES_VIGENTES_POR_TURNO} invitaciones esperando respuesta "
            "para este turno. Cuando alguien diga que no o venza una, podés invitar a otra persona."
        ) from exc
    except (AssigneeUnavailableError, PersonaNoInvitableError, AssigneeBusyError) as exc:
        # Mismo texto para todos los casos: invitar no debe dejar sondear la
        # agenda ni los ajustes de alguien que nunca se postuló.
        raise _conflict("Esta persona no puede recibir invitaciones ahora. Elegí a otra.") from exc
    except AssigneeNotVerifiedError as exc:
        raise _conflict(
            "Esta persona todavía no verificó su identidad. "
            "Cuando la verifique vas a poder invitarla."
        ) from exc
    _count((_invite_daily_limit, str(company_id)))
    names = await workers.names_by_profile_ids([invitacion.worker_profile_id])
    response = _invitation_response(
        invitacion, InvitationStatus.VIGENTE, names.get(invitacion.worker_profile_id)
    )
    rows = await service.invitaciones_del_turno(company_id, shift_id)
    response.shift_waiting_count = sum(1 for _, estado in rows if estado.value == "vigente")
    return response


@router.post(
    "/events",
    response_model=EventResponse,
    status_code=status.HTTP_201_CREATED,
    summary="Publicar varios turnos de una vez para un evento (catering, boda, etc.)",
)
async def create_event(
    payload: EventInput,
    company_id: CompanyIdDep,
    _confirmed: ConfirmedEmailDep,
    service: ServiceDep,
    companies: CompaniesDep,
    recorder: RecorderDep,
):
    # Un evento publica un turno por puesto: cuenta por puesto. Uno grande
    # entra entero si el comercio todavía no llegó al tope.
    _reject_if_over(*_publish_limits(company_id))
    try:
        result = await service.create_event(
            company_id,
            EventData(
                name=payload.name,
                start_at=payload.start_at,
                end_at=payload.end_at,
                roles=[
                    EventRoleData(
                        position=r.position,
                        count=r.count,
                        pay_amount=r.pay_amount,
                        start_at=r.start_at,
                        end_at=r.end_at,
                    )
                    for r in payload.roles
                ],
                currency=payload.currency,
                tips=payload.tips,
                meal=payload.meal,
                dress_code=payload.dress_code,
                urgent=payload.urgent,
                address=payload.address,
                city=payload.city,
                latitude=payload.latitude,
                longitude=payload.longitude,
                description=payload.description,
            ),
            # Guardados los puestos, la key no se suelta aunque falle lo que
            # sigue (reputación, avisos, armar la respuesta): un reintento
            # publicaba otra tanda entera.
            al_guardar=lambda: recorder.retener(
                "Ese evento ya quedó publicado. Miralo en tu Panel antes de publicarlo de nuevo."
            ),
        )
    except (
        InvalidShiftScheduleError,
        ShiftTextNotAllowedError,
        ShiftPlaceNotAllowedError,
    ) as exc:
        raise _bad_request(str(exc)) from exc
    except PublishingNotAllowedError as exc:
        raise HTTPException(
            status_code=status.HTTP_402_PAYMENT_REQUIRED, detail=str(exc)
        ) from exc
    _count(*_publish_limits(company_id), times=len(result.shifts))
    shifts = await _with_company_info(result.shifts, companies)
    response = EventResponse(
        event_id=result.event_id,
        requested=result.requested,
        shifts=shifts,
        notified_count=result.notified_count,
        notified_live_count=result.notified_live_count,
    )
    # Idempotencia (D3, auditoría de producto/UI 2026-08-09): un evento crea
    # varios turnos de una sola vez (uno por rol) — un reintento sin esto
    # duplica el set entero, no sólo un turno.
    await recorder.save(status.HTTP_201_CREATED, response.model_dump(mode="json"))
    return response


@router.get(
    "/public-index",
    response_model=list[ShiftPublicIndexItem],
    summary="Turnos con página pública indexable (para el mapa del sitio)",
    dependencies=[Depends(_public_index_rate_limit)],
)
async def public_index(
    service: ServiceDep,
    companies: CompaniesDep,
    verification: VerificationDep,
    response: Response,
):
    """Sin auth. Los turnos que hoy dan 200 en `/{id}/public`, todavía no
    empezaron y son de un comercio verificado: sólo `id` y `published_at`, más
    nuevos primero, hasta 1000. Lo lee `frontend/app/sitemap.ts`. Ningún dato
    del comercio ni de personas.

    Sólo comercios verificados desde el 2026-12-28: una cuenta recién creada
    publicaba con el nombre de cualquier local y ese turno entraba al mapa del
    sitio. El turno de un comercio sin verificar se sigue abriendo por su
    enlace; lo que no hace es anunciarse a los buscadores."""
    shifts = await service.list_public_index(limit=PUBLIC_INDEX_LIMIT)
    verificados = await _comercios_verificados(
        {s.company_id for s in shifts}, companies, verification
    )
    shifts = [s for s in shifts if s.company_id in verificados]
    # Lo pide el mapa del sitio, que ya revalida cada hora: unos minutos de
    # caché alcanzan y no dejan que cada pedido llegue a la base.
    response.headers["Cache-Control"] = "public, max-age=300"
    return [
        ShiftPublicIndexItem(id=s.id, published_at=s.published_at) for s in shifts
    ]


@router.get(
    "/{shift_id}",
    response_model=ShiftResponse,
    summary="Ver un turno",
)
async def get_shift(
    shift_id: UUID,
    service: ServiceDep,
    current_user: AuthUserDep,
    companies: CompaniesDep,
    workers: WorkersDep,
    verification: VerificationDep,
):
    """El detalle de un turno lo leen dos públicos distintos.

    Las PARTES del turno (el comercio dueño, el trabajador asignado, admin)
    lo ven completo: asistencia, "va en camino", quién lo tomó. Cualquier
    otro usuario —otro trabajador mirando el detalle antes de postularse—
    sólo ve turnos todavía abiertos, y sin ningún dato del trabajador.

    Antes este endpoint devolvía el turno entero a cualquier sesión. Los ids
    de turno circulan públicamente (links de WhatsApp, `/turno/{id}`), así
    que cualquiera con una cuenta —o con el acceso invitado— podía leer la
    posición en vivo de quien iba en camino (`en_route_*`) y las
    coordenadas de su llegada y salida. Eso contradecía el modelo de
    privacidad de "va en camino" (la posición la ve sólo el comercio)."""
    try:
        shift = await service.get_shift(shift_id)
    except ShiftNotFoundError as exc:
        raise _not_found() from exc
    [response] = await _with_company_info([shift], companies, verification)
    [response] = await _with_pay_band([shift], [response], service)
    [response] = await _with_equal_places([shift], [response], service)
    if await _is_party_to(shift, current_user, companies, workers):
        if current_user.role == UserRole.WORKER:
            # Parte, pero no de la ausencia de quien lo tuvo antes (PRI-01).
            return for_worker(
                response,
                shift.worker_profile_id,
                queda_aviso=await service.notice_allowance_left(shift.worker_profile_id),
            )
        # Al comercio dueño (y a la admin), cuántas personas se postularon y
        # cuántas invitaciones esperan respuesta: «Editar turno» lo usa para
        # anticipar que se les avisa del cambio. El panel ya lo traía en la
        # lista; el detalle, no.
        pending = await service.pending_applicant_counts([shift])
        response.pending_applicants_count = pending.get(shift.id, 0)
        invitaciones = (await service.resumen_de_invitaciones([shift])).get(shift.id)
        response.invitations_waiting_count = invitaciones.esperando if invitaciones else 0
        return response
    if shift.status not in OPEN_STATUSES:
        # No-disclosure: un turno ajeno que ya no está abierto no existe
        # para quien no es parte. (`/public` contesta 410 «ya no disponible»
        # en ese caso; acá sigue siendo 404.)
        raise _not_found()
    if not await service.company_account_active(shift.company_id):
        # Comercio suspendido (ADR-0024): su turno abierto no se muestra.
        raise _not_found()
    if not se_cruzan(
        current_user.is_test_account, await service.company_is_test_account(shift.company_id)
    ):
        # Arenero (ADR-0049): un turno de prueba no existe para una cuenta
        # real, ni uno real para una de prueba.
        raise _not_found()
    return without_worker_data(response)


@router.get(
    "/{shift_id}/public",
    response_model=ShiftPublicResponse,
    summary="Ver un turno abierto sin autenticación (para compartir por WhatsApp/redes)",
    # Sin límite por red a propósito: la página /turno/[id] lo pide desde el
    # servidor de Next (una sola IP para todas las visitas) y un link
    # compartido en un grupo se cortaría para todos.
    responses={
        404: {"description": "El turno no existe o nunca fue público"},
        410: {"description": "Fue público y ya no está abierto a postulaciones"},
    },
)
async def get_shift_public(
    shift_id: UUID,
    service: ServiceDep,
    companies: CompaniesDep,
    verification: VerificationDep,
    response: Response,
):
    """Sin auth. Tres respuestas:

    - **200** mientras el turno está abierto a postulaciones: PUBLICADO o
      BUSCANDO_PERSONAL (`OPEN_STATUSES`) y con la hora de inicio por delante
      (o, si es un turno reofrecido, U080, mientras le quede horario).
      Es lo mismo que ofrece el Inicio. Hasta el 2026-11-12 sólo respondía en
      PUBLICADO, y un turno reabierto (la persona asignada lo rechazó, se bajó
      o no se presentó) aparecía en el Inicio pero su página no abría.
    - **410** «ya no disponible» si fue público y ya no está abierto (tomado,
      cancelado, no cubierto o con la hora pasada), o si el comercio tiene la
      cuenta suspendida (ADR-0024). Sólo el mensaje: ningún
      dato del turno, del comercio ni de las personas.
    - **404** si nunca fue público (un borrador), es de un comercio de prueba
      (ADR-0049) o el id no existe, para no
      revelar nada de un turno que nadie tenía por qué conocer.

    El 200 expone únicamente campos seguros (ver `ShiftPublicResponse`): nada
    de contacto del comercio, postulantes, ni ids internos más allá del
    propio turno."""
    try:
        shift = await service.get_shift(shift_id)
    except ShiftNotFoundError as exc:
        raise _not_found() from exc
    if not shift.was_published:
        raise _not_found()
    # Un turno de un comercio de prueba no existe para afuera (ADR-0049),
    # igual que en el índice público: ni 200 ni 410, para no revelarlo.
    if await service.company_is_test_account(shift.company_id):
        raise _not_found()
    if not shift.is_open_for_applications(datetime.now(timezone.utc)):
        raise _no_longer_available()
    if not await service.company_account_active(shift.company_id):
        # Comercio suspendido (ADR-0024): como un turno que ya no está, sin
        # decir por qué. Si la cuenta se reactiva, vuelve a dar 200.
        raise _no_longer_available()
    company = await companies.get_by_id(shift.company_id)
    verificado = bool(
        company and await verification.verified_business_user_ids([company.user_id])
    )
    # Sin caché en el navegador ni en cachés intermedias (2026-10-23): un
    # turno publicado se puede cubrir en minutos y desde ahí tiene que dar
    # 410; una copia vieja mostraría como abierto un turno ya tomado. La
    # página que se comparte ya tiene su caché corta en el borde, que sabe
    # renovarse y borrar la copia cuando el turno deja de dar 200
    # (`frontend/cloudflare/turno-cache.mjs`).
    response.headers["Cache-Control"] = "no-cache"
    return ShiftPublicResponse(
        id=shift.id,
        position=shift.position,
        start_at=shift.start_at,
        end_at=shift.end_at,
        # Un turno de evento no lleva dirección exacta en la vista pública.
        address=None if shift.event_id else texto_para_la_vista_publica(shift.address),
        city=texto_para_la_vista_publica(shift.city),
        pay_amount=shift.pay_amount,
        currency=shift.currency,
        reoffered_at=shift.reoffered_at,
        hourly_pay_amount=shift.hourly_pay_amount,
        company_name=(
            texto_para_la_vista_publica(company.name, es_nombre=True) if company else None
        ),
        company_verified=verificado,
        tips=shift.tips,
        meal=shift.meal,
        dress_code=texto_para_la_vista_publica(shift.dress_code),
        urgent=shift.urgent,
        published_at=shift.published_at,
        company_cover_url=company.cover_photo_url if company else None,
    )


@router.put(
    "/{shift_id}",
    response_model=ShiftResponse,
    summary="Editar un turno propio mientras nadie esté asignado",
)
async def update_shift(
    shift_id: UUID,
    payload: ShiftInput,
    company_id: CompanyIdDep,
    service: ServiceDep,
):
    try:
        return await service.update_shift(company_id, shift_id, _to_data(payload))
    except ShiftNotFoundError as exc:
        raise _not_found() from exc
    except ShiftNotEditableError as exc:
        raise _bad_request(str(exc)) from exc
    except (
        InvalidShiftScheduleError,
        ShiftTextNotAllowedError,
        ShiftPlaceNotAllowedError,
    ) as exc:
        raise _bad_request(str(exc)) from exc


@router.post(
    "/{shift_id}/publish",
    response_model=ShiftResponse,
    summary="Publicar un turno en borrador",
)
async def publish_shift(
    shift_id: UUID,
    company_id: CompanyIdDep,
    _confirmed: ConfirmedEmailDep,
    service: ServiceDep,
    recorder: RecorderDep,
):
    _reject_if_over(*_publish_limits(company_id))
    try:
        shift = await service.publish_shift(company_id, shift_id)
    except ShiftNotFoundError as exc:
        raise _not_found() from exc
    except (
        InvalidShiftTransitionError,
        InvalidShiftScheduleError,
        ShiftTextNotAllowedError,
        ShiftPlaceNotAllowedError,
    ) as exc:
        raise _bad_request(str(exc)) from exc
    except PublishingNotAllowedError as exc:
        raise HTTPException(
            status_code=status.HTTP_402_PAYMENT_REQUIRED, detail=str(exc)
        ) from exc
    _count(*_publish_limits(company_id))
    response = ShiftResponse.model_validate(shift)
    await recorder.save(status.HTTP_200_OK, response.model_dump(mode="json"))
    return response


@router.post(
    "/events/{event_id}/cancel",
    response_model=EventCancelResponse,
    summary="Cancelar todos los puestos que quedan de un evento",
)
async def cancel_event(
    event_id: UUID, company_id: CompanyIdDep, service: ServiceDep, recorder: RecorderDep
):
    """U084: las mismas reglas, avisos y cancelación tardía que cancelar cada
    puesto (`ShiftService.cancel_event`). Evento ajeno o inexistente: 404."""
    try:
        cancelled = await service.cancel_event(company_id, event_id)
    except ShiftNotFoundError as exc:
        raise _not_found() from exc
    except InvalidShiftTransitionError as exc:
        raise _bad_request(str(exc)) from exc
    response = EventCancelResponse(
        event_id=event_id,
        cancelled=[ShiftResponse.model_validate(s) for s in cancelled],
    )
    await recorder.save(status.HTTP_200_OK, response.model_dump(mode="json"))
    return response


@router.post(
    "/{shift_id}/cancel",
    response_model=ShiftResponse,
    summary="Cancelar un turno",
)
async def cancel_shift(
    shift_id: UUID, company_id: CompanyIdDep, service: ServiceDep, recorder: RecorderDep
):
    try:
        shift = await service.cancel_shift(company_id, shift_id)
    except ShiftNotFoundError as exc:
        raise _not_found() from exc
    except InvalidShiftTransitionError as exc:
        raise _bad_request(str(exc)) from exc
    response = ShiftResponse.model_validate(shift)
    await recorder.save(status.HTTP_200_OK, response.model_dump(mode="json"))
    return response


@router.post(
    "/{shift_id}/assign",
    response_model=ShiftResponse,
    summary="Asignar el turno a uno de los candidatos recomendados",
)
async def assign_worker(
    shift_id: UUID,
    payload: AssignWorkerRequest,
    company_id: CompanyIdDep,
    service: ServiceDep,
    recorder: RecorderDep,
):
    _reject_if_over(*_assign_limits(company_id, payload.worker_profile_id))
    try:
        shift = await service.assign_worker(
            company_id, shift_id, payload.worker_profile_id
        )
    except ShiftNotFoundError as exc:
        raise _not_found() from exc
    except AssigneeNotFoundError as exc:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND, detail="Trabajador no encontrado"
        ) from exc
    except AssigneeUnavailableError as exc:
        # Cuenta suspendida (ADR-0024). Al comercio no se le dice el motivo:
        # sólo que esa persona no puede tomar el turno y qué hacer.
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail="Esta persona no puede tomar turnos por ahora. Elegí a otra.",
        ) from exc
    except AssigneeBusyError as exc:
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail="Esta persona ya tomó otro turno en ese horario. Elegí a otra.",
        ) from exc
    except AssigneeNotVerifiedError as exc:
        # Esto sí se le dice: no es una sanción, y la persona lo resuelve sola.
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail=(
                "Esta persona todavía no verificó su identidad. "
                "Cuando la verifique vas a poder elegirla."
            ),
        ) from exc
    except InvalidShiftTransitionError as exc:
        raise _bad_request(str(exc)) from exc
    _count(*_assign_limits(company_id, payload.worker_profile_id))
    response = ShiftResponse.model_validate(shift)
    await recorder.save(status.HTTP_200_OK, response.model_dump(mode="json"))
    return response


@router.post(
    "/{shift_id}/unassign",
    response_model=ShiftResponse,
    summary="«Elegir a otra persona»: no esperar más a quien todavía no confirmó (comercio)",
)
async def unassign_worker(
    shift_id: UUID, company_id: CompanyIdDep, service: ServiceDep, recorder: RecorderDep
):
    try:
        shift = await service.unassign_worker(company_id, shift_id)
    except ShiftNotFoundError as exc:
        raise _not_found() from exc
    except InvalidShiftTransitionError as exc:
        raise _bad_request(str(exc)) from exc
    response = ShiftResponse.model_validate(shift)
    await recorder.save(status.HTTP_200_OK, response.model_dump(mode="json"))
    return response


@router.post(
    "/{shift_id}/confirm",
    response_model=ShiftResponse,
    summary="Confirmar la asistencia a un turno asignado (trabajador)",
)
async def confirm_assignment(
    shift_id: UUID,
    worker_profile_id: WorkerProfileIdDep,
    service: ServiceDep,
    recorder: RecorderDep,
    seen: SeenTermsRequest | None = None,
):
    try:
        shift = await service.confirm_assignment(
            worker_profile_id, shift_id, seen.to_domain() if seen else None
        )
    except TurnoCambioError as exc:
        raise turno_cambio(exc) from exc
    except (ShiftNotFoundError, ShiftNotAssignedToWorkerError) as exc:
        raise _not_found() from exc
    except (InvalidShiftTransitionError, OverlappingShiftError) as exc:
        raise _bad_request(str(exc)) from exc
    response = for_worker(ShiftResponse.model_validate(shift), worker_profile_id)
    await recorder.save(status.HTTP_200_OK, response.model_dump(mode="json"))
    return response


@router.post(
    "/{shift_id}/reject",
    response_model=ShiftResponse,
    summary="Rechazar un turno asignado (trabajador)",
)
async def reject_assignment(
    shift_id: UUID,
    worker_profile_id: WorkerProfileIdDep,
    service: ServiceDep,
    recorder: RecorderDep,
):
    try:
        shift = await service.reject_assignment(worker_profile_id, shift_id)
    except (ShiftNotFoundError, ShiftNotAssignedToWorkerError) as exc:
        raise _not_found() from exc
    except InvalidShiftTransitionError as exc:
        raise _bad_request(str(exc)) from exc
    response = for_worker(ShiftResponse.model_validate(shift), worker_profile_id)
    await recorder.save(status.HTTP_200_OK, response.model_dump(mode="json"))
    return response


@router.post(
    "/{shift_id}/worker-cancel",
    response_model=ShiftResponse,
    summary="Cancelar mi asignación ya confirmada a un turno (trabajador)",
)
async def worker_cancel(
    shift_id: UUID,
    worker_profile_id: WorkerProfileIdDep,
    service: ServiceDep,
    recorder: RecorderDep,
):
    try:
        shift = await service.worker_cancel(worker_profile_id, shift_id)
    except (ShiftNotFoundError, ShiftNotAssignedToWorkerError) as exc:
        raise _not_found() from exc
    except InvalidShiftTransitionError as exc:
        raise _bad_request(str(exc)) from exc
    response = for_worker(ShiftResponse.model_validate(shift), worker_profile_id)
    await recorder.save(status.HTTP_200_OK, response.model_dump(mode="json"))
    return response


@router.post(
    "/{shift_id}/arrival-at-close",
    response_model=ShiftResponse,
    summary="«¿Llegó a horario?»: el comercio lo responde al cerrar sin llegada marcada",
)
async def answer_arrival_at_close(
    shift_id: UUID,
    payload: ArrivalAtCloseRequest,
    company_id: CompanyIdDep,
    service: ServiceDep,
):
    try:
        return await service.answer_arrival_at_close(
            company_id, shift_id, on_time=payload.on_time
        )
    except ShiftNotFoundError as exc:
        raise _not_found() from exc
    except InvalidShiftTransitionError as exc:
        raise _bad_request(str(exc)) from exc


@router.post(
    "/{shift_id}/company-check-in",
    response_model=ShiftResponse,
    summary="«Ya llegó»: el comercio marca la llegada de quien no la marcó",
)
async def company_check_in(
    shift_id: UUID,
    payload: CompanyCheckInRequest,
    company_id: CompanyIdDep,
    service: ServiceDep,
):
    try:
        return await service.company_check_in(company_id, shift_id, on_time=payload.on_time)
    except ShiftNotFoundError as exc:
        raise _not_found() from exc
    except InvalidShiftTransitionError as exc:
        raise _bad_request(str(exc)) from exc


@router.post(
    "/{shift_id}/confirm-arrival",
    response_model=ShiftResponse,
    summary="«Sí, llegó»: el comercio confirma la llegada que la persona avisó sin ubicación",
)
async def confirm_reported_arrival(
    shift_id: UUID, company_id: CompanyIdDep, service: ServiceDep, recorder: RecorderDep
):
    try:
        shift = await service.confirm_reported_arrival(company_id, shift_id)
    except ShiftNotFoundError as exc:
        raise _not_found() from exc
    except InvalidShiftTransitionError as exc:
        raise _bad_request(str(exc)) from exc
    response = ShiftResponse.model_validate(shift)
    await recorder.save(status.HTTP_200_OK, response.model_dump(mode="json"))
    return response


@router.post(
    "/{shift_id}/decline-arrival",
    response_model=ShiftResponse,
    summary="«Todavía no llegó»: el comercio dice que quien avisó que llegó no está",
)
async def decline_reported_arrival(
    shift_id: UUID, company_id: CompanyIdDep, service: ServiceDep, recorder: RecorderDep
):
    try:
        shift = await service.decline_reported_arrival(company_id, shift_id)
    except ShiftNotFoundError as exc:
        raise _not_found() from exc
    except InvalidShiftTransitionError as exc:
        raise _bad_request(str(exc)) from exc
    response = ShiftResponse.model_validate(shift)
    await recorder.save(status.HTTP_200_OK, response.model_dump(mode="json"))
    return response


@router.post(
    "/{shift_id}/company-check-out",
    response_model=ShiftResponse,
    summary="«Ya se fue»: el comercio marca la salida de quien no la marcó",
)
async def company_check_out(
    shift_id: UUID, company_id: CompanyIdDep, service: ServiceDep, recorder: RecorderDep
):
    try:
        shift = await service.company_check_out(company_id, shift_id)
    except ShiftNotFoundError as exc:
        raise _not_found() from exc
    except InvalidShiftTransitionError as exc:
        raise _bad_request(str(exc)) from exc
    response = ShiftResponse.model_validate(shift)
    await recorder.save(status.HTTP_200_OK, response.model_dump(mode="json"))
    return response


@router.post(
    "/{shift_id}/reconfirm",
    response_model=ShiftResponse,
    summary="«Sí, sigo disponible»: confirmar que sigo disponible para un turno confirmado (trabajador)",
)
async def reconfirm(
    shift_id: UUID,
    worker_profile_id: WorkerProfileIdDep,
    service: ServiceDep,
):
    try:
        shift = await service.reconfirm(worker_profile_id, shift_id)
    except (ShiftNotFoundError, ShiftNotAssignedToWorkerError) as exc:
        raise _not_found() from exc
    except InvalidShiftTransitionError as exc:
        raise _bad_request(str(exc)) from exc
    return for_worker(ShiftResponse.model_validate(shift), worker_profile_id)


@router.post(
    "/{shift_id}/depart",
    response_model=ShiftResponse,
    summary="Marcar que salí hacia el turno (trabajador)",
)
async def depart(
    shift_id: UUID, worker_profile_id: WorkerProfileIdDep, service: ServiceDep
):
    try:
        shift = await service.depart(worker_profile_id, shift_id)
    except (ShiftNotFoundError, ShiftNotAssignedToWorkerError) as exc:
        raise _not_found() from exc
    except InvalidShiftTransitionError as exc:
        raise _bad_request(str(exc)) from exc
    return for_worker(ShiftResponse.model_validate(shift), worker_profile_id)


@router.post(
    "/{shift_id}/en-route",
    response_model=ShiftResponse,
    summary="Compartir la ubicación de camino al turno (trabajador)",
)
async def report_en_route(
    shift_id: UUID,
    payload: GeoCheckRequest,
    worker_profile_id: WorkerProfileIdDep,
    service: ServiceDep,
):
    """El trabajador asignado comparte dónde está mientras viaja al turno.

    Se llama periódicamente mientras dura el viaje, así que NO pasa por el
    grabador de idempotencia: cada reporte es un dato nuevo que pisa al
    anterior, no una acción a deduplicar."""
    try:
        shift = await service.report_en_route_location(
            worker_profile_id, shift_id, payload.latitude, payload.longitude
        )
    except (ShiftNotFoundError, ShiftNotAssignedToWorkerError) as exc:
        raise _not_found() from exc
    except InvalidShiftTransitionError as exc:
        raise _bad_request(str(exc)) from exc
    return for_worker(ShiftResponse.model_validate(shift), worker_profile_id)


@router.delete(
    "/{shift_id}/en-route",
    response_model=ShiftResponse,
    summary="Dejar de compartir la ubicación de camino al turno (trabajador)",
)
async def stop_en_route(
    shift_id: UUID,
    worker_profile_id: WorkerProfileIdDep,
    service: ServiceDep,
):
    """El trabajador apaga «va en camino»: su última posición se borra en el
    momento y el comercio deja de verla (U072). Apagar dos veces da lo mismo."""
    try:
        shift = await service.stop_en_route(worker_profile_id, shift_id)
    except (ShiftNotFoundError, ShiftNotAssignedToWorkerError) as exc:
        raise _not_found() from exc
    return for_worker(ShiftResponse.model_validate(shift), worker_profile_id)


@router.post(
    "/{shift_id}/check-in",
    response_model=ShiftResponse,
    summary="Marcar llegada al turno con ubicación (trabajador)",
)
async def check_in(
    shift_id: UUID,
    payload: GeoCheckRequest,
    worker_profile_id: WorkerProfileIdDep,
    service: ServiceDep,
    recorder: RecorderDep,
):
    try:
        shift = await service.check_in(
            worker_profile_id, shift_id, payload.latitude, payload.longitude, payload.accuracy
        )
    except (ShiftNotFoundError, ShiftNotAssignedToWorkerError) as exc:
        raise _not_found() from exc
    except (InvalidShiftTransitionError, WorkerTooFarFromShiftError) as exc:
        raise _bad_request(str(exc)) from exc
    response = for_worker(ShiftResponse.model_validate(shift), worker_profile_id)
    await recorder.save(status.HTTP_200_OK, response.model_dump(mode="json"))
    return response


@router.post(
    "/{shift_id}/report-arrival",
    response_model=ShiftResponse,
    summary="«Avisar que llegué»: el teléfono no pudo ubicarse (trabajador)",
)
async def report_arrival(
    shift_id: UUID,
    worker_profile_id: WorkerProfileIdDep,
    service: ServiceDep,
    recorder: RecorderDep,
):
    try:
        shift = await service.report_arrival(worker_profile_id, shift_id)
    except (ShiftNotFoundError, ShiftNotAssignedToWorkerError) as exc:
        raise _not_found() from exc
    except InvalidShiftTransitionError as exc:
        raise _bad_request(str(exc)) from exc
    response = for_worker(ShiftResponse.model_validate(shift), worker_profile_id)
    await recorder.save(status.HTTP_200_OK, response.model_dump(mode="json"))
    return response


@router.post(
    "/{shift_id}/start-working",
    response_model=ShiftResponse,
    summary="Marcar el inicio efectivo del turno (trabajador)",
)
async def start_working(
    shift_id: UUID,
    worker_profile_id: WorkerProfileIdDep,
    service: ServiceDep,
    recorder: RecorderDep,
):
    try:
        shift = await service.start_working(worker_profile_id, shift_id)
    except (ShiftNotFoundError, ShiftNotAssignedToWorkerError) as exc:
        raise _not_found() from exc
    except InvalidShiftTransitionError as exc:
        raise _bad_request(str(exc)) from exc
    response = for_worker(ShiftResponse.model_validate(shift), worker_profile_id)
    await recorder.save(status.HTTP_200_OK, response.model_dump(mode="json"))
    return response


@router.post(
    "/{shift_id}/check-out",
    response_model=ShiftResponse,
    summary="Marcar fin del turno; con ubicación si todavía no terminó el horario (trabajador)",
)
async def check_out(
    shift_id: UUID,
    payload: CheckOutRequest,
    worker_profile_id: WorkerProfileIdDep,
    service: ServiceDep,
    recorder: RecorderDep,
):
    try:
        shift = await service.check_out(
            worker_profile_id, shift_id, payload.latitude, payload.longitude, payload.accuracy
        )
    except (ShiftNotFoundError, ShiftNotAssignedToWorkerError) as exc:
        raise _not_found() from exc
    except (InvalidShiftTransitionError, WorkerTooFarFromShiftError) as exc:
        raise _bad_request(str(exc)) from exc
    response = for_worker(ShiftResponse.model_validate(shift), worker_profile_id)
    await recorder.save(status.HTTP_200_OK, response.model_dump(mode="json"))
    return response


@router.post(
    "/{shift_id}/no-show",
    response_model=ShiftResponse,
    summary="Marcar que el trabajador asignado no se presentó (comercio)",
)
async def mark_no_show(
    shift_id: UUID, company_id: CompanyIdDep, service: ServiceDep, recorder: RecorderDep
):
    try:
        shift = await service.mark_no_show(company_id, shift_id)
    except ShiftNotFoundError as exc:
        raise _not_found() from exc
    except InvalidShiftTransitionError as exc:
        raise _bad_request(str(exc)) from exc
    response = ShiftResponse.model_validate(shift)
    await recorder.save(status.HTTP_200_OK, response.model_dump(mode="json"))
    return response


@router.post(
    "/{shift_id}/finish",
    response_model=ShiftResponse,
    summary="Cerrar un turno ya trabajado (comercio)",
)
async def finish(
    shift_id: UUID, company_id: CompanyIdDep, service: ServiceDep, recorder: RecorderDep
):
    try:
        shift = await service.finish(company_id, shift_id)
    except ShiftNotFoundError as exc:
        raise _not_found() from exc
    except InvalidShiftTransitionError as exc:
        raise _bad_request(str(exc)) from exc
    response = ShiftResponse.model_validate(shift)
    await recorder.save(status.HTTP_200_OK, response.model_dump(mode="json"))
    return response


@router.post(
    "/{shift_id}/payment-received",
    response_model=ShiftResponse,
    summary="«Sí, cobré»: la persona confirma que cobró un turno terminado (trabajador)",
)
async def payment_received(
    shift_id: UUID,
    worker_profile_id: WorkerProfileIdDep,
    service: ServiceDep,
    recorder: RecorderDep,
):
    try:
        shift = await service.confirm_payment_received(worker_profile_id, shift_id)
    except (ShiftNotFoundError, ShiftNotAssignedToWorkerError) as exc:
        raise _not_found() from exc
    except PaymentReportNotAllowedError as exc:
        raise _bad_request(str(exc)) from exc
    response = for_worker(ShiftResponse.model_validate(shift), worker_profile_id)
    await recorder.save(status.HTTP_200_OK, response.model_dump(mode="json"))
    return response


@router.post(
    "/{shift_id}/payment-missing",
    response_model=ShiftResponse,
    summary="«Todavía no cobré»: la persona avisa que no le pagaron (trabajador)",
)
async def payment_missing(
    shift_id: UUID,
    worker_profile_id: WorkerProfileIdDep,
    service: ServiceDep,
    recorder: RecorderDep,
):
    try:
        shift = await service.report_payment_missing(worker_profile_id, shift_id)
    except (ShiftNotFoundError, ShiftNotAssignedToWorkerError) as exc:
        raise _not_found() from exc
    except PaymentReportNotAllowedError as exc:
        raise _bad_request(str(exc)) from exc
    response = for_worker(ShiftResponse.model_validate(shift), worker_profile_id)
    await recorder.save(status.HTTP_200_OK, response.model_dump(mode="json"))
    return response


@router.post(
    "/{shift_id}/mark-paid",
    response_model=ShiftResponse,
    summary="Confirmar el pago de un turno (comercio)",
)
async def mark_paid(
    shift_id: UUID, company_id: CompanyIdDep, service: ServiceDep, recorder: RecorderDep
):
    try:
        shift = await service.mark_paid(company_id, shift_id)
    except ShiftNotFoundError as exc:
        raise _not_found() from exc
    except InvalidShiftTransitionError as exc:
        raise _bad_request(str(exc)) from exc
    response = ShiftResponse.model_validate(shift)
    await recorder.save(status.HTTP_200_OK, response.model_dump(mode="json"))
    return response
