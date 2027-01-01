# API.md — Superficie HTTP + WebSocket (arquitectura técnica)

> El contrato REST/WS del backend. Todas las rutas cuelgan de **`/api/v1`**.
> Esquemas de request/response = schemas Pydantic en cada `api/schemas.py`.
> Convenciones de auth en [SECURITY.md](./SECURITY.md).

## Convenciones

- **Base:** `/api/v1/<prefijo-del-módulo>` (los prefijos se montan en `main.py`).
- **Formato:** JSON. Schemas Pydantic (validación de entrada y forma de salida).
- **Auth:** `Authorization: Bearer <access_token>` salvo endpoints públicos
  (registro, login, refresh, `/health`). Ver [SECURITY.md](./SECURITY.md).
- **No-disclosure:** recurso ajeno o inexistente → **404** (nunca se revela que
  existe algo de otro usuario). Es una regla transversal, no por endpoint.
  Única excepción, decidida a propósito: `GET /shifts/{id}/public` contesta
  **410** por un turno que **ya fue público** y dejó de estar abierto (ver
  `shift` más abajo). Revela sólo que ese link existió, que es lo que ya
  sabe quien lo recibió.
- **Errores:** las excepciones de dominio se mapean a HTTP en la capa `api/`
  (400/403/404/409 según el caso).
- **Healthcheck:** `GET /health` (sin prefijo `/api/v1`) → `{"status":"ok"}`.
  No toca la base. `GET /health/db` sí (`SELECT 1` con tiempo máximo) y además
  dice si el reloj interno da señales: 200 o 503, para un monitor externo poco
  frecuente ([DEPLOY.md](./DEPLOY.md)).

## Endpoints por módulo

Rutas relativas al prefijo del módulo (todas bajo `/api/v1`).

### `identity` — `/auth`
| Método | Ruta | Qué hace |
|--------|------|----------|
| POST | `/register` | Alta de usuario (worker/employer). Abre la sesión: mismas cookies y mismo cuerpo que `/login`, con 201 (ADR-0040). Sin lugar en el tope de hashes: 503 con `Retry-After` y `detail.code = "server_busy"` (también `/login` y `/reset-password`) |
| POST | `/login` | Login: la sesión queda en dos cookies `HttpOnly` (ADR-0035); el cuerpo trae el usuario, ningún token |
| POST | `/google` | Login/alta con Google (ID token de Google Identity Services) — ver [ACCESO_MODERNO.md](./ACCESO_MODERNO.md) |
| POST | `/refresh` | Renueva las cookies con la de renovación (rota la sesión, ADR-0002); pide la marca de la app |
| POST | `/logout` | Revoca la sesión de la cookie de renovación y borra las cookies (204) |
| GET | `/me` | Usuario autenticado |
| POST | `/resend-verification` | Reenvía el mail para confirmar el email a la dirección del cuerpo. Sin sesión (formulario de `/verificar-email`): pide el control de robot (`X-Turnstile-Token`) y contesta siempre 202 con el mismo cuerpo. No manda nada si ya salió un enlace hace menos de 5 minutos o si la cuenta lleva 5 enlaces en 24 horas |
| POST | `/me/resend-verification` | Lo mismo para quien ya entró (la banda de adentro y la bienvenida): sin cuerpo, lo manda a la dirección de la sesión; sin control de robot y con los mismos dos frenos. Anda con los términos pendientes. A diferencia de la ruta sin sesión, contesta qué pasó: `outcome` (`sending`, `too_soon`, `daily_cap`, `already_verified`, `unavailable`) y, con los dos frenos, `retry_at` (desde cuándo se puede pedir otro). La pantalla dice «Lo pedimos» sólo con `sending`; con un freno dice cuándo se puede volver a pedir, y si falla lo dice |

