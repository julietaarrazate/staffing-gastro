# DOMAIN.md — Dominio de Staffya

> Modelo del negocio **tal como está en el código** (`backend/app/modules/*`).
> Para el producto ver [PRODUCT.md](./PRODUCT.md); para las capas y dependencias
> [ARCHITECTURE.md](./ARCHITECTURE.md). El comportamiento funcional por módulo se
> profundiza en la Fase 2 (WORKER.md, EMPLOYER.md, SHIFT.md, …).

## Cómo leer este documento

El plan de negocio nombra 15 "entidades". Algunas son **entidades reales** con su
propia persistencia; otras son **conceptos** que en el código se modelan como
campos, estados o transiciones. Se documenta la realidad y se marca cada caso.

| Concepto del negocio | En el código | Tipo |
|---|---|---|
| Worker | `WorkerProfile` (módulo `worker`) | Entidad |
| Employer / Organization | `CompanyProfile` (módulo `company`) | Entidad (no hay `Organization` aparte) |
| Shift | `Shift` (módulo `shift`) | Entidad |
| Match | `ShiftApplication` (módulo `application`) + asignación en `Shift` | Entidad + estado |
| Chat | `ChatMessage` (módulo `chat`) | Entidad |
| Review | `Review` (módulo `review`) | Entidad |
| Notification | `Notification` (módulo `notification`) | Entidad |
| Reputation | métricas de `WorkerProfile` / `CompanyProfile` | Campos derivados |
| Badge | `WorkerBadge` (enum) | Catálogo (value object) |
| Availability | `WorkerProfile.is_available` | Campo |
| Check In / Check Out | transiciones + campos geo de `Shift` | Estado + campos |
| Location | ciudad/barrio + lat/lng en perfiles y turnos | Value objects / campos |
| Payment | acción `mark-paid` sobre `Shift` (placeholder) | Estado (sin cobro real) |

---

## Identity (usuario y rol)

- **Propósito:** autenticación y autorización. Un `User` tiene email, password
  hasheada, `full_name`, `status` (activo/suspendido/eliminado), `is_verified` y un
  **rol**: `worker` | `employer` | `admin` (`UserRole`).
- **Responsabilidades:** login/registro, emisión de **JWT + refresh token**,
  resolución del usuario autenticado.
- **Reglas / invariantes:**
  - No se permite **auto-registro como admin**; el primer admin se promueve vía
    `ADMIN_EMAILS`.
  - El `User` es la identidad; el **perfil** (worker o company) es una entidad
    aparte ligada por `user_id`.
  - Una cuenta **suspendida** no entra ni renueva la sesión: con la contraseña
    correcta (o Google, o una sesión que tenía) responde 403 `account_suspended`,
    sin el motivo; con la contraseña mal, lo de siempre. Suspender tiene
    efectos sobre turnos ajenos ([ADR-0024](../adr/ADR-0024-efectos-de-una-suspension.md),
    ver Shift).
  - Una cuenta **eliminada** (`UserStatus.DELETED`, baja pedida por la propia
    persona desde Ajustes, 2026-12-19) no entra ni renueva la sesión y para la
    administración no existe (404). La fila queda, sin datos de la persona:
    email `baja-<id>@eliminada.invalid`, nombre «Cuenta eliminada», sin
    contraseña. El email original queda libre para un alta nueva. Lo que era
    sólo suyo se borra; los turnos que ya pasaron, las reseñas y los mensajes
    siguen existiendo para la otra parte a nombre de «Cuenta eliminada», y su
    perfil público responde 404. No se elimina una cuenta admin, una
    suspendida, una compartida de prueba, ni una con turnos sin terminar
    (`shift/domain/baja.py`).
  - Una cuenta **de prueba** (`is_test_account`, sólo la admin la pone o la
    saca; trabajador o comercio) vive en un **arenero**: sólo se cruza con
    otras de prueba (feed, búsquedas, avisos, postulación, invitación,
    asignación; cruzarlo es 404) y queda fuera de los números del panel, del
    uso del plan y de la reputación de las cuentas reales. La admin no está en
    ningún arenero. Regla en `identity/domain/cuentas_de_prueba.py`
    ([ADR-0049](../adr/ADR-0049-cuentas-de-prueba-y-su-arenero.md)).

