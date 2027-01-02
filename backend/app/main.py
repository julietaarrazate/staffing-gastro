"""Punto de entrada de la API de Oído (monolito modular).

Cada módulo de dominio (identity, worker, shift, ...) registra su propio router.
"""

import asyncio
import logging
import math
import time
from contextlib import asynccontextmanager
from decimal import Decimal

from fastapi import FastAPI, Request
from fastapi.exceptions import RequestValidationError
from fastapi.encoders import jsonable_encoder
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import JSONResponse
from sqlalchemy import text
from sqlalchemy.exc import DataError
from starlette.middleware.gzip import GZipMiddleware

from app.core.body_limit import BodySizeLimitMiddleware
from app.core.caracter_nulo import TEXTO_CON_CARACTER_NULO, CaracterNuloMiddleware
from app.core.config import settings
from app.core import database
from app.core.database import start_idle_connection_closer
from app.core.idempotency import IdempotencyReplay
from app.core.edge import EdgeGuardMiddleware
from app.core.middleware import SecurityHeadersMiddleware
from app.core.observability import RequestIdMiddleware, setup_logging, setup_sentry
from app.core.password_gate import SERVER_BUSY_CODE, SERVER_BUSY_MESSAGE, ServerBusyError
from app.core.rate_limit import retry_after_headers
from app.modules.admin.api.routes import router as admin_router
from app.modules.admin.bootstrap import promote_configured_admins
from app.modules.application.api.routes import router as application_router
from app.modules.assistant.api.routes import router as assistant_router
from app.modules.chat.api.routes import router as chat_router
from app.modules.company.api.locations import admin_router as company_locations_admin_router
from app.modules.company.api.locations import router as company_locations_router
from app.modules.company.api.routes import router as company_router
from app.modules.favorite.api.routes import router as favorite_router
from app.modules.encuesta.api.routes import admin_router as encuesta_admin_router
from app.modules.encuesta.api.routes import public_router as encuesta_router
from app.modules.lead.api.routes import router as lead_router
from app.modules.saved_shift.api.routes import router as saved_shift_router
from app.modules.identity.api.account_routes import router as identity_account_router
from app.modules.identity.api.routes import router as identity_router
from app.modules.identity.api.session_routes import router as identity_session_router
from app.modules.matching.api.routes import router as matching_router
from app.modules.matching.api.routes import search_router as matching_search_router
from app.modules.notification.api.routes import push_router
from app.modules.notification.api.routes import router as notification_router
from app.core.gemini import set_gemini_threshold_listener
from app.core.reloj import set_despertador
from app.modules.notification.infrastructure.device_sweep_job import run_device_sweep
from app.modules.admin.infrastructure.expiration_notice import run_expiration_notices
from app.modules.notification.infrastructure.quota_watch import run_quota_watch
from app.modules.notification.infrastructure.push_tasks import shutdown_pending_pushes
from app.modules.review.api.routes import admin_router as review_admin_router
from app.modules.review.api.routes import router as review_router
from app.modules.shift.api.problem_routes import admin_router as shift_problem_admin_router
from app.modules.shift.api.problem_routes import router as shift_problem_router
from app.modules.shift.api.routes import router as shift_router
from app.modules.review.infrastructure.publicacion import run_review_publication
from app.modules.shift.application.scheduler import start_scheduler
from app.modules.shift.application.scheduler_signal import notify_scheduler, reloj_en_marcha
from app.modules.shift.domain.exceptions import ShiftConcurrentModificationError
from app.modules.subscription.api.routes import router as subscription_router
from app.modules.support.api.routes import router as support_router
from app.modules.upload.api.routes import router as upload_router
from app.modules.verification.api.routes import router as verification_router
from app.modules.verification.infrastructure.business_reminder_job import (
    run_daily_follow_ups,
)
from app.modules.verification.infrastructure.file_cleanup_job import (
    run_evidence_file_cleanup,
)
from app.modules.verification.infrastructure.unsent_uploads import (
    run_unsent_upload_cleanup,
)
from app.modules.verification.infrastructure.queue_digest import run_identity_queue_digest
from app.modules.worker.api.routes import router as worker_router


