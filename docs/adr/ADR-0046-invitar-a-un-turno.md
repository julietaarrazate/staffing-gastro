# ADR-0046 — Invitar a un turno

**Estado:** aceptado e implementado · **Fecha:** 2026-12-20 · **Pedido:**
Julieta. Convive con [ADR-0005](./ADR-0005-pagos-y-antidesintermediacion.md) (el plan
cuenta al publicar), [ADR-0016](./ADR-0016-bloqueo-optimista-del-turno.md)
(concurrencia optimista sobre el turno) y
[ADR-0044](./ADR-0044-posthog-medicion-y-grabacion.md) (medición).

## Contexto

Hasta hoy un turno sólo se cubría si alguien se postulaba (o si el comercio
elegía a alguien de «Recomendados», que asigna sin preguntar). Cuando nadie
se postula, el comercio ve gente cerca en Buscar y en la ficha pero no tiene
cómo llamarla. Julieta: «los comercios deben poder invitar a personal
cercano, más cuando nadie se postula; el trabajador elige si quiere ir; que
no se pisen si invita a muchos; una invitación por trabajador por turno».

## Decisión

### 1. Una tabla aparte, en el módulo de turnos

`shift_invitations` (migración `0079`): turno, persona, comercio, estado
guardado (`pendiente`, `aceptada`, `rechazada`), `expires_at`,
`responded_at` y `ronda_cerrada_at`. **Una por persona por turno** (UNIQUE
en la base). Vive en `backend/app/modules/shift/` (dominio en
`domain/invitacion.py`, caso de uso en `application/invitaciones.py`). La
invitación **no da acceso al CV**: eso sigue siendo de quien se postula.

### 2. Se invita persona por persona, sin envío masivo

Desde la ficha («Invitar a un turno» → elegir turno), desde Buscar con
`?turno=` y desde «Recomendados» (al lado de «Elegir», sin reemplazarlo).
No hay «Invitar a todos»: el comercio elige a quién.

### 3. Topes

- **10 invitaciones vigentes por turno a la vez.** Las que dicen que no o
  vencen liberan el lugar.
- **150 por comercio por día** (`RateLimiter`, como los de asignar).
- **5 recibidas por persona por día argentino** (`hoy_art`), sumando todos
  los comercios.
- Sólo se invita a quien tiene **«Recibo turnos»** prendido y, con la
  verificación obligatoria, a quien **verificó su identidad**.

Si la persona no se puede invitar por «Recibo turnos» apagado, cuenta
inactiva, el tope diario o porque ya tiene otro turno a esa hora, la
respuesta es **un 409 genérico** («Esta persona no puede recibir
invitaciones ahora. Elegí a otra.») que no dice cuál: no se revela nada de
la otra persona, y su agenda no se puede sondear invitando a distintas horas. La ficha sí muestra
«No está recibiendo turnos ahora» porque ese dato ya es público en ella.

### 4. Vence según la urgencia

`expires_at` se fija al invitar: turno que empieza en menos de 3 h → 15
min; en menos de 24 h → 1 h; más lejos → 4 h; nunca después del inicio
del turno. Las constantes viven en `shift/domain/invitacion.py` y las usa
también el panel (`lib/invitaciones.ts`) para el empujón.

### 5. El estado que se ve se calcula al leer

Vigente = pendiente, sin vencer, y el turno todavía admite asignar y está
abierto. Si no: aceptada, rechazada, vencida, cubierto (otro tomó el
turno) o cancelado. No hay tarea que reescriba estados.

### 6. «Voy» asigna y confirma de una

> **Desde el 2026-12-24** ([ADR-0056](./ADR-0056-lo-acordado-no-cambia.md)): «Voy» vale para
> el horario y el pago que la persona tenía en pantalla. Si el comercio los cambió en el
> medio, 409 `turno_cambio` y decide de nuevo. Y si cambia el horario, a cada invitación sin
> contestar se le avisa y se le renueva el plazo.

Con todas las guardas de tomar un turno: identidad verificada, cuenta
activa, `lock_agenda` y choque de horarios. Si otro ganó la carrera (el
comercio eligió a alguien, o aceptó otro invitado), la concurrencia
optimista del turno lo frena y la ruta responde **409 «Este turno ya se
cubrió»**. Aceptar una vencida: 409 «Esta invitación venció». El doble
toque de quien ya quedó confirmado devuelve 200 sin efecto. Al aceptar se
cierran las postulaciones pendientes como al elegir y se retiran las de esa
persona que se pisan en horario.

### 7. El plan no se toca al aceptar

El plan ya cuenta al publicar (ADR-0005). Registrar el uso al completar
el turno es otro cambio, con su propio ADR.

### 8. El comercio se entera

En el panel, cada turno abierto muestra «N invitaciones esperando · N
dijeron que no · N no respondieron a tiempo». Cuando **todas** las
invitaciones vigentes de un turno vencieron o dijeron que no sin que nadie
aceptara, le llega **un solo aviso** («Nadie aceptó tu invitación»), por el
planificador (`run_invitation_round_check`) o en el momento en que la
última dice que no; `ronda_cerrada_at` evita repetirlo.

### 9. Postulantes que no se pueden elegir

`GET /shifts/me` agrega `eligible_applicants_count`. Si hay postulantes
pero ninguno elegible (falta verificar la identidad), el panel lo dice,
«Ver postulantes» queda neutro (sin tomate) y ofrece invitar a gente
verificada cerca. Si pasó el plazo de urgencia desde la publicación sin
postulantes, el panel dice «Nadie se postuló todavía: invitá a gente
cerca» y lleva a `/search?turno={id}&skill={puesto}`.

### 10. Medición sin datos personales

PostHog: `invitacion_enviada` (cuántas esperando), `invitacion_aceptada` y
`invitacion_rechazada` (tramo de minutos desde la invitación),
`invitacion_vencida` (al leerla vencida, una vez por invitación) y
`turno_cubierto` con `via: invitacion | postulacion`.

## Fuera de este cambio

- **Eventos con varios puestos:** fase 2. Hoy se invita a un turno suelto.
- Registrar el uso del plan al completar el turno.

## Consecuencias

- Una notificación nueva para quien trabaja (`shift_invitation`, push de
  prioridad alta que caduca en 1 h) y otra para el comercio
  (`shift_invitations_unanswered`).
- La exportación de datos suma «invitaciones recibidas» y «invitaciones
  enviadas»; el borrado de cuenta las elimina.
- Los topes son exactos: invitar toma el lock de la agenda de la persona y
  el de la fila del turno (en ese orden, el mismo que aceptar) hasta guardar
  la invitación, así dos invitaciones simultáneas no pasan juntas ni el tope
  de 10 por turno ni el de 5 por día.
- El aviso «Nadie aceptó tu invitación» lo manda sólo quien cerró la ronda
  (el UPDATE devuelve si cambió algo), aunque el scheduler y un «No puedo»
  lleguen a la vez.
