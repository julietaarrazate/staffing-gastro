"""Rutas HTTP del módulo de administración.

Todas las rutas exigen rol ADMIN. La moderación de usuarios (suspender,
reactivar, verificar, promover) reutiliza el repositorio de identidad.
"""

import logging
from collections.abc import Awaitable, Callable
from datetime import date
from typing import Annotated
from uuid import UUID

from fastapi import APIRouter, Depends, HTTPException, Query, Response, status

from app.core.paginacion import OffsetDep
from app.core.config import settings
from app.core.log_privacy import mask_email
from app.core.tz import hoy_art
from app.modules.admin.api.dependencies import (
    anotar_sin_frenar,
    get_admin_action_log,
    get_admin_service,
    get_servicios_service,
    get_user_names,
)
from app.modules.admin.api.schemas import (
    AdminActionResponse,
    AdminShiftCloseRequest,
    AdminShiftClosureResponse,
    AdminSubscriptionSummaryResponse,
    AdminUserDetailResponse,
    AdminUserResponse,
    AdminUserRowResponse,
    DemoteAdminRequest,
    ImpersonateResponse,
    LiveShiftsResponse,
    PaymentCommitmentRequest,
    FunnelResponse,
    PeopleByZoneResponse,
    PeriodMetricsResponse,
    PlatformStatsResponse,
    RenameUserRequest,
    ServiciosResponse,
    SuspensionPreviewResponse,
    SubscriptionStatsResponse,
    TestAccountFlagRequest,
    TestAccountResponse,
    TodayCountsResponse,
    TodayNumbersResponse,
    VencimientoRequest,
    VencimientoResponse,
    WeeklyMetricsResponse,
)
from app.modules.admin.application.exceptions import (
    AlreadyVerifiedIdentityError,
    CannotImpersonateAdminError,
    CannotModifySelfError,
    CannotPromoteError,
    ConfiguredAdminError,
    LastAdminError,
    NotATestAccountError,
    TargetCompanyNotFoundError,
    TargetNotAdminError,
    TargetUserNotFoundError,
    TestAccountRoleError,
)
from app.modules.admin.application.periods import MAX_WEEKS, METRICS_PERIODS
from app.modules.admin.application import ports as registro
from app.modules.admin.application.ports import AdminActionLog
from app.modules.admin.application.services import INACTIVE_DAYS_OPTIONS, AdminService
from app.modules.admin.application.servicios import (
    DemasiadosVencimientosError,
    ResumenServicios,
    ServiciosService,
    VencimientoNoEncontradoError,
    VencimientoVista,
)
from app.modules.identity.api.dependencies import require_roles
from app.modules.identity.domain.entities import User
from app.modules.identity.domain.value_objects import UserRole, UserStatus
from app.modules.shift.domain.exceptions import AdminCloseNotAllowedError, ShiftNotFoundError
from app.modules.subscription.domain.exceptions import UnknownPlanError

router = APIRouter(prefix="/admin", tags=["admin"])
logger = logging.getLogger(__name__)

ServiceDep = Annotated[AdminService, Depends(get_admin_service)]
AdminDep = Annotated[User, Depends(require_roles(UserRole.ADMIN))]
# El registro de lo que hace cada admin: se anota después de que la acción
# salió bien, con quién la hizo y sobre quién.
AuditDep = Annotated[AdminActionLog, Depends(get_admin_action_log)]
NamesDep = Annotated[
    Callable[[list[UUID]], Awaitable[dict[UUID, str]]], Depends(get_user_names)
]
LimitDep = Annotated[int, Query(ge=1, le=100)]


@router.get("/stats", response_model=PlatformStatsResponse, summary="Métricas de la plataforma")
async def stats(_: AdminDep, service: ServiceDep):
    return await service.get_stats()


@router.get(
    "/today",
    response_model=TodayCountsResponse,
    summary='Portada "Hoy": urgentes sin cubrir y ausencias del día',
)
async def today(_: AdminDep, service: ServiceDep):
    return await service.get_today_counts()


