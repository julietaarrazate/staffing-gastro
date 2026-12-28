# SECURITY.md — Autenticación, autorización y seguridad (arquitectura técnica)

> Cómo se autentica, autoriza y protege el backend. Amplía
> [ARCHITECTURE.md](../foundation/ARCHITECTURE.md#configuración-y-entornos). Las brechas
> abiertas se listan también en [TECH_DEBT.md](../TECH_DEBT.md).

## Autenticación (JWT)

- **Tokens** (`app/core/security.py`):
  - **Access token** — vida corta (**15 min** por defecto), viaja como
    `Authorization: Bearer <token>`, **stateless** (no hay tabla de sesión).
    Lleva la generación de sesiones de la cuenta (`gen`,
    [ADR-0041](../adr/ADR-0041-generacion-de-sesiones.md)): cuando se
    cierran todas las sesiones de una cuenta deja de servir en el acto.
  - **Refresh token** — vida larga (**30 días**), renueva el access sin re-login
    (`POST /api/v1/auth/refresh`). **Revocable server-side** (tabla
    `refresh_sessions`, ADR-0002): cada refresh se identifica por un claim
    `jti` único, se **rota** en cada `/auth/refresh` (el usado queda
    revocado) y `POST /api/v1/auth/logout` lo revoca explícitamente. Reusar
    un `jti` ya revocado se trata como robo: revoca **todas** las sesiones
    del usuario. Salvo un `jti` **rotado** hace 30 s o menos cuya sucesora
    sigue viva (segunda pestaña, reintento tras una respuesta perdida):
    recibe un par nuevo **una sola vez**, se revoca la sucesora que no le
    llegó y las demás sesiones no se tocan (ADR-0002, actualización
    2026-11-19). La rotación y el uso de la ventana son `UPDATE`
    condicionales: de dos pedidos con el mismo token gana uno.
  - **Generación de sesiones** (ADR-0041): `users.session_generation` sube
    en la misma transacción que cierra todas las sesiones de una cuenta
    (contraseña nueva, reclamo con Google, suspensión, reuso, alta de los
    dos pasos). Una sesión se guarda sólo si la cuenta sigue en la
    generación en la que se validó su credencial, y un token de una
    generación cerrada no vale (el de renovación contesta 401 sin volver a
    cerrar todo). Un token sin `gen` (anterior al 2026-12-17) vale como de
    la 0. El de «Ver como» lleva además la generación de la admin que mira
    (`igen`) y deja de valer si se cierran las sesiones de ella.
  - Algoritmo **HS256**; claims: `sub`, `type` (`access`/`refresh`), `iat`,
    `exp`, `gen` (en los dos), `jti` sólo en el refresh, y `mfa: true` (en
    los dos) cuando la sesión pasó por la verificación en dos pasos
    (ADR-0023, abajo).
- **Contraseñas:** hash **bcrypt** (librería `bcrypt` directa, 12 rondas; `passlib` se sacó el 2026-10-21 por estar sin mantenimiento). Nunca se guarda ni se loguea la
  contraseña en claro. En los casos de uso, bcrypt corre en un hilo
  (`hash_password_async` / `verify_password_async`, 2026-10-23) para no
  congelar el único proceso de uvicorn.
- **Frontend:** access + refresh en `localStorage`, renovado al cargar y
  periódicamente (sesión persistente; ver
  [ARCHITECTURE.md](../foundation/ARCHITECTURE.md#frontend-nextjs)).

## Autorización

- **Roles:** `worker`, `employer`, `admin`. El endpoint valida el rol requerido
  vía dependencias de FastAPI.
- **Admin bootstrap:** los emails de `ADMIN_EMAILS` se promueven a admin al
  arrancar la app (`promote_configured_admins`, idempotente) — permite crear el
  primer admin sin endpoint de auto-registro.
- **No-disclosure:** recurso ajeno o inexistente → **404**. Nunca se distingue
  "no existe" de "no es tuyo". Regla transversal de la capa `api/`.
  - Única excepción, a propósito: la página pública de un turno
    (`GET /shifts/{id}/public`) responde **410** cuando el turno **ya fue
    público** y dejó de estar abierto. Sólo confirma algo que ya era público
    (que ese turno existió) y no devuelve ningún dato suyo; un borrador o un
    id inexistente siguen siendo 404. Detalle en [API.md](./API.md).

## Verificación en dos pasos (admin, ADR-0023)

- **Obligatoria para el rol admin**; trabajadores y comercios no cambian.
  TOTP (RFC 6238, implementación propia en `identity/domain/two_factor.py`),
  6 dígitos, ventana ±1 paso, **anti-replay** con el último paso usado.
- **Secreto cifrado** con Fernet y `TWO_FACTOR_ENCRYPTION_KEY` (varias
  claves separadas por coma para rotar). **Códigos de recuperación:** 10, de
  un solo uso, sólo su sha256 en la base, se muestran una vez.
- **Login:** admin con la verificación activa → `/auth/login` y
  `/auth/google` devuelven un desafío (5 min, un uso, se quema a los 5
  errores; sólo su hash en `two_factor_challenges`) y la sesión sale de
  `POST /auth/2fa/verify`. Límite por IP (10/min) y por cuenta en la base
  (10 errores en 15 min → 429).
- **Candado:** `get_current_user` responde 403 con `detail.code`
  (`two_factor_setup_required` / `two_factor_required`) a toda sesión admin
  sin `mfa`, en cualquier endpoint (también el WebSocket). Sólo `/auth/me` y
  el alta dependen de `get_current_session` directo. Activarla cierra las
  demás sesiones de la cuenta.
- **Cambiar de celular / códigos nuevos:** sesión verificada + un código
  actual. **Plan B:** `scripts/disable_two_factor.py` (dry-run por defecto).
  Pasos de la operadora en
  [PENDIENTE_OPERATIVO.md](./PENDIENTE_OPERATIVO.md), "Verificación en dos
  pasos del admin".

## WebSockets

Los dos canales (chat, notificaciones) se **autentican por token** y validan
**participación**: en el chat sólo entran el comercio dueño y el trabajador
asignado del turno; en notificaciones, el propio usuario. Ver
[API.md](./API.md#tiempo-real-websocket).

## Configuración sensible

- Todo secreto entra por **variable de entorno** (`app/core/config.py`), nunca en
  el repo ni en el chat. En Render/Vercel se cargan como env vars; si se filtran,
  se **revocan**. Ver [CLAUDE.md](../../CLAUDE.md#no-hacer).
- CORS restringido a los orígenes de `CORS_ORIGINS` (sólo el dominio de
  producción; sin `localhost` en config de producto).

## Endurecimiento ya aplicado

- **La sesión en cookies `HttpOnly` con `SameSite=Lax`** (ADR-0035): el
  access token (`staffya_access`) y el de renovación (`staffya_refresh`). La
  cookie sola no autentica: el pedido tiene que traer la marca de la app
  (`X-Oido-App`) y, si trae `Origin`, uno de `CORS_ORIGINS`; en lo que cambia
  algo el `Origin` es obligatorio (`app/core/origin.py`,
  `identity/api/dependencies.py::get_authenticated_session`). Un pedido con
  `Authorization` no usa la cookie.
- **Ningún token de sesión viaja en el cuerpo de una respuesta** (ADR-0035,
  cerrado el 2026-12-11): ingresar, renovar y los dos pasos contestan sólo
  con las cookies. La única excepción es el token de «Ver como», que vive en
  la memoria de la pestaña de la admin.
- **`/auth/refresh` pide la marca de la app y verifica el `Origin`**
  (`app/core/origin.py::require_app_request`): sin la marca, 401 sin tocar
  las cookies; si el `Origin` viene y no está en `CORS_ORIGINS`, 403. Sin
  `Origin` pasa.
- **`/auth/logout` verifica sólo el `Origin`** (`require_allowed_origin`), a
  propósito: una pestaña con una versión vieja de la app, que no manda la
  marca, tiene que poder cerrar la sesión de verdad. Forzarle la salida a
  alguien desde otro sitio ya lo impiden `SameSite=Lax` y ese chequeo.
- **Los WebSocket abren sólo con un pase de un solo uso** de 30 segundos
  (`POST /auth/ws-ticket`, `?ticket=`) y rechazan un `Origin` ajeno en el
  handshake (ADR-0035). El access token en `?token=` ya no abre nada.
- **Los términos vigentes los frena el servidor**, siempre (sin interruptor
  desde el 2026-12-11): sin aceptarlos, 403 `terms_acceptance_required` en
  todo y los sockets no abren. Lo único que queda abierto: ver la cuenta
  (`/auth/me`), aceptar, salir, el alta de los dos pasos de la admin
  (`/auth/2fa`, `/auth/2fa/setup`, `/auth/2fa/confirm`), y lo que Julieta
  decidió el 2026-12-11 que no depende de aceptar un texto nuevo: ver el
  plan, darlo de baja, arrepentirse y soporte
  (`get_current_user_allow_pending_terms`; la lista exacta la fija
  `tests/test_freno_terminos_excepciones.py`). Desde el 2026-12-27 también
  pedir de nuevo el mail de confirmación con la sesión
  (`POST /auth/me/resend-verification`): la banda se ve en esas pantallas
  abiertas y antes el pedido iba sin sesión, sin pasar por el freno. Esa excepción no vale para la
  admin: en soporte su rol abre los tickets de los demás, así que sin
  aceptar sigue frenada.
- **422 sin eco del input:** el handler de `RequestValidationError` en
  `app/main.py` devuelve solo `type`, `loc` y `msg` (sin `input`, `ctx` ni `url`).
- **`POST /shifts/{id}/assign` con trabajador inexistente** responde 404, no 500
  (existencia verificada por el puerto de trabajadores).
- **`JWT_SECRET_KEY` no puede quedar en el default en producción.** Un validador
  de configuración (`Settings._reject_insecure_defaults`) **falla el arranque**
  si `ENVIRONMENT=production` y el secreto sigue siendo el valor por defecto. En
  Render el secreto se genera (`generateValue: true`).
- **Security headers en toda respuesta** (`SecurityHeadersMiddleware`):
  `X-Content-Type-Options`, `X-Frame-Options`, `Referrer-Policy`,
  `Permissions-Policy`, y `Strict-Transport-Security` (HSTS) **sólo en
  producción** (no en desarrollo local por HTTP).
- **Rate limiting por IP** en `login` (10/min), `register` (30 cada 10 min
  desde el 2026-12-16) y `google` (100 cada 10 min desde el 2026-12-27: un
  alta con Google son dos pedidos, y con 10/min la sexta persona de un mismo
  wifi se trababa), en memoria
  (`app/core/rate_limit.py`); superar el límite responde **429**. Configurable
  con `RATE_LIMIT_ENABLED`. Es por proceso: escalar a varios workers requeriría
  un store compartido (Redis) y un **ADR**.
- **Tope al postularse a un mismo turno** (`POST /applications/shifts/{id}`):
  5 intentos por hora por cuenta y por turno (la invitada compartida, por
  cuenta + IP), con el mismo `RateLimiter`. Cada postulación, también la que
  reactiva una retirada, le avisa al comercio; el tope acota esos avisos y no
  afecta a quien se postula a turnos distintos.
- **Content-Security-Policy** (R1.3, `frontend/next.config.ts`, sólo en
  producción): restringe scripts/estilos/conexiones al propio origen + backend
  + tiles vectoriales de CARTO (ADR-0001) + Cloudinary + el script de
  medición de visitas de Cloudflare (sin cookies, 2026-12-10); sin `frame-ancestors`
  (mitiga XSS/clickjacking). Mitiga el impacto de un eventual XSS dado que los
  tokens viven en `localStorage` (ver brecha abajo).
- **Verificación de email** (PRODUCTION_HARDENING.md): al registrarse con
  email+contraseña se manda un link de confirmación de un solo uso (vence en
  48h, hash sha256 en `email_verification_tokens`), mismo patrón que la
  recuperación de contraseña — `POST /auth/verify-email` y
  `POST /auth/resend-verification` (este último con los mismos frenos que
  `/auth/forgot-password`: anti-enumeración, espera silenciosa de 5 min, y
  desde el 2026-12-27 un tope de 5 enlaces por cuenta cada 24 horas y el
  control de robot; quien ya entró lo pide con su sesión por
  `POST /auth/me/resend-verification`, que sólo manda a su propia dirección.
  Los pedidos de una misma cuenta van en fila, tomando su fila en la base:
  dos a la vez no pasan los dos el tope; los de recuperación de contraseña
  toman esa misma fila). Desde el 2026-12-27, el enlace vencido o ya usado
  de una cuenta que **ya está confirmada** contesta bien sin hacer nada
  (quien lo tocó dos veces veía «inválido o venció»); gastado, sigue sin
  confirmar una cuenta sin confirmar, y la ruta no abre sesión. No
  bloquea el login (no hay gating funcional todavía, sólo el flag
  `is_verified` en `User`); las cuentas de Google entran ya verificadas
  (`is_verified=true` desde el alta, ver
  [ACCESO_MODERNO.md](./ACCESO_MODERNO.md)).
- **URLs que carga el usuario sólo `https://`** (auditoría del 2026-10-14):
  fotos, logo, portada, CV y evidencias de verificación usan el tipo
  `HttpsUrl` (`backend/app/core/url.py`), que rechaza `javascript:`, `data:`,
  `http:` y texto suelto. El frontend además pasa por `safeHttpsUrl`
  (`frontend/lib/safe-url.ts`) toda URL de usuario que pone en un `href`, para
  cubrir lo guardado antes.
- **CSP sin `vercel.live` en producción:** se agrega sólo cuando
  `VERCEL_ENV=preview` (`frontend/next.config.ts`).
- **Backend detrás de Cloudflare y Turnstile** (código listo, apagado; ADR-0018):
  con `EDGE_SHARED_SECRET`, lo que no viene por Cloudflare recibe 403 y el
  límite de intentos usa la IP real (`app/core/edge.py`); con
  `TURNSTILE_SECRET_KEY`, login, registro, desde el 2026-12-26 recuperar
  contraseña y desde el 2026-12-27 el reenvío de la confirmación sin sesión
  piden el token anti-robots (`app/core/turnstile.py`). Cómo prenderlo: DEPLOY.md, "Etapa 3".
- **Todas las subidas a Cloudinary son firmadas** (2026-10-15): fotos de
  perfil, logo, portada, DNI y selfie usan `POST /uploads/sign-image?kind=…`
  (rol según el tipo), igual que el CV y la constancia. La firma fija formatos,
  carpeta, un `public_id` al azar y `overwrite=false`. El preset unsigned
  (`staffya-profile`) queda sin uso y se apaga en el panel de Cloudinary.
- **Documentos de identidad privados y borrados al decidir** (ADR-0021): DNI,
  selfie y constancia de AFIP suben `type=private` (firmado); el admin los ve
  con un link que vence a los 5 minutos, y al aprobar o rechazar se borran de
  Cloudinary (`destroy` con `invalidate=true`; si falla, la cola
  `identity_evidence_file_deletions` reintenta desde el scheduler).

- **Análisis estático del código en CI** (2026-10-21; desde el 2026-12-11 es un paso
  del job único `seguridad` de `.github/workflows/security.yml`): Semgrep con las reglas de Python,
  TypeScript, React, Next.js y secretos. Falla el PR con hallazgos de
  severidad ERROR. Complementa a pip-audit y npm audit, que sólo miran las
  librerías. No es CodeQL porque en un repo privado eso es pago.

## Excepciones del control de dependencias

El paso «Frontend dependency audit» del workflow Security (un solo job
desde el 2026-12-11, con los cuatro controles) corre
`.github/scripts/npm-audit.mjs`. El script falla igual que
`npm audit --audit-level=high`, salvo los avisos listados en su
`EXCEPCIONES`. Cada excepción tiene motivo y fecha de vencimiento; pasada la
fecha, el control vuelve a fallar aunque el aviso siga, para obligar a
revisarla. Si un aviso exceptuado desaparece, el log avisa que la excepción
sobra. Se agrega una excepción sólo con el «sí» de Julieta.

| Aviso | Paquete | Por qué se exceptúa | Vence |
|---|---|---|---|
| — | — | Ninguna vigente (2026-12-04: la de picomatch GHSA-fc5q-39xc-vjpf se sacó porque el aviso ya no aparece). | — |

## Brechas abiertas (a cerrar — Fase de Seguridad)

> Deudas reales pendientes (ver [TECH_DEBT.md](../TECH_DEBT.md),
> [QUICK_WINS.md](../planning/QUICK_WINS.md)):
>
> 1. ~~Sin revocación de refresh tokens~~ — **resuelto** (R1.2, ADR-0002):
>    tabla `refresh_sessions` con rotación y logout server-side.
> 2. **Rotación de secretos** no documentada.
> 3. **Rate limiting por proceso**, no distribuido: al escalar horizontalmente
>    pierde efectividad (necesita store compartido + ADR).
>
> Priorización y pasos en [QUICK_WINS.md](../planning/QUICK_WINS.md) y
> [RECOMMENDATIONS.md](../planning/RECOMMENDATIONS.md).