# Observabilidad (R1.1): logging estructurado + Sentry (no-op sin SENTRY_DSN).
setup_logging()
setup_sentry()


@asynccontextmanager
async def lifespan(_: FastAPI):
    # Email transaccional apagado: `NullEmailSender` no falla NUNCA (a
    # propósito: un problema de email no debe romper un registro ni una
    # asignación de turno), así que la única señal de que no está configurado
    # es esta línea. Sin ella el síntoma llega como bug de producto —
    # "recuperar contraseña" contesta OK y no llega nada (Julieta,
    # 2026-08-17) — en vez de como un aviso en el arranque. Mismo criterio
    # que la alerta de `SEED_DEMO_DATA` en `scripts/startup_seed.py`.
    if not settings.resend_api_key:
        logging.getLogger(__name__).warning(
            "RESEND_API_KEY sin configurar: NO se envía ningún email "
            "transaccional (recuperar contraseña, verificar email, avisos). "
            "Ver runbook 'Prender el email transaccional' en "
            "docs/reference/DEPLOY.md."
        )
    # Promueve a admin los emails configurados en ADMIN_EMAILS (idempotente).
    await promote_configured_admins()
    # Scheduler del ciclo de vida del turno (asistencia, plazos y tandas de
    # avisos): no-op fuera de producción. Se le suma el reintento del
    # borrado de documentos de verificación (ADR-0021): entra por acá para
    # que el scheduler no importe la infraestructura de otro módulo.
    # El refresco semanal de la copia de OpenStreetMap por barrio (ADR-0029)
    # está apagado desde el 2026-12-12: los servidores públicos de Overpass
    # no le contestan a Render y nunca trajo un comercio. No se suma acá
    # hasta que haya otra fuente (ver la nota del ADR-0029).
    # Gemini despierta al planificador al cruzar el umbral de aviso de su tope
    # diario, para que el aviso de cupo (ADR-0030) no espere la pasada.
    set_gemini_threshold_listener(notify_scheduler)
    scheduler_task = start_scheduler(
        extra_checks=(
            # Documentos subidos y nunca enviados a revisión: al día van a la
            # cola de borrado. Antes del chequeo que la vacía, así se borran
            # en la misma pasada.
            run_unsent_upload_cleanup,
            run_evidence_file_cleanup,
            run_identity_queue_digest,
            run_quota_watch,
            # Mail 30 y 7 días antes de cada vencimiento cargado en
            # `/admin/servicios` (una vez por día).
            run_expiration_notices,
            # Seguimiento de la confirmación del email: reintento de la que
            # no salió y recordatorios a los 3 y 7 días (una vez por día).
            # Con lo que queda libre, al comercio sin constancia (ADR-0065).
            run_daily_follow_ups,
            # Reseñas que esperaban a la otra parte y a las que les cerró el
            # plazo para calificar: se publican solas.
            run_review_publication,
        ),
        # Paso de la pasada de retención (una vez por día): los dispositivos
        # push de las cuentas que se quedaron sin sesión por una revocación.
        retention_steps=(run_device_sweep,),
    )
    # Cierra la conexión ociosa del pool para que Neon pueda dormirse con
    # Render siempre prendido (`core/database.py`): no-op fuera de producción.
    idle_closer_task = start_idle_connection_closer()
    yield
    if scheduler_task is not None:
        scheduler_task.cancel()
    if idle_closer_task is not None:
        idle_closer_task.cancel()
    # Los push de los avisos salen después de responder, en tareas de fondo
    # (`notification/infrastructure/push_tasks.py`): se esperan un rato antes
    # de apagar y, si alguno no termina, queda en el log en vez de perderse
    # en silencio.
    await shutdown_pending_pushes()


