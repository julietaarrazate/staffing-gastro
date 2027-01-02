# ADR-0063 — Locales validados: un turno se hace en un local del comercio que alguien revisó

**Estado:** aceptado, en construcción por partes · **Fecha:** 2027-01-01 · **Pedido:** Abril
(auditoría antes de la beta, 2026-12-29: «el comercio tiene que tener la dirección del
comercio, no puede estar cambiando de dirección», «que cargue las diferentes sucursales que
tenga y eso se valida. Porque si no, cualquiera podría poner cualquier dirección», «en los
eventos sí puede ser que alguien haga un evento en diferentes lugares»). Vio los dibujos
«hoy / propuesta» 15 y 16; el 2027-01-01 dejó la decisión en manos de quien coordina («lo
que sea mejor para el sistema»). Lo que no estaba en los dibujos está marcado abajo como
decisión de quien coordina.

Completa [ADR-0013](./ADR-0013-verificacion-de-comercio.md) («negocio verificado» mira la
constancia, no el lugar) y toca el lugar del turno que usan
[ADR-0054](./ADR-0054-avisos-que-dicen-la-verdad.md) (a quién se avisa según la zona) y
[ADR-0008](./ADR-0008-asistencia-simplificada-y-no-show-automatico.md) (la llegada se marca
cerca del lugar).

## Contexto

Leído en el código el 2026-12-29:

- El comercio tiene **una sola** dirección con su punto (`CompanyProfile`). No hay sucursales.
- Al crear o editar un turno, el servidor **acepta la dirección y el punto que le manden**.
  «En tu local» lo arma la pantalla; por dentro nada lo exige.
- La dirección del comercio **no la revisa nadie**. «Negocio verificado» existe, pero no mira
  el lugar y no hace falta para publicar.

Consecuencia: cualquier cuenta de comercio puede citar a una persona en cualquier dirección.
Es un problema de seguridad de quien va a trabajar, antes que de prolijidad.

Cómo lo resuelven plataformas parecidas (fuentes en el documento privado de producto): una
revisa cada local nuevo antes de dejar publicar; otra guarda los lugares y verifica la
empresa contra el registro; las de gestión de personal cobran por local. Ninguna deja una
dirección libre sin pasar por un lugar guardado.

## Decisión

1. **El comercio tiene locales.** Cada local tiene un nombre corto («Palermo»), dirección,
   barrio y punto, y un estado: **en revisión**, **validado** o **rechazado** (con motivo).
   Viven en el módulo `company` (`company_locations`).
2. **Valida una persona del equipo**, desde administración. Mira que el negocio esté
   verificado (la cola lo muestra) y que el lugar exista con ese nombre. No se piden
   documentos nuevos. Puede rechazar, con un motivo que el comercio lee; al corregirlo, el
   local vuelve a la cola. **Se decide sobre lo que se vio:** el pedido de validar o rechazar
   lleva la dirección y el punto que quien revisa tenía a la vista, y si el comercio los
   cambió mientras tanto no se decide nada. Y el local lleva un número de versión, como los
   turnos ([ADR-0016](./ADR-0016-bloqueo-optimista-del-turno.md)): si el comercio lo muda en el
   mismo instante en que lo validan (o al revés), el segundo guardado no pisa al primero.
   *(Decisión de quien coordina.)* La decisión se le avisa al comercio en la app.
3. **Un local nuevo, o uno al que le cambian la dirección o el punto, queda en revisión.**
   Cambiarle el nombre no. Los turnos ya publicados no cambian: llevan copiada la dirección
   con la que salieron.
4. **Un turno normal se hace en un local validado.** El pedido lleva el local
   (`location_id`) y **el servidor copia de ahí la dirección, el barrio y el punto**; lo que
   mande la pantalla en esos campos no se usa. Se controla al crear, al editar y al publicar.
5. **El local principal es la dirección del perfil.** Para que todo lo que hoy lee la
   dirección del comercio siga andando (mapa, «cerca», ficha pública), el primer local y la
   dirección del perfil son el mismo dato: cambiar uno cambia el otro, y manda a revisión
   (también si al perfil le llega la dirección escrita sin el punto: el local toma la
   dirección, conserva su punto y vuelve a revisión).
   El principal no se borra (se muda). **Un local validado no se corre de a poco:** si lo
   que llega es el mismo lugar con el punto a metros (hasta 30), queda guardado el punto que
   se validó; más lejos, es otro lugar y vuelve a revisión. Hay un tope técnico de 20
   locales por comercio, para que una cuenta no llene la cola; no es un tope comercial.
   *(Decisión de quien coordina.)*