### `worker` — `/workers`
| Método | Ruta | Qué hace |
|--------|------|----------|
| GET/PUT | `/me/profile` | Ver/editar el propio perfil de trabajador |
| GET | `/{profile_id}` | Perfil público de un trabajador |

> El listado/búsqueda de trabajadores vive en `matching` (`GET
> /matching/search`, ver más abajo) y no en este módulo: no hay `GET
> /workers` (fila corregida; era una inconsistencia doc↔código).

### `company` — `/companies`
| Método | Ruta | Qué hace |
|--------|------|----------|
| GET/PUT | `/me/profile` | Ver/editar el propio perfil de comercio |
| GET | `/{profile_id}` | Perfil público de un comercio |

### `shift` — `/shifts`
Publicación y **ciclo de vida** del turno (ver [SHIFT.md](./SHIFT.md)):
| Método | Ruta | Transición |
|--------|------|-----------|
| POST | `/shifts` | Crear turno (borrador) |
| POST | `/events` | Publicar varios turnos de un evento de una vez (un turno por persona pedida). **Exige zona**: ciudad **y** coordenadas (la ciudad es lo que se muestra, las coordenadas lo que mide la cercanía); si falta algo, 422 «Elegí la zona del evento…». Los turnos salen con esa zona y se avisa a los trabajadores cercanos |
| GET | `/feed` | Feed de turnos abiertos (worker) — **paginado** |
| GET | `/me` | Turnos publicados por el comercio propio — **paginado** |
| GET | `/mine` | Turnos asignados al trabajador propio — **paginado** |
| GET | `/{shift_id}` | Detalle |
| GET | `/{shift_id}/public` | Vista pública para compartir, **sin sesión**: sólo campos seguros (`ShiftPublicResponse`). Tres respuestas, ver abajo |
| PUT | `/{shift_id}` | Editar un turno propio mientras nadie esté asignado. Uno publicado sólo mejora: bajar el pago, o sacar las propinas o la comida, es **400**; también cambiar el puesto o el lugar con gente postulada o invitada ([ADR-0056](../adr/ADR-0056-lo-acordado-no-cambia.md)) |
| POST | `/{shift_id}/publish` | Publicar |
| POST | `/{shift_id}/assign` | Asignar a un trabajador. La respuesta trae `confirm_by`, hasta cuándo puede confirmar. **409** si ya está comprometido con otro turno a esa hora |
| POST | `/{shift_id}/unassign` | «Elegir a otra persona»: el comercio dueño no espera más a quien eligió. Sólo desde `asignado`; si ya confirmó, **400** ([ADR-0053](../adr/ADR-0053-ningun-turno-queda-trabado.md)) |
| POST | `/{shift_id}/confirm` · `/reject` | Trabajador confirma/rechaza. `confirm` lleva lo que la persona veía (`{start_at, end_at, pay_amount}`, opcional): si el horario es otro o el pago es menor, **409** `turno_cambio` y no se confirma nada (ADR-0056) |
| POST | `/invitations/{id}/accept` | «Voy»: toma la invitación y queda confirmado ([ADR-0046](../adr/ADR-0046-invitar-a-un-turno.md)). Mismo cuerpo opcional y mismo **409** `turno_cambio` que `confirm` |
| POST | `/{shift_id}/worker-cancel` | Trabajador cancela su asignación ya confirmada (sólo desde `confirmado`; reabre el turno — [ADR-0004](../adr/ADR-0004-cancelacion-trabajador-e-insignias.md)) |
| POST | `/{shift_id}/check-in` · `/start-working` · `/depart` · `/check-out` | Asistencia geolocalizada (check-in/out: 400 si está a > 300 m del local, más el error que informe el teléfono en `accuracy` (metros, opcional), hasta 300 m más; sólo se mide si el turno tiene dirección escrita y un punto que no sea el centro de un barrio, `Shift.has_exact_location`). Terminado el horario, `check-out` acepta `{}` y no mira dónde está (ADR-0053) |
| POST | `/{shift_id}/company-check-out` | «Ya se fue»: el comercio dueño marca la salida de quien no la marcó. Desde `end_at` y con la llegada marcada; si no, **400** (ADR-0053) |
| POST | `/{shift_id}/company-check-in` | «Ya llegó»: el comercio dueño marca la llegada de quien no la marcó. Cuerpo `{ "on_time": true \| false }` (a horario o tarde: es lo que queda en la puntualidad). Sólo desde la hora en que se espera a la persona y con el turno `confirmado` o `en_camino`; si no, **400**. Turno ajeno o inexistente, **404** ([ADR-0008](../adr/ADR-0008-asistencia-simplificada-y-no-show-automatico.md), act. 2026-11-26) |
| POST | `/{shift_id}/no-show` | Comercio marca que el trabajador asignado no se presentó. Sólo desde 10 minutos después del `start_at` (puntualidad real, ADR-0008 act. 2026-11-26; antes 15); antes responde **400** con el mensaje «Todavía no podés marcar que no se presentó: se habilita el DD/MM a las HH:MM (hora de Argentina)…» ([ADR-0007](../adr/ADR-0007-no-show-y-cancelacion-tardia.md)) |
| POST | `/{shift_id}/finish` | Finalizar |
| POST | `/{shift_id}/mark-paid` | Marcar pagado (ver [PAYMENTS.md](./PAYMENTS.md)). En uno cancelado con la persona ya en el local sólo carga `paid_at`: sigue `cancelado` |
| POST | `/{shift_id}/cancel` | Cancelar (comercio dueño; ajeno o inexistente = 404; ya terminal, o ya trabajado = 400). Avisa al asignado (`shift_cancelled_late` si había confirmado, y suma `late_cancellations`; `shift_cancelled` si no) y a cada postulación pendiente (`applied_shift_cancelled`, que pasa a `rechazada`). Ver [NOTIFICATIONS.md](./NOTIFICATIONS.md) |