## Worker — `WorkerProfile`

- **Propósito:** perfil del trabajador eventual y su reputación.
- **Datos:** `user_id`, foto, ciudad, bio, geolocalización (lat/lng),
  **skills** (`WorkerSkill`), años de experiencia, idiomas, certificaciones, CV,
  `is_available`.
- **Reputación (campos derivados):** `rating`, `events_completed`,
  `punctuality_rate`, `cancellations`, `badges` (`WorkerBadge[]`), `level`
  (`GamificationLevel`).
- **`WorkerSkill`:** `mozo`, `bartender`, `barista`, `runner`, `cocinero`,
  `cajero`, `recepcionista`, `personal_eventos`, `ayudante_cocina`,
  `personal_salon` y, desde el 2026-12-11, `bachero`, `parrillero`,
  `pizzero`, `pastelero`, `panadero`, `sushiman`, `ayudante_barra`,
  `sommelier`, `encargado_salon` y `maestranza` (20). Se guarda como texto:
  sumar uno no pide migración, y aparece solo para elegir al publicar, en el
  perfil (se tilda y se destilda) y en Buscar.
- **`GamificationLevel`:** `bronce`, `plata`, `oro`, `platino`.
- **`WorkerBadge`:** `nunca_falto`, `top_mozo`, `top_bartender`,
  `eventos_premium`, `perfil_verificado`.
- **Relaciones:** 1–1 con `User`; recibe/asigna `Shift`; se postula vía
  `ShiftApplication`; participa de `Chat` y `Review`.
- **Invariantes:** un `User` con rol `worker` tiene a lo sumo un `WorkerProfile`.
  Debe existir para postularse o ser asignado.

> **Inconsistencia a resolver:** el catálogo de `WorkerBadge` y los niveles
> existen, pero **no se observa lógica que otorgue insignias ni suba de nivel
> automáticamente**. Hoy son un value object presentacional. Propuesta: definir
> las reglas de otorgamiento (o marcarlo explícito como pendiente) en
> `REPUTATION.md` (Fase 2).

## Employer — `CompanyProfile`

- **Propósito:** perfil del comercio que publica turnos.
- **Datos:** `user_id`, `name`, logo, **categoría** (`CompanyCategory`),
  descripción, dirección, ciudad, lat/lng, capacidad, horarios.
- **Reputación:** `rating`, `events_published`, `on_time_payment_rate`.
- **`CompanyCategory`:** `restaurante`, `bar`, `cafeteria`, `salon_eventos`,
  `catering`, `empresa_gastronomica`.
- **Relaciones:** 1–1 con `User`; publica `Shift`; participa de `Chat` y `Review`.
- **Invariantes:** un `User` `employer` tiene a lo sumo un `CompanyProfile`; debe
  existir para publicar turnos.

### Locales — `CompanyLocation` ([ADR-0063](../adr/ADR-0063-locales-validados.md))

- **Propósito:** el lugar donde el comercio pide personal. Un comercio tiene uno o
  varios (sucursales).
- **Datos:** nombre corto, dirección, barrio, lat/lng, si es el principal, y el
  estado: `en_revision`, `validado` o `rechazado` (con motivo).
- **Invariantes:** nace en revisión; lo valida la administración; si cambia la
  dirección o el punto, vuelve a revisión (cambiar el nombre no). El **principal**
  es la dirección del `CompanyProfile`: son el mismo dato, y no se borra.
- **Con el turno:** un `Shift` normal lleva su local (`location_id`) y copia de ahí
  la dirección. Con `LOCALES_VALIDADOS_OBLIGATORIO` prendido, el local tiene que
  estar validado. Un turno ya publicado no cambia si después cambia su local.