@router.get(
    "/today-numbers",
    response_model=TodayNumbersResponse,
    summary='Portada "Hoy": altas, turnos, postulaciones del día y emails sin confirmar',
)
async def today_numbers(_: AdminDep, service: ServiceDep):
    return await service.get_today_numbers()


@router.get(
    "/live-shifts",
    response_model=LiveShiftsResponse,
    summary="Turnos en vivo: publicados y sin nadie confirmado, lo más urgente primero",
)
async def live_shifts(
    _: AdminDep,
    service: ServiceDep,
    urgent: bool = False,
    nobody_near: bool = False,
    no_shows: bool = False,
):
    return await service.list_live_shifts(
        urgent_only=urgent, nobody_near_only=nobody_near, no_shows_only=no_shows
    )


@router.get(
    "/people-by-zone",
    response_model=PeopleByZoneResponse,
    summary="Gente disponible por zona y puesto, y cuántos tienen avisos en el teléfono",
)
async def people_by_zone(_: AdminDep, service: ServiceDep):
    return await service.get_people_by_zone()


@router.get(
    "/period-metrics",
    response_model=PeriodMetricsResponse,
    summary="Métricas de los últimos 7 o 30 días contra el período anterior",
)
async def period_metrics(
    _: AdminDep,
    service: ServiceDep,
    period: Annotated[int, Query(description="Días: 7 o 30")] = 7,
):
    if period not in METRICS_PERIODS:
        raise HTTPException(
            status_code=status.HTTP_422_UNPROCESSABLE_CONTENT,
            detail="El período tiene que ser de 7 o 30 días",
        )
    return await service.get_period_metrics(period)


@router.get(
    "/funnel",
    response_model=FunnelResponse,
    summary="Embudo de las altas de los últimos 7 o 30 días, por rol",
)
async def funnel(
    _: AdminDep,
    service: ServiceDep,
    period: Annotated[int, Query(description="Días: 7 o 30")] = 7,
):
    if period not in METRICS_PERIODS:
        raise HTTPException(
            status_code=status.HTTP_422_UNPROCESSABLE_CONTENT,
            detail="El período tiene que ser de 7 o 30 días",
        )
    return await service.get_funnel(period)


@router.get(
    "/weekly-metrics",
    response_model=WeeklyMetricsResponse,
    summary="Serie semanal (lunes a domingo, hora argentina) para el reporte y el deck",
)
async def weekly_metrics(
    _: AdminDep,
    service: ServiceDep,
    weeks: Annotated[
        int, Query(ge=1, le=MAX_WEEKS, description="Semanas, la de hoy incluida")
    ] = 12,
):
    return await service.get_weekly_metrics(weeks)


@router.get(
    "/test-accounts",
    response_model=list[TestAccountResponse],
    summary="Cuentas de prueba (trabajador/comercio) para \"Ver como\"",
)
async def test_accounts(_: AdminDep, service: ServiceDep):
    return await service.get_or_create_test_accounts()


@router.get(
    "/subscription-stats",
    response_model=SubscriptionStatsResponse,
    summary="Métricas de suscripción/mensualidad (MRR, distribución por plan)",
)
async def subscription_stats(_: AdminDep, service: ServiceDep):
    return await service.get_subscription_stats()


@router.get("/users", response_model=list[AdminUserRowResponse], summary="Listar usuarios")
async def list_users(
    _: AdminDep,
    service: ServiceDep,
    limit: LimitDep = 50,
    offset: OffsetDep = 0,
    q: Annotated[str | None, Query(max_length=100, description="Nombre o email")] = None,
    role: UserRole | None = None,
    user_status: Annotated[UserStatus | None, Query(alias="status")] = None,
    verified: Annotated[
        bool | None, Query(description="Email confirmado (no la identidad)")
    ] = None,
    inactive_days: Annotated[
        int | None,
        Query(description="Inactivos: sin actividad en 14 o 30 días (y de más antigüedad)"),
    ] = None,
    test_account: Annotated[
        bool | None, Query(description="Cuentas de prueba (true) o reales (false)")
    ] = None,
):
    if inactive_days is not None and inactive_days not in INACTIVE_DAYS_OPTIONS:
        raise HTTPException(
            status_code=status.HTTP_422_UNPROCESSABLE_CONTENT,
            detail="La inactividad tiene que ser de 14 o 30 días",
        )
    return await service.list_users(
        limit=limit,
        offset=offset,
        search=q,
        role=role,
        status=user_status,
        verified=verified,
        inactive_days=inactive_days,
        test_account=test_account,
    )


