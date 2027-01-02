"""Configuración central de la aplicación.

Carga las variables de entorno (o el archivo .env) usando pydantic-settings.
Esta es la única fuente de verdad para la configuración del backend.
"""

import logging
from functools import lru_cache
from typing import Literal

from pydantic import Field, field_validator, model_validator
from pydantic_settings import BaseSettings, SettingsConfigDict

logger = logging.getLogger(__name__)

# Secreto JWT por defecto: sólo válido en desarrollo. En producción DEBE
# reemplazarse por env var (en Render se genera automáticamente). El arranque
# falla si este valor llega a producción (ver _reject_insecure_defaults).
_DEFAULT_JWT_SECRET = "cambiar-esto-en-produccion"


class Settings(BaseSettings):
    model_config = SettingsConfigDict(
        env_file=".env",
        env_file_encoding="utf-8",
        extra="ignore",
    )

    # --- Aplicación ---
    app_name: str = "Oído"
    environment: str = "development"
    debug: bool = True

    # --- Base de datos ---
    database_url: str = "postgresql+asyncpg://oido:oido@localhost:5432/oido"

    @field_validator("database_url")
    @classmethod
    def _force_asyncpg_driver(cls, value: str) -> str:
        # Proveedores como Render entregan una connection string "postgresql://"
        # (driver psycopg2 por defecto); el proyecto usa SQLAlchemy async + asyncpg.
        if value.startswith("postgresql://"):
            value = value.replace("postgresql://", "postgresql+asyncpg://", 1)

        # Proveedores gestionados (Neon) agregan parámetros de libpq que asyncpg
        # NO acepta y rompen el arranque ("unexpected keyword argument 'sslmode'").
        # Se traducen: sslmode/channel_binding se quitan y, si pedían TLS, se
        # deja `ssl=require` (parámetro que el dialecto asyncpg sí entiende).
        if "+asyncpg" in value and ("sslmode=" in value or "channel_binding=" in value):
            from urllib.parse import parse_qsl, urlencode, urlsplit, urlunsplit

            parts = urlsplit(value)
            params = dict(parse_qsl(parts.query))
            sslmode = params.pop("sslmode", None)
            params.pop("channel_binding", None)
            if sslmode and sslmode != "disable" and "ssl" not in params:
                params["ssl"] = "require"
            value = urlunsplit(parts._replace(query=urlencode(params)))
        return value

    # --- JWT ---
    jwt_secret_key: str = _DEFAULT_JWT_SECRET
    jwt_algorithm: str = "HS256"
    access_token_expire_minutes: int = 15
    # Costo de bcrypt para contraseñas nuevas. 10 (~60 ms) alcanza y alivia la
    # CPU del alta; los hashes viejos de costo 12 siguen verificando (el costo
    # va dentro del hash). No se acepta menos de 10.
    bcrypt_rounds: int = Field(default=10, ge=10, le=15)
    refresh_token_expire_days: int = 30

    # --- Seguridad ---
    # Rate limiting en memoria de endpoints sensibles (login/registro).
    rate_limit_enabled: bool = True
    # Tope de hashes de contraseña a la vez (ADR-0040, `core/password_gate.py`).
    # bcrypt es CPU puro y el backend corre en una fracción de núcleo: lo que
    # no entra recibe 503 con `Retry-After` en vez de dejar sin responder a
    # toda la app. Los valores por defecto son para medio núcleo (Render
    # Starter); para 0,15 (Render Free): cola 2 y reserva 1. Son un punto de
    # partida medido en laboratorio, no la capacidad de producción.
    # Cuántos hashes calculan a la vez. Con menos de un núcleo, más de uno no
    # suma altas por minuto: se reparten la misma CPU.
    password_hash_concurrency: int = 1
    # Cuántos pedidos esperan turno además de los que calculan.
    password_hash_queue: int = 7
    # Cuánto espera un pedido su turno antes de recibir el 503.
    password_hash_max_wait_seconds: float = 6.0
    # De los lugares (los que calculan más la cola), cuántos no puede ocupar
    # el alta: quedan para el ingreso y la contraseña nueva.
    password_hash_login_reserve: int = 2
    # Lo que dice el `Retry-After` del 503.
    password_hash_retry_after_seconds: int = 5
    # `GET /health/db`: cuánto se espera a la base antes de darla por caída.
    # Tiene que cubrir lo que tarda Neon en despertar.
    health_db_timeout_seconds: float = 5.0
    # Backend detrás de Cloudflare (etapa 3 de la mudanza, 2026-10-14).
    # Secreto que Cloudflare agrega a cada pedido en el header `X-Oido-Edge`
    # (Transform Rule en api.oido.com.ar). Con valor, el backend rechaza lo
    # que no venga por Cloudflare (salvo `/health`) y toma la IP real de
    # `CF-Connecting-IP`. Vacío = apagado, como hoy. Ver `app/core/edge.py`.
    edge_shared_secret: str = ""
    # Clave secreta de Cloudflare Turnstile (anti-robots en login y
    # registro). Vacía = no se pide. Ver `app/core/turnstile.py`.
    turnstile_secret_key: str = ""

    # --- Observabilidad ---
    # DSN de Sentry (captura de errores). Vacío = Sentry desactivado; se
    # enciende solo con setear la env var SENTRY_DSN en Render (R1.1).
    sentry_dsn: str = ""
    # Fracción de pedidos que Sentry mide (tiempos de cada endpoint y de sus
    # consultas). 0.1 = 1 de cada 10: alcanza para ver la velocidad real con
    # el tráfico de la beta y queda muy lejos del cupo gratis (2026-10-23).
    sentry_traces_sample_rate: float = 0.1
    # Logging estructurado JSON con request_id (apto para agregadores).
    # En desarrollo conviene texto plano legible. En producción va siempre en
    # JSON (`setup_logging`): el texto plano no escribe lo que cada evento
    # lleva en `extra`, y esos datos se perdían.
    log_json: bool = False
    # El commit desplegado. Render lo pone solo en cada servicio
    # (`RENDER_GIT_COMMIT`); fuera de Render queda vacío. Va a Sentry como
    # versión y a cada línea del registro, para saber de qué deploy es un error.
    render_git_commit: str = ""

    # --- CORS ---
    cors_origins: str = "http://localhost:3000"

    @property
    def cors_origins_list(self) -> list[str]:
        return [origin.strip() for origin in self.cors_origins.split(",") if origin.strip()]

    # --- Suscripciones / cobro (ADR-0005 Fase 1, ADR-0022: un pago por mes) ---
    # Credenciales de Mercado Pago para el cobro mensual con Checkout Pro (un
    # pago por mes, sin débito automático, ver ADR-0022). Hacen falta LAS DOS:
    # el access token (crear la preferencia, leer el pago, reembolsar) y la
    # clave secreta del webhook (validar `x-signature`). Con alguna vacía el
    # cobro real está apagado: el plan se puede setear igual
    # (`POST /subscription/subscribe`) y no se intenta cobrar (mismo patrón
    # "flag por ausencia" que `sentry_dsn`).
    mercadopago_access_token: str = ""
    mercadopago_webhook_secret: str = ""
    mercadopago_base_url: str = "https://api.mercadopago.com"

    # URL pública del backend, para el `notification_url` que se le pasa a
    # Mercado Pago (el webhook tiene que entrar por Cloudflare, ADR-0018).
    api_public_url: str = "https://api.oido.com.ar"

    @property
    def billing_enabled(self) -> bool:
        """Cobro real de Mercado Pago prendido (las dos credenciales)."""
        return bool(self.mercadopago_access_token and self.mercadopago_webhook_secret)

    @property
    def billing_enforced(self) -> bool:
        """Publicar exige un plan pago y vigente: `subscriptions_enforced` y
        el cobro real prendidos a la vez (ADR-0022). Con el cobro apagado la
        beta sigue como siempre aunque `subscriptions_enforced` esté en true."""
        return self.subscriptions_enforced and self.billing_enabled

    # Hacer cumplir el tope de turnos por plan (ADR-0005 Fase 1). Default OFF:
    # durante la beta temprana los comercios publican libre para generar
    # liquidez; se enciende cuando la operadora decide monetizar. El uso se
    # cuenta igual estando apagado.
    subscriptions_enforced: bool = False

    # Reconfirmación antes del turno (ADR-0031, P3): preguntarle a quien
    # confirmó, a las 24 y a las 3 horas, si sigue yendo. Default OFF: se
    # prende cuando la asesoría apruebe el texto de los avisos. Apagada no
    # sale ningún aviso. (Que avisar con 24 horas no sume una cancelación ya
    # no depende de esto: vale siempre desde el 2026-11-26.)
    reconfirmacion_enabled: bool = False

    # Verificación de identidad obligatoria para que a un trabajador le
    # asignen un turno (decisión de Julieta, 2026-11-26). Registrarse, mirar
    # y postularse sigue libre. Default OFF: se prende en producción cuando
    # los Términos que lo dicen están publicados.
    verificacion_obligatoria: bool = False

    # Carril urgente (decisión de Julieta, 2026-11-27): en un turno que
    # empieza en menos de 6 horas, postularse es «Puedo ir ya» y, si el
    # comercio acepta a la persona, queda confirmado sin otro paso
    # (`shift/domain/urgente.py`). Default OFF: se prende en producción
    # cuando los Términos lo digan.
    urgente_directo: bool = False

    # Locales validados (ADR-0063, pedido de Abril, 2026-12-29): un turno
    # normal sólo se crea, se edita de lugar o se publica en un local del
    # comercio que la administración validó, y un evento lo pide un comercio
    # con al menos un local validado. Default OFF: con esto apagado el
    # servidor guarda el local si viene, pero no rechaza nada. Se prende
    # cuando los locales que ya existen estén revisados y la pantalla nueva
    # esté en todos los teléfonos. Apagarlo vuelve todo a como estaba.
    locales_validados_obligatorio: bool = False

    # --- Email transaccional (Resend) ---
    # Sin `resend_api_key` configurada se inyecta un `NullEmailSender` que sólo
    # loguea y nunca falla (mismo patrón "flag por ausencia" que
    # `mercadopago_access_token`/`sentry_dsn`): el envío de email es best-effort
    # y jamás debe romper un flujo de negocio (registro, recuperación de
    # contraseña, asignación de turno).
    resend_api_key: str = ""
    # Los mails de los recordatorios de verificación (ADR-0065). Default OFF:
    # se prenden cuando `/privacidad` los nombre. Apagado, el recordatorio deja
    # sólo el aviso en la app.
    verification_reminder_emails_enabled: bool = False
    email_from: str = "Oído <onboarding@resend.dev>"
    # Tope propio de mails por día, por prioridad (ADR-0030; `notification/
    # infrastructure/email_quota.py`). El plan gratis de Resend da 100 por día
    # (día UTC) y 3.000 por mes; pasado el cupo rechaza los envíos sin avisar a
    # nadie. Cada número es "hasta cuántos mails del día puede salir uno de
    # este nivel": lo de menos prioridad se corta antes y siempre quedan
    # `urgente - importante` lugares para recuperar la contraseña. Los avisos a
    # la admin (dos por día como mucho) salen por fuera de la cuenta: por eso
    # el tope de lo urgente queda debajo de 100; el margen alcanza para dos
    # direcciones en `ADMIN_EMAILS` (con más, bajar el tope de lo urgente dos
    # lugares por cada una). En 0, ese nivel no tiene tope
    # (para un plan pago: poner los tres en 0 o subirlos).
    email_daily_limit_urgente: int = 95
    email_daily_limit_importante: int = 75
    email_daily_limit_resto: int = 50
    # Lo último de la fila: los recordatorios de «te falta confirmar el
    # email» (a los 3 y a los 7 días). Salen sólo mientras el día va holgado.
    # Nunca pasa por encima de `resto`; con `resto` en 0 tampoco tiene tope.
    email_daily_limit_recordatorio: int = 30
    # Cuántos mails de seguimiento de la confirmación (reintentos de la
    # confirmación inicial más recordatorios) salen como mucho en la pasada
    # diaria (`identity/infrastructure/confirmation_followup_job.py`), para
    # no gastar el cupo del día de un saque.
    email_confirmation_followups_per_run: int = 20

    # URL pública del frontend, usada para armar links de emails
    # transaccionales (p. ej. `{frontend_url}/restablecer?token=...`). Desde el
    # 2026-10-19 la sirve Cloudflare Workers; `render.yaml` la fija igual.
    frontend_url: str = "https://www.oido.com.ar"

    # --- Google Sign-In (opt-in) — ver docs/reference/ACCESO_MODERNO.md ---
    # Client ID de un "OAuth 2.0 Client ID" tipo Web application, creado en
    # console.cloud.google.com → APIs & Services → Credentials. Vacío = botón
    # "Continuar con Google" oculto en el frontend y `POST /auth/google`
    # responde 503 (mismo patrón "flag por ausencia" que `resend_api_key` /
    # `mercadopago_access_token`). No hace falta client secret: el flujo usa
    # Google Identity Services (ID token verificado server-side), no
    # authorization-code — ver derivación en docs/reference/ACCESO_MODERNO.md.
    google_client_id: str = ""

    # --- Notificaciones push (Web Push / VAPID) — ver docs/reference/ACCESO_MODERNO.md ---
    # Par de claves VAPID (formato base64url sin padding). Vacío = envío de
    # push desactivado (flag por ausencia): las suscripciones se pueden crear
    # igual, pero `WebPushSender` no intenta enviar nada. Se generan una sola
    # vez (comando en docs/reference/ACCESO_MODERNO.md § Feature 2, "Cómo generar el
    # par de claves") y se cargan como env vars en Render.
    vapid_public_key: str = ""
    vapid_private_key: str = ""
    # Contacto requerido por el estándar VAPID (claim "sub"): se manda como
    # `mailto:` a los servicios push (Chrome/Firefox) para que puedan
    # contactar al operador si una suscripción abusa del canal.
    vapid_contact_email: str = "hola@oido.com.ar"

    # --- Cloudinary (subida firmada) — C.2(b), auditoría de producto 2026-08-10 ---
    # Cloudinary bloquea por default la entrega de recursos raw/PDF subidos con
    # un `upload_preset` unsigned (medida anti-abuso desde 2023) — causa real
    # confirmada de que un CV subido como PDF suba bien pero no abra
    # (`ERR_INVALID_RESPONSE`, docs/STATUS.md). Vacío = `POST /uploads/sign-cv`
    # responde 503 (mismo patrón "flag por ausencia" que `google_client_id`) y
    # el CV sigue subiéndose sin firmar (el toggle del dashboard de Cloudinary
    # sigue siendo el fallback documentado para Julieta). El `api_key` no es
    # secreto por sí solo (necesita la firma para ser usable), pero se carga
    # server-side igual, junto al `api_secret`, para no duplicar configuración.
    cloudinary_api_key: str = ""
    cloudinary_api_secret: str = ""
    # Cloud name (el mismo valor que `NEXT_PUBLIC_CLOUDINARY_CLOUD_NAME` del
    # frontend). Lo necesita el backend para armar el link de descarga que
    # vence de los documentos de identidad privados (ADR-0021). Vacío = el
    # admin no puede abrir las evidencias nuevas (503), pero nada más se rompe.
    cloudinary_cloud_name: str = ""

    # --- Gemini (turno por texto libre) — P2, auditoría de producto 2026-08-10 ---
    # El comercio describe el turno en texto libre ("necesito 2 mozos el sábado
    # a la noche") y Gemini lo traduce a campos estructurados que PRECARGAN el
    # wizard de publicar turno — el comercio sigue revisando y confirmando cada
    # paso a mano, nunca se publica nada directo desde acá (regla no negociable:
    # la IA interpreta intención, el motor de turnos/matching decide
    # resultados). Vacío = `POST /shifts/parse-text` responde 503 (mismo patrón
    # "flag por ausencia" que `google_client_id`). Plan free de Google alcanza
    # de sobra para esta beta (cupo real verificado el 2026-12-19: Flash Lite 15/min
    # y 500 pedidos/día; ver ADR-0030).
    gemini_api_key: str = ""

    # Modelo de Gemini, CONFIGURABLE a propósito. Antes estaba fijo dentro de
    # la URL en `app/core/gemini.py`, así que cuando Google daba de baja un
    # modelo (o lo sacaba del plan gratis) la única salida era un deploy con
    # cambio de código — aunque el operador ya supiera cuál poner. Julieta,
    # 2026-08-17: "hay uno que antes usaba que dejó de ser gratis y puse el que
    # es gratis, debería andar" — puso la clave nueva en el dashboard y no
    # cambió nada, porque el modelo no se podía tocar desde ahí.
    # Sigue sin usar el alias `-latest`: ver el docstring de `gemini.py`.
    # Ids y límites confirmados en AI Studio el 2026-12-19 (nivel gratuito del
    # proyecto): `gemini-3.5-flash-lite` 15 pedidos/min, 250K tokens/min, 500/día;
    # `gemini-3.6-flash` y `gemini-3-flash` 5/min, 250K, 20/día cada uno. En
    # Render no hay `GEMINI_MODEL`: el default de acá es lo que corre.
    gemini_model: str = "gemini-3.5-flash-lite"
    # Reserva, coma-separada (`GEMINI_FALLBACK_MODELS`): modelos a probar, en
    # orden, cuando el principal contesta 429 de cupo del día agotado o 404 (dado
    # de baja). Una ráfaga por minuto no pasa a la reserva. Cada modelo tiene
    # su propio cupo gratis; la reserva es chica (20/día cada una): salva un
    # mal día, no sostiene el uso normal. Vacío = sin reserva.
    gemini_fallback_models: str = "gemini-3.6-flash,gemini-3-flash"

    # Topes diarios de llamadas a Gemini de TODA la app (todas las personas
    # juntas), por día de Argentina y POR FUNCIÓN. Los límites por usuario
    # frenan un doble click; esto frena a quien crea muchas cuentas para
    # agotar la cuota o subir la factura (revisión de seguridad 2026-10-20).
    # Son presupuestos separados para que agotar uno (p. ej. muchas cuentas de
    # trabajador autoregistradas) no apague "Describí el turno" de los
    # comercios, que es el flujo central (revisión 2026-10-21). Al llegar, esa
    # función responde "probá en un rato" hasta el día siguiente. Suman 450,
    # debajo de las 500 llamadas por día del nivel gratuito del modelo principal
    # (2026-12-19; antes sumaban 1000: el tope propio quedaba por encima del cupo
    # real, ADR-0030). El contador vive en memoria y cuenta pedidos de la app, no
    # llamadas a Google: un pedido con reintentos puede costar hasta 3 llamadas
    # al principal. El margen de 50 es para eso, no una garantía. 0 = sin tope.
    gemini_daily_limit_parse_text: int = 200  # POST /shifts/parse-text
    gemini_daily_limit_asistente: int = 100  # POST /assistant/query (comercio)
    gemini_daily_limit_trabajador: int = 120  # POST /assistant/worker-query
    gemini_daily_limit_soporte: int = 30  # sugerencia de respuesta del admin
    # Tope por CUENTA y por día en cada asistente (comercio y trabajador): una
    # cuenta no puede gastar el cupo de todos. La cuenta invitada compartida
    # cuenta por IP. Mínimo 1.
    assistant_daily_limit_per_account: int = 20

    # --- Claude como alternativa a Gemini: preparado y APAGADO (ADR-0045) ---
    # `ai_provider` elige quién contesta los cuatro usos de IA. Queda en
    # "gemini"; "claude" manda los mismos pedidos a la API de Anthropic
    # (`app/core/claude_alt.py`), con los mismos topes diarios de arriba. Es
    # un servicio PAGO: no se prende sin el «sí» de Julieta y sin tope de gasto
    # en la consola de Anthropic (ADR-0030).
    ai_provider: Literal["gemini", "claude"] = "gemini"

    @field_validator("ai_provider", mode="before")
    @classmethod
    def _proveedor_de_ia(cls, valor: object) -> str:
        """Sólo "claude" bien escrito prende Claude. Vacío, con mayúsculas o
        mal escrito no tira abajo el arranque: queda Gemini, que es gratis."""
        return "claude" if str(valor or "").strip().lower() == "claude" else "gemini"

    anthropic_api_key: str = ""
    anthropic_model: str = "claude-opus-5-5"
    # Cuánto razona antes de contestar: "low" alcanza para sacar campos de un
    # texto y es lo más rápido y barato. Vacío = el valor por defecto del modelo.
    anthropic_effort: str = "low"

    # --- Avisos de cupo (ADR-0030) ---
    # `notification/infrastructure/quota_watch.py` le avisa por mail a la
    # admin cuando un servicio externo pasa estos porcentajes de su cupo, una
    # vez por servicio y por período, para decidir con tiempo si se sube de
    # plan. Los mails tienen su aviso aparte (`email_daily_limit_*`).
    quota_alert_percent: int = 80
    quota_alert_percent_critical: int = 95
    # Neon: tope de espacio de la base (plan gratis: 1 GB por rama) y de
    # horas de cómputo del mes (plan gratis: 100). 0 = no se mira. Las horas
    # salen de la API de Neon y necesitan una clave: sin `neon_api_key` y
    # `neon_project_id` sólo se mira el espacio.
    neon_storage_limit_mb: int = 1024
    neon_compute_limit_cu_hours: int = 100
    neon_api_key: str = ""
    neon_project_id: str = ""

    # --- Administración ---
    # Emails que se promueven a rol admin al iniciar la app (separados por coma).
    # Permite dar de alta al primer administrador sin endpoint de auto-registro.
    admin_emails: str = ""

    # --- Acceso invitado (beta, "Explorar sin cuenta") ---
    # PIN que habilita `POST /auth/guest`. Vacío = acceso invitado APAGADO
    # (404). Antes era una constante en el código y el repo es público:
    # cualquiera entraba como comercio. Ese valor quedó en la historia de git
    # y no se reusa. Ver docs/reference/PENDIENTE_OPERATIVO.md.
    guest_access_pin: str = ""

    # Clave para cifrar en la base el secreto de la verificación en dos pasos
    # de las cuentas admin (ADR-0023). Clave Fernet (44 caracteres base64);
    # se genera una vez con el comando de docs/reference/PENDIENTE_OPERATIVO.md
    # y se carga en Render. Admite varias separadas por coma para rotarla (la
    # primera cifra, todas descifran). Vacía = no se puede activar ni usar la
    # verificación, y como es obligatoria para admin, el panel de admin queda
    # cerrado (falla cerrado); trabajadores y comercios no se enteran.
    two_factor_encryption_key: str = ""

    @property
    def admin_emails_list(self) -> list[str]:
        return [
            email.strip().lower()
            for email in self.admin_emails.split(",")
            if email.strip()
        ]

    @property
    def is_production(self) -> bool:
        return self.environment.strip().lower() == "production"

    @model_validator(mode="after")
    def _reject_insecure_defaults(self) -> "Settings":
        # En producción no se permite arrancar con el secreto JWT por defecto:
        # firmaría tokens con una clave pública conocida. Fail-fast explícito.
        if self.is_production and self.jwt_secret_key == _DEFAULT_JWT_SECRET:
            raise ValueError(
                "JWT_SECRET_KEY no configurado: en producción debe definirse "
                "una clave secreta propia (env var), no el valor por defecto."
            )
        _avisar_base_remota_fuera_de_produccion(self)
        return self