6. **El evento puede ser en otro lugar**, con tres condiciones: negocio verificado, al menos
   un local validado, y nombre del lugar. Durante la beta cada uno se revisa antes de salir,
   y la dirección exacta la ve sólo quien queda elegido; antes, el barrio. *(Esta parte llega
   en su propio cambio, la parte C. Hasta entonces el evento sigue como hoy y, con el
   interruptor prendido, lo pide un comercio con al menos un local validado: quien validó ese
   local ya miró si el negocio estaba verificado.)*
7. **Entra apagado.** La regla del punto 4 vive detrás de `LOCALES_VALIDADOS_OBLIGATORIO`
   (apagado por defecto). Con el interruptor apagado el servidor guarda el local si viene
   (y copia de él la dirección), pero no rechaza nada por el estado del local. Un local que
   no es del comercio se rechaza siempre. Se prende cuando los locales que ya existen estén revisados y la
   pantalla nueva esté en todos los teléfonos, con el «sí» de quien autoriza. Apagarlo
   vuelve todo a como estaba. *(Decisión de quien coordina: es la forma reversible.)*
8. **Una app de antes sigue andando** ([ADR-0052](./ADR-0052-volver-atras-con-la-base-migrada.md)).
   Si el pedido no trae local, el servidor busca entre los locales validados del comercio uno
   con esa misma dirección o a menos de 100 metros del punto; si lo encuentra, lo usa; si no,
   con el interruptor prendido, rechaza con un mensaje que dice qué hacer. Sólo se reconocen
   locales **validados**: si no, alcanzaría con cargar un local para publicar ahí.
   **Lo ya publicado no se traba:** corregir el horario o el pago de un turno no vuelve a
   discutir su lugar, aunque su local haya vuelto a revisión. Un **borrador**, en cambio, se
   publica con el lugar de su local como está en ese momento.
9. **Los locales que ya existen** (la dirección de cada perfil) se crean solos como local
   principal **en revisión**: nadie los miró nunca. Los valida a mano la administración antes
   de prender el interruptor.

## Lo que no se decide acá

- **Cuántos locales o eventos permite cada plan.** Es una decisión comercial y no se programa
  todavía. La revisión de seguridad no depende del plan.
- **«Reportar el lugar»** y compartir el turno con un contacto: para después.
- **Los textos de `/terminos` y `/privacidad`** sobre la validación y la dirección exacta: van
  con la versión legal, al final.

## Consecuencias

- Hay una cola nueva en administración («Para validar»). Con pocos comercios es trabajo de
  minutos; si crece, se mide.
- Un comercio que cambia de dirección no puede publicar hasta que lo revisen. Es a propósito.
- La dirección del perfil deja de ser un dato que el comercio cambia sin que nadie se entere.
- El evento en otro lugar sigue siendo el punto más débil hasta que llegue su revisión
  (punto 6). Queda anotado en `docs/STATUS.md`.

## Por partes

| Parte | Qué trae | Estado |
|---|---|---|
| A | Locales (servidor), «Tus locales» en el perfil, «Para validar» en administración, la regla del turno detrás del interruptor | en construcción |
| B | Pedir un puesto en dos pantallas, con el local elegido de la lista (dibujo 15) | hecha (2027-01-01) |
| C | Evento en otro lugar: nombre, revisión antes de salir y dirección exacta sólo para quien queda elegido (dibujo 16) | pendiente |

## Actualización 2027-01-01 — no se valida el local de un negocio sin verificar

Pedido: Abril. La cola mostraba «Negocio sin verificar» y dejaba tocar «Validar» igual: con
eso alcanzaba para publicar en una dirección de un comercio del que no se vio la constancia.
Dejarlo a la memoria de quien revisa no es una barrera.

1. **Sin constancia no se valida.** El servidor contesta 409 («Este negocio todavía no está
   verificado. Falta su constancia.») a quien intente validar el local de un negocio sin
   «negocio verificado» ([ADR-0013](./ADR-0013-verificacion-de-comercio.md)). **Rechazar** sí
   se puede, verificado o no. Los locales ya validados no cambian.
2. **La cola separa.** «Para validar» muestra las tarjetas de los que están **listos**; los
   demás van en una fila cerrada, «Esperan la constancia», sin botón «Validar». El número del
   menú cuenta sólo los listos.
3. **El comercio lo ve.** En «Tus locales», el local en revisión dice «Falta subir tu
   constancia» (con el enlace a donde se sube) o «Estamos revisando tu constancia».

Descartado: **esconder de la cola los que esperan** (se perderían de vista y nadie sabría que
hay comercios trabados).