> `/me` y `/mine` estaban documentados al revés (fila corregida): `/me` son
> los turnos publicados por **el comercio propio**, `/mine` los asignados
> **al trabajador propio**.

**`GET /shifts/{shift_id}/public`** (la que arma la página `/turno/[id]`):

| Respuesta | Cuándo | Qué trae |
|---|---|---|
| **200** | El turno está abierto a postulaciones: `publicado` o `buscando_personal` (reabierto porque la persona asignada lo rechazó, se bajó o no se presentó) **y** todavía no llegó su hora de inicio. Es lo mismo que ofrece `/feed` | `ShiftPublicResponse` |
| **410** | Fue público y ya no está abierto: asignado en adelante, cancelado después de publicarse, no cubierto, o con la hora de inicio pasada | Sólo `{"detail": "Este turno ya no está disponible"}`: ningún dato del turno, del comercio ni de las personas |
| **404** | El id no existe o el turno nunca fue público (un borrador, o un borrador cancelado) | `{"detail": "Turno no encontrado"}` |

El 200 y el 410 van con `Cache-Control: no-cache`: un turno abierto se cubre
en minutos, y uno asignado puede volver a abrirse (una copia guardada del 410
lo mostraría cerrado).
Hasta el 2026-11-12 sólo respondía 200 en `publicado` y todo lo demás era 404
(un turno reabierto aparecía en el Inicio y su página no abría).

### `application` — `/applications`
| Método | Ruta | Qué hace |
|--------|------|----------|
| POST | `/shifts/{shift_id}` | Postularse a un turno abierto (worker). Si ya tenía una postulación `retirada` a ese turno, la reactiva (misma postulación, otra vez `pendiente`); con una activa o rechazada responde 409. Tope de 5 intentos por hora por cuenta y por turno (429) |
| GET | `/mine` | Mis postulaciones (worker) — **paginado** |
| GET | `/shifts/{shift_id}` | Postulantes de un turno (comercio) |

