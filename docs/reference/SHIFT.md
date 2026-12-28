# SHIFT.md — El Turno (dominio)

> El **turno** es la entidad central de Staffya. Acá se describe su negocio y su
> ciclo de vida a nivel dominio. La máquina de estados formal (tabla de
> transiciones, eventos, auditoría) es materia de `STATE_MACHINE.md` /
> `SHIFT_LIFECYCLE.md` (reglas operativas). Modelo en
> [DOMAIN.md](../foundation/DOMAIN.md#shift--shift).

## Qué es

Un turno es una **posición de trabajo puntual** que un comercio necesita cubrir:
un puesto (`WorkerSkill`), una cantidad de personas, una fecha/horario, una paga
y una ubicación. Representa la unidad de intercambio del marketplace.

## Datos del turno

- **Qué:** puesto (`position`), cantidad, `urgent`, título, descripción,
  `dress_code`.
- **Cuándo:** `start_at`, `end_at`.
- **Cuánto:** `pay_amount`, `currency`, `tips` (acepta propinas).
- **Dónde:** dirección, ciudad, coordenadas (ver [LOCATION.md](./LOCATION.md)).
- **Estado y asignación:** `status`, trabajador asignado, campos de asistencia
  (check-in/out con ubicación y timestamp), `paid_at`.

## Ciclo de vida ("Modo Uber")

```
BORRADOR → PUBLICADO → BUSCANDO_PERSONAL → ASIGNADO → CONFIRMADO →
EN_CAMINO → CHECK_IN → TRABAJANDO → CHECK_OUT → FINALIZADO → PAGADO
                         ▲              │    ▲
                         │              │    └── (no-show, ADR-0007,
                         │              │         desde CONFIRMADO/EN_CAMINO) ─┐
                         │              └── (cancelación del trabajador,      │
                         │                   ADR-0004) ──────┐                │
                         └──── (rechazo del trabajador) ─────┴────────────────┘
CANCELADO: alcanzable desde cualquier estado no terminal (comercio), salvo un
turno ya trabajado: con la salida marcada (U081, ADR-0007 act. 2026-11-18) o con
la llegada marcada y el horario cumplido (ADR-0053). Ése se cierra y se paga. Si el
trabajador ya estaba CONFIRMADO
o más adelante, es cancelación tardía (ADR-0007): notifica al trabajador y
le cuesta reputación al comercio.
```

- **BORRADOR:** creado por el comercio; se edita libremente; no visible.
- **PUBLICADO / BUSCANDO_PERSONAL:** **abierto** — visible en el feed y el mapa;
  los trabajadores se postulan (ver [MATCHING.md](./MATCHING.md)).
- **ASIGNADO:** el comercio eligió un trabajador; espera confirmación, con un plazo
  (`confirm_by`: 15 min, 1 h o 4 h según cuánto falte) y un recordatorio a la
  mitad. Si se cumple, vuelve a `buscando_personal`; el comercio también puede no
  esperar más («Elegir a otra persona»). Ninguna de las dos cosas afecta la
  reputación de nadie ([ADR-0053](../adr/ADR-0053-ningun-turno-queda-trabado.md)).
- **CONFIRMADO:** el trabajador aceptó. Si en vez de aceptar **rechaza**, el turno
  vuelve a `buscando_personal`. **([ADR-0004](../adr/ADR-0004-cancelacion-trabajador-e-insignias.md))**
  desde acá el trabajador también puede **cancelar** su asignación
  (`POST /shifts/{id}/worker-cancel`) — antes de salir hacia el turno, no
  después de hacer check-in. Igual que el rechazo, el turno vuelve a
  `buscando_personal` (se limpia `worker_profile_id`), pero además incrementa
  `WorkerProfile.cancellations` del trabajador (afecta insignias/nivel, ver
  [REPUTATION.md](./REPUTATION.md)) y notifica al comercio
  (`shift_reopened`).
  Desde `CONFIRMADO` o `EN_CAMINO` el comercio puede en cambio marcar
  **no-show** (`POST /shifts/{id}/no-show`, **[ADR-0007](../adr/ADR-0007-no-show-y-cancelacion-tardia.md)**):
  el trabajador asignado no apareció. Reabre el turno igual que
  `worker-cancel` (vuelve a `buscando_personal`, se limpia
  `worker_profile_id`), pero además: incrementa `WorkerProfile.no_shows`
  (**distinto** de `cancellations` — señal más grave, ver
  [REPUTATION.md](./REPUTATION.md)), guarda `no_show_at`/
  `last_no_show_worker_profile_id` en el propio turno como registro
  auditable, y notifica al trabajador (`shift_no_show`).
- **EN_CAMINO → CHECK_IN → TRABAJANDO → CHECK_OUT:** asistencia; check-in y
  check-out **capturan geolocalización** y se rechazan (400, "Tenés que estar en
  el local… (estás a X m)") si la posición queda a más de 300 m del local
  (`CHECK_RADIUS_KM` en `domain/entities.py`; sin coordenadas en el turno no
  se verifica, y tampoco sin dirección escrita: `Shift.has_exact_location`,
  2026-12-27; ni cuando el punto es el centro de un barrio del selector,
  `app/core/centros_de_zona.py`, 2026-12-28). Una vez hecho el check-in, el
  trabajador ya se presentó — ya no aplica no-show ni cancelación; un
  abandono en este punto es un problema distinto, sigue explícitamente fuera
  de alcance (mismo criterio que ADR-0004/ADR-0007). Terminado el horario, la
  salida la puede marcar la persona desde cualquier lado, el comercio («Ya se
  fue») o, a las 12 horas, Oído solo
  ([ADR-0053](../adr/ADR-0053-ningun-turno-queda-trabado.md)).
- **FINALIZADO:** el comercio cierra el turno trabajado.
- **PAGADO:** el comercio registró el pago (ver [PAYMENTS.md](./PAYMENTS.md)). Un
  turno cancelado con la persona ya en el local no llega acá: guarda que se le pagó
  (`paid_at`) y sigue cancelado (ADR-0053).
- **CANCELADO:** cancelado antes de terminar (por el comercio; terminal). Si
  al cancelar el trabajador ya estaba **comprometido** (`COMMITTED_STATUSES`:
  confirmó o está en pleno ciclo de trabajo), es **cancelación tardía**
  (ADR-0007): notifica al trabajador (`shift_cancelled_late`) e incrementa
  `CompanyProfile.late_cancellations` — efecto simétrico al `no_shows`/
  `cancellations` del trabajador. Cancelar sin que nadie llegó a
  comprometerse (borrador, publicado, buscando personal, o asignado sin
  confirmar) no tiene este efecto, pero igual avisa (2026-11-13): al asignado
  sin confirmar (`shift_cancelled`) y a cada postulación pendiente
  (`applied_shift_cancelled`), que pasa a `rechazada`. Tabla completa en
  [NOTIFICATIONS.md](./NOTIFICATIONS.md).

**Estados terminales:** `finalizado`, `pagado`, `cancelado`, `no_cubierto` (no admiten más
transiciones). **Editables:** `borrador`, `publicado`. **Abiertos (feed):**
`publicado`, `buscando_personal`.

## Reglas de negocio

- **Horario válido:** `start_at < end_at`.
- **Visibilidad:** un turno aparece en el feed **sólo** en estados abiertos
  y con la hora de inicio por delante. Excepción: el **turno reofrecido**
  (U080, se reabrió ya empezado) se ofrece mientras le queden 2 horas de
  horario (`offered_until`), y se
  paga lo que resta desde la llegada ([ADR-0015](../adr/ADR-0015-turno-no-cubierto.md),
  actualización 2026-11-18).
- **Propiedad:** las acciones del lado comercio (publicar, editar, cancelar,
  asignar, finalizar, pagar) sólo las hace el **comercio dueño**; ajeno = 404.
- **Acciones del trabajador** (confirmar, rechazar, cancelar, salir,
  check-in/out) sólo las hace el **trabajador asignado**; si no, 404
  (no-disclosure).
- **Reversibilidad del match:** un rechazo o una cancelación del trabajador
  (ADR-0004) reabren la búsqueda; un turno abierto no "recuerda" postulantes
  descartados salvo su postulación registrada.
- **Cierre → reputación:** al llegar a `finalizado`/`pagado` se habilita la
  **calificación bidireccional** (ver [REPUTATION.md](./REPUTATION.md)).
- **Cierre automático** (decisión 24, [ADR-0008](../adr/ADR-0008-asistencia-simplificada-y-no-show-automatico.md)
  act. 2026-11-18): un `CHECK_OUT` que el comercio no cierra recibe un
  recordatorio a las 24 h de la salida y pasa a `FINALIZADO` solo a las 72 h
  (`auto_finished_at`), con los mismos efectos que el cierre del comercio.

## Invariantes

- Un turno pertenece a un único comercio y, cuando está asignado, a un único
  trabajador (`worker_profile_id`).
- Los estados terminales no cambian.
- check-out no puede ocurrir sin check-in previo; las transiciones de asistencia
  respetan el orden del ciclo. Tampoco antes de `start_at`: se rechaza con
  "Todavía no podés marcar la salida: el turno empieza hoy a las 20:00." (hora
  de Argentina). Con la llegada marcada tampoco se puede cancelar la asignación
  (`worker-cancel` es sólo desde `confirmado`). En «Mis turnos», «Me fui» no se ofrece hasta que el turno empezó.
- Rechazar, cancelar la asignación y marcar la salida piden confirmación en la
  pantalla del trabajador (mismo diálogo que retirar una postulación).
- La cantidad (`quantity`) representa cuántas personas se necesitan para el
  puesto. **Decisión de producto (R1.4):** por ahora **un turno = una
  persona** — `quantity` queda capado a `1` en la API (`ShiftInput`) y en el
  wizard del comercio. Para cubrir varios puestos hay que crear varios
  turnos.

> **Resuelto (era "inconsistencia a resolver, cantidad > 1"):** el modelo de
> asignación guarda **un** `worker_profile_id`, y ahora `quantity` no puede
> ser mayor a 1, así que ya no hay divergencia entre lo que se promete y lo
> que el ciclo de vida del turno puede cubrir. Si en el futuro se decide
> soportar turnos multi-persona de verdad (varias asignaciones sobre el mismo
> turno), eso requiere un rediseño con **ADR** — ver `TECH_DEBT.md#p1`.