# Quien le deja trabajo al reloj fuera del módulo de turnos (prender
# «Disponible ahora», un archivo cuyo borrado falló, eliminar una cuenta) lo
# despierta por `core/reloj.py`, sin importar ese módulo. Se registra al
# importar y no en el arranque: sin reloj corriendo, la señal no hace nada.
set_despertador(notify_scheduler)

app = FastAPI(
    title=settings.app_name,
    description="Plataforma de staffing en tiempo real para gastronomía y eventos.",
    version="0.1.0",
    lifespan=lifespan,
    # Swagger/ReDoc cerrados en producción (PRODUCTION_HARDENING.md): no
    # exponen datos, pero sí el mapa completo de rutas/schemas de la API a
    # cualquiera sin autenticar. Siguen disponibles en dev/staging.
    docs_url="/docs" if not settings.is_production else None,
    redoc_url="/redoc" if not settings.is_production else None,
    openapi_url="/openapi.json" if not settings.is_production else None,
)

# El carácter nulo no entra (`app/core/caracter_nulo.py`). Va antes que el tope
# de tamaño: queda más adentro, y lo que junta ya pasó por ese tope.
app.add_middleware(CaracterNuloMiddleware)

# Tope de tamaño de un pedido. Va antes que CORS a propósito: el primero que
# se agrega queda más adentro, y así su 413 sale con los encabezados de CORS.
app.add_middleware(BodySizeLimitMiddleware)

app.add_middleware(
    CORSMiddleware,
    allow_origins=settings.cors_origins_list,
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
    # El navegador sólo deja leer Retry-After (429) y el total de una lista
    # paginada si se exponen.
    expose_headers=["Retry-After", "X-Total-Count"],
)

# Headers de seguridad en cada respuesta; HSTS sólo en producción (HTTPS).
app.add_middleware(SecurityHeadersMiddleware, hsts=settings.is_production)

# request_id por request (header X-Request-ID), correlacionado en los logs.
app.add_middleware(RequestIdMiddleware)

# Compresión gzip de respuestas > 1 KB (PRODUCTION_HARDENING.md): payloads
# JSON de listados se benefician directo, sin tocar ningún endpoint.
app.add_middleware(GZipMiddleware, minimum_size=1000)

# Último en agregarse = el primero en correr: lo que no viene por Cloudflare
# se corta antes de todo lo demás. Apagado sin `EDGE_SHARED_SECRET`.
app.add_middleware(EdgeGuardMiddleware)


# `api_route` con GET **y HEAD**: los monitores de uptime (UptimeRobot y la
# mayoría) chequean con HEAD por ser más barato, y FastAPI no lo agrega solo a
# una ruta declarada con `@app.get`. Sin HEAD, el healthcheck respondía 405 y
# el monitor reportaba el servicio como CAÍDO estando perfectamente sano
# (verificado en los logs de Render: `"HEAD /health" 405 Method Not Allowed`).
@app.api_route("/health", methods=["GET", "HEAD"], tags=["system"], summary="Healthcheck")
async def health() -> dict[str, str]:
    return {"status": "ok", "service": settings.app_name}


# --- `/health/db`: ¿contesta la base? ---------------------------------------
#
# `/health` no toca la base a propósito: Render lo consulta cada pocos
# segundos, y una consulta ahí no dejaría dormir nunca a Neon (se agotaría el
# cómputo del plan gratis) y reiniciaría el servicio por un hipo de la base.
# El costo es que `/health` dice «ok» con la base caída. Esta ruta es para un
# monitor externo y poco frecuente: **cada consulta despierta a Neon**, así
# que la frecuencia la decide quien configura el monitor (docs/reference/
# DEPLOY.md). Nunca como chequeo de Render.
#
# El resultado se reusa unos segundos: es pública, y así una tanda de pedidos
# hace una sola consulta y toma una sola conexión. No impide que alguien la
# pida seguido y mantenga despierta la base (un pedido cada pocos minutos
# alcanza); eso ya se podía con cualquier ruta pública que lea la base.
#
# También dice si el reloj interno (el scheduler: recordatorios, ausencias,
# cierres) sigue dando señales. Se pregunta acá y no en `/health` por lo mismo:
# es lo que mira el monitor, y Render no tiene que reiniciar solo por esto.
# `scheduler` sale únicamente donde el reloj corre (producción).
HEALTH_DB_REUSE_SECONDS = 30.0
_health_db_last: tuple[float, bool] | None = None
_health_db_lock = asyncio.Lock()


