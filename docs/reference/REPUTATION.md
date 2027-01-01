# REPUTATION.md — Reputación (dominio)

> Cómo se construye y usa la confianza en Staffya. Se apoya en
> [Review](../foundation/DOMAIN.md#review--review) y alimenta [MATCHING.md](./MATCHING.md).

## Por qué importa

La reputación es la **moneda del marketplace**: hace que elegir (comercio) y ser
elegido (trabajador) sea seguro, y reemplaza al "boca a boca" informal. Es
bidireccional: comercio y trabajador se califican mutuamente.

## Reseñas (`Review`)

- **Cuándo:** sólo sobre turnos **cerrados** (`finalizado` o `pagado`).
- **Quién:** el comercio y el trabajador **asignado** al turno.
- **Qué:** una calificación de **1 a 5** y un comentario opcional.
- **Unicidad:** una sola reseña por usuario por turno. **Es definitiva (U111):** no se edita ni se borra (no hay endpoint para eso); un segundo intento da 409 «Ya calificaste este turno…», y la pantalla lo avisa antes de enviar.
- **Efecto:** cada reseña **recalcula el rating promedio** del calificado y le
  genera una notificación (`review_received`).

## Métricas de reputación

### Trabajador
- `rating` — promedio de reseñas recibidas (impacta el matching).
- `punctuality_rate` — tasa de puntualidad. **Desde el 2026-12-20
  ([ADR-0047](../adr/ADR-0047-puntualidad-sin-llegada-marcada.md))** es la
  cuenta exacta `punctuality_on_time / punctuality_samples` sobre los turnos
  que **cuentan**: los completados (finalizados o pagados) con la llegada
  marcada (por la persona o por el comercio) o con «¿Llegó a horario?»
  respondido por el comercio al calificar. Se le pregunta cuando no hubo
  llegada marcada o cuando la persona la marcó tarde, y su respuesta
  reemplaza al dato de la llegada. **Un turno sin llegada marcada no
  cuenta**, ni a favor ni en contra. Las pantallas muestran el porcentaje con
  **3 o más** turnos que cuentan (`punctuality_samples`, expuesto por la API);
  antes, «Puntualidad: sin datos todavía», y el orden de candidatos usa un
  valor neutro (1). La migración 0078 lo recalculó una vez desde los turnos.
  Antes era un promedio móvil que se pisaba y un turno sin llegada contaba
  como tarde. Se suma al
  finalizar cada turno (`ShiftService.finish`,
  `backend/app/modules/shift/application/services.py`): puntual = check-in **hasta 5
  minutos después** del horario pactado (`start_at`; puntualidad real, ADR-0008
  act. 2026-11-26: antes eran 15). El margen es para el trámite de marcar, no
  para llegar tarde: llegar antes (la app deja marcar hasta 30 min antes)
  siempre cuenta como puntual. Si la llegada la marcó el comercio («Ya
  llegó», `POST /shifts/{id}/company-check-in`), vale lo que dijo: a horario o
  tarde (`Shift.arrival_on_time`). La regla es la
  función pura `punctuality_of` en
  `backend/app/modules/shift/domain/punctuality.py`. **Quien tomó un turno ya
  empezado** (el reemplazo de un turno reofrecido, U080, o alguien a quien el comercio eligió
  después del inicio: `Shift.taken_after_start`)
  no tiene una hora pactada contra la cual medirlo: el
  turno le suma en `events_completed` y **su puntualidad no se mueve, ni a
  favor ni en contra** (`punctuality_of`, mismo archivo; sin ningún turno que
  cuente, la tasa vale 1 para ordenar candidatos, sin llegadas tarde
  registradas). Si no llega, la
  ausencia sí cuenta. En un turno común que se confirmó después del inicio
  la puntualidad se mide contra `start_at`, como siempre. Hoy `finish()` sólo
  es alcanzable habiendo pasado por check-in y check-out (ver
  `Shift._transition` en `shift/domain/entities.py`); un turno cerrado sin
  llegada sale de datos viejos, y para ése vale la regla del ADR-0047.
- `events_completed` — trabajos completados. **(R2.4)** se incrementa en el
  mismo punto (`ShiftService.finish`), un evento por turno finalizado con
  éxito.
- `cancellations` — cancelaciones. **([ADR-0004](../adr/ADR-0004-cancelacion-trabajador-e-insignias.md))**
  se incrementa cuando el trabajador cancela una asignación ya **confirmada**
  (`POST /shifts/{id}/worker-cancel`,
  `WorkerProfileRepository.record_cancellation`). Distinto de `Shift.cancel()`
  (comercio, terminal) y de `reject_assignment()` (trabajador rechaza antes
  de confirmar, no se cuenta como cancelación).
  **Avisar con tiempo no pesa** ([ADR-0031](../adr/ADR-0031-orden-de-postulantes-y-reconfirmacion.md),
  decisión 1; desde el 2026-11-26 vale siempre, con la reconfirmación
  prendida o apagada):
  si cancela con 24 horas o más antes del inicio, o contestando «No puedo»
  al primer aviso de reconfirmación dentro de las 3 horas, la cancelación
  queda en la postulación («Canceló») pero no suma a este contador
  (`shift/domain/reconfirmacion.py::cancelacion_sin_peso`).
  **Con tope** (2026-11-26): dos avisos sin peso por período de 30 días; desde
  el tercero dentro del período, suma como cualquier cancelación. El período
  arranca con el primer aviso y se renueva solo
  (`worker/domain/avisos.py`, columnas `notice_window_started_at` y
  `notice_cancellations_used` del perfil; no se muestran a nadie). El cartel
  de cancelar ya lo sabe antes de confirmar (`cancel_with_notice`).
- `no_shows` — no presentado. **([ADR-0007](../adr/ADR-0007-no-show-y-cancelacion-tardia.md))**
  se incrementa cuando el **comercio** marca manualmente que el trabajador
  asignado no se presentó a un turno ya confirmado
  (`POST /shifts/{id}/no-show`, sólo alcanzable desde `CONFIRMADO`/
  `EN_CAMINO`, antes del check-in y **recién desde 10 minutos después del
  inicio del turno**, `NO_SHOW_EARLIEST_AFTER_START`;
  `WorkerProfileRepository.record_no_show`).
  **Separado de `cancellations`** a propósito: no aparecer sin aviso es una
  señal peor que cancelar con anticipación, y se pondera distinto (ver
  matching abajo). No es detección automática por horario vencido (eso sigue
  fuera de alcance, requeriría un scheduler — ver `TECH_DEBT.md`): es un
  juicio manual del comercio, igual que "Cancelar".
- `badges` — insignias (catálogo `WorkerBadge`): `nunca_falto`, `top_mozo`,
  `top_bartender`, `eventos_premium`, `perfil_verificado`. **(ADR-0004)**
  otorgamiento automático por reglas — ver abajo. `perfil_verificado` es la
  única que **no** se otorga automáticamente (ver ADR-0004).
- `level` — nivel de gamificación (`bronce`, `plata`, `oro`, `platino`).
  **(ADR-0004)** recalculado por umbrales de `events_completed` + piso de
  `rating` — ver abajo.

### Comercio
- `rating` — promedio de reseñas recibidas.
- `on_time_payment_rate` — tasa de pago a tiempo. **(2026-08-02)** se
  recalcula al confirmar el pago de un turno finalizado
  (`ShiftService.mark_paid`) como promedio móvil simple sobre
  `payments_recorded` (contador, **expuesto en la API** desde 2026-11-13 para que la pantalla oculte «Pago a tiempo» cuando es 0 — distinto de
  `events_published`, que cuenta turnos publicados, no pagados): a tiempo =
  `paid_at` dentro de **48 horas** de `end_at` (`PAYMENT_TOLERANCE`,
  `backend/app/modules/shift/application/services.py`). No hay un plazo de
  pago pactado en el dominio (el pago del turno ocurre fuera de la
  plataforma, sólo se autodeclara con "Marcar como pagado") — 48hs es un
  valor semilla conservador, mismo criterio que `PUNCTUALITY_TOLERANCE`:
  ajustable cuando haya datos reales.
- `events_published` — turnos publicados. **(2026-08-02)** se incrementa en
  cada transición BORRADOR→PUBLICADO (`ShiftService.publish_shift`).
- `late_cancellations` — cancelaciones tardías. **([ADR-0007](../adr/ADR-0007-no-show-y-cancelacion-tardia.md))**
  se incrementa cuando el comercio cancela un turno con el trabajador ya
  **comprometido** (`COMMITTED_STATUSES`: confirmó su asistencia o está en
  pleno ciclo de trabajo) — `ShiftService.cancel_shift` lo detecta
  comparando el estado del turno *antes* de cancelar,
  `CompanyProfileRepository.record_late_cancellation`. Cancelar antes de que
  el trabajador confirme no cuenta: nunca llegó a comprometerse. Efecto
  **simétrico** al `cancellations`/`no_shows` del trabajador — no se mezcla
  con `rating` (que sigue siendo sólo el promedio de reseñas).
  **(2026-11-13)** El comercio se entera antes y después: la confirmación de
  «Cancelar turno» del panel lo dice antes de confirmar («Te suma una
  cancelación tardía. La ves en tu perfil.»), sólo en esos estados y con
  alguien asignado (`frontend/lib/cancelar-turno.ts`, misma cuenta que el
  backend: no hay plazo en horas), y la cuenta se ve en su `/profile`
  (`components/company/LateCancellations.tsx`, sólo con al menos una). Es la
  vista del propio comercio: al trabajador no se le muestra en ninguna
  pantalla.

## Reglas de negocio

- La reputación es **consecuencia del comportamiento**, no editable a mano.
- El **rating** se actualiza automáticamente con cada reseña.
- La reputación del trabajador **influye directamente en el score de matching**
  (peso 0.25 por reputación + 0.15 por puntualidad + 0.15 por desempeño). El
  desempeño (`_performance_score`) pondera `no_shows` **el doble** que
  `cancellations` en su denominador (`NO_SHOW_PERFORMANCE_WEIGHT = 2`,
  `matching/domain/scoring.py`) — valor semilla conservador y ajustable
  (ADR-0007, mismo criterio que las suscripciones Fase 1: no hay datos
  reales todavía para calibrarlo con precisión).
- **Verificado con un test de integración de punta a punta**
  (`backend/tests/test_full_shift_lifecycle.py`): la reputación calculada
  por una reseña real (`rating`) efectivamente entra al ranking de un turno
  nuevo — dos trabajadores con historial idéntico salvo la reseña recibida
  (5★ vs. 1★) quedan ordenados por esa diferencia en `/shifts/{id}/candidates`.
  Antes de este batch (`PRIMER_TURNO_REAL_SPEC.md`) esto nunca se había
  recorrido de punta a punta con un turno real; el resultado: **ya andaba
  bien**, no hizo falta arreglar el lazo reseña→reputación→ranking.

## Insignias y niveles: reglas de otorgamiento (ADR-0004)

Funciones puras en `worker/domain/rules.py` (`compute_badges`,
`compute_level`), sin DB, recalculadas **desde cero** (sin histéresis) al
finalizar un turno (`ShiftService.finish`), al registrar una cancelación del
trabajador (`ShiftService.worker_cancel`) y al marcar un no-show
(`ShiftService.mark_no_show`, ADR-0007 — ver [SHIFT.md](./SHIFT.md)).

**Insignias:**

| Insignia | Regla |
|---|---|
| `nunca_falto` | `cancellations == 0 AND no_shows == 0 AND events_completed >= 3` (extendida por ADR-0007: un no-show la rompe igual que una cancelación) |
| `top_mozo` | `"mozo" in skills AND rating >= 4.5 AND events_completed >= 10` |
| `top_bartender` | `"bartender" in skills AND rating >= 4.5 AND events_completed >= 10` |
| `eventos_premium` | `events_completed >= 20` (proxy por volumen; el dominio no modela "evento premium" como concepto propio) |
| `perfil_verificado` | **no implementada** — `is_verified` vive en `User` (`identity`), no en `WorkerProfile`; cruzar módulos desde una función pura de dominio violaría las capas (ver ADR-0004) |

**Niveles** (`GamificationLevel`), por `events_completed` con piso de
`rating`:

| Nivel | Regla |
|---|---|
| `bronce` | default |
| `plata` | `events_completed >= 5 AND rating >= 3.5` |
| `oro` | `events_completed >= 20 AND rating >= 4.0` |
| `platino` | `events_completed >= 50 AND rating >= 4.5` |

**Limitación conocida:** el recálculo no se dispara al recibir una reseña
(`update_rating`); si el rating cambia por una reseña nueva, las
insignias/nivel quedan con el rating anterior hasta el próximo turno
finalizado o cancelado. Aceptado por simplicidad — ver ADR-0004.
