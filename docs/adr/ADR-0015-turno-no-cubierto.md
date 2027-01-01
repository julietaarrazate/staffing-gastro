# ADR-0015 — Turno "no cubierto": qué pasa cuando el tiempo se agota

**Estado:** aceptado · **Fecha:** 2026-09-16

## Contexto

Julieta, probando la app real: *"veo que quedan puestos abiertos cuando ya
pasó la fecha, debería pasar algo con eso cuando ya la fecha pasa o la hora
se acerca"*. Con una captura concreta: un turno del 14/8 seguía el 16/9
mostrando "Paso 2 de 4: Aceptado" en el perfil del trabajador.

El diagnóstico fue más preciso que el síntoma, y encontró dos huecos
distintos.

### Hueco 1 — un turno asignado que nadie confirma queda invisible para siempre

Cuando el comercio asigna el turno a un candidato, pasa a `ASIGNADO`. Desde
ahí el trabajador tiene dos caminos: `confirm()` (→ `CONFIRMADO`) o
`reject()` (→ vuelve a `BUSCANDO_PERSONAL`). **Si no hace ninguno de los
dos, el turno queda en `ASIGNADO` para siempre.**

El scheduler ya tenía dos chequeos (ADR-0008), y ninguno lo mira:

- **Asistencia** vigila `CONFIRMADO`/`EN_CAMINO` — un turno que nunca llegó
  a confirmarse no entra ahí.
- **Escalada de urgencia** vigila `PUBLICADO`/`BUSCANDO_PERSONAL` — un turno
  ya asignado tampoco entra ahí.

`ASIGNADO` sin confirmar es, literalmente, el único estado no terminal que
ningún proceso automático del sistema recorre. Es exactamente el caso de la
captura de Julieta.

### Hueco 2 — un turno publicado que nadie tomó sigue "disponible" después de su hora

`ShiftRepository.list_open()` (lo que arma el feed/mapa del trabajador)
filtra por estado pero nunca por `start_at`. Un turno `PUBLICADO` de hace un
mes, que nunca se cubrió, sigue apareciendo como si alguien pudiera
postularse y llegar a tiempo.

## Decisión

### 1. Estado nuevo: `NO_CUBIERTO`

Terminal, alcanzable automáticamente desde `PUBLICADO`, `BUSCANDO_PERSONAL`
o `ASIGNADO` cuando pasa un período de gracia después de `start_at` sin que
el turno llegue a `CONFIRMADO`. El nombre es sugerencia de Julieta —mejor
que la alternativa considerada ("vencido"): conecta directo con la misión
del producto, "cubrir una posición eventual en menos de 10 minutos"
(`PRODUCT.md`). Un turno `NO_CUBIERTO` es, en una palabra, el fracaso de esa
misión para ese turno puntual — y decirlo así, en vez de "vencido" (que sólo
habla del reloj), es más útil para el comercio que lo lee.

**Por qué es un estado nuevo y no una reutilización de `CANCELADO`:** nadie
decide esto — no hay comercio ni trabajador detrás, es el sistema
constatando que el tiempo se agotó. Etiquetarlo como "Cancelado" en la
pantalla del comercio o del trabajador sugeriría que alguien tomó una
decisión activa, que es falso y confunde sobre a quién reclamarle.

**Por qué es terminal y no reabre** (a diferencia de `no_show()`/
`worker_cancel()`, que sí reabren a `BUSCANDO_PERSONAL`): para cuando se
dispara, `start_at` + el período de gracia ya quedaron atrás. No hay más
ventana en la que alguien pueda llegar a cubrirlo — reabrirlo a
`BUSCANDO_PERSONAL` lo pondría de nuevo en el feed como si alguien pudiera
postularse a algo cuyo horario ya pasó (exactamente el Hueco 2, aplicado a
un turno que ya se resolvió).

### 2. Sin impacto de reputación