@router.get(
    "/users/{user_id}",
    response_model=AdminUserDetailResponse,
    summary="Ficha de una persona: perfil, turnos y tickets recientes",
)
async def get_user_detail(user_id: UUID, _: AdminDep, service: ServiceDep):
    try:
        return await service.get_user_detail(user_id)
    except TargetUserNotFoundError as exc:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND, detail="Usuario no encontrado"
        ) from exc


@router.put(
    "/users/{user_id}/name",
    response_model=AdminUserResponse,
    summary="Corregir el nombre de una persona, con motivo",
)
async def rename_user(
    user_id: UUID,
    payload: RenameUserRequest,
    admin: AdminDep,
    service: ServiceDep,
    audit: AuditDep,
):
    try:
        user = await service.rename_user(admin, user_id, payload.full_name, payload.reason)
    except TargetUserNotFoundError as exc:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND, detail="Usuario no encontrado"
        ) from exc
    await anotar_sin_frenar(
        audit, admin.id, registro.ACTION_RENAME, registro.TARGET_USER, user_id, payload.reason
    )
    return user


@router.put(
    "/users/{user_id}/payment-commitment",
    response_model=AdminSubscriptionSummaryResponse,
    summary="Registrar el compromiso de pago («precio fundador») de un comercio",
)
async def set_payment_commitment(
    user_id: UUID,
    payload: PaymentCommitmentRequest,
    current: AdminDep,
    service: ServiceDep,
    audit: AuditDep,
):
    try:
        result = await service.set_payment_commitment(
            user_id, payload.plan_code, payload.price_ars
        )
    except TargetCompanyNotFoundError as exc:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND, detail="Comercio no encontrado"
        ) from exc
    except UnknownPlanError as exc:
        raise HTTPException(
            status_code=status.HTTP_422_UNPROCESSABLE_ENTITY, detail=str(exc)
        ) from exc
    await anotar_sin_frenar(
        audit, current.id, registro.ACTION_SET_COMMITMENT, registro.TARGET_USER, user_id
    )
    return result


@router.delete(
    "/users/{user_id}/payment-commitment",
    response_model=AdminSubscriptionSummaryResponse,
    summary="Borrar el compromiso de pago de un comercio",
)
async def clear_payment_commitment(
    user_id: UUID, current: AdminDep, service: ServiceDep, audit: AuditDep
):
    try:
        result = await service.clear_payment_commitment(user_id)
    except TargetCompanyNotFoundError as exc:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND, detail="Comercio no encontrado"
        ) from exc
    await anotar_sin_frenar(
        audit, current.id, registro.ACTION_CLEAR_COMMITMENT, registro.TARGET_USER, user_id
    )
    return result


@router.post(
    "/users/{user_id}/suspend",
    response_model=AdminUserResponse,
    summary="Suspender un usuario",
)
async def suspend_user(
    user_id: UUID, current: AdminDep, service: ServiceDep, audit: AuditDep
):
    try:
        result = await service.suspend_user(current, user_id)
    except CannotModifySelfError as exc:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="No podés suspender tu propia cuenta",
        ) from exc
    except TargetUserNotFoundError as exc:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND, detail="Usuario no encontrado"
        ) from exc
    logger.warning("admin suspend_user: admin=%s target=%s", current.id, user_id)
    await anotar_sin_frenar(
        audit, current.id, registro.ACTION_SUSPEND, registro.TARGET_USER, user_id
    )
    return result