> **Nota:** "Organization" del plan **no existe** como entidad separada: las
> sucursales son locales del mismo `CompanyProfile`.

## Shift — `Shift`

- **Propósito:** un turno de trabajo puntual publicado por un comercio.
- **Datos:** `company_id`, `position` (`WorkerSkill`), `quantity`, `start_at`/
  `end_at`, `pay_amount`/`currency`, `tips`, `dress_code`, `urgent`, dirección/
  ciudad/lat-lng, título, descripción, `status` (`ShiftStatus`),
  `worker_profile_id` (asignado), campos de asistencia (`check_in_*`,
  `check_out_*`, `paid_at`).
- **Responsabilidades:** representar la oferta y su **ciclo de vida completo**
  (publicación, matching/asignación, asistencia geolocalizada, cierre y pago).
- **`ShiftStatus`:** `borrador → publicado → buscando_personal → asignado →
  confirmado → en_camino → check_in → trabajando → check_out → finalizado →
  pagado`, más `cancelado`.
- **Reglas / invariantes:**
  - `start_at < end_at` (horario válido).
  - **Al crear** un turno (y al cambiar su horario al editarlo): el inicio no
    puede haber pasado (tolerancia de 5 minutos) y la duración va de 1 a 16
    horas (`shift/domain/schedule.py`; el formulario aplica la misma regla en
    `frontend/lib/turno-horario.ts`). Un turno ya creado puede tener otro
    horario: la regla no corre al leerlo ni al operarlo. Los turnos de un
    evento pasan por la misma regla.
  - Sólo editable/cancelable por su comercio dueño. **No se cancela un turno
    ya trabajado** (`Shift.can_be_cancelled`): ni con la salida marcada
    (`check_out`), ni con la llegada marcada y el horario cumplido. El comercio
    lo cierra y lo paga, y un problema va por soporte
    ([ADR-0007](../adr/ADR-0007-no-show-y-cancelacion-tardia.md), actualización
    2026-11-18, y [ADR-0053](../adr/ADR-0053-ningun-turno-queda-trabado.md)).
  - **Lo acordado no cambia** ([ADR-0056](../adr/ADR-0056-lo-acordado-no-cambia.md)):
    se edita mientras nadie esté asignado (`Shift.is_editable`), y una vez publicado
    sólo puede mejorar: el pago sube, no baja; las propinas y la comida se suman, no se
    sacan (`Shift.ensure_offer_kept`). Para bajar el pago se cancela y se publica de
    nuevo. Con alguien postulado o invitado, el puesto y el lugar no cambian; si cambia
    el horario se les avisa a todos. Y un sí vale para lo que se vio: «Voy», «Confirmar» y
    «Puedo ir ya» mandan el horario y el pago que la persona tenía en pantalla, y si ya no
    es eso el servidor no hace nada (409 `turno_cambio`).
  - **Plazo para confirmar** ([ADR-0053](../adr/ADR-0053-ningun-turno-queda-trabado.md)):
    a quien se elige se le fija `confirm_by` (15 min, 1 h o 4 h según cuánto
    falte, el mismo de las invitaciones), con un recordatorio a la mitad. Si se
    cumple, el turno vuelve a `buscando_personal` (`Shift.expire_assignment`)
    sin sumarle una cancelación a nadie. El comercio también puede no esperar
    más (`Shift.unassign`), sólo mientras está `asignado`.
  - **Salida sin marcar** (ADR-0053): desde `end_at` la persona la marca sin
    ubicación y el comercio también puede (`Shift.company_check_out`). A los 15
    minutos se les avisa a los dos y a las 12 horas la marca Oído
    (`Shift.auto_check_out`). `check_out_by` dice quién la marcó cuando no fue la
    persona.
  - **Cierre automático** ([ADR-0008](../adr/ADR-0008-asistencia-simplificada-y-no-show-automatico.md),
    actualización 2026-11-18, decisión 24): si el comercio no cierra un turno
    con la salida marcada, a las 24 h de `check_out_at` se le recuerda una vez
    (`finish_reminder_sent_at`) y a las 72 h Oído lo cierra solo
    (`Shift.auto_finish`: `check_out → finalizado`, `auto_finished_at`), con
    los mismos efectos que el cierre del comercio y la puntualidad ya
    registrada en la llegada.
  - Aparece en el **feed** sólo si está en estados abiertos
    (`publicado`/`buscando_personal`, `OPEN_STATUSES`) y todavía no empezó; la
    excepción es el turno reofrecido (abajo).
  - `reject` de un asignado vuelve el turno a `buscando_personal`.
  - **Urgente** ([ADR-0054](../adr/ADR-0054-avisos-que-dicen-la-verdad.md)): lo
    marca el comercio, o empieza en menos de 6 horas y sigue sin cubrirse; en ese
    caso lo marca Oído y `urgent_at` dice cuándo. Que nadie lo tome en 8 minutos
    manda otra tanda de avisos, pero no lo hace urgente.
  - `notified_count`: a cuántas personas les llegó el aviso desde que está libre. Cero
    es que no había a quién avisarle cuando salió; vacío, que no se sabe, o que ya
    alguien se postuló. Cuenta sólo a quien abrió la app en los últimos 14 días
    ([ADR-0059](../adr/ADR-0059-quien-esta-ahora-y-quien-es-de-la-zona.md)): a quien
    no, el aviso le llega pero no se la cuenta.
  - `notified_live_count`: de esas personas, cuántas estaban «Disponible ahora». El
    resto es gente de la zona, de la que no se sabe dónde está. Vacío en los turnos
    de antes del 2026-12-28.
  - **Turno reofrecido (U080, [ADR-0015](../adr/ADR-0015-turno-no-cubierto.md),
    actualización 2026-11-18):** si quien tenía el turno lo deja (rechaza,
    cancela, falta) con el horario ya empezado, el turno se **reofrece como
    urgente** cuando le quedan más de 2 horas y 15 minutos (`reoffered_at`); con menos,
    pasa directo a `no_cubierto` (`Shift._reopen`). Mientras está reofrecido
    aparece en el feed aunque haya empezado, hasta que le quedan menos de 2
    horas (`offered_until`); si nadie confirmó para entonces, pasa a
    `no_cubierto`. Quien lo toma cobra **lo que resta desde que marca la
    llegada**: hasta ahí se muestra el valor por hora, y al llegar queda fijo
    `prorated_pay_amount` (`Shift.amount_due` decide qué se paga). A esa
    persona el recordatorio y la ausencia se le cuentan desde que confirmó
    (`confirmed_at`, `Shift.expected_from`, [ADR-0008](../adr/ADR-0008-asistencia-simplificada-y-no-show-automatico.md)).
  - **Turno que ya empezó (2027-01-01):** un turno se ofrece y acepta
    postulaciones hasta cinco minutos después del inicio (`TOLERANCIA_INICIO`,
    el mismo margen con el que se deja publicar); después, postularse contesta
    «ya empezó» (`Shift.is_open_for_applications`,
    [ADR-0015](../adr/ADR-0015-turno-no-cubierto.md)). El comercio puede elegir
    entre quienes ya se postularon mientras dure la gracia de «no cubierto»: a
    quien elige con el turno empezado se la espera desde que confirmó y no se
    le mide la puntualidad (`Shift.taken_after_start`, ADR-0008). Lo que se
    paga no cambia.
  - **Cuenta suspendida ([ADR-0024](../adr/ADR-0024-efectos-de-una-suspension.md)):**
    los turnos abiertos de un comercio suspendido no aparecen en el feed, en la
    página pública ni aceptan postulaciones (no cambian de estado: vuelven a
    verse si se reactiva); los suyos `asignado`/`confirmado`/`en_camino` se
    cancelan sin cancelación tardía. Los de un trabajador suspendido en esos
    estados vuelven a `buscando_personal` (`release_worker`) sin sumarle una
    cancelación. Desde `check_in` no se toca nada al suspender; si la parte
    suspendida ya no puede marcar la salida o cerrar, la admin lo hace en su
    nombre con «Cerrar turno» (`Shift.admin_close_plan`,
    `close_for_suspended_account`: salida sin ubicación y con la hora de ahora,
    cierre con los efectos de `finish`, nunca pagado; registro en
    `closed_by_admin_at`/`closed_by_admin_user_id`; decisión 21).
    Un turno oculto al que se
    le pasa el horario vence igual (`no_cubierto`), sin aviso a la cuenta
    suspendida y con `not_covered_while_suspended` en verdadero: queda fuera
    de las métricas de cobertura aunque la cuenta se reactive después
    (decisión 22, 2026-11-18).
  - `cancelado`, `finalizado`, `pagado` son **terminales**.
  - check-in/check-out capturan geolocalización y exigen estar a ≤ 300 m del
    local del turno (`CHECK_RADIUS_KM`), más el error que el teléfono informa
    para esa posición, hasta 300 m más (`CHECK_ACCURACY_MARGIN_MAX_KM`,
    2026-12-28); si el turno no tiene coordenadas no se
    verifica, y tampoco si no tiene dirección escrita (`Shift.has_exact_location`,
    2026-12-27): «en otra zona» guarda el centro del barrio, no el lugar. Un
    punto que es el centro de un barrio tampoco cuenta como lugar exacto aunque
    haya calle escrita (2026-12-28). Desde
    `end_at` la salida no pide ubicación (ADR-0053).
