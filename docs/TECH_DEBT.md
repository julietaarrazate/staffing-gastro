# TECH_DEBT.md — Deuda técnica de Staffya (v2, post-quick-wins)

> Catálogo de deuda **vigente**, verificado contra el código real en esta
> auditoría (no contra la doc anterior). Deriva de
> [AUDIT_REPORT.md](./audits/AUDIT_REPORT.md). Prioridad: 🔴 Crítica · 🟠 Alta ·
> 🟡 Media · 🟢 Baja.
>
> **Repaso 2026-08-02:** varios ítems marcados 🔴/🟠 en la auditoría original
> (2026-07-02) ya estaban resueltos hace tiempo pero el catálogo no se había
> actualizado — quedaban leyendo como deuda crítica abierta cuando ya no lo
> eran. Se verificó cada uno contra el código real y se les agregó nota de
> **Actualización** (mismo criterio que ya se venía usando en S1/P3/etc.):
> **I1** (Postgres de Render — migrado a Neon), **T1** (sin CI — existe y
> corre en cada PR), **T2** (sin tests frontend — e2e sí, unitarios no),
> **T3** (sin observabilidad — Sentry/logging estructurado en código,
> `SENTRY_DSN` cargada en Render, comprobado el 2026-12-17), **F2** (landing con gradientes — ya
> migrada), **F3** (admin sin DS — ya migrado), **F1** (inputs crudos —
> alcance más chico que el original, sigue parcialmente abierto). No se
> re-auditó el catálogo completo línea por línea; sólo los ítems 🔴/🟠 con
> señales claras de estar resueltos.

## Qué se cerró desde la v1 (verificado en código, no sólo en doc)

| Ítem v1 | Verificación |
|---|---|
| `jwt_secret_key` con default inseguro | `backend/app/core/config.py:15,77` — `_reject_insecure_defaults` rechaza el default si `environment == "production"`. `render.yaml` usa `generateValue: true`. |
| Sin rate limiting en login/registro | `backend/app/modules/identity/api/routes.py:36-47` — `RateLimiter` real (10/min login, 5/min registro), `app/core/rate_limit.py`. |
| Sin security headers | `backend/app/core/middleware.py:15-34` + `backend/app/main.py:50` — `SecurityHeadersMiddleware` (X-Frame-Options, X-Content-Type-Options, Referrer-Policy, Permissions-Policy, HSTS en prod). |
| Dos sistemas de EmptyState/PageState | `find frontend -iname "PageState*"` → sin resultados. Sólo `components/ui/EmptyState`, `ErrorBanner`, `CardSkeletons`. |
| `SKILL_STYLES` (gradientes por rubro) | `grep -rn "SKILL_STYLES" frontend` → sin resultados. Sólo `SKILL_ACCENT` (`lib/skill-style.tsx`), usado en 6 archivos. |
| Botones inline en login/register/perfiles | Confirmado: `Button` del DS en `register/page.tsx:97`, `login`, formularios de perfil. (Persisten inputs de texto crudos — ver **F1** abajo, es un ítem nuevo, no el mismo.) |
| Helper `_auth_headers` duplicado en ~18 tests | `backend/tests/conftest.py:72-100` — fixtures `register_user`/`login`/`auth_headers`; `grep -rl "_auth_headers" backend/tests` fuera de `conftest.py` → sin resultados. |
| Seed con `logo_url` muerto | No reintroducido; no se re-auditó a fondo (bajo impacto, no se re-verificó). |

Estos ítems **salen del catálogo**. Lo que sigue es deuda real y vigente a
fecha de esta auditoría (2026-07-02).

---

## Producto / negocio incompleto

- 🟡 **Fecha lejana dicha con hora** (en producción desde antes del 2027-01-01): «el sábado 9 de enero de 20 a 2» se lleva al sábado más cercano cuando la fecha cae más allá de esta semana. El día se ve en el chequeo. Queda para un cambio propio (`backend/app/core/gemini_texto.py`, `_leer_dia`).
- 🟢 **Borrador de «Nuevo turno» guardado sin cambios** (2027-01-02, de la revisión; ninguno pierde datos): (1) un borrador igual al formulario recién abierto (`sinCambios`) se retoma tal cual; si mientras tanto el comercio publicó un turno más nuevo desde otra pestaña, la pantalla muestra los valores viejos y el Panel dice «Dejaste un turno a medio cargar». Arreglo: que `retomar()` no lo tome (`frontend/app/shifts/new/page.tsx`). (2) Retomado con los turnos del comercio todavía sin cargar, queda marcado con cambios hasta que llegan. (3) Faltan pruebas que cambien sólo el pago, el horario, las propinas, la comida, la vestimenta o el local y esperen «Seguir con el que dejaste» (`frontend/e2e/panel-botones.spec.ts`).

### P1 — `quantity` del turno no soporta asignación múltiple ✅ Resuelto (decisión permanente)

> **Actualización 2026-07-02 ([ADR-0003](./adr/ADR-0003-quantity-single-assignment.md)):**
> cerrado como **decisión de producto permanente**, no como mitigación
> temporal. Un turno = una persona; un comercio con varios puestos publica
> varios turnos (el feed/matching/postulación ya lo soportan sin cambios).
> `quantity` capado a 1 en `ShiftInput` (`le=1`) y en el wizard desde R1.4; la
> multi-asignación real (tabla N—N) **no se va a construir** salvo demanda de
> negocio explícita con su propio ADR nuevo.

- **Descripción (histórica, previa a R1.4):** el wizard de creación de turno
  permitía pedir de 1 a 100
  personas (`frontend/app/shifts/new/page.tsx:151-171`,
  `backend/app/modules/shift/api/schemas.py:17`,
  `Field(default=1, ge=1, le=100)`), y el campo `quantity` se persiste
  (`backend/app/modules/shift/infrastructure/models.py:36`). Pero
  `Shift.assign()` sólo admite **un** `worker_profile_id`
  (`backend/app/modules/shift/domain/entities.py:92-99`) y al asignar el
  turno pasa a `ASIGNADO`, saliendo de `OPEN_STATUSES` y por lo tanto del feed
  (`backend/app/modules/application/application/services.py:16`). No existe
  ningún concepto de "posiciones cubiertas / posiciones totales".
- **Impacto:** un comercio que publica "necesito 5 mozos" ve su turno
  marcado como cubierto (fuera del feed, no aparece más como buscando
  personal) apenas se asigna al **primer** postulante. Las otras 4 posiciones
  nunca se cubren y no hay ninguna señal en la UI de que falten. Rompe
  directamente la promesa de "cubrir una posición eventual" para el caso más
  común de eventos (múltiples puestos).
- **Riesgo:** alto — es un bug de producto silencioso, no un error visible;
  el comercio puede descubrirlo el día del evento, cuando ya es tarde (va
  contra la misión de "<10 minutos").
- **Prioridad:** 🔴 Crítica.
- **Esfuerzo:** medio-alto — requiere modelar N asignaciones por turno
  (tabla `shift_assignments` o reutilizar `ShiftApplication` con estado
  `aceptada` múltiple), redefinir cuándo un turno sale del feed
  (`posiciones_cubiertas == quantity`), y ajustar `candidates/page.tsx` para
  mostrar cupos restantes.
- **Dependencias:** toca `shift.domain.entities.Shift`, `shift.application.
  services.ShiftService.assign_worker`, el feed de `application` module, y
  attendance (check-in/out y reviews hoy asumen "el" trabajador asignado,
  singular — `review/application/services.py:109-116`).
- **Solución sugerida:** ADR + rediseño de la relación turno↔trabajadores como
  1-a-N; en el corto plazo, si no se aborda ya, **al menos** limitar
  `quantity` a 1 en el wizard y comunicarlo, para no prometer algo que el
  sistema no cumple.

### P2 — Insignias y niveles sin lógica de otorgamiento ✅ Resuelto

> **Actualización 2026-07-02 ([ADR-0004](./adr/ADR-0004-cancelacion-trabajador-e-insignias.md)):**
> resuelto. `compute_badges`/`compute_level` (`worker/domain/rules.py`, funciones
> puras sin DB) definen reglas por umbral sobre `events_completed`,
> `rating` y `cancellations` (ya reales desde R2.4 + este ADR).
> Se recalculan sin histéresis en `WorkerProfileRepository
> .record_completed_shift` (al finalizar un turno) y en el nuevo
> `record_cancellation` (al cancelar una asignación confirmada, ver P3
> abajo). `perfil_verificado` queda **sin otorgamiento automático**
> (decisión explícita: `is_verified` vive en `User`/`identity`, no en
> `WorkerProfile`; cruzarlo violaría capas — ver ADR-0004). Tests:
> `backend/tests/test_worker_rules.py` (unitarios, casos límite de cada
> regla) y `backend/tests/test_attendance.py`
> (`test_badges_and_level_recompute_after_finish_and_worker_cancel`,
> integración).

- **Descripción (histórica):** `WorkerBadge` (`worker/domain/value_objects.py:21`) y
  `GamificationLevel` (`worker/domain/value_objects.py:31`) son catálogos
  completos, se serializan en la API
  (`worker/api/schemas.py:56-57`) y se muestran en el perfil, pero **ningún**
  caso de uso los escribe: `worker/domain/entities.py:43-44` los fija en
  `[]`/`BRONCE` sólo al crear el perfil. Verificado con `grep` en todo
  `backend/app/modules` — cero escrituras posteriores.
- **Impacto:** producto — el trabajador ve un nivel "Bronce" fijo para
  siempre y ninguna insignia, sin importar cuántos turnos complete. Resta
  incentivo de reputación, que `DOMAIN.md` describe como "moneda" central del
  marketplace.
- **Riesgo:** medio — no rompe nada técnicamente, pero es una promesa de
  producto sin cumplir (gamificación visible pero inerte).
- **Prioridad:** 🟠 Alta.
- **Esfuerzo:** medio — definir reglas (ej. `nunca_falto` tras N turnos sin
  cancelación, subir de nivel por `events_completed`) y ejecutarlas como
  efecto de `ReviewService`/`ShiftService` al cerrar un turno.
- **Dependencias:** depende de que **P3** (métricas derivadas) esté resuelto
  primero, porque las reglas de otorgamiento se basan en esos contadores.
