# OBSERVABILITY.md — Observabilidad (arquitectura técnica)

> Cómo se ve qué está pasando en producción. **Estado (actualizado
> 2026-08-04, auditoría OÍDO):** hay una base real de logging estructurado y
> captura de errores en producción — no es el "mínimo, sin nada" que
> describía la versión anterior de este documento. Sigue faltando la capa
> de métricas de negocio/sistema, alertas propias y trazas de WebSocket.

## Estado actual (realidad del código)

- **Healthcheck:** `GET /health` (responde a `GET` y `HEAD`, ver comentario
  en `app/main.py` sobre un incidente real con un monitor externo que
  reportaba el servicio caído por sólo aceptar `GET`) →
  `{"status":"ok","service":"Oído"}`. Es lo que Render usa para saber si el
  servicio está vivo (`healthCheckPath`). Ver [DEPLOY.md](./DEPLOY.md).
- **Logging estructurado con `request_id`:** `backend/app/core/observability.py`
  (`RequestIdMiddleware` + `setup_logging()`). Cada request recibe un
  `request_id` (propio o el `X-Request-ID` entrante), disponible en un
  `ContextVar` y devuelto en la respuesta. Con `LOG_JSON=true` (pensado para
  Render) los logs salen en JSON con `request_id` correlacionado; en
  desarrollo, texto plano legible. Cableado en `app/main.py` (`setup_logging()`,
  `RequestIdMiddleware` como middleware global).
- **Errores capturados (Sentry):** `setup_sentry()`, mismo archivo, inicializa
  Sentry **sólo si `SENTRY_DSN` está configurado** (no-op sin la env var, mismo
  patrón "flag por ausencia" que el resto del repo — el código ya está
  mergeado y puede desplegarse antes de tener la cuenta). Backend
  (`sentry-sdk[fastapi]`) y frontend (`@sentry/nextjs`, con import dinámico
  gateado por DSN para no pesar el bundle sin necesidad, ver
  `docs/audits/PERFORMANCE_AUDIT_FRONTEND.md §1.3`).
- **Logs de proceso:** además de lo estructurado arriba, sigue habiendo
  salida estándar del proceso (uvicorn/SQLAlchemy). Con `DEBUG=true`,
  SQLAlchemy loguea el SQL (`engine echo=settings.debug`); en producción
  (`DEBUG=false`) queda silencioso. Los logs viven en el dashboard de Render.

## Business events de producto (2026-08-13)

`_JsonFormatter` (`app/core/observability.py`) ahora mergea los campos de
`extra=` bajo una clave `data` en el JSON — antes se descartaban en
silencio. Sobre esa base, `shift/application/services.py` y
`application/application/services.py` instrumentan los hitos del dominio:
`shift.published`, `shift.notified` (a cuántas personas les llegó una tanda de
avisos), `shift.urgent` (lo marcó Oído), `shift.cancelled`, `shift.assigned`,
`worker.no_show` (con `trigger=manual|automatic`), `application.submitted`
(con `reapplied=true` cuando reactiva una postulación retirada),
`application.accepted`, `application.rejected`, `application.withdrawn`.
Cada uno loguea `shift_id`/`worker_profile_id`/`company_id` según
corresponda. Los avisos a la administración dejan `admin.aviso` (con el motivo) o
`admin.aviso.fallo`. Ver el detalle completo (fuente, señales, y las 5 métricas de
producto que se construyeron encima) en
[`docs/audits/OBSERVABILITY_AND_PRODUCT_ANALYTICS.md`](../audits/OBSERVABILITY_AND_PRODUCT_ANALYTICS.md).

## Qué falta (a construir)