async def _database_answers() -> bool:
    try:
        async with asyncio.timeout(settings.health_db_timeout_seconds):
            async with database.engine.connect() as connection:
                await connection.execute(text("SELECT 1"))
    except Exception as exc:
        logging.getLogger(__name__).warning(
            "health.db_unavailable", extra={"error": type(exc).__name__}
        )
        return False
    return True


@app.api_route(
    "/health/db",
    methods=["GET", "HEAD"],
    tags=["system"],
    summary="Healthcheck de la base y del reloj interno (para un monitor externo poco frecuente)",
)
async def health_db() -> JSONResponse:
    global _health_db_last
    async with _health_db_lock:
        now = time.monotonic()
        if _health_db_last is None or now - _health_db_last[0] >= HEALTH_DB_REUSE_SECONDS:
            _health_db_last = (now, await _database_answers())
        database_ok = _health_db_last[1]
    parts = {"database": "ok" if database_ok else "unavailable"}
    scheduler_ok = reloj_en_marcha()
    if scheduler_ok is not None:
        parts["scheduler"] = "ok" if scheduler_ok else "stopped"
    ok = database_ok and scheduler_ok is not False
    return JSONResponse(
        {"status": "ok" if ok else "unavailable", **parts},
        status_code=200 if ok else 503,
    )


@app.exception_handler(ServerBusyError)
async def handle_server_busy(_: Request, exc: ServerBusyError) -> JSONResponse:
    """El tope de hashes de contraseña no tiene lugar (ADR-0040): 503 con
    `Retry-After` y un código propio, para que la app no lo confunda con el
    503 de un servidor que está arrancando ni con el 429 del límite de
    intentos (que culpa a la persona)."""
    return JSONResponse(
        status_code=503,
        content={"detail": {"code": SERVER_BUSY_CODE, "message": SERVER_BUSY_MESSAGE}},
        headers=retry_after_headers(exc.retry_after),
    )


@app.exception_handler(IdempotencyReplay)
async def handle_idempotency_replay(_: Request, exc: IdempotencyReplay) -> JSONResponse:
    """Reintento con una `Idempotency-Key` ya resuelta: se devuelve la misma
    respuesta guardada la primera vez, sin re-ejecutar el handler (ver
    `app/core/idempotency.py` y `product/IDEMPOTENCIA_SPEC.md`)."""
    return JSONResponse(status_code=exc.status_code, content=exc.body)


# Del contexto de un error de validación sólo salen las cotas numéricas del
# esquema (las pone el código, no la persona): con ellas la app dice «Máximo
# 2000 caracteres» o «Entre 1 y 25» (G8). Nunca el valor enviado, ni el texto
# de un validador (puede repetir lo que se mandó), ni nada que no sea número.
_CTX_PERMITIDO = frozenset(
    {"min_length", "max_length", "ge", "le", "gt", "lt", "max_digits", "decimal_places"}
)


def _ctx_seguro(ctx: object) -> dict[str, int | float] | None:
    if not isinstance(ctx, dict):
        return None
    filtrado = {
        clave: valor
        for clave, valor in ctx.items()
        if clave in _CTX_PERMITIDO
        and isinstance(valor, int | float | Decimal)
        and not isinstance(valor, bool)
    }
    numeros = {clave: float(v) if isinstance(v, Decimal) else v for clave, v in filtrado.items()}
    # Una cota infinita o `nan` no se puede escribir en JSON: el 422 sería un 500.
    return {clave: v for clave, v in numeros.items() if math.isfinite(v)} or None