### `matching` — `/shifts`, `/matching`
| Método | Ruta | Qué hace |
|--------|------|----------|
| GET | `/shifts/{shift_id}/candidates` | Ranking de candidatos para un turno (tope `limit`, no es paginación) |
| GET | `/matching/search` | Búsqueda/listado de trabajadores por rol y radio (mapa) — **paginado** |

### `notification` — `/notifications`
| Método | Ruta | Qué hace |
|--------|------|----------|
| GET | `/notifications` | Listar avisos del usuario — **paginado** |
| POST | `/{notification_id}/read` | Marcar leído |
| POST | `/read-all` | Marcar leídos los avisos de `{"ids": [...]}` (hasta 500, los que la campanita mostró; un solo `UPDATE`); sin cuerpo, todos los no leídos propios (cliente viejo); devuelve `{"marked": n}` |
| WS | `/notifications/ws` | Avisos en vivo |

### `notification` — `/push` (Web Push, ver [ACCESO_MODERNO.md](./ACCESO_MODERNO.md))
| Método | Ruta | Qué hace |
|--------|------|----------|
| GET | `/push/public-key` | Clave pública VAPID (sin autenticar; `null` = push desactivado en el servidor) |
| POST | `/push/subscribe` | Suscribir este dispositivo a nombre de la cuenta que lo pide. Un `endpoint`, una fila: repetirlo es idempotente y, si el `endpoint` era de otra cuenta, se reasigna sólo cuando llega con las claves ya guardadas (el mismo navegador); con otras claves no cambia nada y responde igual |
| DELETE | `/push/subscribe` | Desuscribir este dispositivo (sólo si es de quien lo pide; si no, no hace nada) |
| POST | `/push/release` | Baja del dispositivo **sin sesión** (cierre de sesión, sesión vencida): cuerpo `{endpoint, auth, user_id}`. Borra sólo si coinciden el `endpoint`, la clave `auth` de esa suscripción y la cuenta. Responde 204 siempre; límite por IP |

### `chat` — `/chats`
| Método | Ruta | Qué hace |
|--------|------|----------|
| GET | `/chats` | Inbox (conversaciones con no-leídos) |
| GET | `/{shift_id}/messages` | Mensajes del hilo vigente del turno (comercio ↔ persona asignada ahora) |
| GET | `/{shift_id}/estado` | Si la conversación ya cerró (`closed`): la misma regla que rechaza el envío con `chat_cerrado` (turno cancelado, sin cubrir, o terminado hace más de 30 días). La pantalla lo pregunta al abrir, para no dejar escribir algo que no va a salir. Ajeno o inexistente = 404 |
| WS | `/{shift_id}/ws` | Mensajes en vivo |

### `review` — `/reviews`
| Método | Ruta | Qué hace |
|--------|------|----------|
| POST | `/reviews` | Dejar una reseña de un turno cerrado |
| GET | `/received` | Reseñas recibidas |
| GET | `/shifts/{shift_id}` | Reseñas de un turno (sólo sus dos partes) |
| GET | `/workers/{worker_profile_id}` | Reseñas de una persona, para cualquiera con sesión. **Sin autor y sin turno**: sólo `id`, `rating`, `comment`, `comment_hidden` (siempre `false`) y `created_at` |
| GET | `/companies/{company_id}` | Reseñas de un comercio, para cualquiera con sesión. Mismos campos |