Decisión explícita de Julieta. Un trabajador asignado que nunca confirmó
**no llegó a comprometerse** — no es lo mismo que faltar a un turno que sí
aceptó (`no_show()`, que sí penaliza). Automatizar un castigo sobre una
ambigüedad (¿no vio la notificación a tiempo? ¿se arrepintió? ¿un bug se lo
impidió?) sin que una persona lo revise es más riesgo que beneficio.

`mark_not_covered()` sólo notifica al **comercio** ("un turno quedó sin
cubrir, podés publicarlo de nuevo"). Al trabajador no se le manda nada: no
hay ninguna acción que pueda tomar con esa noticia, el momento ya pasó.

### 3. La ventana de gracia depende de `urgent`

> **Desde el 2026-12-24 ([ADR-0054](./ADR-0054-avisos-que-dicen-la-verdad.md)) depende de si el
> comercio lo pidió para ya** (`Shift.pedido_para_ya`): lo marcó urgente o lo publicó con menos de
> 6 horas de margen. La marca que pone Oído al acercarse la hora no la acorta.

Segunda decisión explícita de Julieta: *"si la fecha tiene margen para
cubrir el turno se puede esperar, si es para algo inmediato tiene que
resolverse en función de tiempo"*.

Se traduce al campo `urgent` que el sistema **ya tiene** —lo pone el
comercio al publicar, o el propio scheduler de escalada a los 8 minutos sin
cubrirse— en vez de inventar un cálculo nuevo de "cuánto margen tenía este
turno":

| | Ventana después de `start_at` |
|---|---|
| Turno urgente | `NOT_COVERED_GRACE_URGENT` = 30 min |
| Turno normal | `NOT_COVERED_GRACE_NORMAL` = 2 h (mismo valor que `NO_SHOW_GRACE_PERIOD`, no es casualidad: es el margen que el resto del sistema ya considera razonable para una confirmación demorada) |

### 4. `list_open()` deja de ofrecer algo cuyo horario ya pasó

Fix independiente del punto 1-3, y necesario incluso con el scheduler
funcionando: mientras un turno está **dentro** de su período de gracia,
sigue en `PUBLICADO`/`BUSCANDO_PERSONAL` — y sin este fix seguiría
apareciendo en el feed como si alguien pudiera postularse a algo cuyo
horario ya pasó.

Filtro `ShiftModel.start_at > func.now()` **en SQL**, no en Python. El resto
del repo compara fechas en Python (`_naive`, ver `domain/repositories.py`)
para los chequeos del scheduler, que traen todas las filas sin paginar y
deciden después — evita el mismatch naive/aware entre SQLite (tests) y
Postgres (producción). Acá no se puede: `list_open` pagina con
`LIMIT`/`OFFSET`, así que el filtro tiene que ir en el `WHERE` para que la
página sea correcta. Dejar que cada motor calcule su propio "ahora" con
`func.now()` evita el mismo mismatch sin sacrificar la paginación —
verificado empíricamente contra SQLite antes de confiar en el enfoque.

## Alternativas descartadas

**Reabrir a `BUSCANDO_PERSONAL`, como `no_show()`.** Ya explicado en el
punto 1: tiene sentido para un no-show (todavía puede haber margen para
cubrir con otra persona antes/durante el turno), no para algo cuyo horario
ya pasó del todo.

**Penalizar como no-show.** Descartado explícitamente por Julieta: la
ambigüedad de "nunca confirmó" no es lo mismo que "confirmó y no apareció".

**Una ventana de gracia fija para todos los turnos.** Julieta pidió
explícitamente que dependiera de la inmediatez del turno. Se usó `urgent`
(señal ya existente) en vez de calcular un "lead time" nuevo
(`start_at - published_at`), por simplicidad: el comercio ya declara
explícitamente cuándo algo es inmediato, no hace falta inferirlo.

## Consecuencias

**A favor**
- Cierra el punto ciego real: `ASIGNADO` sin confirmar deja de ser
  invisible para todo el sistema.
- El feed dice la verdad: nada de lo que se puede tocar ahí tiene el
  horario ya vencido.
- El comercio se entera y puede volver a publicar, en vez de tener un
  turno colgado sin saber que nunca se cubrió.

**En contra**
- Un estado terminal más para mapear en cada lugar que lista `ShiftStatus`
  (backend: dominio, servicio, dos repos; frontend: tipos, `ShiftCard`,
  `ShiftLifecycleStepper`, familias del panel). Aceptado: la alternativa
  (forzarlo dentro de `CANCELADO`) mentiría sobre quién decidió qué.
- Un tercer job en el scheduler, con su propia ventana de gracia — más
  superficie para razonar al tocar el ciclo de vida del turno en el futuro.

**Efecto colateral encontrado al validar:** 13 archivos de test comparten
una fecha fija (`"2026-06-28T20:00:00"`) que ya quedó en el pasado por el
simple paso del tiempo real. El fix del punto 4 hizo que 9 tests en 2
archivos, que asumían ver esos turnos en el feed sin importar cuándo
corriera el test, empezaran a fallar.

Corregidos esos 2, en dos vueltas: la primera puso la fecha 30 días en el
futuro ("bien lejos, no puede fallar") y rompió otros 2 tests distintos —
`Shift.check_in()` rechaza un check-in más de `EARLY_CHECKIN_WINDOW`
(30 min) antes de `start_at`, y esos tests confirman y marcan llegada casi
en el mismo instante. Con la fecha vieja (ya en el pasado) ese guard nunca
se disparaba, así que el problema estaba oculto. Quedó en **15 minutos**:
sigue siendo "futuro" para `list_open` y cabe cómodo en cualquier ventana de
30 minutos del dominio. Detalle completo en `docs/BUGS.md`.

Los otros 10 archivos quedan documentados como deuda técnica (`TECH_DEBT.md`,
T-DATE) — misma bomba, todavía sin estallar porque nada más los mira por
fecha.

## Actualización 2026-11-18 (U080): un turno reabierto que ya empezó se reofrece

Decisiones de Julieta 4, 16, 18 y 19 del
[tablero de la beta](../planning/BETA_TABLERO.md). Cambia el punto 1 («para
cuando se dispara no hay más ventana en la que alguien pueda cubrirlo») y el
punto 4 (el feed no ofrece nada que ya empezó) **para un caso**: el turno que
alguien tenía y dejó con el horario ya corriendo.

**El problema (hallazgo U080).** Una ausencia siempre cae con el turno
empezado (se marca desde los 15 minutos, [ADR-0007](./ADR-0007-no-show-y-cancelacion-tardia.md)).
El turno volvía a «Buscando personal», pero el feed no lo mostraba (ya había
empezado), nadie recibía un aviso y la pasada de cobertura lo cerraba. El
comercio se quedaba sin la persona y sin ninguna chance de reemplazo, con
horas de turno por delante.

### Qué se decidió

1. **Reofrecer.** Toda transición en la que la persona que tenía el turno lo
   deja (`no_show`, `worker_cancel`, `reject`, `release_worker`) pasa por un
   único paso de dominio, `Shift._reopen`, que mira la hora:
   - todavía no empezó: vuelve a `BUSCANDO_PERSONAL`, como siempre;
   - ya empezó y le quedan **al menos 2 horas** de horario
     (`REOFFER_MIN_REMAINING`, decisión 19; Julieta lo subió de 1 a 2 horas
     el mismo día: nadie toma un turno reabierto por una sola hora), **más 15
     minutos** (`REOFFER_MIN_OFFER_WINDOW`: que quede a la vista al menos ese
     rato; sin el margen, una reapertura con 2 h 00 min 30 s mandaba avisos
     urgentes por un turno que dejaba de ofrecerse a los 30 segundos): vuelve a `BUSCANDO_PERSONAL`
     **reofrecido como urgente** (`reoffered_at`, `urgent`; `escalated_at` se
     marca si no lo estaba, para que la escalada no avise otra vez);
   - ya empezó y le queda menos: pasa **directo a `NO_CUBIERTO`** en la misma
     operación, guardando quién lo tenía como hace `mark_not_covered`. No
     queda un rato en «Buscando personal» esperando a la pasada de cobertura.

   Un turno reofrecido que se vuelve a reabrir repite la regla (ciclo nuevo).
   Un turno publicado que nadie tomó **no** se reofrece: sigue el punto 3 de
   este ADR.
2. **Se ofrece mientras le queden 2 horas.** `Shift.is_open_for_applications`
   y el `WHERE` de `list_open` aceptan un turno reofrecido mientras
   `end_at - REOFFER_MIN_REMAINING > ahora` (`Shift.offered_until`; Inicio,
   Buscar, Mapa, página pública, postularse, soporte). La misma constante
   decide si se reofrece y hasta cuándo se ofrece. Las tarjetas dicen «Ya
   empezó · hasta las HH:MM» (el fin del horario, que es hasta cuando se
   trabaja); el panel del comercio, «Reofrecido como urgente hasta las HH:MM»
   (`offered_until`).
3. **«No cubierto» cuando le quedan menos de 2 horas.** Para un turno
   reofrecido el plazo de la pasada de cobertura es `offered_until`, no
   `start_at` más la gracia (`coverage_deadline`): si nadie confirmó para
   entonces (también si hay alguien asignado sin confirmar), pasa a «no
   cubierto». Quien ya confirmó sigue su curso: llegada, o ausencia
   automática desde que confirmó (como confirmó con 2 horas o más por
   delante, cae antes del fin). El aviso al comercio dice lo que pasó: «lo
   reofrecimos como urgente y no se consiguió reemplazo a tiempo».
4. **Se paga lo que resta, desde que el reemplazo marca la llegada**
   (decisiones 16 y 18). Mientras nadie llegó, el aviso y las pantallas
   muestran el **valor por hora** (`pay_amount` dividido por las horas del
   turno, `Shift.hourly_pay_amount`). Al marcar la llegada queda fijo
   `prorated_pay_amount` = `pay_amount` × (lo que resta desde la llegada) /
   (duración del turno), al peso entero (mitad para arriba), nunca más que lo
   publicado. `Shift.amount_due` es el único lugar que decide qué se paga, y
   lo usan las ganancias del trabajador. No se puede marcar la llegada a un
   turno reofrecido cuyo horario ya terminó. **Sólo en reofrecidos:** quien
   llega tarde a un turno común cobra lo publicado, como hasta hoy. La
   referencia de pago ([ADR-0012](./ADR-0012-pago-de-referencia.md)) sigue
   usando el valor publicado. El monto prorrateado lo ven el comercio dueño y
   la persona asignada.
5. **Avisos.** A quienes están cerca (el círculo de la escalada y los
   favoritos, sin quien ya tuvo ese turno y lo dejó), un aviso urgente por
   reapertura con el valor por hora. Al comercio, **uno** que dice qué pasó y
   qué sigue. Detalle en `docs/reference/NOTIFICATIONS.md`.
6. **Quien lo toma ya empezado:** su recordatorio y su ausencia se cuentan
   desde que confirmó, y su puntualidad no se mueve. Sólo en un turno
   reofrecido: en un turno común confirmado tarde todo se sigue contando
   desde el inicio
   ([ADR-0008](./ADR-0008-asistencia-simplificada-y-no-show-automatico.md),
   actualización del mismo día).

7. **Suspender al reemplazo no reofrece el turno.** Suspender una cuenta sólo
   reabre los turnos que todavía no empezaron
   ([ADR-0024](./ADR-0024-efectos-de-una-suspension.md), punto 3: lo empezado no se
   toca), y un turno reofrecido ya empezó. Si se suspende a quien lo tomó, el
   turno sigue su curso hasta la ausencia automática, contada desde que
   confirmó (punto 6), y ahí se reofrece si le quedan al menos 2 horas (o pasa
   a «no cubierto»). Por si eso cambia, la reapertura por suspensión ya usa
   lo que devuelve `release_worker` y el mismo aviso que el resto
   (`_announce_reopen`): reofrecido, con el aviso urgente a quienes están
   cerca; sin cubrir, sin devolver a la carrera a los rechazados.

Migración `0053`: `shifts.reoffered_at`, `confirmed_at` y
`prorated_pay_amount`, las tres nullable y sin datos que copiar.

### Descartado

- **Reofrecer también los turnos que nadie tomó.** La decisión 4 es sobre el
  turno reabierto: ahí el comercio contaba con alguien y lo perdió. Un turno
  sin postulantes a su hora sigue la gracia de este ADR.
- **Pagar el turno entero al reemplazo.** El comercio pagaría horas que nadie
  trabajó; con el valor por hora a la vista, quien lo toma sabe qué cobra.
- **Contar el pago desde que confirma o desde que lo asignan.** La llegada es
  el único momento que las dos partes pueden verificar (se marca en el local).
- **Un tope a la ausencia automática del reemplazo en `end_at`.** Dejaría
  ausente a quien confirmó sobre el final sin tiempo de llegar.

### Queda abierto

- `ApplicationService.apply` nunca miró la hora de inicio de un turno común
  (sólo el estado): por la API se puede postular a un turno abierto que ya
  empezó y todavía no se cerró. No lo ofrece ninguna pantalla. No se tocó
  acá para no cambiar otra regla en el mismo PR; para el turno reofrecido sí
  se rechaza la postulación pasado `end_at`.

## Actualización 2026-11-18 (decisión 22)

El punto 2 dice que `mark_not_covered()` le avisa al comercio. Hay una excepción: si la cuenta del comercio está suspendida cuando el turno vence (estaba oculto, [ADR-0024](./ADR-0024-efectos-de-una-suspension.md)), el turno pasa igual a `NO_CUBIERTO` pero **no sale ningún aviso** y queda marcado (`shifts.not_covered_while_suspended`) para dejarlo **fuera de las métricas de cobertura**, del numerador y del denominador. La marca va en el turno, y no se mira la cuenta al calcular, porque la cuenta puede reactivarse después. El detalle de qué métricas, en la actualización del mismo día del ADR-0024.

## Actualización 2026-12-23 ([ADR-0053](./ADR-0053-ningun-turno-queda-trabado.md))

El hueco 1 (un turno asignado que nadie confirma) ahora se resuelve antes: la persona elegida tiene un plazo y, si no contesta, el turno vuelve a buscar personal con tiempo para cubrirse. Lo que dice este ADR sigue valiendo para los que se asignaron sin plazo y para los que nadie tomó. No confirmar sigue sin tener impacto en la reputación.

## Actualización 2027-01-01 (auditoría antes de la beta, A1): cinco minutos de margen, y nadie se postula después

El punto 4 decía que el Inicio no ofrece nada que ya empezó. Quedaban dos huecos:

- **Postularse no miraba la hora** (salvo en los turnos reofrecidos). Quien tenía el turno
  guardado, o abierto de antes, se podía postular horas después del inicio, hasta que esta
  pasada lo cerraba: la persona se ilusionaba y el comercio recibía a alguien que ya no
  llegaba. Ahora `ApplicationService.apply` usa la misma regla que el Inicio
  (`Shift.is_open_for_applications`) y contesta 409 `turno_ya_empezo`, «Este turno ya
  empezó: ya no se puede postular». El chequeo va después de los que esconden el turno
  (comercio suspendido, cuentas de prueba): a quien no lo puede ver se le sigue contestando
  lo mismo que si no existiera.
- **Un turno se puede publicar hasta cinco minutos después de empezar**
  (`TOLERANCIA_INICIO`, `shift/domain/schedule.py`), pero publicado así no lo veía nadie.
  Ahora la regla es una sola: el turno se ofrece y acepta postulaciones **hasta cinco
  minutos después del inicio**. El índice público (`list_public_index`) sigue listando sólo
  lo que todavía no empezó.

Pedido: Abril («lo que sea mejor para el sistema», 2027-01-01), con la recomendación que
había quedado escrita en la auditoría.
