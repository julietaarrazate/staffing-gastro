# ADR-0056 — Lo acordado no cambia: lo publicado sólo mejora y un sí vale para lo que se vio

**Estado:** aceptado · **Fecha:** 2026-12-24 · **Pedido:** Julieta («todo lo que
consideres que sea para la protección de ambos lados. Entonces, que no se pueda
bajar el precio»).

Cambia lo decidido el 2026-11-26 para «Editar turno» (se podía bajar el pago con
aviso) y extiende a «Voy» y «Confirmar» el criterio de «Puedo ir ya»
([ADR-0034](./ADR-0034-carril-urgente.md), punto 7).

## Contexto

Con alguien elegido, confirmado o trabajando no se edita nada (`Shift.is_editable`,
2026-11-26). Eso está bien y no cambia: esa persona ya organizó su día. Antes de
elegir quedaban cuatro huecos:

1. **El pago se podía bajar** con gente postulada. Se le avisaba, pero quien no veía
   el aviso confirmaba creyendo que era el de antes.
2. **Quien tenía una invitación no se enteraba** de un cambio. «Voy» confirma en un
   solo paso ([ADR-0046](./ADR-0046-invitar-a-un-turno.md)): no hay una segunda
   pantalla donde darse cuenta.
3. **Un cambio mientras la persona miraba el turno.** «Voy», «Confirmar» y «Puedo ir
   ya» decían que sí a lo que hubiera en el servidor, no a lo que ella tenía delante.
4. **El lugar se podía cambiar** por la API con gente postulada, sin aviso. Ninguna
   pantalla lo ofrecía.

## Decisión

### 1. Lo publicado sólo puede mejorar

- El **pago** de un turno publicado sube, no baja; las **propinas** y la **comida** se
  suman, no se sacan. Vale se haya postulado alguien o no: es lo que la gente leyó para
  decidir, y no sabemos quién lo está mirando.
- Un **borrador** se corrige libremente: no lo leyó nadie.
- **Si el comercio se equivocó, rehace el turno.** Al escribir un pago más bajo, «Editar
  turno» ofrece «Rehacer con $X»: cancela éste y deja uno igual, con el pago nuevo, en
  el último paso de publicar. No le descuenta del plan (el uso se suma al cerrarse un
  turno trabajado, [ADR-0048](./ADR-0048-uso-del-plan-al-completar.md))
  ni cuenta como cancelación tardía (nadie se había comprometido,
  [ADR-0007](./ADR-0007-no-show-y-cancelacion-tardia.md)). A quien se había postulado
  le llega que se canceló. «Rehacer» no se ofrece si con ese horario el turno nuevo no se
  podría publicar (ya empezó, empieza en minutos, dura menos de 1 hora o más de 16): el
  comercio se quedaría sin ninguno.
- La regla se dice antes: al cargar el pago de un turno o de un evento y al editar.

### 2. Con gente postulada o invitada, el puesto y el lugar no cambian

Son otro trabajo. El **horario** sí se puede corregir, y se le avisa a cada persona
postulada y a cada una con una invitación sin contestar. A la invitada se le renueva el
plazo: se invita una sola vez por turno, y un cambio sobre la hora la dejaba afuera sin
poder pensarlo.

### 3. Un sí vale para lo que se vio

«Voy», «Confirmar» y «Puedo ir ya» mandan el horario y el pago que la persona tenía en
pantalla. Si el horario es otro, o el pago es menor, el servidor no hace nada y contesta
409 `turno_cambio`; la app relee el turno, muestra cómo quedó y ella decide de nuevo. Que
el pago haya subido no cambia un sí. «Postularme» no los manda: no compromete, y después
se confirma con todo a la vista.

Una versión de la app anterior a ésta no los manda y se acepta como hasta ahora: exigirlo
dejaría sin poder confirmar a quien no actualizó.

### 4. «Te eligieron» dice el horario entero y cuánto paga

En el aviso y en el mail: es lo que acepta al confirmar, y le queda escrito.

## Consecuencias

- Sin migración. Las reglas viven en `backend/app/modules/shift/domain/lo_acordado.py`
  y la parte de la app en `frontend/lib/lo-acordado.ts`.
- **Cuando se exija el tope del plan** (hoy no hay tope, `SUBSCRIPTIONS_ENFORCED`): con el
  tope alcanzado no se puede publicar otro, así que «Rehacer» tiene que mirarlo antes de
  cancelar. Está anotado entre lo que falta para prender el cobro
  ([tablero](../planning/BETA_TABLERO.md)).
- Un puesto de un evento no tiene «Rehacer»: quedaría afuera del evento. La pantalla dice
  cómo corregirlo.
- Entre que se cancela y se publica el nuevo no hay turno publicado. Si el comercio
  abandona ahí, el borrador lo espera en esa pestaña.

## Lo que se descartó

- **Bajar el pago si todavía no se postuló nadie.** Era la opción intermedia. No sabemos
  quién lo está leyendo ni quién lo compartió por WhatsApp, y rehacerlo cuesta lo mismo.
- **Que el pago nuevo valga sólo para quien se anote después** (lo hace Temper). Dos
  pagos para un mismo turno de una sola persona no se pueden explicar en una línea.
- **«Proponer un cambio» a quien ya confirmó** (lo hace Coople: vale si la persona
  acepta). Es el próximo paso, después de abrir: necesita su propia pantalla, su aviso y
  qué pasa si no contesta.

## Referencias

Qwick y Instawork sólo dejan subir el pago de un turno publicado; en Instawork, para
bajarlo se cancela y se publica de nuevo. Coople exige que la persona acepte cualquier
cambio. Consultadas el 2026-12-24:
[Qwick](https://support.qwick.com/en/articles/5569985) ·
[Instawork](https://help.instawork.com/en/articles/10275553-how-do-i-change-the-rate-for-a-shift-i-have-scheduled) ·
[Temper](https://help.temper.works/en/articles/1265490-how-can-i-modify-a-shift) ·
[Coople](https://help.coople.com/en/articles/16004057-how-do-i-edit-a-published-shift).