> Priorizar por costo/beneficio para la escala actual (un solo servicio):
>
> 1. **Eventos de seguridad instrumentados.** La plomería (`request_id` +
>    JSON + Sentry) ya existe, y ya se usó para instrumentar eventos de
>    **producto** (ver arriba) — pero ningún módulo llama a
>    `logger.warning`/`logger.error` en un login fallido, un 403 por rol
>    insuficiente, un 429 de rate limit, o una acción de moderación de admin
>    (suspender/activar/promover usuario). Sigue siendo el ítem de mayor
>    relación valor/esfuerzo pendiente en la dimensión de **seguridad** — ver
>    `docs/audits/2026-08-oido/03_SECURITY.md §10` de la auditoría OÍDO.
> 2. **Métricas de negocio agregadas — resuelto en parte (2026-08-13).**
>    `GET /admin/stats` ya expone `avg_time_to_fill_minutes`/
>    `pct_filled_under_10_min` (tiempo a cubrir, meta < 10 min; desde 2026-11-17
>    se mide hasta la **confirmación** de la persona, `first_confirmed_at`, y
>    sin cuentas de prueba ni invitadas) y, desde esta
>    fecha, `shift_assignment_rate_pct`, `shift_completion_rate_pct`,
>    `application_to_acceptance_rate_pct`, `no_show_rate_pct`,
>    `worker_completion_repeat_rate_pct`, `employer_repeat_rate_pct` (desde
>    2026-11-17 reemplazada por `employer_return_30d_rate_pct`) — todas
>    derivadas de columnas ya existentes (sin tabla nueva). Ver
>    [`docs/audits/ETAPA1_QUALITY_REVIEW.md`](../audits/ETAPA1_QUALITY_REVIEW.md)
>    para la definición exacta de cada una (numerador/denominador/qué queda
>    afuera). `shift_assignment_rate_pct` mide "encontró candidato alguna
>    vez" y `shift_completion_rate_pct` mide "terminó cubierto/trabajado de
>    punta a punta" (`status IN (FINALIZADO, PAGADO)`) — dos métricas
>    separadas a propósito, después de que la revisión de calidad detectara
>    que una sola métrica llamada "fill rate" mezclaba ambos conceptos.
>    Desde 2026-11-18 las métricas de cobertura (tiempo a cubrir, asignación,
>    finalización y las del período de `GET /admin/period-metrics`) dejan
>    fuera, del numerador y del denominador, los turnos que vencieron con la
>    cuenta del comercio suspendida (`shifts.not_covered_while_suspended`,
>    [ADR-0024](../adr/ADR-0024-efectos-de-una-suspension.md)).
>    Falta latencia de endpoints y tasa de error (fuera de alcance de esta
>    ronda: requeriría un middleware de timing, no cubierto todavía).
> 3. **Alertas propias** sobre el healthcheck y sobre errores capturados por
>    Sentry. `SENTRY_DSN` **está cargada en producción** (comprobado el
>    2026-12-17: figura entre las variables de `staffya-backend` en Render;
>    este punto decía que no). En el proyecto `staffya-backend` de Sentry hay
>    dos alertas activas: la de errores de prioridad alta que trae Sentry por
>    defecto (se disparó por última vez el 2026-12-14) y, desde el
>    2026-12-17, «Oído · aviso si la base no responde», atada al monitor de
>    `/health/db` (ver nota abajo). Nada de esto vive en código, es
>    configuración de la plataforma/servicio elegido.
> 4. **Trazas de WebSocket** (conexiones activas, reconexiones) — hoy el
>    `ws_manager` no expone métricas.
> 5. **Calidad del matching** (¿el ranking predice quién termina
>    seleccionado?) — analizado pero deliberadamente no implementado, ver
>    [`docs/audits/MATCHING_QUALITY_ANALYSIS.md`](../audits/MATCHING_QUALITY_ANALYSIS.md).

## Nota: ya existe un monitor de uptime externo

No es parte del código (vive en la configuración de un servicio externo,
no en este repo), pero conviene que quede registrado acá: hay un monitor
de uptime (tipo UptimeRobot) sondeando `/health` en producción — ya generó
y ayudó a resolver un incidente real (el healthcheck no respondía a `HEAD`,
ver comentario en `app/main.py`). No reemplaza las alertas de negocio del
punto 3 de arriba, pero significa que "cero alertas" no es del todo exacto:
ya hay una señal externa de disponibilidad corriendo.

Desde el 2026-12-10 son tres monitores en UptimeRobot, cada 5 minutos y en
el plan gratis:

| Monitor | Dirección | Qué detecta |
|---|---|---|
| `staffya-backend` | `staffya-backend.onrender.com/health` | El servidor en Render (y lo mantiene despierto en el plan Free) |
| Oído API (dominio) | `https://api.oido.com.ar/health` | El camino real de la app: Cloudflare, el dominio y el servidor |
| Oído web | `https://www.oido.com.ar/` | La web publicada en Cloudflare |

Avisan sólo por mail a la cuenta personal de Julieta, una vez por caída; no
hay SMS, push ni integraciones cargadas. Que «Oído API (dominio)» esté en
verde no dice nada de la verificación pendiente del dominio en Render (ver
el tablero de la beta): pasa por el proxy de Cloudflare.

Desde el 2026-12-17 hay un cuarto monitor, en **Sentry** (proyecto
`staffya-backend`, plan gratis, que incluye uno solo): «Oído · base de datos
(/health/db)» pide `GET https://api.oido.com.ar/health/db` cada 30 minutos,
con tiempo máximo de 20 s, y marca caída al segundo fallo seguido. Los tres
de UptimeRobot miran `/health`, que no toca la base a propósito; éste es el
que dice si la base contesta ([ADR-0040](../adr/ADR-0040-alta-con-sesion-y-tope-de-hashes.md))
y, desde el 2026-12-23, si el reloj interno (recordatorios, ausencias, cierres
de turnos) sigue dando señales: si se para, la misma ruta contesta 503 con
`"scheduler":"stopped"` y sale el mismo mail.
Su alerta manda mail al caer y al recuperarse, sólo a la cuenta dueña de la
organización de Sentry (el plan gratis admite un usuario). La llegada del
mail con una caída real no se probó.

## Principio

La observabilidad debe crecer **con necesidad real**, sin introducir
infraestructura pesada por adelantado (coherente con
[PRINCIPLES.md](../foundation/PRINCIPLES.md) y [CLAUDE.md](../../CLAUDE.md#no-hacer)). Cualquier
herramienta externa (APM, agregador de logs) que agregue infra o costo relevante
se decide con un **ADR**.