@router.get(
    "/users/{user_id}/suspension-preview",
    response_model=SuspensionPreviewResponse,
    summary="Cuántos turnos toca suspender a un usuario (sin cambiar nada)",
)
async def suspension_preview(user_id: UUID, current: AdminDep, service: ServiceDep):
    try:
        return await service.suspension_preview(user_id)
    except TargetUserNotFoundError as exc:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND, detail="Usuario no encontrado"
        ) from exc


@router.post(
    "/shifts/{shift_id}/close",
    response_model=AdminShiftClosureResponse,
    summary="Cerrar un turno empezado en nombre de una cuenta suspendida",
)
async def close_shift_for_suspended_account(
    shift_id: UUID,
    body: AdminShiftCloseRequest,
    current: AdminDep,
    service: ServiceDep,
    audit: AuditDep,
):
    """Decisión 21 (ADR-0024): marca la salida (trabajador suspendido) y/o
    cierra el turno (comercio suspendido). 404 si el turno no existe; 409 si
    no aplica, con el motivo para la admin, si se haría otra cosa que lo
    confirmado (`body`), o si el turno cambió en el medio (manejador global de
    `ShiftConcurrentModificationError`)."""
    try:
        result = await service.close_shift_for_suspended_account(
            current, shift_id, check_out=body.check_out, finish=body.finish
        )
    except ShiftNotFoundError as exc:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND, detail="Turno no encontrado"
        ) from exc
    except AdminCloseNotAllowedError as exc:
        raise HTTPException(status_code=status.HTTP_409_CONFLICT, detail=str(exc)) from exc
    logger.warning(
        "admin close_shift: admin=%s shift=%s check_out=%s finish=%s notifies=%s",
        current.id,
        shift_id,
        result.check_out,
        result.finish,
        result.notifies,
    )
    await anotar_sin_frenar(
        audit, current.id, registro.ACTION_CLOSE_SHIFT, registro.TARGET_SHIFT, shift_id
    )
    return result


@router.post(
    "/users/{user_id}/activate",
    response_model=AdminUserResponse,
    summary="Reactivar un usuario",
)
async def activate_user(
    user_id: UUID, current: AdminDep, service: ServiceDep, audit: AuditDep
):
    try:
        result = await service.activate_user(user_id)
    except TargetUserNotFoundError as exc:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND, detail="Usuario no encontrado"
        ) from exc
    logger.warning("admin activate_user: admin=%s target=%s", current.id, user_id)
    await anotar_sin_frenar(
        audit, current.id, registro.ACTION_ACTIVATE, registro.TARGET_USER, user_id
    )
    return result


@router.post(
    "/users/{user_id}/verify",
    response_model=AdminUserResponse,
    summary="Verificar un usuario",
)
async def verify_user(
    user_id: UUID, current: AdminDep, service: ServiceDep, audit: AuditDep
):
    try:
        result = await service.verify_user(user_id)
    except TargetUserNotFoundError as exc:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND, detail="Usuario no encontrado"
        ) from exc
    logger.info("admin verify_user: admin=%s target=%s", current.id, user_id)
    await anotar_sin_frenar(
        audit, current.id, registro.ACTION_VERIFY, registro.TARGET_USER, user_id
    )
    return result


@router.put(
    "/users/{user_id}/test-account",
    response_model=AdminUserResponse,
    summary="Marcar o desmarcar una cuenta como de prueba (ADR-0049)",
)
async def set_test_account(
    user_id: UUID,
    payload: TestAccountFlagRequest,
    current: AdminDep,
    service: ServiceDep,
    audit: AuditDep,
):
    try:
        user, revoked = await service.set_test_account(user_id, payload.is_test_account)
    except TargetUserNotFoundError as exc:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND, detail="Usuario no encontrado"
        ) from exc
    except TestAccountRoleError as exc:
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail="Sólo una cuenta de trabajador o de comercio puede ser de prueba",
        ) from exc
    # Estricto: cambia lo que ve la cuenta y lo que cuenta en los números.
    await audit.record(
        current.id,
        registro.ACTION_MARK_TEST_ACCOUNT
        if payload.is_test_account
        else registro.ACTION_UNMARK_TEST_ACCOUNT,
        registro.TARGET_USER,
        user_id,
    )
    if revoked:
        await audit.record(
            current.id, registro.ACTION_REVOKE_TEST_IDENTITY, registro.TARGET_USER, user_id
        )
    logger.warning(
        "admin set_test_account: admin=%s target=%s → %s",
        current.id,
        user_id,
        payload.is_test_account,
    )
    return user