### `admin` — `/admin` (sólo rol admin)
| Método | Ruta | Qué hace |
|--------|------|----------|
| GET | `/stats` | Métricas de la plataforma (usa la tabla completa de usuarios; no pagina — ver P5 en [PERFORMANCE_REPORT.md](../audits/PERFORMANCE_REPORT.md), fuera de alcance de R2.1). Desde el 2026-12-29 trae además lo de la cabecera de «Personas»: `workers_by_skill` (quienes trabajan por oficio principal, el primero de su perfil; el de más gente primero) y `workers_without_skill` (los que no cargaron ninguno) —sólo cuentas **activas** y reales, así que no suman `workers`, que cuenta también suspendidas y eliminadas—; `needs_attention_count` (las cuentas que la lista marca con `needs_attention`: el mismo número que `unconfirmed_accounts` de `/today-numbers`) y `companies_published_7d` (comercios reales que publicaron al menos un turno en los últimos 7 días: `active_companies` de `/period-metrics?period=7`) |
| GET | `/users` | Listar usuarios — **paginado** (`limit`, `offset`; filtros `q`, `role`, `status`, `verified`, `inactive_days`, `test_account`). Desde el 2026-12-29 cada fila trae además `main_skill` y `skills` (quien trabaja: el oficio principal es el primero), `company_name` y `company_category` (comercio; el rubro es opcional), `zone` (la ciudad o el barrio del perfil), `last_activity_at` en toda la lista (antes sólo con `inactive_days`; es la última postulación, turno asignado o publicación: no hay un «último ingreso» guardado) y `needs_attention` (hoy: cuenta de trabajador o comercio, activa y real, con el email sin confirmar). **Primero las que necesitan atención** y, adentro de cada grupo, las más nuevas: lo ordena la base, así que vale a través de las páginas. La ficha (`GET /users/{id}`, en `user`) trae los mismos datos; las acciones (`/suspend`, `/verify`…) contestan la cuenta sin ellos |
| GET | `/live-shifts` | «Turnos en vivo»: publicados sin nadie confirmado (`?urgent`, `?nobody_near`, `?no_shows`) y los totales. Desde el 2026-12-29 trae además `available_now` (quién tiene «Disponible ahora» vigente: `user_id`, `full_name`, `skills`, `zone`, `available_until`, `identity_verified`; hasta 200, primero a quien más le queda) y, en cada turno, `nearby_available` (`{user_id, distance_km, same_position}` de quienes están a menos de 3 km, la más cercana primero, hasta 20; `null` si el turno no tiene punto). `distance_km` es la distancia pública de `/matching/search`. **Sin coordenadas de personas**, ni exactas ni desplazadas, ni `position_updated_at` |
| POST | `/users/{id}/promote` · `/suspend` · `/activate` · `/verify` | Moderación. `/promote` contesta **409** con el motivo si la cuenta está suspendida, es de prueba o es una de las compartidas (invitadas y de demostración): ninguna de ésas puede administrar |

### `subscription` — `/subscription` (ADR-0005 Fase 1 + cobro mensual ADR-0022, rol employer salvo el webhook)
| Método | Ruta | Qué hace |
|--------|------|----------|
| GET | `` | Suscripción del comercio logueado (`plan_code`, `status` pendiente/activa/vencida/cancelada, `period_end`, `price_ars`, `max_turnos_mes`, `turnos_usados_mes`, `billing_enabled`, `paid_until`, `renews`, `can_publish`, `withdrawal_until`) — 404 sin perfil de comercio |
| GET | `/plans` · `/plans/public` | Planes disponibles (config en `plans.py`): `inicial`/`basico`/`pro` |
| POST | `/subscribe` | `{plan_code}` → cobro apagado: setea el plan ya (`status activa`, `checkout_url: null`); cobro prendido: crea el intento de pago y la preferencia de Checkout Pro (`status "pendiente"` + `checkout_url` = `init_point`). 502 si Mercado Pago no responde |
| POST | `/cancel-renewal` | "Dar de baja": no renueva, el plan sigue hasta `paid_until`. 409 sin cobro prendido o sin mes pago |
| POST | `/withdraw` | "Arrepentimiento": dentro de los 10 días corridos del primer pago, reembolso total por Mercado Pago y plan `cancelada`. 409 fuera de plazo |
| POST | `/webhooks/mercadopago` | Webhook de Mercado Pago, sin sesión. Sólo tópico `payment`; valida `x-signature` (401 si no) y lee el pago de la API de MP antes de acreditar. 404 con el cobro apagado |

