# ADR-0064 — Postularse vale para los lugares iguales de un evento

**Estado:** aceptado · **Fecha:** 2027-01-01 · **Pedido:** Abril (dibujo «hoy / propuesta»
2b, «Buscar con un evento»).

Completa [ADR-0003](./ADR-0003-quantity-single-assignment.md) (un turno, una persona),
[ADR-0026](./ADR-0026-postulacion-desasignada.md) (quien tuvo el turno y lo dejó) y
[ADR-0053](./ADR-0053-respuesta-con-plazo-y-turnos-superpuestos.md) (plazo para confirmar y
turnos superpuestos).

## Contexto

Un evento publica un turno por persona (ADR-0003): «3 mozos» son tres turnos idénticos. Quien
trabaja veía tres tarjetas iguales y se postulaba a una; si el local elegía a otra persona para ese
turno, quedaba afuera aunque sobraran dos lugares. Si se postulaba a las tres y confirmaba una, le
llegaba «Retiramos 2 postulaciones».

## Decisión

1. **Lugares iguales.** Dos turnos son «lugares iguales» si son del mismo evento (`event_id`) y tienen el
   mismo puesto, la misma hora de inicio y de fin y el mismo pago. Un turno sin evento no tiene lugares
   iguales. Si el comercio edita uno (otro pago, otro horario), deja de ser igual a los demás.
   Función pura en `backend/app/modules/shift/domain/lugares_iguales.py`.
2. **Postularse a uno es postularse a todos.** `ApplicationService.apply` crea (o reactiva, con las reglas
   de hoy) la postulación en **cada lugar igual que acepte postulaciones en ese momento**. Si el turno
   pedido ya no está abierto pero queda un lugar igual abierto, vale igual (no es 404). Un lugar donde la
   persona ya figura y no puede volver a postularse (por ejemplo `desasignada`) se saltea sin fallar.
   Si ningún lugar queda abierto, el error de hoy. Todas las guardas de hoy valen (arenero, comercio
   suspendido, ya empezó, «Puedo ir ya» y «lo que vio», que se guarda en cada fila). La carrera de
   `_undo_if_shift_closed` se resuelve lugar por lugar: sólo falla si no sobrevive ninguno. Devuelve la
   postulación del turno pedido si sobrevivió; si no, la de otro lugar.
   **Un solo aviso al comercio** por postulación al grupo (no uno por lugar), y un solo empujón a la
   revisión de identidad.
3. **Retirar es retirar de todos.** `ApplicationService.withdraw` retira la postulación pedida y, con
   ella, las de los lugares iguales: las pendientes **y también las rechazadas** (si no, al reabrirse un
   lugar volvería a figurar quien se bajó). Hace falta una transición nueva en la entidad para pasar de
   rechazada a retirada; que sea un método con nombre propio y su prueba. Un solo refresco al comercio.
4. **Quien consigue un lugar deja de figurar en los otros.** Cuando la persona **confirma** un lugar (los
   dos caminos: `confirm_assignment` y `_aceptar_y_confirmar`), sus postulaciones pendientes o rechazadas
   en los lugares iguales pasan a retiradas **sin aviso**: el «Retiramos tu postulación» no nombra a los
   lugares iguales (sí a los demás turnos que se superponen, como hoy). Cuando la persona **rechaza o
   cancela** un lugar (motivos `rechazo` y `cancelacion`), también: no puede ir a ese horario. Con
   `sin_respuesta` y `ausencia` no se toca nada.
5. **No se elige dos veces a la misma persona.** `assign_worker` rechaza con el error de «ya está ocupada»
   a quien ya tiene asignado o confirmado un lugar igual.
6. **Al reabrirse un lugar, entra quien sigue en carrera.** Después de `_restore_rejected_applicants`,
   quien tenga alguna postulación pendiente o rechazada en un lugar igual y ninguna aceptada en el grupo
   queda pendiente también en el lugar reabierto: si no tenía fila, se crea; si la tenía retirada, se
   reactiva; si figura como `desasignada` ahí, no se toca.
7. **Cancelar no repite avisos.** Cancelar un lugar no le avisa a quien sigue pendiente en un lugar igual
   abierto. Cancelar el evento entero le avisa **una vez por persona**, no una por lugar.
8. **La pantalla sabe cuántos lugares hay.** El listado que usa quien trabaja (`GET /shifts/feed` y el
   detalle del turno si lo usa la misma respuesta) suma `equal_places_open`: cuántos lugares iguales
   abiertos hay contando ése (`null` si el turno no es de un evento). Se calcula con una sola consulta
   para toda la página, no una por turno.

## Qué no cambia

Un turno sigue siendo para una persona (ADR-0003). El comercio ve y elige por lugar,
como hoy: cada lugar tiene su lista y la persona figura en todas. No se esconden los pagos de los otros
puestos del evento: cada turno tiene su página pública. «Buscar» muestra todos los puestos y no esconde los
pagos, como hoy.

## Qué se descartó

Una sola postulación «del grupo» que se muda de turno (rompe la regla de una
postulación por turno y persona, y todo lo que se apoya en ella); un turno con cupo para varias personas
(ADR-0003); y dejarlo como está avisando «postulate a las tres».

## Consecuencias

Una persona que se postula a un grupo de 3 cuenta como 3 postulaciones en las métricas
de administración. «Ver más» en Buscar (la lista trae 50) queda para
otro cambio.

## Al programarlo

Casos que la regla no nombraba, resueltos con el mismo criterio:

- La invitación («Voy») es un tercer camino de confirmación: vale el punto 4. A quien ya tiene
  un lugar no se lo puede invitar a otro igual, ni puede aceptar una invitación vieja (punto 5).
- A quien ya tiene un lugar asignado o confirmado, postularse a otro igual le contesta «ya te
  habías postulado»; las pantallas tampoco le ofrecen ese grupo.
- Se puede retirar desde un lugar donde la persona quedó rechazada si en otro igual sigue
  pendiente.
- La clave de «lugar igual» incluye la moneda. No mira propinas, comida ni dirección.
- Pedir el mismo lugar que ya es suyo (pantalla vieja) contesta lo mismo.
- Al reabrirse un lugar, una fila rechazada de un lugar **cancelado** no cuenta como «en
  carrera»: quien sólo tenía fila en un lugar cancelado no entra. Si estaba pendiente, recibió
  el aviso de la cancelación; si ya había quedado afuera porque ese lugar se cubrió, no recibe
  ninguno (como hoy: quedar afuera de un lugar cubierto no avisa). Un fallo al anotar a alguien
  no corta a las demás ni la reapertura.
- El Inicio muestra una tarjeta por grupo (sin la pastilla «3 lugares») y, después de
  postularse desde el Inicio o el Mapa, los iguales dejan de ofrecerse sin recargar.
- `GET /applications/mine` se pide con el tope máximo (100), porque un evento gasta una fila por
  lugar.