- Detalle en [SHIFT.md](../reference/SHIFT.md) / `STATE_MACHINE.md` (fases siguientes).

## Match — `ShiftApplication` + asignación

- **Propósito:** el "match" tiene **dos lados**:
  - **Lado trabajador:** `ShiftApplication` — el worker se **postula** a un turno
    abierto (swipe derecha). Estados `ApplicationStatus`: `pendiente`, `aceptada`,
    `rechazada`, `retirada`, `desasignada`. Único por (turno, trabajador): hay
    una sola fila, que cambia de estado.
  - **Lado comercio:** la **asignación** — el comercio elige un postulante (o un
    candidato recomendado por `matching`) y asigna el turno; el worker confirma o
    rechaza. Se materializa en `Shift.worker_profile_id` + estado
    `asignado`/`confirmado`.
- **Lugares iguales de un evento ([ADR-0064](../adr/ADR-0064-postularse-vale-para-los-lugares-iguales.md)):**
  turnos del mismo evento con igual puesto, horario y pago. Postularse o retirarse de uno vale
  para todos (una postulación por turno); quien consigue uno deja de figurar en los otros.
- **Invariante:** un trabajador tiene a lo sumo **una postulación por turno**;
  sólo se puede postular a turnos abiertos (y de un comercio con la cuenta
  activa). No se puede asignar a una cuenta suspendida, y la lista de
  postulantes no la muestra ([ADR-0024](../adr/ADR-0024-efectos-de-una-suspension.md)). Tampoco a quien ya está
  comprometido con otro turno a esa hora: va al final de la lista, con su marca
  (ADR-0053). Con una postulación activa
  (`pendiente` o `aceptada`) no puede postularse otra vez.