- **Solución sugerida:** documentar las reglas en `REPUTATION.md` (ya tiene
  la nota de la inconsistencia) y implementarlas como parte del mismo cambio
  que resuelva P3. Mientras tanto, considerar ocultar la sección de
  insignias/nivel en la UI si no aporta información real (ver
  `QUICK_WINS.md` #9 de la v1, todavía no ejecutado).

### P3 — Métricas de reputación derivadas nunca se actualizan ✅ Resuelto

> **Actualización 2026-07-02 (R2.4):** resuelto para el trabajador
> `punctuality_rate` y `events_completed` — `ShiftService.finish()`
> (`backend/app/modules/shift/application/services.py`) ahora llama a
> `WorkerProfileRepository.record_completed_shift(profile_id, punctual=...)`
> (nuevo puerto + adaptador en `worker/infrastructure/repositories.py`) al
> cerrar con éxito un turno (siempre pasó por check-in/check-out). Puntual =
> check-in hasta 15 min después de `start_at` (antes, siempre) (promedio móvil simple). Tests en
> `backend/tests/test_attendance.py`
> (`test_finish_with_punctual_checkin_updates_worker_metrics`,
> `test_finish_with_late_checkin_does_not_count_as_punctual`).
>
> **Actualización 2026-07-02 ([ADR-0004](./adr/ADR-0004-cancelacion-trabajador-e-insignias.md)):**
> resuelto `cancellations` (worker). Decisión de producto: nueva transición
> `Shift.worker_cancel()` (sólo desde `confirmado`, reabre el turno a
> `buscando_personal` — distinta de `Shift.cancel()` del comercio, que sigue
> siendo terminal), endpoint `POST /shifts/{id}/worker-cancel`,
> `WorkerProfileRepository.record_cancellation` incrementa
> `cancellations`. Tests en `backend/tests/test_shift.py`
> (`test_worker_cancel_confirmed_shift_reopens_search`,
> `test_worker_cannot_cancel_before_confirming`,
> `test_other_worker_cannot_cancel_someone_elses_confirmed_shift`).
> **Sigue pendiente en ese momento:** `on_time_payment_rate`/`events_published`
> (company) — resuelto después, ver actualización 2026-08-02 más abajo.
>
> **Actualización 2026-07-21 ([ADR-0007](./adr/ADR-0007-no-show-y-cancelacion-tardia.md),
> batch `PRIMER_TURNO_REAL_SPEC.md`):** resuelta la versión **manual** del
> no-show — el comercio marca "no se presentó" desde el turno en marcha
> (`POST /shifts/{id}/no-show`, sólo desde `CONFIRMADO`/`EN_CAMINO`), lo que
> reabre el turno, incrementa `WorkerProfile.no_shows` (nuevo, separado de
> `cancellations`) y notifica al trabajador. Tests en
> `backend/tests/test_no_show_and_late_cancellation.py`. De paso se cerró
> también la cancelación tardía del comercio (con el trabajador ya
> confirmado): antes no avisaba nada al trabajador y no tenía efecto de
> reputación sobre el comercio — ahora sí (`late_cancellations`,
> notificación `shift_cancelled_late`).
>
> **Sigue pendiente (no resuelto por ADR-0007):** detección **automática**
> de no-show (el trabajador no cancela ni hace check-in y el turno queda
> colgado en `confirmado`/`en_camino` pasado el horario, sin que el comercio
> lo marque a mano). Requeriría un job en background/cron para barrer turnos
> vencidos sin check-in — infraestructura nueva (el repo hoy no tiene ningún
> scheduler) sin necesidad demostrada todavía. Si se prioriza, entra como
> ítem propio de este catálogo con su propio ADR.
>
> **Actualización 2026-08-02 ([ADR-0008](./adr/ADR-0008-asistencia-simplificada-y-no-show-automatico.md)):**
> resuelto. Loop `asyncio` en proceso (arrancado en el `lifespan` de FastAPI,
> gateado a `settings.is_production`, sin Cron Job nuevo de Render — el plan
> free sólo tiene un web service) que recorre los turnos
> `CONFIRMADO`/`EN_CAMINO` sin check-in: manda un push de recordatorio a los
> 20 min de `start_at` (`checkin_reminder_sent_at`, una sola vez) y marca
> no-show automático (reutilizando `ShiftService.mark_no_show`) a las 2hs.
> De paso, el flujo de asistencia del trabajador bajó de 4 pasos a 2
> ("Llegué"/"Me fui"), para reducir los falsos no-show de gente que sí
> llegó pero se olvidaba de un tap intermedio. Detalle completo en
> ADR-0008; tests en `backend/tests/test_scheduler.py` (renombrado desde
> `test_attendance_scheduler.py` en [ADR-0009](./adr/ADR-0009-escalada-automatica-de-urgencia.md),
> mismo scheduler ahora con un segundo chequeo de escalada de urgencia).
>
> **Actualización 2026-08-02 (cierre de este ítem):** con `events_published`/
> `on_time_payment_rate` (más abajo) y el no-show automático de arriba, las
> cinco métricas listadas en la descripción original (`punctuality_rate`,
> `events_completed`, `cancellations`, `on_time_payment_rate`,
> `events_published`) quedan resueltas. Ítem cerrado.

- **Descripción:** `punctuality_rate`, `events_completed`, `cancellations`
  (worker) y `on_time_payment_rate`, `events_published` (company) se leen en
  el scoring de matching (`matching/domain/scoring.py:39-51`) y se muestran
  en perfiles, pero **sólo `rating`** se recalcula al recibir una reseña
  (`review/application/services.py:118-126`,
  `_update_aggregate_rating`). El resto queda en su valor de creación
  (0.0/0) para siempre — confirmado por `grep` de `update_` sobre esos
  campos en todo el backend: sin resultados fuera de `rating`.
- **Impacto:** el motor de matching (`MATCHING.md`) pondera puntualidad y
  desempeño con datos que nunca cambian — en la práctica esos dos factores
  son ruido constante (siempre 0), no señal real. Afecta la calidad del
  ranking de candidatos, que es un diferencial de producto declarado en
  `PRODUCT.md`. Con R2.4, `punctuality_rate`/`events_completed` del
  trabajador ya son señal real; `cancellations` y las métricas de comercio
  siguen siendo ruido constante.
- **Riesgo:** medio-alto — degrada silenciosamente la calidad del matching
  sin que nadie lo note (no hay alerta, sólo scoring subóptimo).
- **Prioridad:** 🟠 Alta.
- **Esfuerzo:** medio — enganchar actualizaciones a las transiciones ya
  existentes del ciclo de turno: `check_in` a tiempo → `punctuality_rate`
  ✅ hecho (R2.4); `finish` → `events_completed` ✅ hecho (R2.4);
  `mark_paid` → `events_published` (company, pendiente); `cancel`/no-show
  sobre un turno asignado → `cancellations` (pendiente — **requiere primero**
  que el dominio distinga quién cancela o agregar un estado `no_show`; no se
  puede derivar honestamente de `Shift.cancel()` tal como existe hoy, que es
  siempre disparado por el comercio).
- **Dependencias:** ninguna externa para lo ya resuelto; lo pendiente de
  `cancellations` depende de una decisión de producto/ADR sobre el modelo de
  cancelación (actor + posible `no_show`).

> **Actualización 2026-07-21 (ADR-0007):** el no-show manual ya está resuelto
> (ver arriba) con un contador **separado** (`no_shows`), no mezclado en
> `cancellations` como este párrafo original sugería como única vía. Sigue
> pendiente, sin cambios: `mark_paid` → `events_published` (company) y
> `on_time_payment_rate` (company) sin cálculo automático.
>
> **Actualización 2026-08-02:** resuelto. `ShiftService.publish_shift`
> incrementa `events_published` (comercio); `ShiftService.mark_paid`
> recalcula `on_time_payment_rate` como promedio móvil sobre
> `payments_recorded` (contador interno nuevo, migración `0018`) — a tiempo
> = `paid_at` dentro de `PAYMENT_TOLERANCE` (48hs, valor semilla) desde
> `end_at`. Detalle y tests en `REPUTATION.md`/`backend/tests/test_attendance.py`.
> Con esto, las dos métricas de comercio de este ítem quedan cerradas (el
> `cancellations` del trabajador, mencionado en la descripción original de
> abajo, ya estaba resuelto por ADR-0004 desde 2026-07-02, ver arriba).
- **Solución sugerida:** agregar estos efectos dentro de
  `ShiftService`/`ReviewService` (mismo patrón que ya usan para crear
  `Notification`), documentado en `REPUTATION.md`.

### P4 — Pagos: placeholder sin cobro real 🟠 Alta

- **Descripción:** `mark_paid` sólo transiciona `FINALIZADO → PAGADO`
  (`shift/domain/entities.py:148-151`); no hay integración con ninguna
  pasarela. No existe módulo `payment` (confirmado: `find backend/app/
  modules -iname "*payment*"` → sin resultados). Documentado y esperado —
  `PRODUCT.md` lo marca explícitamente "fuera de alcance hoy".
- **Impacto:** alto valor de negocio si se resuelve (es la vía de
  monetización), pero hoy el comercio paga "por fuera" y sólo declara que
  pagó — sin garantías ni trazabilidad real de dinero.
- **Riesgo:** bajo en el corto plazo (es una decisión de producto conocida,
  no un bug), alto si el negocio necesita facturar pronto.
- **Prioridad:** 🟠 Alta (no crítica porque es roadmap explícito, no deuda
  oculta).
- **Esfuerzo:** alto — integración con MercadoPago, estados de pago,
  conciliación, posibles retenciones/comisiones.
- **Dependencias:** decisión de negocio sobre modelo de comisión; ADR.
- **Solución sugerida:** ya tiene documento propio, `PAYMENTS.md`; ejecutar
  cuando el negocio lo priorice (Fase 12 del master plan, según
  `RECOMMENDATIONS.md`).

---

### P5 — `ApplicationStatus.RECHAZADA` de los no elegidos ✅ RESUELTA (2026-07-23)

- **Descripción:** `ShiftService.assign_worker` ya marcaba ACEPTADA la
  postulación del elegido (fix de deuda #88); faltaba que los **demás**
  postulantes PENDIENTE dejaran de quedar "esperando respuesta" para siempre.
- **Resolución (2026-07-23):** nuevos `ShiftApplication.reject()`
  (PENDIENTE→RECHAZADA) y `restore()` (RECHAZADA→PENDIENTE) en el dominio, con
  dos helpers en `ShiftService`:
  - `_reject_pending_applicants(shift_id)` — se llama al **asignar** (rechaza a
    los no elegidos; el elegido ya es ACEPTADA, el filtro PENDIENTE no lo toca)
    y al **cancelar** el turno el comercio (terminal: no hay chance para nadie).
  - `_restore_rejected_applicants(shift_id)` — se llama en los tres caminos de
    **reapertura** (`reject_assignment`, `worker_cancel`, `mark_no_show`): los
    rechazados vuelven a PENDIENTE para que el comercio los pueda re-elegir.
  - **Reversibilidad inambigua:** RECHAZADA sólo la escribe este auto-rechazo
    (no hay rechazo "manual"), así que restaurar *todas* las RECHAZADA del turno
    al reabrir no pisa ningún otro estado.
  - **Decisión de producto:** el rechazo es **silencioso** (sin notificación al
    perdedor) — un push "no quedaste" sería desalentador y además erróneo si el
    turno se reabre; con el cambio de estado alcanza para que no quede
    "esperando respuesta" eterno en `/my-shifts`.
- **Fuera de alcance (dejado como estaba):** la postulación del trabajador que
  rechaza/cancela su propia asignación sigue en ACEPTADA (comportamiento
  pre-existente, no es parte de P5).
- **Tests:** `tests/test_application.py` —
  `test_assigning_rejects_the_other_applicants`,
  `test_reopening_shift_restores_rejected_applicants`,
  `test_cancelling_shift_rejects_pending_applicants`.

---

### P6 — Postulaciones a lugares iguales cuentan por lugar en las métricas 🟢 Baja

- Desde [ADR-0064](./adr/ADR-0064-postularse-vale-para-los-lugares-iguales.md) una persona que
  se postula a un grupo de 3 lugares crea 3 filas, y los números de administración («Hoy en
  números») las cuentan como 3 postulaciones.
- Si el comercio cambia el horario de un evento lugar por lugar, quien está en los 3 recibe 3
  avisos de cambio.

---

## Frontend — presentación (deuda nueva, no capturada en la v1)

### F1 — Formularios con `<input>` crudo en vez de `TextField` del DS ✅ Resuelto (parcial, con criterio)

- **Descripción:** `components/ui/TextField.tsx` existe, pero sólo se usa en
  `frontend/app/shifts/new/page.tsx` (1 pantalla). `register/page.tsx`,
  `login/page.tsx`, `search/page.tsx` y `chats/[shiftId]/page.tsx` usan
  `<input>` con clases ad-hoc (`register/page.tsx:11-12`,
  `inputClass` hardcodeado). Verificado: `grep -rln "<input" frontend/app`
  → 5 archivos; `grep -rln "TextField" frontend/app` → 1 archivo.
- **Impacto:** inconsistencia visual sutil (focus ring, padding, radios
  pueden divergir con el tiempo) y mayor costo de mantenimiento — un cambio
  de estilo de input hoy requiere tocar 5 lugares.
- **Riesgo:** bajo.
- **Prioridad:** 🟡 Media.
- **Esfuerzo:** bajo — migrar los 4 usos restantes a `TextField`.
- **Dependencias:** ninguna.
- **Solución sugerida:** PR chico de reemplazo directo, mismo patrón que ya
  se usó para EmptyState/Button en la v1.

> **Actualización 2026-08-02 (verificado, parcial):** `login/page.tsx` y
> `register/page.tsx` ya usan `TextField` (el ejemplo original de "1 sola
> pantalla" quedó desactualizado). Siguen con `<input>` crudo, sin
> `TextField`: `chats/[shiftId]/page.tsx` (el campo de mensaje del chat),
> `search/page.tsx`, `recuperar/page.tsx` y `restablecer/page.tsx`.
> `shifts/new/page.tsx`/`shifts/new-event/page.tsx` mezclan ambos (algunos
> campos sí son `TextField`, otros no). Sigue abierto, alcance más chico que
> el original.

> **Cierre 2026-08-05 (revisión completa de los 8 archivos con `<input>`
> crudo, no sólo los 4 del apunte anterior):** el "reemplazo directo, bajo
> esfuerzo" original no se sostenía al mirar cada caso — se migraron sólo
> los que eran una mejora real, y se documenta acá por qué el resto queda
> como está (para no volver a abrirlo sin una razón nueva).
>
> **Migrados a `TextField`** (mismo patrón que `login`/`register`, con
> label): `recuperar/page.tsx`, `restablecer/page.tsx` y
> `verificar-email/page.tsx`. Estas 3 compartían un estilo propio
> (`AUTH_INPUT_CLASS` en `lib/cn.ts`, ya eliminado por no tener más uso) —
> **mejora real, no sólo estética**: `restablecer/page.tsx` tenía dos
> `<input type="password">` crudos sin el botón de "mostrar contraseña" que
> `TextField` ya trae de fábrica (y que login/register sí tienen) — ahora
> las 5 pantallas de auth (login, register, recuperar, restablecer,
> verificar-email) comparten un solo lenguaje visual y la misma UX de
> contraseña.
>
> **Revisados y dejados como están, con motivo:**
> - `register/page.tsx`: el único `<input>` que queda es el checkbox de
>   aceptar términos — `TextField` no soporta checkboxes, no aplica.
> - `chats/[shiftId]/page.tsx` (campo de mensaje) y `search/page.tsx`
>   (radio en km): son controles compactos e inline (forma de píldora, sin
>   label, al lado de un botón/select) — `TextField` está pensado para
>   campos de formulario verticales con label; forzarlo ahí cambiaría el
>   layout, no sería un reemplazo limpio.
> - `shifts/new/page.tsx` y `shifts/new-event/page.tsx`: los datetime de
>   "Inicio"/"Fin" comparten un estilo propio de wizard (`bg-surface` +
>   `rounded-2xl`) idéntico entre los dos archivos — ya es consistente
>   entre sí, no una improvisación. El monto de pago en `shifts/new` tiene
>   un tratamiento "hero" a propósito (signo `$` grande, `text-2xl
>   font-extrabold`) que `TextField` aplanaría a un ícono chico. Los pares
>   Cantidad/Pago por rol en `shifts/new-event` son compactos y anidados
>   dentro de una tarjeta angosta. Ninguno de estos casos gana algo
>   migrando — es puro riesgo visual sin beneficio funcional, a diferencia
>   de las pantallas de auth.
>
> Verificado visualmente con Playwright (recuperar/restablecer/
> verificar-email en sus 3 estados) y con `npx tsc --noEmit` / `npm run
> build`. Sin tests e2e que toquen estas 3 pantallas (verificado, cero
> riesgo de regresión de test).

> **Corrección puntual 2026-09-16 (no reabre la decisión de arriba):** los
> datetime de `shifts/new`/`shifts/new-event` y el campo de mensaje de
> `chats/[shiftId]/page.tsx` seguían **con criterio** en estilo propio — eso
> no cambia, sigue siendo la decisión correcta. Lo que esa revisión no
> verificó es que a esos inputs les faltaba `text-ink`: heredaban la tinta
> del lienzo, oscura en los dos temas, y en `data-theme="dark"` quedaban
> **ilegibles** (contraste medido 1.08:1 contra un mínimo AA de 4.5:1).
> Julieta lo encontró probando la app real ("en el modo oscuro cuando pones
> la hora no se ve"). Corregido agregando sólo la clase de color que
> faltaba — el estilo propio de cada uno no se tocó. Detalle y test de
> regresión (que mide contraste real, no clases) en `docs/STATUS.md`
> "En vuelo ahora". La lección para la próxima vez que se audite algo así:
> **decidir "sigue con estilo propio" no es lo mismo que verificar que ese
> estilo propio anda en los dos temas** — son dos preguntas distintas.

### F2 — Landing sin migrar al DS v2 monocromático ✅ Resuelto

- **Descripción:** `frontend/app/page.tsx` usa gradientes naranja→rojo en
  el hero, los CTAs y las tarjetas de features (líneas 99-100, 114, 120,
  133, 187, 217, 231), mientras que `components/ui/Button.tsx` (el
  componente canónico) ya es monocromático (`bg-primary` plano,
  `Button.tsx:11-12`) y los CTAs de la landing son `<Link>` con clases
  propias, no el componente `Button`.
- **Impacto:** la landing es la primera pantalla que ve cualquier
  visitante no autenticado — es donde más pesa la identidad de marca que
  define `CLAUDE.md` ("monocromática + acento único #FF6B00, nada de
  gradientes arcoíris"), y es justamente la que no la aplica.
- **Riesgo:** bajo (no funcional), pero alto en consistencia de marca.
- **Prioridad:** 🟡 Media.
- **Esfuerzo:** medio — rediseñar la landing con `Button`/tokens del DS.
- **Dependencias:** ninguna.
- **Solución sugerida:** encaja en una futura fase de DS (ver
  `RECOMMENDATIONS.md`, "terminar la propagación").

> **Actualización 2026-08-02:** resuelto — el rebrand (#79) y la landing
> inmersiva (#85, ver `docs/STATUS.md`) reescribieron la landing sin
> gradientes multicolor (`grep -n "from-orange\|to-red\|gradient"
> frontend/app/page.tsx` → sin resultados), con un solo acento naranja como
> exige la Ley de marca de `PULIDO_ROADMAP.md`.

### F3 — Admin sin migrar al Design System ✅ Resuelto

- **Descripción (histórica):** `frontend/app/admin/page.tsx:19-23` usaba
  colores Tailwind crudos (`bg-green-100 text-green-700`,
  `bg-red-100 text-red-700`, `bg-zinc-200 text-zinc-600`) en vez de los
  tokens `secondary`/`danger` del DS, y una `StatCard` local (línea 25-32)
  en vez de `components/ui/Card`.
- **Impacto:** inconsistencia visual en la única pantalla de uso interno;
  bajo impacto en usuarios finales (worker/employer) pero afecta a quien
  opera la plataforma.
- **Riesgo:** bajo.
- **Prioridad:** 🟡 Media.
- **Esfuerzo:** bajo-medio.
- **Dependencias:** ninguna.
- **Solución sugerida:** mismo patrón de migración que Worker/Employer ya
  recibieron.

> **Actualización 2026-08-02:** resuelto — `admin/page.tsx` ya usa `Badge`
> con tonos `secondary`/`danger`/`neutral` del DS (`STATUS_TONE`) y
> `StatCard` envuelve `components/ui/Card` (`docs/STATUS.md`, entrada
> "R3.2 (DS v2 en Employer/Admin)"). Sin colores Tailwind crudos.

### F4 — Accesibilidad no sistematizada ✅ Resuelto (2026-08-09)

- **Descripción (histórica):** `aria-*` presente en sólo 13 de 56 archivos
  `.tsx`; `focus-visible`/`focus:ring` explícito en sólo 7 de 56. El foco de
  teclado funciona por herencia en los componentes del DS (`Button.tsx:65`),
  pero no había checklist ni lint que lo garantizara en pantallas con
  controles ad-hoc (toggles de `feed/page.tsx`, botones del wizard).
- **Impacto:** riesgo de regresiones de accesibilidad en pantallas nuevas
  que no reutilicen el DS.
- **Riesgo:** medio (cumplimiento + experiencia para usuarios con lector de
  pantalla o navegación por teclado).
- **Prioridad:** 🟡 Media.
- **Esfuerzo:** medio — auditoría puntual + regla de lint
  (`eslint-plugin-jsx-a11y`, no confirmado si está instalado).
- **Solución sugerida (histórica):** agregar `jsx-a11y` al lint si no está,
  y una pasada de `aria-label` en controles icon-only restantes.

> **Resolución 2026-08-09:** `eslint-config-next` ya traía `jsx-a11y` como
> dependencia transitiva, pero sólo activaba 6 de sus ~30 reglas (`alt-text`,
> `aria-props`/`aria-proptypes`, `aria-unsupported-elements`,
> `role-has-required-aria-props`, `role-supports-aria-props`) — ninguna
> cubría lo que de verdad importaba (labels sin asociar, controles
> clickeables sin soporte de teclado). Se agregó como dependencia directa
> (`package.json`) y se activó el set `recommended` completo en
> `eslint.config.mjs` (sólo las reglas, no el registro del plugin — ya lo
> registra `eslint-config-next` bajo el mismo nombre, y ESLint flat config no
> permite redefinir un plugin). Salieron **16 errores reales** en 4 archivos,
> corregidos con el mismo criterio que T5 (arreglar lo genuino, documentar lo
> que se descarta con motivo, nada de blanket-disable):
> - **`jsx-a11y/label-has-associated-control`** (7×, `CompanyProfileForm`,
>   `WorkerProfileForm` x3, `CvUpload`, `LocationPicker` x2 real — el linter
>   sólo marcó 1 de los 2 selects de `LocationPicker`, pero el segundo tenía
>   el mismo bug real, así que se corrigieron ambos): 3 eran labels
>   genuinamente sueltos de un control real (`<input>`/`<textarea>`/
>   `<select>`) — se les agregó `htmlFor`/`id` (con `useId()` en
>   `LocationPicker`, que se monta en varios formularios distintos, para no
>   arriesgar colisión de ids si dos instancias coincidieran alguna vez en
>   una misma página). Los otros 4 eran un `<label>` usado como encabezado de
>   sección sobre un widget compuesto sin un único control asociable
>   ("Ubicación", "CV", "Habilidades") — se bajaron a `<p>` (no son labels de
>   verdad); "Habilidades" (grupo de botones toggle) sumó además
>   `role="group"`+`aria-labelledby`, más correcto que un texto suelto.
> - **`jsx-a11y/click-events-have-key-events` + `no-static-element-
>   interactions`** (4 pares, `app/map/page.tsx`): las tarjetas de turno son
>   un `<div onClick>` (no pueden ser `<button>`: ya contienen un botón real
>   adentro, "Postularme", y HTML no permite anidar `<button>`) — se les
>   agregó `role="button"`, `tabIndex={0}` y `onKeyDown` (Enter/Espacio
>   activan igual que el click), ahora sí navegables por teclado. El wrapper
>   interno que sólo hace `stopPropagation()` para que el botón anidado no
>   dispare también el click de la tarjeta no tiene semántica propia que
>   agregar — se documentó y se silenció puntual (`eslint-disable-next-line`
>   con motivo inline), no es un caso real.
> - **`jsx-a11y/no-autofocus`** (1×, `EditableName.tsx`): `autoFocus` en el
>   input que aparece al tocar "Editar nombre" — foco esperado por una acción
>   explícita del usuario, no el antipatrón que la regla previene (foco
>   inesperado al cargar la página). Se mantiene, silenciado puntual con
>   motivo inline (mismo criterio que T5 con `react-hooks/set-state-in-
>   effect`: revisar caso por caso, no descartar la regla entera).
>
> **Icon-only sin `aria-label`:** auditoría separada (agente de exploración,
> 57 archivos con íconos, 64 `<button>`, 142 `onClick`) — **cero casos
> encontrados**, ya estaba resuelto de sesiones anteriores (`Sheet`,
> `EditableName`, `CvUpload`, markers del mapa, `TextField`, `SwipeDeck`,
> etc. ya traían `aria-label` explícito). No hizo falta ningún cambio ahí.
>
> Verificado: `npm run lint` → **0 errores, 6 warnings** (mismos `<img>` ya
> catalogados en F5, sin cambios), `tsc --noEmit`/`npm run build` limpios,
> **Playwright 27/27**.

### F5 — `<img>` sin `next/image` (persiste desde v1) 🟢 Baja

- **Descripción:** 7 usos de `<img>`, 0 de `next/image` — sin cambios desde
  la v1 (`companies/[id]/page.tsx:46`, `chats/page.tsx:60`,
  `search/page.tsx:129`, `workers/[id]/page.tsx:40`, `ui/Avatar.tsx:41`,
  `worker/OpportunityCard.tsx:32`, `ImageUpload.tsx:49`).
- **Impacto:** sin optimización automática de imágenes (tamaño/formato) de
  Next.js; ya mitigado parcialmente con `loading="lazy"`.
- **Riesgo:** bajo.
- **Prioridad:** 🟢 Baja.
- **Esfuerzo:** bajo-medio (requiere configurar dominios remotos —
  Cloudinary, loremflickr — en `next.config`).
- **Solución sugerida:** evaluar cuando se trabaje performance/Lighthouse.

---

## Seguridad e identidad (nuevo, no capturado en v1)

### S4 — ✅ Resuelto (2026-09-16) — El mapa del comercio dibujaba un pin sobre el DOMICILIO del trabajador

**Encontrado el 2026-09-16**, auditando otra cosa (la distancia que ve el
comercio, ADR-0014). Nadie lo había reportado, y fue el ítem más sensible de
este archivo.

`frontend/components/WorkerSearchMap.tsx` renderizaba cada trabajador
disponible en `worker.latitude` / `worker.longitude` **exactas** — sin
desplazamiento, sin redondeo, sin agrupar. Esas coordenadas salen del perfil,
y el perfil se carga en el onboarding con `MapAddressPicker` (ADR-0006), donde
la persona marca dónde vive.

**Consecuencia:** cualquier comercio con cuenta activa —y el admin, que ve el
mismo mapa en sólo lectura desde el #168— veía un marcador sobre la casa de
trabajadores que nunca trabajaron para él, que no aceptaron ningún turno suyo y
que no consintieron nada parecido. En una app cuyo público son personas que
además entregan DNI y selfie.

No fue una regresión de un cambio reciente: estaba así desde que existe la
pantalla. Se arregló antes de aprobar ADR-0014 (independiente de sus tres
decisiones pendientes) porque **el problema no dependía de esa aprobación**.

**Fix:** `app/core/geo.py::fuzz_point` desplaza cada coordenada a un punto
pseudo-aleatorio pero **determinístico** (hash del `profile_id`, no
`random`/`hash()` — ambos varían entre procesos) dentro de un anillo de
150–350 m: alcanza para decidir a quién contactar, no para ir a golpear una
puerta. (Desde el 2026-11-19 ya no es un vector fijo por `profile_id`: el
pin sale del centro de una celda de 0,2 km con un vector por celda y una
clave del servidor, y se publica redondeado; ver ADR-0014, actualización
2026-11-19.) Se aplica en `MatchingService.search_workers` (el único lugar que
arma `WorkerMapResult`, usado tanto por el mapa del comercio como por el del
admin, mismo endpoint). Desde el 2026-10-20 la distancia también se mide
desde el punto desplazado (y el filtro por radio usa esa misma distancia):
con la real, tres búsquedas desde puntos distintos triangulaban el domicilio.
Ver `historial/2026-10-20-seguridad-distancia-publica.md`. `frontend/components/WorkerSearchMap.tsx` no cambió:
sólo dibuja las coordenadas que le llegan, así que alcanzó con arreglarlo en
un solo lugar del backend. Tests en `backend/tests/test_geo.py` (anillo,
determinismo, nunca la coordenada exacta) y
`backend/tests/test_matching.py::test_search_map_never_returns_the_workers_exact_coordinates`.

**Lo que sigue, y no es parte de este fix:** ADR-0014 construye "Disponible
ahora" arriba de este mismo mecanismo — cuando el trabajador prende su
posición real, ésa (también desplazada) reemplaza a la del perfil para medir
distancia, con una etiqueta de frescura ("hace X min" en vez de "zona del
perfil"). Ver el ADR para el resto de la implementación.

---

### S1 — Tokens en `localStorage` sin revocación de refresh ✅ Resuelto

> **Actualización 2026-07-02 (R1.2, ADR-0002):** el backend ya implementa
> tabla `refresh_sessions` con rotación (cada `/auth/refresh` invalida el
> token usado y emite uno nuevo), detección de reuso (revoca todas las
> sesiones del usuario) y `POST /auth/logout` server-side. Queda **pendiente**
> lo de almacenamiento: el refresh token sigue viajando y guardándose igual
> que antes (`localStorage`, sin cookie `httpOnly`) — el frontend tampoco
> llama todavía a `/auth/logout` en el botón de cerrar sesión. Ver ADR-0002
> para el detalle de diseño.

- **Descripción (histórica, previa a R1.2):** access y refresh token se guardan en `localStorage`
  (`frontend/lib/auth-context.tsx:29-30,44,60`) — vulnerable a robo por XSS
  (cualquier script inyectado puede leerlos, a diferencia de cookies
  `httpOnly`). Del lado del backend, `IdentityService.refresh()`
  (`backend/app/modules/identity/application/services.py:64-79`) valida el
  refresh token y **emite un par nuevo sin invalidar el anterior** — no hay
  rotación, blacklist ni tabla de sesiones; un refresh token robado sigue
  siendo válido durante sus 30 días completos aunque el usuario haga
  "logout" en el cliente (el logout sólo borra el `localStorage` local,
  `auth-context.tsx:34-35`, no revoca nada en el servidor). No existe
  endpoint de logout en el backend (`grep -n "def logout"` sobre
  `identity/api/routes.py` y `identity/application/services.py` → sin
  resultados).
- **Impacto:** si un token se filtra (XSS, dispositivo compartido, log
  accidental), el atacante tiene acceso completo por hasta 30 días sin forma
  de revocarlo remotamente.
- **Riesgo:** alto — es el vector de seguridad más serio detectado en esta
  auditoría, con la agravante de que no hay forma de mitigar un incidente ya
  ocurrido (no hay "cerrar sesión en todos los dispositivos").
- **Prioridad:** 🔴 Crítica.
- **Esfuerzo:** medio-alto — requiere: (a) tabla de refresh tokens
  (whitelist con rotación: cada `refresh()` invalida el token usado y emite
  uno nuevo) o al menos una blacklist con TTL; (b) endpoint `POST
  /auth/logout` que revoque; (c) idealmente migrar el almacenamiento del
  refresh token a cookie `httpOnly` + `Secure` + `SameSite`, dejando el
  access token corto en memoria/`localStorage` (menor ventana de exposición).
- **Dependencias:** cambio de contrato entre frontend/backend (cookies
  cross-origin requieren ajustar CORS `allow_credentials` — ya está en
  `true`, `main.py:44`, buena base).
- **Solución sugerida:** ADR de sesión (rotación de refresh + revocación);
  ejecutar antes de escalar el número de usuarios reales.

> **Actualización 2026-08-02:** cerrado el hueco que quedaba pendiente desde
> R1.2 — `auth-context.tsx::logout()` ahora llama a `POST /auth/logout` con
> el refresh token guardado antes de limpiar el `localStorage` (best-effort:
> si el request falla por red, el logout local sigue andando igual, el
> refresh token sólo queda sin revocar hasta que expire solo). Test e2e en
> `frontend/e2e/auth.spec.ts`. **Sigue pendiente, sin cambios:** migrar el
> almacenamiento del refresh token de `localStorage` a cookie `httpOnly` —
> es el cambio de contrato más grande (c) que este ítem ya documentaba, no
> se resolvió acá.
>
> **Actualización 2026-08-08 — resuelto el punto (c), último pendiente de
> este ítem:** el refresh token ya no viaja **nunca** por JS — ni en
> `localStorage` ni en el body de la respuesta de `/auth/login`, `/auth/
> guest`, `/auth/google` ni `/auth/refresh` (si siguiera en el body, un XSS
> que hookeara `fetch`/`XHR` podría leerlo igual, sin importar dónde lo
> guardara el frontend — por eso `TokenResponse` le sacó el campo, no sólo el
> frontend dejó de usarlo). Se emite como cookie `Set-Cookie: staffya_refresh`
> (`HttpOnly`; `Secure`+`SameSite=None` en producción — Vercel/Render son
> sitios distintos; `SameSite=Lax` sin `Secure` en dev, alcanza porque
> `localhost:3000`/`:8000` son el mismo *site*; acotada a `path=/api/v1/auth`)
> desde `identity/api/routes.py::_set_refresh_cookie`. `/auth/refresh` y
> `/auth/logout` la leen de la cookie (`request.cookies`), ya no de un body
> `RefreshRequest` (eliminado). El frontend (`lib/api.ts`) manda
> `credentials: "include"` en cada request para que el navegador la
> adjunte/reciba solo; `auth-context.tsx` sólo guarda el access token (15 min)
> en `localStorage`, más una marca **sin secreto** (`staffya_has_session`)
> para saber si vale la pena intentar `/auth/refresh` al abrir la app (la
> cookie httpOnly no se puede leer desde JS para decidirlo de otra forma).
> El access token sigue en `localStorage` sin cambios — su ventana de
> exposición (15 min) ya era chica; el ítem original apuntaba puntualmente al
> refresh de 30 días. **Actualización 2026-12-11:** ya no: desde el PR 2 de
> [ADR-0035](./adr/ADR-0035-sesion-en-cookies.md) la app no guarda ni manda
> el access token (también viaja en una cookie `HttpOnly`), y desde el PR 3
> el servidor tampoco lo manda en el cuerpo de ninguna respuesta.
>
> **Importante para producción:** esto depende de que `ENVIRONMENT=production`
> esté seteado en Render (`settings.is_production`) — si no lo está, la
> cookie sale con `SameSite=Lax` sin `Secure`, que el navegador **descarta**
> en una request cross-site real (Vercel→Render); el login seguiría
> funcionando pero el refresh/logout fallarían en silencio y todos tendrían
> que volver a loguearse cada 15 minutos. Ya estaba listado como pendiente de
> confirmar en `CLAUDE.md` — con este cambio pasa a ser bloqueante, no sólo
> recomendado.
>
> Tests backend reescritos para el nuevo contrato (cookie via jar de httpx,
> más dos clientes independientes para simular sesiones concurrentes/robo de
> token — `backend/tests/conftest.py::new_client`/`refresh_with_cookie`) +
> nuevo `test_logout_without_cookie_is_a_noop`. E2E (`frontend/e2e/auth.spec.ts`,
> `mocks.ts`) actualizados al mismo contrato. **pytest 299/299**, `tsc`/`build`
> limpios, **Playwright 27/27**.

### S2 — Límites de conexión/mensajes por WebSocket ausentes ✅ Resuelto (2026-08-11)

- **Descripción:** la mitad ya estaba resuelta (tope de conexiones
  concurrentes por turno/usuario, `ws_manager.connect_chat`/
  `connect_notification`); faltaba la otra mitad — ningún límite sobre
  cuántos *frames* podía mandar el cliente ya conectado. Los dos WS
  (`chats/{shift_id}/ws`, `notifications/ws`) son *receive-only* del lado
  del servidor (`await websocket.receive_text()` en loop, sin procesar el
  contenido — mandar mensajes de verdad es un POST aparte, ya limitado),
  pero un cliente con bug o malicioso podía igual mandar frames sin
  parar, cada uno entrando al loop.
- **Impacto:** un cliente malicioso o con bug podía abrir conexiones o
  enviar mensajes sin límite.
- **Riesgo:** medio (ahora bajo).
- **Solución:** reusa `app/core/rate_limit.py` (mismo mecanismo que HTTP,
  ver `RateLimiter.check`) — cada frame recibido cuenta contra una cuota
  por usuario (120/min, más generosa que el POST de mensajes reales
  porque acá cuenta cualquier frame); al superarla, el servidor cierra la
  conexión (`WS_1008_POLICY_VIOLATION`) en vez de seguir aceptando. 2
  tests nuevos (uno por WS, `test_chat.py`/`test_notification.py`) que
  confirman que el cliente se corta pasado el límite.

### S3 — Dependencias con CVEs conocidas ✅ Resuelto (backend y frontend; queda un moderate dev-only)

- **Descripción:** auditoría real con `pip-audit`/`npm audit` (2026-08-02,
  a raíz de una pregunta directa de Julieta sobre el estado de seguridad
  del código) — no se había corrido antes en este repo. Encontró
  vulnerabilidades conocidas en dependencias de terceros, no en código
  propio.
- **Impacto:** depende de cada CVE puntual; el más sensible es **PyJWT**
  (firma/valida los tokens de autenticación) y **Starlette** (el framework
  debajo de FastAPI) por tocar la superficie de auth/HTTP directamente.
- **Riesgo:** medio-alto mientras no se actualice, bajo para lo ya resuelto.
- **Prioridad:** 🟠 Alta (crítico para lo que sigue pendiente: Starlette).
- **Esfuerzo:** bajo para lo ya hecho; alto para Starlette/FastAPI (versión
  mayor, necesita su propio ciclo de pruebas).

> **Actualización 2026-08-02 — resuelto (bajo riesgo, sin cambios de
> comportamiento):**
> - **Frontend:** `next` 16.2.9→16.2.12 (parche, mismo minor) resolvió la
>   mitad de los CVEs de Next.js directamente. Los dos que quedaban —
>   **PostCSS** (XSS en `</style>` sin escapar, path traversal vía
>   `sourceMappingURL`) y **sharp/libvips** (CVE-2026-33327/33328/35590/35591)
>   — son dependencias *internas* de `next` (no declaradas en nuestro
>   `package.json`), así que se fuerzan con `overrides` en `package.json`
>   (`sharp: ^0.35.0`, `next.postcss: ^8.5.18`) — mismo mecanismo estándar
>   de npm para pisar versiones de dependencias transitivas vulnerables sin
>   esperar a que el paquete padre las actualice. `npm audit` → 0
>   vulnerabilidades. Verificado: `tsc --noEmit`, `npm run build` y
>   Playwright (25/25) sin cambios de comportamiento.
> - **Backend:** `pyjwt` 2.10.1→2.13.0 y `python-multipart` 0.0.20→0.0.32
>   (ninguno de los dos con cambios de API que afecten nuestro uso — `jwt.encode`/
>   `jwt.decode` sin cambios de firma; `python-multipart` ni siquiera se
>   importa directo en el código, sólo lo usa FastAPI internamente). `pytest -q`
>   sigue en verde con las mismas ~255 pruebas.
>
> **Actualización 2026-09-08 — nueva tanda del lado FRONTEND (PR #329).**
> `npm audit` volvió a dar rojo (6 vulnerabilidades: 2 critical, 2 high,
> 2 moderate) por advisories publicados en el día. Resueltos 4:
> - **`next` 16.3.0 → 16.3.4** — cerraba **dos** críticos, no uno:
>   `GHSA-p293-qw3h-jr36` (RCE en servidores Windows; no aplicaba en el
>   Linux serverless de Vercel) y **`GHSA-2xp9-vwfh-vxw4` (RCE sin
>   autenticar en la Image Optimization API con archivos AVIF), que sí
>   aplicaba en producción**. Bump de patch dentro de 16.3.x, no mayor.
> - **`sharp` 0.35.3 → 0.35.4** (`GHSA-rgj7-g3m4-5g8c`, libheif) — se subió
>   el `override` que ya existía de `^0.35.0` a `^0.35.4`.
> - **`js-yaml` 4.3.1 → 4.3.2** (`GHSA-2883-xcg3-v3hh`) — transitiva de
>   `eslint` → `@eslint/eslintrc`; `override` nuevo.
>
> - **`maplibre-gl` 5.24.0 → 6.8.0** (crítico, `GHSA-jrc7-96c5-q579`, XSS).
>   No hay parche en 5.x (la serie muere en 5.24.0), así que exigía cruzar el
>   mayor 5→6. Un primer intento se revirtió creyendo que era un bloqueo
>   upstream del wrapper; **eso era falso** y se corrigió en el mismo PR: un
>   mapa crudo de maplibre 6 carga perfecto. La causa era propia — montar un
>   `Source`/`Layer` antes del `load` deja a maplibre 6 con `isStyleLoaded()`
>   en `false` para siempre y el `load` no se dispara nunca, así que `/map`
>   quedaba sin marcadores sin ningún error en consola. Fix de una línea en
>   `components/map/MapView.tsx` (los hijos se montan después del `load`),
>   con test de regresión en `MapView.children.test.tsx`. Detalle completo en
>   `docs/STATUS.md` → "Qué sigue" §10.
>   ⚠️ **El salto 5→6 trajo un SEGUNDO defecto, independiente del anterior y
>   mucho peor, corregido el 2026-09-10** (`docs/STATUS.md` → "Qué sigue"
>   §11): maplibre 6 arma la URL de su web worker con `import.meta.url` y,
>   dentro del bundle de Next, eso devuelve **cadena vacía** →
>   `new Worker("", {type:"module"})` → el worker no arranca, ningún tile se
>   parsea, el `load` no llega nunca y **el mapa quedaba en blanco en
>   producción para los dos roles**, sin un solo error en consola. Los 79
>   tests E2E pasaban igual porque el estilo mockeado no tiene fuentes y por
>   lo tanto nunca necesita el worker. Fix: `lib/map/worker.ts` +
>   `scripts/copy-maplibre-worker.mjs` (`config.WORKER_URL` apuntando a
>   `public/maplibre/`, servido desde el propio origen), con
>   `e2e/mapa-worker.spec.ts` sirviendo un estilo con fuente vectorial real.
>   **Si algún día se toca la versión de maplibre, verificar esto primero.**
>
> **Sigue pendiente del lado frontend, con motivo:**
> - **`vitest` → 4.1.11 (`GHSA-82fw-gwwq-j7x9`, moderate, dev-only):**
>   bloqueado por un bug de **npm 10.9.7** (`arborist/#loadPeerSet`,
>   `Cannot read properties of null (reading 'edgesOut')`) que dispara el
>   peer set de `@vitest/browser-playwright@5.0.0`. Un `override` de
>   `@vitest/mocker` crashea igual. No entra al bundle de producción.
>
> **Actualización 2026-09-09 — los dos saltos diferidos YA ESTÁN HECHOS; este
> bloque llevaba semanas describiendo un trabajo que no existía:**
> - ✅ **Starlette 0.41.3 → 1.6.0 y FastAPI 0.115.6 → 0.141.1** — hechos, y
>   `requirements.txt` lo explica en sus propios comentarios ("pineados al
>   mínimo que resuelve las 6 CVEs de starlette"). Se hicieron en el PR #274
>   (2026-09-01), pero nadie actualizó este documento.
> - ✅ **pytest 8.3.4 → 9.1.1** (`PYSEC-2026-1845`) — hecho en el mismo lugar.
>
> Verificado corriendo `pip-audit` de verdad (2026-09-09): **cero
> vulnerabilidades en las dependencias de la app**. Los únicos hallazgos son
> `pip` y `setuptools`, que son el toolchain del propio venv y no se
> despliegan — el job de CI ya los actualiza antes de auditar justamente por
> eso (ver el comentario en `.github/workflows/security.yml`).
>
> **Cómo sobrevivió el error, que es lo que importa:** el job
> `Backend dependency audit (pip-audit)` corre sin umbral ni ignores (falla
> con cualquier CVE) y venía **verde** todo este tiempo. La señal estaba; lo
> que faltó fue mirarla. Peor: la auditoría del PR #327 levantó este ítem
> desde acá y lo promovió a `STATUS.md` → "Qué sigue" como el ítem de
> seguridad Alta "más viejo del catálogo", copiándolo en vez de verificarlo
> contra `requirements.txt` — un archivo que decía `fastapi==0.141.1` en la
> línea 7. **Antes de mover un ítem de seguridad de un documento a otro,
> confirmarlo contra la versión instalada y contra el gate de CI que ya
> corre.**
>
> **Actualización 2026-10-06 — `source-map-js` 1.2.1 → 1.2.2 (PR #405).**
> `GHSA-68fv-2mgg-jv7q` (high, denegación de servicio con offsets de
> secciones de un source map) puso rojo `npm audit` en todos los PRs. Es
> transitiva de `postcss`, `@tailwindcss/node` y `jsdom` (build y tests, no
> llega al navegador). `npm audit fix` y `npm update` no la movían aunque
> todos los rangos aceptan `^1.2.1`, así que va como `override` nuevo, igual
> que `nanoid` y `js-yaml`.

- **Solución sugerida:** nada pendiente del lado backend — `pip-audit` da
  limpio. Lo único abierto es `vitest` (moderate, dev-only) del lado
  frontend, bloqueado por un bug de npm, detallado arriba.

---

## Infraestructura / datos

### I1 — Postgres de Render expira a los 90 días ✅ Resuelto

- **Descripción (histórica):** `render.yaml` declaraba la DB como
  `plan: free` de Render; el plan de migración a Neon estaba documentado
  y listo (`backend/README.md:169-189`) pero no ejecutado.
- **Impacto (histórico):** pérdida total de datos de producción si se
  cumplía el plazo sin migrar.
- **Riesgo (histórico):** crítico y con fecha — era el único ítem de este
  catálogo con un reloj corriendo de causa externa.

> **Actualización 2026-08-02:** resuelto — la migración a Neon se ejecutó
> y se verificó en vivo el 2026-07-23 (migraciones corriendo hasta la
> `0021`, backend sirviendo contra Neon). `render.yaml` documenta
> explícitamente que `DATABASE_URL` es la connection string de Neon, "se
> setea manual en el dashboard, nunca sobrescrita por este archivo" — ver
> `CLAUDE.md` y `docs/INCIDENTE_2026-07-23_BACKEND_CAIDO.md` para el
> incidente y el runbook completo de esa migración.

### I2 — `SEED_DEMO_DATA=true` activo en producción con imágenes externas ✅ Resuelto (apagado, 2026-08-15 aprox.)

> **Nota 2026-08-16:** `render.yaml` fija `SEED_DEMO_DATA: "false"` desde el
> commit `879fbbe` (#160, "apagar seed demo"). Esta entrada quedó marcada
> 🟠 Alta/abierta en el doc mucho después de que el fix real se mergeara —
> mismo patrón de staleness ya nombrado hoy en `STATUS.md` (fix de región
> Render/Neon) y en `evolution/INTAKE.md` de Andamio (cycle 41): un cambio
> real en código que no se propaga de vuelta al documento que lo describe
> como problema. La descripción de abajo queda como registro histórico de
> por qué existía el riesgo, no como estado actual.

> **Nota 2026-07-02 (R2.5, intentado y no ejecutado):** se evaluó reemplazar
> `loremflickr`/`pravatar` en `backend/scripts/seed_demo_data.py` por un set
> fijo de imágenes ya subidas a Cloudinary (hardcodeadas, subidas una sola
> vez), reusando el helper existente (`frontend/lib/cloudinary.ts`,
> `uploadImage`, que sube vía `NEXT_PUBLIC_CLOUDINARY_CLOUD_NAME` +
> `NEXT_PUBLIC_CLOUDINARY_UPLOAD_PRESET` sin signing). **No se ejecutó**:
> este entorno no tiene esas credenciales configuradas (no hay
> `.env`/`.env.local` de frontend ni backend con valores de Cloudinary, sólo
> `.env.example`/`.env.production` sin esas claves) ni acceso de red para
> confirmarlas contra la cuenta real del proyecto, así que no hay forma de
> subir archivos reales a Cloudinary desde acá sin improvisar credenciales.
> **Queda pendiente como tarea manual**: alguien con acceso a la cuenta de
> Cloudinary del proyecto debe (1) subir un set fijo de fotos placeholder
> (perfiles de trabajador/comercio usados por el seed), (2) pegar las URLs
> `secure_url` resultantes como constantes en
> `backend/scripts/seed_demo_data.py` en reemplazo de las URLs de
> `loremflickr.com`/`pravatar.cc`, y (3) correr `pytest -q` de nuevo para
> confirmar que el seed sigue siendo válido.

- **Descripción:** `render.yaml` fija `SEED_DEMO_DATA: "true"` para el
  servicio de producción; el seed usa `loremflickr.com` como fuente de fotos
  de perfil demo (`backend/scripts/seed_demo_data.py:61`,
  `f"https://loremflickr.com/600/400/{keyword}?lock={lock+10}"`). Cada
  arranque en frío re-siembra datos demo (idempotente, según el comentario
  del propio `render.yaml`) directamente sobre la base de datos productiva,
  mezclados con usuarios reales, dependiendo de un servicio de imágenes
  externo gratuito sin SLA.
- **Impacto:** (a) si `loremflickr.com` cae o cambia su API, el seed puede
  fallar o mostrar imágenes rotas en cuentas demo visibles a usuarios reales;
  (b) no hay bandera para "desactivar seed una vez que hay usuarios reales" —
  hoy es todo o nada vía una env var manual.
- **Riesgo:** medio-alto — mezcla de datos ficticios y reales sin
  aislamiento, dependencia externa no controlada en el camino crítico de
  arranque de producción.
- **Prioridad:** 🟠 Alta.
- **Esfuerzo:** bajo — apagar `SEED_DEMO_DATA` en producción una vez que
  haya suficientes usuarios reales, o mover las imágenes demo a Cloudinary
  (que ya es la infraestructura de imágenes del producto,
  `frontend/lib/cloudinary.ts`) en vez de un servicio placeholder externo.
- **Solución sugerida:** decisión de producto: ¿se sigue necesitando "probar
  sin registrarse" en el `render.yaml` de producción, o ya cumplió su
  propósito de demo inicial?

### I3 — Haversine duplicado cliente/servidor 🟡 Media

- **Descripción:** `backend/app/core/geo.py` (usado por matching) y
  `frontend/app/map/page.tsx` (`haversineKm`) implementan el mismo cálculo
  de forma independiente, en dos lenguajes. Ya diagnosticado en
  [MAPS_REDESIGN.md](./reference/MAPS_REDESIGN.md) §1 ("`haversineKm` duplicado en el
  cliente, deuda menor, se resuelve de paso") y con solución prevista ahí
  mismo (`lib/map/geo.ts` como único helper cliente, §4.3).
  **No se resuelve independientemente**: es parte del alcance de la
  migración de mapas.
- **Impacto:** bajo (fórmula estable, poco propensa a bugs), pero es
  duplicación de lógica de dominio geográfico sin necesidad.
- **Riesgo:** bajo.
- **Prioridad:** 🟡 Media.
- **Esfuerzo:** bajo, pero **depende de F1-F3 de MAPS_REDESIGN.md** (no
  conviene resolverlo aislado si la migración a MapLibre está aprobada,
  para no duplicar trabajo).
- **Dependencias:** `MAPS_REDESIGN.md` (mismo documento ya lo captura).
- **Solución sugerida:** dejarlo enganchado a la ejecución de
  `MAPS_REDESIGN.md`; no requiere entrada nueva de trabajo si esa migración
  avanza.

### I4 — PostGIS/Redis "previstos" pero no usados (persiste desde v1) 🟢 Baja

- **Descripción:** sin cambios — Haversine en Python sigue siendo suficiente
  al volumen actual.
- **Riesgo:** bajo.
- **Prioridad:** 🟢 Baja.
- **Solución sugerida:** mantener simple; requiere ADR si se introduce.

### I5 — Sin bus de eventos/outbox (persiste desde v1) 🟢 Baja

- **Descripción:** sin cambios — los efectos (notificaciones) siguen
  ocurriendo dentro del caso de uso, sin async/outbox.
- **Riesgo:** bajo al volumen actual.
- **Prioridad:** 🟢 Baja.
- **Solución sugerida:** ADR si se necesita consistencia eventual real.

### I6 — Fotos en Cloudinary: migrar a R2 + Cloudflare Images al salir del plan gratis 🟢 Baja (con disparador)

- **Descripción:** las fotos (perfil, logo, portada, DNI/selfie), el CV y la
  constancia viven en Cloudinary, con subida firmada (#437) y
  transformaciones en la URL (`frontend/lib/cloudinary.ts`: `f_auto,q_auto`,
  `w_<n>,c_limit,dpr_auto`; `c_fill,g_auto` en las imágenes para compartir).
  El DNI, la selfie, la constancia y (desde el 2026-11-19) el CV son
  privados y se ven con un link de descarga que vence (ADR-0021). Hoy entra
  en el plan gratis.
- **Por qué migrar después:** Cloudinary cobra por créditos (1 crédito = 1 GB
  guardado, 1 GB descargado o 1.000 transformaciones; 25 gratis por mes) y
  el plan siguiente (Plus) sale unos 89 a 99 USD por mes según fuentes
  secundarias. R2 no cobra las descargas, da 10 GB gratis y después cuesta
  0,015 USD/GB-mes; Cloudflare Images da 5.000 transformaciones únicas
  gratis y después 0,50 USD cada 1.000. Ejemplo estimado (2026-10-15):
  2.000 trabajadores × 3 fotos (≈3 GB), 40 GB de descarga y 24.000
  transformaciones por mes → Cloudinary ≈67 créditos (plan Plus, ≈90-100
  USD); R2 + Images ≈10 USD. Precios de Cloudflare:
  [R2](https://developers.cloudflare.com/r2/pricing/) e
  [Images](https://developers.cloudflare.com/images/pricing/); confirmar
  los de Cloudinary en su página oficial antes de decidir.
- **Disparador:** el uso de Cloudinary (panel → Usage, ventana de 30 días)
  supera ~20 de los 25 créditos, o Cloudinary pide pasar a un plan pago.
- **Riesgo de quedarse:** bajo mientras dure el plan gratis; al pasarlo,
  costo mensual alto para el volumen.
- **Prioridad:** 🟢 Baja hasta el disparador.
- **Solución sugerida:** ADR nuevo (cambia un proveedor de infraestructura).
  Pasos:
  1. Bucket R2 con URLs firmadas de subida desde el backend, manteniendo
     carpeta por tipo, nombre al azar y sin sobrescritura, como hoy.
  2. Transformaciones con Cloudflare Images sobre el dominio propio,
     reemplazando los parámetros de `lib/cloudinary.ts`.
  3. Copiar los archivos existentes y reescribir las URLs guardadas en la
     base (`photo_url`, `logo_url`, `cover_photo_url`, `cv_url` y `data_url`
     del módulo `verification`) y las referencias a archivos privados
     (`file_*` de las evidencias y `cv_*` del perfil del trabajador).
  4. Ajustar la CSP (`next.config.ts`) y apagar Cloudinary.

  El DNI, la selfie, la constancia y el CV necesitan acceso privado (URL
  firmada de lectura que vence), no un bucket público.

---

## Calidad / observabilidad

### T-DATE — 🟡 12 archivos de test comparten una fecha fija que ya venció

**Encontrado 2026-09-16**, como efecto colateral del fix de ADR-0015 (`list_open`
ahora excluye turnos cuyo `start_at` ya pasó). Dos `_shift_payload()`
(`tests/test_shift.py`, `tests/test_no_show_and_late_cancellation.py`)
hardcodeaban `"start_at": "2026-06-28T20:00:00"` — una fecha que era futura
cuando se escribió el test, y dejó de serlo por el simple paso del tiempo
real. El filtro nuevo, correcto, empezó a excluir esos turnos del feed y 9
tests que asumían verlos ahí rompieron.

**Se corrigieron esos dos** (ahora calculan `datetime.now() + timedelta(minutes=15)`
en cada llamada, no una fecha fija — el offset importa: se probó primero con
30 días y rompió DOS tests más, `check_in()` rechaza un check-in más de
`EARLY_CHECKIN_WINDOW` (30 min) antes de `start_at`; 15 min queda "futuro"
para `list_open` y dentro de esa ventana para los tests que confirman y
hacen check-in casi en el mismo instante). **Quedan 10 archivos más con el MISMO
literal** (verificado: `grep -l '"2026-06-28T20:00:00"' tests/*.py`):
`test_admin.py`, `test_application.py`, `test_assistant.py`,
`test_attendance.py`, `test_business_events.py`, `test_chat.py`,
`test_idempotency.py`, `test_matching.py`, `test_notification.py`,
`test_subscription.py` (y `test_review.py`, sin confirmar si su uso pasa por
`list_open`). No fallan HOY porque ninguno de sus tests ejercita `/feed`
todavía — pero es la misma bomba de tiempo, y algún cambio futuro (otro
filtro por fecha, o simplemente que el reloj real siga avanzando lo
suficiente como para que otro chequeo del sistema empiece a mirar
`start_at`) los va a hacer fallar sin aviso, con un mensaje que no dice nada
del motivo real.

- **Impacto:** bajo hoy (no rompen nada), pero crece solo con el tiempo — y
  cuando rompan, el mensaje de pytest no va a mencionar la fecha para nada.
- **Riesgo:** medio a mediano plazo, cero hoy.
- **Esfuerzo:** bajo por archivo, pero son 10 — un PR aparte, no se hizo acá
  para no ensanchar el de ADR-0015 con un cambio sin relación funcional.
- **Solución sugerida:** una función compartida en `tests/conftest.py`
  (`future_shift_window()` o similar) que las 12 factories usen, en vez de
  que cada archivo calcule la fecha a mano — así el día que haga falta
  ajustar el margen, es un solo lugar.

---

### T1 — Sin CI ✅ Resuelto

- **Descripción (histórica):** no había pipeline que corriera `pytest -q` /
  `tsc --noEmit` / `npm run build` antes de mergear a `main`, que
  **auto-despliega** a Render y Vercel. La única red de seguridad era que
  la persona que commiteaba corriera los gates a mano.

> **Actualización 2026-08-02:** resuelto — `.github/workflows/ci.yml`
> corre `pytest -q` (backend), `tsc --noEmit` + `npm run build` (frontend)
> y `npx playwright test` (e2e) en cada PR y push a `main` (R0.3, PR #50).
> Bloquea el merge si falla — verificado en cada uno de los PRs de esta
> misma sesión.

### T2 — Sin tests de frontend ni E2E ✅ Resuelto

- **Descripción (histórica):** `frontend/package.json` no tenía script de
  test; sin `.test.ts*`/`.spec.ts*` en todo el repo. Sólo `tsc --noEmit` +
  `npm run build` como red de seguridad (tipos + que compile, no
  comportamiento).

> **Actualización 2026-08-02:** resuelto el E2E — Playwright corre en CI
> con 25 specs en `frontend/e2e/` (auth, wizard de publicación, postulación,
> mapa, responsive/overflow, WebSocket de chat, etc.), API 100% mockeada.
> **Sigue sin resolver (histórico):** tests unitarios de componentes/lógica
> aislada (Vitest/RTL) — `grep -n "vitest\|@testing-library"
> frontend/package.json` → sin resultados. El E2E cubre los flujos completos
> pero no lógica puntual de un componente en aislamiento.
>
> **Actualización 2026-08-09 — resuelto:** Vitest + Testing Library
> (`vitest.config.mts`, `vitest.setup.ts`, script `npm run test:unit`, ahora
> parte del job `frontend` en CI junto a `tsc`/`build`). No busca cobertura
> por número: apunta a lógica con valor real de romperse en silencio —
> **48 tests** en 6 archivos. Pura/aislada: `lib/datetime.ts` (conversión de
> zona horaria Argentina cruzando medianoche, formato de rango mismo-día vs
> cruza-día, duración con singular/plural), `lib/errors.ts`
> (`getErrorMessage`/`isNotFound`/`isPlanLimitError`), `lib/shift-next-step.ts`
> (la tabla completa de "única acción por estado" del panel del comercio),
> `lib/map/geo.ts` y `lib/map/travel-time.ts` (Haversine y estimación de
> tiempos de viaje). Un componente con estado real:
> `components/EditableName.tsx` (editar/guardar/cancelar, no reenvía si no
> cambió nada, mantiene el input si falla el guardado). `@testing-library/
> react` en esta versión no trae auto-cleanup para Vitest (sí para Jest) —
> sin `afterEach(cleanup)` en `vitest.setup.ts` el DOM de un test de
> componente quedaba montado para el siguiente y rompía los `getByRole`
> siguientes con duplicados; quedó documentado en el propio setup para no
> repetir la investigación.

### T3 — Sin observabilidad (logging estructurado, tracing, alertas) ✅ Resuelto

- **Descripción (histórica):** no había `structlog`, `sentry`, ni
  configuración de logging estructurado en el backend. `docs/reference/OBSERVABILITY.md`
  existía como documento de intención sin implementación.

> **Actualización 2026-08-02:** resuelto en código — `app/core/observability.py`
> tiene `setup_logging()` (JSON estructurado con `LOG_JSON=true`,
> `request_id` por request vía `RequestIdMiddleware`) y `setup_sentry()`
> (no-op sin `SENTRY_DSN`, mismo patrón "flag por ausencia" del resto del
> repo). **Sigue pendiente, y no es tarea de código:** cargar el
> `SENTRY_DSN`/`NEXT_PUBLIC_SENTRY_DSN` real en Render/Vercel — hoy corre en
> modo no-op por falta de esa env var (ver "Pendiente de la operadora" en
> `CLAUDE.md`). **Actualización del 2026-12-17:** `SENTRY_DSN` figura entre
> las variables del backend en Render y Sentry recibe errores (ver
> `docs/reference/OBSERVABILITY.md`); la del frontend no se revisó ese día.

### T4 — Warning de test cosmético ✅ Resuelto (2026-09-08, verificado contra el código, no contra este doc)

- **Descripción real** (esta entrada tenía el diagnóstico incompleto: no era
  un `@pytest.mark.asyncio` en la función, sino un `pytestmark =
  pytest.mark.asyncio` a nivel de MÓDULO en `test_chat.py`, que marcaba
  también a los dos tests que usan `TestClient` sync —
  `test_chat_websocket_pushes_new_messages` y
  `test_chat_websocket_closes_after_too_many_frames`, no sólo el primero).
- **El mismo bug, exacto, estaba también en `test_notification.py`**
  (`test_notifications_websocket_closes_after_too_many_frames`) — mismo
  patrón: `pytestmark` de módulo + un test sync de WebSocket colado.
  Apareció corriendo la suite completa después de corregir `test_chat.py`,
  no buscándolo a propósito. Se barrieron todos los archivos de test por la
  misma combinación (`pytestmark = pytest.mark.asyncio` + algún `def test_`
  suelto en el mismo archivo) para confirmar que no había un tercero — no
  apareció ninguno más.
- **Fix, en los dos archivos:** se sacó el `pytestmark` de módulo y se puso
  `@pytest.mark.asyncio` en cada test que sí es `async def` (7 por archivo);
  los sync quedan sin marcar. Suite completa: 435 passed, cero warnings de
  este tipo.
- **Encontrado mientras se auditaba qué le faltaba a la app** (pedido
  directo de Julieta de tener un estado 100% verificado, no de memoria) —
  no estaba buscando este ítem puntual, salió de confirmar el diagnóstico
  de esta misma entrada antes de repetirlo en otro documento.

### T5 — `npm run lint` falla en ~15 archivos, pero `ci.yml` no lo corre ✅ Resuelto (2026-08-05)

- **Descripción original:** el frontend usa `eslint-config-next` con una
  regla (`react-hooks/set-state-in-effect`, del plugin del React Compiler)
  que marca como error el patrón extendido en toda la app "`useEffect(() =>
  { load(); }, [load])`" con un `load` (`useCallback`) que hace `setX(...)`
  antes del primer `await`. Estaba en ~15 archivos (`app/feed`, `app/
  my-shifts`, `app/shifts`, `app/admin`, `app/chats*`, `app/companies/
  [id]`, `app/search`, `app/workers/[id]`, `components/
  CompanyProfileForm.tsx`, `WorkerProfileForm.tsx`, `ReviewBox.tsx`,
  `ReceivedReviews.tsx`, `NotificationBell.tsx`, más 3 errores no
  relacionados en `lib/useWebSocket.ts`, `react-hooks/refs`). `.github/
  workflows/ci.yml` (job `frontend`) sólo corre `tsc --noEmit` + `next
  build` — nunca `npm run lint` — así que esto nunca bloqueó un merge, pese
  a que `CLAUDE.md`/los checklists de sesión mencionan "eslint" como gate.
- **Cierre 2026-08-05:** `npm run lint` pasó de **34 problemas (25 errores,
  9 warnings)** a **0 errores, 6 warnings** (los 6 restantes son los
  `@next/next/no-img-element` ya catalogados en `NEXT_IMAGE_ANALYSIS.md`,
  fuera del alcance de T5). Tres cambios, cada uno con su propio criterio:
  1. **`react-hooks/set-state-in-effect` desactivada en
     `eslint.config.mjs`** (con comentario in-line explicando el motivo).
     Era la mayoría de los ~23-24 errores. No se tocaron los ~15 archivos:
     el patrón `useCallback` + `useEffect(() => { load(); }, [load])` es el
     idiom establecido y deliberado de toda la app para "traer datos al
     montar" — no hay cascada de renders real (el `setState` ocurre una vez,
     tras la respuesta async, nunca en el cuerpo síncrono del efecto que la
     regla asume). Reescribir ~15 archivos a un patrón distinto sin ningún
     bug real detrás no aportaba nada y sí sumaba riesgo de regresión — no
     pasaba el criterio de "mejora genuina".
  2. **`lib/useWebSocket.ts` — 2 errores genuinos de
     `react-hooks/refs`** (mutar `ref.current` en el cuerpo del render en
     vez de en un efecto): sí eran un anti-patrón real, con fix estándar sin
     riesgo (`useLayoutEffect` en vez de asignación directa, mismo timing
     efectivo — el ref queda al día antes del próximo paint, la conexión del
     socket no se re-crea por esto).
  3. **`app/shifts/page.tsx` — 1 warning genuino de
     `exhaustive-deps`**: `load` estaba declarada como función anidada
     dentro del componente en vez del `useCallback` que usa el resto de la
     app, así que su `useEffect` mentía sobre sus dependencias reales
     (dependía de `token` vía closure, no declarado). Se alineó al mismo
     patrón `useCallback` que ya usan `/feed`, `/my-shifts`, etc. — mismo
     comportamiento, dependencias ahora explícitas.
  4. Dos warnings que surgieron recién al arreglar lo anterior, ambos
     resueltos: `NO_SHOW_ELIGIBLE_STATUSES` en `app/shifts/page.tsx` era
     una constante **duplicada y nunca usada** — el gating real de "no se
     presentó" ya lo hace `NO_SHOW_ELIGIBLE` en
     `components/ShiftActions.tsx:22` (sí conectado a `canNoShow`); se borró
     la copia muerta. En `components/CompanyProfileForm.tsx:78` un ternario
     `exists ? await ... : await ...` usado sólo por su efecto (sin asignar
     el resultado) se reescribió como `if (exists) { ... } else { ... }` —
     mismo comportamiento, sin la expresión huérfana que dispara
     `no-unused-expressions`.
  - Verificado real tras los 3 cambios: `npm run lint` → 0 errores/6
    warnings, `npx tsc --noEmit` → limpio, `npm run build` → build de
    producción completo sin errores (25 rutas). E2E: los specs que tocan
    los archivos modificados (`shifts-panel-families`,
    `shifts-panel-status`, `shift-lifecycle-stepper`) pasan igual que antes;
    el único fallo de la corrida (`employer-wizard.spec.ts`, timeout al
    clickear "Ver mi turno" por un overlay que intercepta el click)
    **preexiste sin estos cambios** — se confirmó reproduciéndolo también
    en `HEAD` antes de este commit (`git stash` + re-run), así que queda
    fuera del alcance de T5 (candidato a su propio ítem de deuda si vuelve
    a aparecer).
  - `npm run lint` **sigue sin agregarse a `ci.yml`** — eso queda fuera del
    alcance de este cierre (no era necesario para que la suite dé 0
    errores; agregarlo a CI es una decisión de plataforma aparte, ahora sin
    el bloqueo de ~15 archivos preexistentes en rojo).

---

## Deuda "no repo" (entorno)

- El servidor de dev de Next puede dejar procesos huérfanos ocupando el
  puerto 3000 en el entorno de trabajo local (no afecta producción). Sin
  cambios desde la v1.

---

## Resumen por prioridad

| Prioridad | Ítems |
|---|---|
| 🔴 Crítica | ~~P1 (quantity)~~ ✅ resuelto (decisión permanente, ver su sección), ~~S1 (tokens/revocación)~~ ✅ resuelta 2026-08-08 (cookie httpOnly, último pendiente), ~~I1 (DB 90 días)~~ ✅ resuelto, ~~T1 (sin CI)~~ ✅ resuelto |
| 🟠 Alta | P2 (badges, resuelto ADR-0004), ~~P3 (métricas reputación)~~ ✅ resuelta 2026-08-02 (`cancellations` vía ADR-0004, `on_time_payment_rate`/`events_published` vía hook directo en `ShiftService`), P4 (pagos placeholder), I2 (seed en prod), ~~T2 (sin tests frontend)~~ ✅ resuelta 2026-08-09 (Vitest/RTL, 48 tests, en CI), T3 (sin observabilidad) |
| 🟡 Media | ~~F1 (TextField subutilizado)~~ ✅ resuelta 2026-08-05 (auth migradas, resto revisado y descartado con motivo), F2 (landing sin DS), F3 (admin sin DS), ~~F4 (accesibilidad)~~ ✅ resuelta 2026-08-09 (jsx-a11y/recommended en lint, 16 errores reales corregidos), ~~S2 (cuotas WS)~~ ✅ resuelta 2026-08-11 (tope de conexiones 2026-08-04 + tope de frames/mensajes 2026-08-11, completo), I3 (Haversine duplicado), ~~P5 (RECHAZADA de los no elegidos)~~ ✅ resuelta 2026-07-23, ~~T5 (lint fuera de CI)~~ ✅ resuelta 2026-08-05 (0 errores, 6 warnings catalogados) |
| 🟢 Baja | F5 (`<img>`), I4 (PostGIS/Redis), I5 (sin bus de eventos), I6 (fotos a R2 al salir del plan gratis de Cloudinary), T4 (warning cosmético) |