@router.post(
    "/users/{user_id}/verify-test-identity",
    status_code=status.HTTP_204_NO_CONTENT,
    summary="Identidad verificada sin documentos, sólo en una cuenta de prueba (ADR-0049)",
)
async def verify_test_identity(
    user_id: UUID,
    current: AdminDep,
    service: ServiceDep,
    audit: AuditDep,
):
    try:
        await service.verify_test_identity(current, user_id)
    except TargetUserNotFoundError as exc:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND, detail="Usuario no encontrado"
        ) from exc
    except NotATestAccountError as exc:
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail=(
                "Sólo una cuenta de prueba se puede verificar sin documentos. "
                "Una cuenta real se verifica con su DNI desde Verificación."
            ),
        ) from exc
    except TestAccountRoleError as exc:
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail="Sólo se verifica así la identidad de un trabajador de prueba",
        ) from exc
    except AlreadyVerifiedIdentityError as exc:
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail="Esta cuenta ya tiene la identidad verificada",
        ) from exc
    await audit.record(
        current.id, registro.ACTION_VERIFY_TEST_IDENTITY, registro.TARGET_USER, user_id
    )
    logger.warning("admin verify_test_identity: admin=%s target=%s", current.id, user_id)
    return Response(status_code=status.HTTP_204_NO_CONTENT)


@router.post(
    "/users/{user_id}/promote",
    response_model=AdminUserResponse,
    summary="Promover un usuario a administrador",
)
async def promote_user(
    user_id: UUID, current: AdminDep, service: ServiceDep, audit: AuditDep
):
    try:
        result = await service.promote_to_admin(user_id)
    except TargetUserNotFoundError as exc:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND, detail="Usuario no encontrado"
        ) from exc
    except CannotPromoteError as exc:
        raise HTTPException(status_code=status.HTTP_409_CONFLICT, detail=str(exc)) from exc
    # Otorga rol ADMIN — el evento de mayor sensibilidad de todo este router.
    logger.warning("admin promote_user: admin=%s target=%s → ADMIN", current.id, user_id)
    await audit.record(current.id, registro.ACTION_PROMOTE, registro.TARGET_USER, user_id)
    return result


@router.post(
    "/users/{user_id}/demote",
    response_model=AdminUserResponse,
    summary="Quitar el rol de administrador (vuelve a trabajador o comercio), con motivo",
)
async def demote_admin(
    user_id: UUID,
    payload: DemoteAdminRequest,
    current: AdminDep,
    service: ServiceDep,
    audit: AuditDep,
):
    try:
        result = await service.demote_from_admin(current, user_id, UserRole(payload.role))
    except CannotModifySelfError as exc:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="No podés quitarte el rol de administradora a vos misma",
        ) from exc
    except TargetUserNotFoundError as exc:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND, detail="Usuario no encontrado"
        ) from exc
    except TargetNotAdminError as exc:
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT, detail="Esa cuenta no es administradora"
        ) from exc
    except ConfiguredAdminError as exc:
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail=(
                "Esa cuenta figura en ADMIN_EMAILS: el servidor la volvería a "
                "promover al reiniciar. Sacala de esa lista y después quitale el rol."
            ),
        ) from exc
    except LastAdminError as exc:
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail="Tiene que quedar al menos otra administradora activa",
        ) from exc
    logger.warning("admin demote_user: admin=%s target=%s → %s", current.id, user_id, payload.role)
    # Estricto, como promover: si no queda en el registro, el pedido falla.
    await audit.record(
        current.id, registro.ACTION_DEMOTE, registro.TARGET_USER, user_id, payload.reason
    )
    return result