- **Quien tuvo el turno y lo dejó ([ADR-0026](../adr/ADR-0026-postulacion-desasignada.md)):**
  si la persona asignada rechaza, cancela ya confirmada o no se presenta, su
  postulación pasa a `desasignada` con el motivo (`rechazo`, `cancelacion`,
  `ausencia`; desde ADR-0053 también `sin_respuesta`, no confirmó a tiempo, y
  `cambio`, el comercio no esperó más); si la asignaron sin postularse, la fila se crea así, con
  `se_postulo` en falso (no cuenta como postulación suya: no le abre el CV al
  comercio ni entra en las métricas). El
  comercio la ve al final de los postulantes, con su marca, y puede volver a
  asignarle el turno (`desasignada → aceptada`); ella no puede postularse
  otra vez a ese turno (salvo con `sin_respuesta`, que no es una falta:
  `can_reapply`), y `matching` no la recomienda para él. Una suspensión
  no deja marca: la postulación vuelve a `pendiente` (ADR-0024). Quien retiró
  su postulación no aparece en la lista de postulantes.
- **Volver a postularse:** una postulación `retirada` (la canceló el trabajador,
  o el sistema al confirmar otro turno del mismo horario) se **reactiva** si el
  trabajador se postula de nuevo y el turno sigue abierto: la misma postulación
  vuelve a `pendiente` con fecha nueva (`ShiftApplication.reapply`) y el comercio
  recibe el aviso como con una postulación nueva. Una `rechazada` no se reactiva
  así: es decisión del comercio y vuelve a `pendiente` sola si el turno se
  reabre.
