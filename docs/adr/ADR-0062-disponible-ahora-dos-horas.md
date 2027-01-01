# ADR-0062 — «Disponible ahora» dura dos horas y pregunta antes de apagarse

**Estado:** aceptado e implementado · **Fecha:** 2026-12-28 · **Pedido:** Abril (auditoría
antes de la beta, geolocalización). Aprobó el dibujo «hoy / propuesta» el 28/12, con sus
tres decisiones: preguntar 15 minutos antes, seguir sin tope de veces, y juntar el cambio
de texto legal con los demás que estén pendientes.

Modifica [ADR-0014](./ADR-0014-ubicacion-en-tiempo-real.md) en un solo punto, la duración.
El resto de ese modelo de privacidad sigue igual, y también lo que agregó
[ADR-0043](./ADR-0043-feed-desde-disponible-ahora.md).

## Contexto

«Disponible ahora» es una posición que la persona comparte a propósito, para que el
comercio mida la distancia desde donde está y no desde su domicilio. Desde el 2026-12-28
«Buscar personas» muestra los metros sólo de quien lo tiene prendido, y con esos metros el
comercio decide a quién llamar para un turno urgente.

Tenía dos problemas:

1. **Una posición para cuatro horas.** Se tomaba una vez, al prenderlo. Quien lo prendía en
   Palermo a las 18 y se iba a otro barrio, a las 21:30 seguía saliendo «disponible ahora»
   en Palermo. Un «a 400 m» de alguien que ya no está ahí gasta la promesa de cubrir rápido.
2. **Se apagaba sin avisar.** A las cuatro horas la persona dejaba de salir como
   disponible, aunque siguiera libre, y no se enteraba.

## Decisión

1. **Dura dos horas** (`AVAILABLE_NOW_TTL`, `worker/domain/entities.py`).
2. **Quince minutos antes de apagarse, pregunta** (`AVAILABLE_NOW_ASK_BEFORE`). Sale un
   aviso al teléfono, «¿Seguís disponible?», una sola vez por ventana; y la tarjeta de
   «Disponible ahora» pregunta lo mismo a quien abre la app en esos minutos.
3. **«Sí, 2 horas más» es volver a prenderlo.** Lo toca la persona, y en ese momento se
   toma su posición de nuevo. Lo que ve el comercio es de ese momento.
4. **Sin tope de veces.** Cada vez que sigue hay una posición nueva, así que no hay motivo
   para cortarla.
5. **Si no contesta, se apaga sola**, como antes.

### Lo que no cambia

- La prende y la apaga la persona, cuando quiere.
- Es una posición por ventana, no un seguimiento: con la app cerrada no se toma nada, y
  con la app abierta tampoco, salvo cuando la persona toca el botón.
- El comercio ve una distancia y un pin desplazado, nunca el punto exacto.
- No sube a nadie en el orden del matching: sólo corrige la distancia.

### Lo que queda para después

El dibujo aprobado trae un paso más: **actualizar la posición sola cada vez que la persona
abre la app con esto prendido**. No está hecho. Hoy `/privacidad` dice «una sola posición»,
y ese paso lo cambia; va junto con la próxima versión de los textos legales, que se aceptan
de nuevo una sola vez. Hasta entonces `/privacidad` sigue diciendo «hasta 4 horas», que
sigue siendo cierto.

## Cómo está hecho

- `WorkerProfile.available_now_asked_at` (columna nueva, migración `0089`, puede quedar
  vacía): cuándo se le preguntó en esta ventana. Se vacía al prender, al seguir y al apagar.
- `run_available_now_cleanup` (`shift/application/scheduler.py`) ahora hace dos cosas:
  apaga lo vencido y manda la pregunta. La pregunta se anota con un UPDATE que sólo pasa
  si la persona no lo apagó ni lo renovó mientras tanto
  (`claim_available_now_ask`), y recién después sale el aviso. Si el aviso falla no se
  repite: se apaga sola.
- Aviso nuevo, `available_now_expiring`. Abre el Perfil, donde está la tarjeta. Vence a
  los 10 minutos, menos que lo que falta para que se apague: un teléfono que recupera la
  señal más tarde no lo recibe con una hora que ya pasó.
- `GET /workers/me/available-now` devuelve `ask_from`, desde cuándo pregunta la pantalla.
  La regla vive en el servidor.
- Quien lo tenía prendido al salir este cambio conserva su hora de apagado.

## Alternativas descartadas

- **Seguir la posición mientras está prendido.** Ya la descartó ADR-0014: seguir a alguien
  que todavía no está trabajando es vigilancia, no el producto.
- **Dejar las cuatro horas y sólo avisar al apagar.** No arregla el primer problema: la
  posición sigue siendo de hace horas.
- **Un tope de veces para seguir.** Castiga a quien está disponible de verdad toda la
  tarde, y no cuida nada: cada vez hay una posición nueva y un toque de la persona.

## Nota del 2026-12-29: la administración ve quién está disponible ahora

**Pedido:** Abril (aprobado el 29/12). «Turnos en vivo» (`GET /admin/live-shifts`, que el
panel pide cada 30 segundos) trae además:

- `available_now`: quién tiene «Disponible ahora» prendido y vigente. De cada persona, el
  nombre, los oficios, la zona de su perfil, hasta cuándo dura y si tiene la identidad
  verificada. Hasta 200, primero a quien más tiempo le queda.
- En cada turno con punto, `nearby_available`: cuáles de esas personas están cerca, con su
  distancia y si hacen ese puesto. La más cercana primero, hasta 20.

No cambia el modelo de privacidad de [ADR-0014](./ADR-0014-ubicacion-en-tiempo-real.md)
(§3, y lo decidido ahí en el punto 2: para la administración vale lo mismo que para el
comercio):

- **Qué tan lejos, no dónde.** La distancia es la pública, la misma que ve el comercio en
  «Buscar personas»: desde el punto desplazado y redondeada a 0,1 km
  (`core/geo.py::public_distance_km`, que ahora usan los dos). Con esa misma distancia se
  decide quién está cerca y en qué orden; con la real, mirar quién entra y quién no en
  turnos de puntos distintos alcanzaría para ubicar a la persona.
- **Sin coordenadas.** La respuesta no lleva la posición de nadie, ni exacta ni
  desplazada. Hay una prueba que recorre el JSON y falla si aparece. Sí lleva hasta
  cuándo dura (`available_until`), y de ahí se deduce cuándo se prendió: es el mismo
  momento que el comercio ya ve como «hace X» en «Buscar personas».
- **«Cerca» es el corte que ya existía**: a menos de 3 km (`CERCA_TUYO_KM`, el de «cerca
  tuyo» en el aviso). No hay un segundo número.
- **Las mismas personas que encuentra un comercio real**: cuentas de trabajador activas y
  reales. Ni las de prueba ni las suspendidas.

No guarda nada nuevo de nadie: lee lo que la persona ya compartió al prenderlo. Los textos
de `/privacidad` y `/terminos` no se tocaron en este cambio.
