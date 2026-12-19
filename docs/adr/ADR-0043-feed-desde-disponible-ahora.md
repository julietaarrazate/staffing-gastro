# ADR-0043 — El feed de quien trabaja también mide desde «Disponible ahora»

**Estado:** aceptado e implementado · **Fecha:** 2026-12-19 ·
**Extiende** [ADR-0014](./ADR-0014-ubicacion-en-tiempo-real.md) («Disponible
ahora»). No lo reemplaza: todo lo que decidió sigue igual.

## Contexto

El ADR-0014 creó «Disponible ahora»: la persona comparte **una** posición,
vigente 4 horas o hasta apagarla, para que el comercio mida la distancia
desde donde está y no desde su domicilio. Desde entonces el aviso «Turno
cerca tuyo» y los recomendados miden desde esa posición.

El feed (Inicio y Mapa) no: seguía midiendo desde la zona del perfil. Quien
vive en Palermo y hoy está en Chacarita con «Disponible ahora» prendido
recibía el aviso de un turno de Chacarita y, al abrir el Inicio, veía los de
Palermo. El aviso y la lista miraban lugares distintos, y la persona quedaba
atada a su domicilio justo en la pantalla donde elige el turno.
`LOCATION.md` lo tenía anotado como decisión de producto y de privacidad
pendiente.

## Decisión

### 1. Un solo interruptor: «Disponible ahora» mueve también el feed

Mientras «Disponible ahora» está prendido y vigente, `GET /shifts/feed`
(Inicio y Mapa) mide «cerca» desde esa posición. Apagado o vencido, desde la
zona del perfil, como siempre. El orden queda:

1. un punto de búsqueda explícito (la búsqueda del asistente: «turnos en
   Palermo»);
2. «Disponible ahora» vigente;
3. la zona del perfil.

La ciudad del origen sigue siendo la del perfil, igual que en el aviso: sólo
decide por los turnos que no tienen coordenadas.

### 2. No hay ningún envío nuevo de ubicación

El servidor usa la posición que **ya tiene** porque la persona la compartió
al prender «Disponible ahora». No se agrega ningún pedido que mande
coordenadas, ni seguimiento, ni lectura en segundo plano.

«Estoy acá» y el GPS del mapa siguen sin salir del dispositivo: la pantalla
corta desde ese punto sobre lo que el servidor devolvió. Convertir «Estoy
acá» en un envío al servidor se descartó: es un toque que hoy promete no
compartir nada.

### 3. Lo que ve el comercio no cambia

El comercio sigue viendo **qué tan lejos**, no **dónde** (ADR-0014, punto 3):
distancia, la marca «Disponible ahora · hace N min» y el pin desplazado.
Ninguna respuesta a un comercio trae la posición.

Lo único nuevo es que el estado de «Disponible ahora» le devuelve **a su
dueña** el punto que ella misma compartió (`GET /workers/me/available-now`,
sólo mientras está vigente). Hace falta para que su Inicio y su Mapa midan
las distancias de las tarjetas desde el mismo lugar que el servidor; sin eso
la pantalla cortaría desde la zona del perfil y escondería lo que el
servidor acaba de mandar.

### 4. El vencimiento ya existía y no se toca

«Disponible ahora» ya se apagaba solo: 4 horas (`AVAILABLE_NOW_TTL`,
`backend/app/modules/worker/domain/entities.py`), decidido en el ADR-0014.
El vencimiento es del dominio (`WorkerProfile.is_available_now`): pasada la
hora, la posición no se usa aunque todavía esté guardada, y el scheduler la
borra después (`run_available_now_cleanup`). El feed lee la posición por una
sola puerta (`WorkerProfile.available_now_position`), que devuelve `None`
apagado o vencido, así que no puede olvidarse del vencimiento. Al vencer, la
posición deja de usarse a la vez en el aviso, en los recomendados, en el
mapa del comercio y en el feed.

### 5. Se le dice a la persona, y al comercio

- **Quien trabaja:** el interruptor del perfil dice las dos cosas que hace
  (ves los turnos de donde estás; los comercios de la zona te ven a la
  distancia real). El Inicio lo explica en una línea al pie de la hoja, con
  el enlace al perfil; prendido, el renglón de la zona dice «Turnos cerca de
  donde estás ahora · Disponible ahora hasta las HH:MM» y la línea del pie
  recuerda que los comercios de la zona la ven cerca. La bienvenida lo
  menciona en el paso de la zona.
- **El comercio:** en Buscar, «"Disponible ahora" son personas que están
  cerca en este momento. Al resto lo medimos desde su zona». En Recomendados,
  de dónde sale la distancia de cada persona.
- **`/privacidad`** dice el uso nuevo (mostrar y avisar los turnos cerca de
  ese lugar) y sube la versión de los términos (`2026-12-19-1`), como pide
  el ADR-0014 para todo cambio de este modelo.

## Alternativas descartadas

- **Mandar la posición del dispositivo en cada pedido del feed.** Resuelve
  lo mismo sin interruptor, pero es justo el uso silencioso del GPS que el
  ADR-0014 descartó.
- **Un segundo interruptor sólo para el feed.** Dos controles parecidos con
  reglas distintas; el ADR-0014 ya eligió un solo modelo mental.
- **Agrandar el radio del feed** para que entre el otro barrio. No arregla
  el caso de otra ciudad y llena el Inicio de turnos lejanos.

## Consecuencias

**A favor**

- El aviso y el Inicio miran el mismo lugar.
- La persona decide con un solo control cuándo deja de depender de su
  domicilio, y ese control vence solo.

**En contra**

- Con «Disponible ahora» prendido lejos de casa, el Inicio deja de mostrar
  los turnos de la zona del perfil hasta que se apaga o vence (siguen en
  Buscar). El Inicio lo dice.
- Si la persona se mueve otra vez dentro de las 4 horas, el feed sigue
  midiendo desde donde lo prendió hasta que lo vuelva a prender.
- Cambia el texto de `/privacidad`, así que cada cuenta vuelve a aceptar los
  términos.

## Tests

`backend/tests/test_cerca_es_cerca.py` (el feed mide desde la posición
vigente; vuelve a la zona al apagar y al vencer; al vencer no la usan el
aviso, los recomendados ni el estado; el comercio no recibe el punto) ·
`backend/tests/test_available_now.py` · `frontend/e2e/cerca-es-cerca.spec.ts`
· `frontend/lib/current-location.test.ts` ·
`frontend/lib/use-available-now.test.tsx`.