@router.post(
    "/users/{user_id}/impersonate",
    response_model=ImpersonateResponse,
    summary='"Ver como": entrar a la cuenta de un usuario para testing/soporte (admin)',
)
async def impersonate_user(
    user_id: UUID, current: AdminDep, service: ServiceDep, audit: AuditDep
):
    try:
        user, access_token = await service.impersonate(user_id, current)
    except TargetUserNotFoundError as exc:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND, detail="Usuario no encontrado"
        ) from exc
    except CannotImpersonateAdminError as exc:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="No se puede ver la app como otra cuenta de administrador",
        ) from exc
    # Quién vio la app como quién y cuándo (dato sensible: un admin accede a
    # la cuenta de un usuario real). Queda en el registro de acciones.
    await audit.record(current.id, registro.ACTION_IMPERSONATE, registro.TARGET_USER, user.id)
    logger.warning(
        "admin impersonate: admin=%s (%s) → target=%s (%s, rol=%s)",
        current.id,
        mask_email(current.email),
        user.id,
        mask_email(user.email),
        user.role.value,
    )
    return ImpersonateResponse(
        access_token=access_token,
        user=AdminUserResponse.model_validate(user),
        read_only=not service.is_test_account(user),
    )


@router.get(
    "/actions",
    response_model=list[AdminActionResponse],
    summary="Registro de acciones de admin (las más nuevas primero)",
)
async def list_admin_actions(
    _: AdminDep,
    audit: AuditDep,
    names: NamesDep,
    response: Response,
    limit: LimitDep = 50,
    offset: OffsetDep = 0,
):
    """Quién hizo qué, sobre quién y cuándo. El total viaja en
    `X-Total-Count`. Los nombres se resuelven acá: el registro guarda sólo
    los identificadores."""
    actions, total = await audit.list(limit=limit, offset=offset)
    ids = {a.admin_user_id for a in actions} | {
        a.target_id for a in actions if a.target_type == registro.TARGET_USER
    }
    by_id = await names(list(ids))
    response.headers["X-Total-Count"] = str(total)
    return [
        AdminActionResponse(
            id=a.id,
            created_at=a.created_at,
            admin_user_id=a.admin_user_id,
            admin_name=by_id.get(a.admin_user_id),
            action=a.action,
            target_type=a.target_type,
            target_id=a.target_id,
            target_name=by_id.get(a.target_id) if a.target_type == registro.TARGET_USER else None,
            reason=a.reason,
        )
        for a in actions
    ]


# --- Servicios: uso, cupo y vencimientos (ADR-0030) -------------------------

ServiciosDep = Annotated[ServiciosService, Depends(get_servicios_service)]

_VENCIMIENTO_404 = HTTPException(
    status_code=status.HTTP_404_NOT_FOUND, detail="Vencimiento no encontrado"
)


def _vencimiento(vista: VencimientoVista) -> VencimientoResponse:
    v = vista.vencimiento
    return VencimientoResponse(
        id=v.id,
        servicio=v.servicio,
        concepto=v.concepto,
        vence=v.vence,
        nota=v.nota,
        importe=v.importe,
        moneda=v.moneda,
        repite=v.repite,
        proximo=vista.proximo,
        dias=vista.dias,
        semaforo=vista.semaforo,
        fechas=vista.fechas,
    )