Gating al **publicar** (`POST /shifts/{id}/publish` y `/shifts/events`):
`shift` consulta el plan vía el puerto de dominio de `subscription`. Con
`SUBSCRIPTIONS_ENFORCED=true` y tope agotado → **402**; con el cobro real
exigido (además las dos credenciales de MP) y sin mes pago vigente → **402**
"Tu plan no está activo…". `mark-paid` (pago del turno al trabajador) no
cambia. El uso (`turnos_usados_mes`) sube recién cuando el turno quedó
publicado: un `publish` que responde 400, 402, 404 o 409 no lo cambia, y
repetirlo con la misma `Idempotency-Key` cuenta una sola vez.

**Un evento no se duplica si el pedido falla después de guardarlo**
(`POST /shifts/events`). Un pedido que falla suelta su `Idempotency-Key`, para
que el reintento no quede trabado. El evento es la excepción: si los puestos
ya quedaron guardados y algo falla después (releerlos, o anotar la
reputación del comercio), la clave se queda y el reintento con la misma clave contesta **409**
`{code: "ya_guardado", message}` en lugar de crear los puestos otra vez
(`IdempotencyRecorder.retener`, `backend/app/core/idempotency.py`). La
pantalla muestra el mensaje y manda al Panel. El turno suelto no lo usa: su
alta guarda un borrador y el reintento es el camino normal del asistente.

## Paginación

**R2.1** (`docs/planning/ROADMAP_IMPLEMENTATION.md`). Los listados largos marcados
**paginado** arriba aceptan query params `limit`/`offset`:

- `limit`: default **50**, mínimo 1, máximo **100** (rechaza con 422 fuera de
  rango).
- `offset`: default **0**, mínimo 0.
- La paginación se aplica en SQL (`ORDER BY` estable + `LIMIT`/`OFFSET`), no
  como slicing de una lista ya traída completa a memoria — salvo la excepción
  de `/matching/search` (ver abajo).
- **Shape de la respuesta sin cambios**: sigue siendo una lista simple
  (`[...]`), no un envelope con `total`/`has_more`/cursor. Es una decisión
  deliberada para no romper a los consumidores actuales del frontend (que no
  mandan `limit`/`offset` y hoy reciben, como mucho, el seed completo — 12
  comercios / 14 turnos / 14 trabajadores — muy por debajo del default de 50).
  Si el volumen real lo pide, un envelope de paginación (con `total` y/o
  cursor) es un cambio de contrato aparte, a versionar.
- **Excepción — `/matching/search`:** el orden final es primero quien está
  «Disponible ahora» y después la gente de la zona, cada grupo por distancia
  (Haversine en Python; no hay PostGIS todavía), calculada después de traer
  los candidatos filtrados por SQL. `distance_km` sale sólo cuando `is_live`
  es verdadero; a la gente de la zona se la muestra por `zone` (ADR-0059), y
  en la búsqueda viene además sin `latitude` ni `longitude`.
  Lo mismo con la distancia en `/shifts/{id}/candidates`. Ninguno de los dos trae a quien no
  abre la app hace 14 días. Ahí `limit`/`offset` se aplican **después**
  de ordenar (slice en Python), porque paginar antes de ordenar por distancia
  devolvería una página con los trabajadores equivocados. Documentado en
  `matching/application/services.py`.
