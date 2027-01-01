# ADR-0053 — Ningún turno queda trabado esperando a alguien

**Estado:** aceptado · **Fecha:** 2026-12-23 · **Pedido:** Julieta, primera
tanda de la auditoría previa a la beta (puntos 1 a 4).

## Contexto

Había cuatro momentos en los que un turno quedaba esperando a una persona que no
iba a contestar, y nadie más podía destrabarlo:

1. **La salida sin marcar.** Sólo la podía marcar quien trabajó, parada en el
   local. Si se olvidaba y se iba, el turno quedaba abierto para siempre: no se
   podía cerrar, pagar ni calificar.
2. **Un turno trabajado que se cancelaba.** Mientras faltaba esa salida, el
   comercio podía cancelar el turno entero, ya terminado. La persona perdía el
   chat y no podía avisar que no cobró.
3. **La persona elegida que no contesta.** El turno quedaba reservado para ella
   hasta después de la hora de inicio
   ([ADR-0015](./ADR-0015-turno-no-cubierto.md)). El comercio no podía elegir a
   otra: sólo cancelar.
4. **Elegir a quien ya tenía otro turno a esa hora.** Se elegía con un solo
   toque, sin aviso, y esa persona no podía confirmar: se caía en el caso 3.

La regla que faltaba es una sola: **todo estado que espera a una persona tiene un
plazo, y la otra parte siempre tiene cómo seguir.**

## Decisión

### 1. Quien fue elegido tiene un plazo para confirmar

- Es el mismo de las invitaciones ([ADR-0046](./ADR-0046-invitar-a-un-turno.md)):
  15 minutos si el turno empieza en menos de 3 horas, 1 hora si empieza en menos
  de 24, 4 horas si falta más. Se fija al elegir (`confirm_by`) y se dice en el
  aviso, en el mail, en «Mis turnos», en el Inicio, en el panel y en Candidatos.
- A mitad del plazo le llega un recordatorio, uno solo.
- Si se cumple, el turno vuelve a buscar personal (`Shift.expire_assignment`), los
  demás postulantes vuelven a la lista y se les avisa a los dos.
- **No es una falta.** No suma cancelaciones. La postulación queda con la marca
  «No contestó a tiempo» (`sin_respuesta`) y la persona se puede volver a
  postular; es la única marca de [ADR-0026](./ADR-0026-postulacion-desasignada.md)
  con la que puede.
- **El plazo lo hace cumplir el reloj, no el botón.** Si la persona confirma
  tarde pero antes de que el reloj la suelte, el turno es suyo: nadie más lo tenía.

### 2. «Elegir a otra persona»

El comercio puede no esperar más a quien eligió y todavía no confirmó
(`POST /shifts/{id}/unassign`). Tampoco le cuesta reputación a nadie. La
postulación queda con la marca «No había confirmado» (`cambio`). Con la persona ya
confirmada no se puede: eso es cancelar.

Si la habían elegido **sin que se postulara**, esa marca no le impide postularse:
nunca pidió el turno y no hizo nada para perderlo (2026-12-29).

### 3. Terminado el horario, la salida la marca cualquiera de los dos

- La persona, desde donde esté: después del fin no se le pide la ubicación. Antes
  del fin sigue haciendo falta estar en el local.
- El comercio, con «Ya se fue» (`POST /shifts/{id}/company-check-out`), desde la
  hora de fin.
- A los 15 minutos del fin, si nadie la marcó, sale un aviso a cada uno.
- A las 12 horas la marca Oído, y sigue el cierre de siempre: recordatorio a las
  24 horas de la salida y cierre solo a las 72
  ([ADR-0008](./ADR-0008-asistencia-simplificada-y-no-show-automatico.md)).
- **La hora de salida no se inventa.** Queda cuándo se marcó, y `check_out_by` dice
  quién (`comercio` u `oido`; vacío si fue la persona).

### 4. Un turno ya trabajado no se cancela

Con la llegada marcada y el horario cumplido, el turno se cierra y se paga; no se
cancela (`Shift.can_be_cancelled`). Completa la regla del 2026-11-18 (ADR-0007),
que sólo miraba si la salida estaba marcada.

En el medio del turno sí se puede cancelar, y le sigue contando como cancelación
tardía. Pero si la persona ya había llegado (`cancelled_after_arrival`):

- puede decir si cobró o no lo que trabajó;
- el chat sigue abierto 30 días, como en un turno terminado;
- el comercio puede marcar que le pagó. El turno **sigue cancelado**: sólo queda
  `paid_at`. No suma ni resta en «paga a tiempo», porque no se trabajó entero;
- sigue a la vista en la semana actual, para los dos, hasta que uno diga que está
  pago. Si nadie dice nada, a los 30 días se deja de pedir: puede que no hubiera nada
  que pagar. Con un «no cobré», no vence.

### 5. Elegir pregunta antes, y dice a quién no se puede

- «¿Elegís a Ana?» dice cuánto tiene para confirmar y qué pasa si no contesta.
- Con el carril urgente ([ADR-0034](./ADR-0034-carril-urgente.md)), quien
  se ofreció para ya queda confirmado en el momento, y la pregunta lo dice. Si los
  postulantes no cargaron y no se sabe, dice las dos cosas en vez de prometer un plazo.
- Quien ya tiene un turno a esa hora va al final de la lista, con «Ya tiene un
  turno a esa hora» y sin botón. Si igual se la elige (una pantalla vieja), el
  servidor contesta 409 y dice por qué. «Recomendados» no la trae.

## Por qué así

- **El mismo plazo que las invitaciones:** para quien contesta es la misma
  situación, y una sola regla se explica y se recuerda mejor que dos.
- **Sin castigo por no contestar:** quien no confirmó no se había comprometido. Es
  el criterio de ADR-0015.
- **12 horas** alcanzan para acordarse al otro día y no estiran el cobro: el cierre
  solo empieza a contar cuando hay una salida.
- **Un cancelado no pasa a `pagado`:** `pagado` quiere decir trabajado entero.
  Cuenta en las ganancias, en la reputación y en las métricas de cobertura.

## Descartado

- **Cerrar el turno directo a las 12 horas**, sin pasar por la salida: el comercio
  se quedaría sin sus dos avisos y sin tiempo para revisarlo.
- **Seguir pidiendo la ubicación después del fin:** es justo lo que lo trababa.
- **Que el turno siga ofreciéndose mientras se espera:** dos personas podrían creer
  que es suyo.

## Consecuencias

- Migración 0081: cinco columnas opcionales en `shifts` (`assigned_at`,
  `confirm_by`, `confirm_reminder_sent_at`, `check_out_reminder_sent_at`,
  `check_out_by`). La versión anterior anda con ella
  ([ADR-0052](./ADR-0052-volver-atras-con-la-base-migrada.md)).
- **Lo que ya estaba en la base:** a quien se eligió antes de este cambio no se le
  pone un plazo (`confirm_by` vacío); lo resuelve la cobertura, como hasta ahora.
  Las salidas viejas sin marcar sí entran: las marca Oído en la primera pasada.
- **Los plazos los vence el reloj interno.** Si se para, no vence nada y todo queda
  como antes de este cambio; avisa el monitor de `/health/db`.
- El plazo corre también de madrugada. A quien se elige a la 1 para un turno de esa
  noche le vence a las 2.
- Caso raro: si se vuelve a la versión anterior y después otra vez a ésta, un turno
  que en el medio pasó de una persona a otra puede traer el plazo de la primera, y
  soltarse antes de tiempo. Se avisa a los dos, y el comercio la puede elegir de
  nuevo.