- No hay una entidad `Match` única: el match es la conjunción postulación +
  asignación + confirmación. Ver [MATCHING.md](../reference/MATCHING.md) (Fase 2).
- **Invitación a un turno (`InvitacionATurno`, [ADR-0046](../adr/ADR-0046-invitar-a-un-turno.md)):**
  el tercer camino, entre postularse y que te asignen. El comercio invita a
  una persona puntual (una por persona por turno; hasta 10 vigentes por
  turno; 5 recibidas por persona por día) y ella dice «Voy» (queda asignada
  y confirmada de una, con las mismas guardas de tomar un turno) o «No
  puedo». Estado guardado `pendiente`/`aceptada`/`rechazada`; vence según
  lo urgente del turno (`expires_at`) y lo que se ve (vigente, vencida,
  cubierto, cancelado) se calcula al leer. No abre el CV ni descuenta del
  plan. Vive en el módulo `shift` (`domain/invitacion.py`).

## Matching (motor de recomendación)

- **Propósito:** rankear candidatos para un turno (no persiste entidades).
- **Factores:** distancia (Haversine), experiencia, reputación, puntualidad,
  desempeño. La afinidad histórica local↔trabajador queda fuera (Fase futura).
- **También:** búsqueda de trabajadores por mapa (rol + radio) para el comercio.
- Devuelve nombre, foto y rating del candidato.

## Chat — `ChatMessage`

- **Propósito:** mensajería trabajador↔comercio dentro de un turno, **una
  conversación por turno y persona asignada**.
- **Datos:** `shift_id`, `worker_user_id` (la persona del hilo), `sender_user_id`,
  `body`, `read`, `created_at`.
- **Reglas:** la conversación la integran el comercio y el trabajador **asignado**
  a ese turno; entrega en **tiempo real por WebSocket**; avisa al destinatario con
  una `Notification`.
- **Un hilo por persona asignada:** la conversación es del comercio con **una**
  persona, la que estaba asignada cuando se escribió cada mensaje (hilo =
  turno + trabajador). Si el turno se reasigna, quien lo recibe arranca con el
  hilo vacío, el comercio ve sólo el hilo con la persona asignada ahora y la
  anterior deja de tener acceso. Los mensajes del hilo anterior se conservan,
  pero no se le muestran a nadie que no haya sido parte. Detalle en
  [CHAT.md](../reference/CHAT.md).

## Review — `Review`

- **Propósito:** calificación **bidireccional** al cerrar un turno.
- **Datos:** `shift_id`, `reviewer_user_id`, `reviewee_user_id`, `rating` (1–5),
  `comment`, `created_at`, `published_at`, `window_closes_at`.