@app.exception_handler(RequestValidationError)
async def handle_validation_error(_: Request, exc: RequestValidationError) -> JSONResponse:
    """422 con la misma forma de siempre, sin devolver el valor enviado
    (`input`) ni la URL de documentación. Del contexto (`ctx`) sólo viajan las
    cotas numéricas del esquema (`_CTX_PERMITIDO`)."""
    errors = []
    for e in exc.errors():
        error = {"type": e.get("type"), "loc": e.get("loc"), "msg": e.get("msg")}
        ctx = _ctx_seguro(e.get("ctx"))
        if ctx:
            error["ctx"] = ctx
        errors.append(error)
    return JSONResponse(status_code=422, content={"detail": jsonable_encoder(errors)})


# Postgres no guarda el carácter nulo en un texto: lo rechaza con este código
# («character not in repertoire»).
_SQLSTATE_CARACTER_INVALIDO = "22021"


def _es_caracter_nulo(exc: DataError) -> bool:
    original = exc.orig
    for error in (original, getattr(original, "__cause__", None)):
        codigo = getattr(error, "sqlstate", None) or getattr(error, "pgcode", None)
        if codigo == _SQLSTATE_CARACTER_INVALIDO:
            return True
    return False


@app.exception_handler(DataError)
async def handle_data_error(_: Request, exc: DataError) -> JSONResponse:
    """Red de `CaracterNuloMiddleware`: un carácter nulo que llegó a la base
    por un camino que el middleware no mira (un formulario, un encabezado) es
    un dato inválido de quien escribe, no un error del servidor: el mismo 422.
    Cualquier otro error de datos sigue siendo un error del servidor."""
    if not _es_caracter_nulo(exc):
        raise exc
    return JSONResponse(status_code=422, content={"detail": TEXTO_CON_CARACTER_NULO})


@app.exception_handler(ShiftConcurrentModificationError)
async def handle_shift_conflict(_: Request, exc: ShiftConcurrentModificationError) -> JSONResponse:
    """Dos acciones a la vez sobre el mismo turno (ADR-0016): la segunda no se
    guarda. Va acá y no en cada ruta porque cualquier mutación del turno
    puede perder la carrera, y la respuesta es siempre la misma."""
    return JSONResponse(
        status_code=409,
        content={"detail": "El turno cambió mientras tanto. Actualizá y volvé a intentar."},
    )


# --- Routers de los módulos ---
app.include_router(identity_router, prefix="/api/v1")
app.include_router(identity_account_router, prefix="/api/v1")
app.include_router(identity_session_router, prefix="/api/v1")
app.include_router(worker_router, prefix="/api/v1")
app.include_router(verification_router, prefix="/api/v1")
app.include_router(company_locations_router, prefix="/api/v1")
app.include_router(company_locations_admin_router, prefix="/api/v1")
app.include_router(company_router, prefix="/api/v1")
app.include_router(shift_router, prefix="/api/v1")
app.include_router(shift_problem_router, prefix="/api/v1")
app.include_router(shift_problem_admin_router, prefix="/api/v1")
app.include_router(assistant_router, prefix="/api/v1")
app.include_router(matching_router, prefix="/api/v1")
app.include_router(matching_search_router, prefix="/api/v1")
app.include_router(notification_router, prefix="/api/v1")
app.include_router(push_router, prefix="/api/v1")
app.include_router(chat_router, prefix="/api/v1")
app.include_router(review_router, prefix="/api/v1")
app.include_router(review_admin_router, prefix="/api/v1")
app.include_router(admin_router, prefix="/api/v1")
app.include_router(application_router, prefix="/api/v1")
app.include_router(subscription_router, prefix="/api/v1")
app.include_router(favorite_router, prefix="/api/v1")
app.include_router(lead_router, prefix="/api/v1")
app.include_router(encuesta_router, prefix="/api/v1")
app.include_router(encuesta_admin_router, prefix="/api/v1")
app.include_router(saved_shift_router, prefix="/api/v1")
app.include_router(support_router, prefix="/api/v1")
app.include_router(upload_router, prefix="/api/v1")
