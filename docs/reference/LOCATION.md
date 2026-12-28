# LOCATION.md — Ubicación (dominio)

> Dónde está el turno y dónde está el trabajador. No es una entidad propia: es un
> **value object** compartido. Alimenta [MATCHING.md](./MATCHING.md#motor-de-recomendación-scoring)
> (distancia) y la búsqueda por mapa.

## Qué es

La ubicación es el dato que hace posible la promesa de Staffya: **cubrir cerca y
rápido**. Aparece en dos lados:

- **Turno:** dónde hay que ir a trabajar (dirección + barrio/ciudad +
  coordenadas del comercio).
- **Trabajador:** desde dónde se mueve (barrio/ciudad + coordenadas), para medir
  cercanía a los turnos.

No hay una tabla `Location`: es información **embebida** en el turno y en el
perfil (ciudad/barrio como texto + latitud/longitud opcionales).

## Forma del dato

- **Ciudad / barrio:** texto legible (AR/LATAM). En CABA se usa el **barrio**
  (Palermo, Recoleta, etc.) como unidad práctica de cercanía humana.
- **Coordenadas:** `lat` / `lng` opcionales. Cuando existen, habilitan el cálculo
  real de distancia; cuando faltan, «cerca» se decide por **ciudad** (ver abajo).

## Cómo se usa

- **Matching (Haversine).** El motor calcula la distancia entre trabajador y
  turno con la fórmula de Haversine y la pondera con el **mayor peso del score
  (0.30)**, con **radio máximo de 25 km**. Ver
  [MATCHING.md](./MATCHING.md#motor-de-recomendación-scoring).
- **Sin geolocalización en alguna punta:** si al trabajador o al turno le faltan
  coordenadas, la distancia **no penaliza ni premia** en el puntaje: aporta un
  valor neutral (0.5). Pero para entrar hace falta ser de la **misma ciudad**
  que el turno (comparada sin mayúsculas ni tildes): sin distancia y sin
  ciudad en común no se avisa ni se muestra.
- **Turno publicado sin zona** (ni coordenadas ni ciudad; la API lo acepta):
  se mide desde el **local del comercio**, en el aviso, en los recomendados y
  en el feed (`shift/domain/nearby.py::zone_of`,
  `shift/application/zones.py`). Es sólo para medir: el turno sigue sin
  ubicación propia en la tarjeta y en el mapa. Un turno que sí dice su ciudad
  se compara por esa ciudad, aunque el local quede en otra. Si el comercio
  tampoco tiene ubicación, no se le avisa a nadie y el turno sólo se ve en
  Buscar.
- **Feed del trabajador (Inicio y Mapa):** `GET /shifts/feed` devuelve sólo
  los turnos a **40 km** o menos de **donde se mide** (ver el punto
  siguiente); con ese origen sin coordenadas, los de su ciudad; sin zona,
  todos. Buscar (`scope=all`) muestra todo, ordenado por distancia. El filtro
  grueso es una caja de coordenadas en SQL (`app/core/geo.py::bounding_box`,
  sin PostGIS) y la distancia exacta se mide en Python
  (`shift/domain/nearby.py`). La ubicación del momento del dispositivo
  ("Estoy acá", el GPS del mapa) **no viaja al servidor**: la pantalla hace
  su propio corte desde ese punto
  (`frontend/lib/current-location.ts::nearbyOnly`), en el Inicio y en el
  Mapa.
- **Desde dónde se mide el feed** (`shift/api/dependencies.py::get_feed_origin`,
  ADR-0043). Por orden: un punto de búsqueda explícito (la búsqueda del
  asistente), **"Disponible ahora" mientras está prendido y vigente**, y si
  no la **zona del perfil**. Con "Disponible ahora" prendido, el aviso «Turno
  cerca tuyo», los recomendados y el feed miden desde la misma posición:
  quien vive en un barrio y hoy está en otro ve y recibe los turnos de donde
  está. Al apagarlo o al vencer vuelve solo a la zona del perfil. No hay un
  envío nuevo de ubicación: el servidor usa la posición que la persona ya
  compartió al prenderlo. La pantalla mide las tarjetas desde el mismo punto
  (`current-location.ts::originFor`: "Estoy acá", después "Disponible
  ahora", después el perfil); para eso el estado
  (`GET /workers/me/available-now`) le devuelve a su dueña, y sólo a ella, el
  punto que compartió.
- **"Disponible ahora" vence solo.** Dura 2 horas (`AVAILABLE_NOW_TTL`,
  `worker/domain/entities.py`; eran 4 hasta el ADR-0062) o hasta apagarlo.
  Quince minutos antes le pregunta a la persona «¿Seguís disponible?»: si
  toca «Sí, 2 horas más» se toma su posición de ese momento; si no
  contesta, se apaga. El vencimiento es del
  dominio (`WorkerProfile.is_available_now` y `available_now_position`):
  pasada la hora la posición deja de usarse en el aviso, los recomendados, el
  mapa del comercio y el feed, aunque todavía esté guardada; el scheduler la
  borra después (`run_available_now_cleanup`). Nadie queda visible en un
  barrio donde ya no está más allá de esa ventana.
- **Lo que ve el comercio no cambia:** distancia, la marca «Disponible ahora»
  y el pin desplazado (`fuzz_point`); nunca la posición.
- **Búsqueda por mapa (comercio):** el comercio explora trabajadores sobre un
  mapa por rol y radio; el orden es por **cercanía simple** (sin el scoring
  ponderado). Ver [MATCHING.md](./MATCHING.md#búsqueda-por-mapa-comercio).

## Reglas de negocio

- La cercanía es **barrera dura** (desde el 2026-11-13; antes era sólo
  preferencia y un turno se le avisaba como «cerca tuyo» a alguien de otra
  provincia): fuera del radio no se avisa, no se recomienda y no se muestra
  en el Inicio ni en el Mapa. 25 km para el primer aviso y los recomendados,
  40 km para las tandas que siguen y para el feed. Adentro del radio sigue siendo el
  factor de mayor peso del puntaje (coherente con la meta de **< 10 minutos**).
- La ubicación del comercio es la del **turno** (dónde se trabaja), no
  necesariamente el domicilio legal.

## Fuera de alcance (hoy)

- **Ubicación en tiempo real** del trabajador (tracking en vivo camino al turno):
  futuro; hoy la ubicación es un dato relativamente estático del perfil/turno.
- **Geocodificación automática** de direcciones a coordenadas y validación de
  barrios contra un catálogo oficial: hoy se cargan como dato; formalizarlo sería
  una integración (fase de integraciones) y, si cambia el modelo, un **ADR**.
- **Zonas / polígonos** de cobertura: hoy sólo hay punto + radio.