- **Reglas / invariantes:**
  - Sólo sobre turnos cerrados (`finalizado` o `pagado`), y hasta **14 días**
    después de su horario de fin (`review/domain/plazo.py`).
  - Una sola reseña por usuario por turno (único `shift_id`+`reviewer`).
  - **Se publica cuando calificaron los dos, o al cerrar el plazo**
    (2026-12-29). Hasta entonces quien la recibe no la ve, no entra en su
    promedio ni en su perfil público: nadie califica mirando lo que le
    pusieron. Al cierre la publica el planificador
    (`review/infrastructure/publicacion.py`).
  - El comentario no lleva datos de contacto, documentos, links ni insultos
    (`review/domain/comment_policy.py`); la nota no pasa por ese filtro.
  - La administración puede ocultar un comentario y volver a mostrarlo
    (`comment_hidden_at`, `comment_hidden_by`). **La nota nunca cambia** y sigue
    contando en el promedio; queda en el registro de acciones.
  - Al **publicarse**, la reseña recalcula el rating promedio del calificado
    (alimenta la reputación y por lo tanto el matching). Los avisos: «Te
    dejaron una reseña: calificá vos también para verla» a quien todavía no
    calificó, y «Ya podés ver tu reseña» cuando se publica.

## Reputation (métricas derivadas)

- **No es una entidad.** Es el conjunto de métricas del perfil: `rating`,
  `punctuality_rate`, `events_completed`, `cancellations` (worker) y `rating`,
  `on_time_payment_rate`, `events_published` (company).
- **Fuente:** las reseñas actualizan el rating; el resto se espera derivar del
  ciclo de vida de los turnos. Ver nota de insignias/niveles arriba.

## Notification — `Notification`

- **Propósito:** avisos in-app por usuario.
- **`NotificationType`:** la lista completa, con cuándo sale cada uno y a quién, está
  en [NOTIFICATIONS.md](../reference/NOTIFICATIONS.md).
- **Entrega:** en **tiempo real por WebSocket** (antes polling); marcables como
  leídas.

## Availability

- **No es una entidad.** Es el flag `WorkerProfile.is_available` (disponible /
  no disponible), que el trabajador togglea desde su Inicio y que el matching/
  búsqueda respeta.

## Check In / Check Out

- **No son entidades.** Son **transiciones** del turno (`en_camino → check_in`,
  `trabajando → check_out`) que **capturan geolocalización** (lat/lng + timestamp)
  en campos del propio `Shift`. Son la prueba de asistencia. La salida puede no
  tener ubicación: terminado el horario no se pide, y también la pueden marcar el
  comercio u Oído (ADR-0053).

## Location

- **No es una entidad.** La ubicación se maneja como **ciudad/barrio + lat/lng**:
  - Perfiles y turnos guardan `city` y coordenadas.
  - El frontend usa un **selector de barrios/ciudades de Argentina** (no lat/lng
    manual) que completa las coordenadas.
  - El matching usa las coordenadas para distancia (Haversine).
  - Detalle en [LOCATION.md](../reference/LOCATION.md) (Fase 2).

## Payment

- **Placeholder.** Hoy la acción `mark-paid` sólo cambia el `Shift` a `pagado`
  (registra que el comercio pagó por fuera); **no procesa un cobro**. La
  integración real (MercadoPago) es roadmap. Desde 2026-11-27 la persona
  asignada también dice si cobró (`worker_confirmed_paid_at`,
  `worker_reported_unpaid_at`): registros y avisos, sin cambiar el estado. En un
  turno que el comercio canceló con la persona ya en el local, `mark-paid` sólo
  carga `paid_at`: el turno sigue `cancelado` (ADR-0053). Ver
  [PRODUCT.md](./PRODUCT.md#fuera-de-alcance-hoy) y `PAYMENTS.md` (Fase 2).

---

## Reglas transversales del dominio

- **No-disclosure:** "existe pero no es tuyo" se trata como **404, nunca 403**
  (no se revela la existencia de recursos ajenos).
- **Perfil requerido:** para publicar (comercio) o postularse/ser asignado
  (trabajador) hay que tener el perfil creado.
- **Reputación como moneda:** las reseñas mueven el rating, que alimenta el
  matching; es el incentivo central del marketplace.