def _servicios(resumen: ResumenServicios, hoy: date) -> ServiciosResponse:
    return ServiciosResponse(
        hoy=hoy,
        aviso_porcentaje=settings.quota_alert_percent,
        critico_porcentaje=max(
            settings.quota_alert_percent_critical, settings.quota_alert_percent
        ),
        servicios=[
            {
                "clave": s.servicio.clave,
                "nombre": s.servicio.nombre,
                "para_que": s.servicio.para_que,
                "plan": s.servicio.plan,
                "panel_url": s.servicio.panel_url,
                "medido": s.servicio.medido,
                "que_mirar": s.servicio.que_mirar,
                "que_mirar_corto": s.servicio.que_mirar_corto or None,
                "semaforo": s.semaforo,
                "mediciones": [
                    {
                        "nombre": m.nombre,
                        "porcentaje": round(m.porcentaje, 1),
                        "detalle": m.detalle,
                        "al_tope": m.al_tope,
                        "semaforo": m.semaforo,
                        "rotulo": m.rotulo,
                    }
                    for m in s.mediciones
                ],
            }
            for s in resumen.servicios
        ],
        vencimientos=[_vencimiento(v) for v in resumen.vencimientos],
        almanaque_desde=resumen.almanaque_desde,
        almanaque_hasta=resumen.almanaque_hasta,
    )


@router.get(
    "/servicios",
    response_model=ServiciosResponse,
    summary="Uso y cupo de cada servicio externo, y lo que vence",
)
async def get_servicios(_: AdminDep, service: ServiciosDep):
    hoy = hoy_art()
    return _servicios(await service.resumen(hoy), hoy)


@router.post(
    "/servicios/vencimientos",
    response_model=VencimientoResponse,
    status_code=status.HTTP_201_CREATED,
    summary="Cargar un vencimiento",
)
async def add_vencimiento(
    payload: VencimientoRequest, admin: AdminDep, service: ServiciosDep, audit: AuditDep
):
    try:
        vista = await service.cargar(
            servicio=payload.servicio,
            concepto=payload.concepto,
            vence=payload.vence,
            nota=payload.nota,
            importe=payload.importe,
            moneda=payload.moneda,
            repite=payload.repite,
            hoy=hoy_art(),
        )
    except DemasiadosVencimientosError as exc:
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail="Ya hay muchos vencimientos cargados. Borrá los que ya pasaron.",
        ) from exc
    await anotar_sin_frenar(
        audit,
        admin.id,
        registro.ACTION_ADD_EXPIRATION,
        registro.TARGET_EXPIRATION,
        vista.vencimiento.id,
        f"{payload.servicio}: {payload.concepto}",
    )
    return _vencimiento(vista)


@router.put(
    "/servicios/vencimientos/{vencimiento_id}",
    response_model=VencimientoResponse,
    summary="Corregir un vencimiento",
)
async def edit_vencimiento(
    vencimiento_id: UUID,
    payload: VencimientoRequest,
    admin: AdminDep,
    service: ServiciosDep,
    audit: AuditDep,
):
    # Sólo lo que vino: lo que una pantalla anterior no manda no se pisa con
    # el valor por defecto del esquema.
    nuevos = {
        campo: getattr(payload, campo)
        for campo in ("importe", "moneda", "repite")
        if campo in payload.model_fields_set
    }
    try:
        vista = await service.editar(
            vencimiento_id,
            servicio=payload.servicio,
            concepto=payload.concepto,
            vence=payload.vence,
            nota=payload.nota,
            hoy=hoy_art(),
            **nuevos,
        )
    except VencimientoNoEncontradoError as exc:
        raise _VENCIMIENTO_404 from exc
    await anotar_sin_frenar(
        audit,
        admin.id,
        registro.ACTION_EDIT_EXPIRATION,
        registro.TARGET_EXPIRATION,
        vencimiento_id,
        f"{payload.servicio}: {payload.concepto}",
    )
    return _vencimiento(vista)


@router.delete(
    "/servicios/vencimientos/{vencimiento_id}",
    status_code=status.HTTP_204_NO_CONTENT,
    summary="Borrar un vencimiento",
)
async def delete_vencimiento(
    vencimiento_id: UUID, admin: AdminDep, service: ServiciosDep, audit: AuditDep
):
    try:
        await service.borrar(vencimiento_id)
    except VencimientoNoEncontradoError as exc:
        raise _VENCIMIENTO_404 from exc
    await anotar_sin_frenar(
        audit,
        admin.id,
        registro.ACTION_DELETE_EXPIRATION,
        registro.TARGET_EXPIRATION,
        vencimiento_id,
    )