def _host_de_la_base(database_url: str) -> str:
    from urllib.parse import urlsplit

    try:
        return (urlsplit(database_url).hostname or "").lower()
    except ValueError:
        return ""


def _avisar_base_remota_fuera_de_produccion(cfg: "Settings") -> None:
    """Una base remota (Neon) con `ENVIRONMENT` distinto de `production` deja
    sin efecto los controles de producción (cookies seguras, docs cerrados,
    etc.). No corta el arranque —los entornos de preview, CI (`postgres`,
    `db`) y quien prueba a mano contra una base de desarrollo en Neon son
    legítimos— pero queda en el log como `CRITICAL` para que se vea."""
    if cfg.is_production and not cfg.cloudinary_cloud_name:
        # Sin nombre de nube la regla de fotos de Cloudinary queda apagada
        # (sólo se pide `https`) y nadie se entera: queda a la vista.
        logger.critical(
            "CLOUDINARY_CLOUD_NAME vacío en producción: se aceptan fotos, logos y "
            "portadas de cualquier sitio https."
        )
    if cfg.is_production or cfg.database_url.startswith("sqlite"):
        return
    host = _host_de_la_base(cfg.database_url)
    # Sin punto = nombre de servicio de docker/CI (`db`, `postgres`).
    if not host or host in {"localhost", "127.0.0.1", "::1"} or "." not in host:
        return
    logger.critical(
        "DATABASE_URL apunta a un host remoto (%s) pero ENVIRONMENT=%r no es "
        "'production': los controles de producción están apagados. Si es el "
        "servidor real, definí ENVIRONMENT=production.",
        host,
        cfg.environment,
    )


@lru_cache
def get_settings() -> Settings:
    """Devuelve una instancia cacheada de la configuración."""
    return Settings()


settings = get_settings()