- **Excepción — `/shifts/feed` cuando hay desde dónde medir.** El feed
  acepta `scope=nearby|all` y, opcionales, `latitude`/`longitude`. Por
  defecto (`nearby`, el Inicio y el Mapa) devuelve sólo lo que queda a 40 km
  o menos de la zona del perfil del trabajador; `all` (Buscar) devuelve todo,
  ordenado por distancia. `latitude`/`longitude` son un punto de búsqueda que
  reemplaza a la zona del perfil (la zona que pide el asistente), no la
  posición del dispositivo. Con `scope=nearby` y un trabajador con zona en
  su perfil, el filtro grueso va en SQL (caja de coordenadas, sin `LIMIT`), la
  distancia exacta se mide en Python y `limit`/`offset` se aplican
  **después**, sobre lo que quedó dentro del radio: cortar antes de filtrar
  llenaba la página con turnos de otra provincia. La página se llena por
  cercanía y adentro se ordena urgentes primero, después por distancia y por
  más nuevo. Un turno sin zona (ni coordenadas ni ciudad) se mide desde el
  local de su comercio; la respuesta lo sigue devolviendo sin ubicación.
  Con `scope=all` la página sí sale de SQL, ordenada por una
  distancia aproximada (aritmética que entienden Postgres y SQLite). Sin
  zona (comercio, admin, perfil sin ciudad ni coordenadas) es el listado de
  siempre: urgentes primero y los más nuevos, paginado en SQL.
- **`GET /admin/stats`** es la única excepción que no pagina: necesita el
  total real de usuarios para las métricas agregadas (queda como P5 de
  [PERFORMANCE_REPORT.md](../audits/PERFORMANCE_REPORT.md), no resuelto en R2.1).

## Tiempo real (WebSocket)

Dos canales, autenticados por token:

- **Chat:** `WS /api/v1/chats/{shift_id}/ws` — sólo el comercio y la persona
  asignada hoy; si el turno se reasigna, la conexión abierta se corta
  ([CHAT.md](./CHAT.md)).
- **Notificaciones:** `WS /api/v1/notifications/ws` — avisos del propio usuario.

El navegador no puede mandar headers en un WebSocket, así que la sesión viaja
en la dirección: un **pase de un solo uso** que vence en 30 segundos
(`POST /api/v1/auth/ws-ticket`, después `?ticket=<pase>`; ADR-0035). El access
token en `?token=` ya no abre nada (desde el 2026-12-11). El handshake rechaza
un `Origin` que no esté en `CORS_ORIGINS`.

Un socket autoriza **una sola vez, al conectarse**. Para que no siga entregando
con una sesión que ya no vale: (1) se corta con código 1008 cuando vence el
access token con el que se conectó (`app/core/ws_vigencia.py`; el cliente
renueva el token con un pedido liviano y reconecta, `frontend/lib/useWebSocket.ts`);
(2) se corta cuando se revocan todas las sesiones de la cuenta (contraseña
nueva, reclamo por Google, alta de dos pasos) por el puerto `LiveConnectionCloser`
de identity (`IdentityService._revoke_everything`), como ya hacía la suspensión.
Un access token no se revoca (dura 15 min): quien reconecta antes de que venza
el suyo vuelve a entrar hasta entonces; el corte por vencimiento lo acota.

El registro de conexiones es **en memoria** (`app/core/ws_manager.py`): un solo
worker las ve todas; escalar horizontalmente requeriría pub/sub (Redis) y un
**ADR**. Reemplazaron el polling anterior; el frontend reconecta con backoff.
Ver [ARCHITECTURE.md](../foundation/ARCHITECTURE.md#tiempo-real-websockets).

## Pendientes / a mejorar

> - **Versionado:** hoy sólo `v1`; no hay política de deprecación documentada.
> - **Paginación:** los listados largos ya paginan (`limit`/`offset`, ver
>   [sección Paginación](#paginación), R2.1). Pendiente: envelope con
>   `total`/cursor si el volumen real lo pide, y paginar `/admin/stats`
>   (P5 de [PERFORMANCE_REPORT.md](../audits/PERFORMANCE_REPORT.md)).
> - **OpenAPI:** FastAPI genera `/docs` automáticamente; falta curar
>   descripciones/`response_model` uniformes.
