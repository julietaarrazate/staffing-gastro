# El Inicio y el Mapa miden desde «Disponible ahora» (ADR-0043)

**Pedido:** la sesión no dijo si Abril o Julieta; completar. Quien vive en un
barrio y hoy está en otro tiene que ver y recibir los turnos de donde está, y
que el comercio la vea, sin quedar atada al domicilio del perfil.

**Qué cambió:** con «Disponible ahora» prendido y vigente, el Inicio y el
Mapa muestran los turnos cerca de la posición que la persona compartió (antes
sólo el aviso «Turno cerca tuyo» y los recomendados medían desde ahí, y el
Inicio seguía en la zona del perfil). Apagado o vencido, todo vuelve a la zona
del perfil. El Inicio dice «Turnos cerca de donde estás ahora · Disponible
ahora hasta las HH:MM»; al pie de la hoja una línea recuerda que los
comercios de la zona la ven cerca y, apagado, explica para qué sirve
prenderlo, con el enlace al perfil. El interruptor del perfil y el paso de la zona de la bienvenida dicen
las dos cosas que hace. El comercio lee en Buscar qué quiere decir la marca
«Disponible ahora» y, en Recomendados, de dónde sale la distancia.

- Backend: `shift/api/dependencies.py::get_feed_origin` (punto de búsqueda,
  después «Disponible ahora» vigente, después el perfil);
  `WorkerProfile.available_now_position` (`worker/domain/entities.py`), la
  única puerta para leer esa posición, que respeta el vencimiento;
  `AvailableNowResponse` le devuelve a su dueña el punto que compartió
  (`worker/api/schemas.py`, `routes.py`).
- Frontend: `lib/current-location.ts` (`originFor` con el tercer origen,
  `availableNowOrigin`), `lib/use-available-now.ts` (`origin`),
  `components/worker/LocationBar.tsx` (`disponibleHasta`), `app/feed`,
  `app/map`, `app/buscar`; textos en `components/worker/AvailableNowToggle.tsx`,
  `app/bienvenida`, `app/search` y `app/shifts/[id]/candidates`.
- `/privacidad` dice el uso nuevo y la versión de los términos pasa a
  `2026-12-19-1` (backend y `frontend/lib/legal.ts`): cada cuenta vuelve a
  aceptarlos.
- Docs: ADR-0043 (extiende el 0014), `LOCATION.md`, `QUE_EXISTE_HOY.md`,
  `MAPA_DEL_CODIGO.md`.

**Por qué así:** un solo interruptor, el que ya existía y que la persona
prende a propósito. No se agregó ningún envío de ubicación: el servidor usa
la posición que ya tenía. «Estoy acá» y el GPS del mapa siguen sin salir del
dispositivo. El vencimiento ya existía (4 horas, `AVAILABLE_NOW_TTL`, en el
dominio, más la limpieza del scheduler) y no se tocó; se documentó. Lo que ve
el comercio no cambia: distancia y pin desplazado, nunca el punto. Se
descartó mandar el GPS en cada pedido del feed y un segundo interruptor
(ADR-0043).

**Queda abierto:**
- «Estoy acá» sigue en el Inicio cuando «Disponible ahora» está apagado. Son
  dos maneras parecidas de decir dónde estás (una no sale del teléfono y sólo
  reordena; la otra mueve el feed y te muestra al comercio). Decidir si
  «Estoy acá» se va del Inicio.
- El Mapa, cuando cae al respaldo sin GPS, titula «cerca de tu zona» aunque
  el respaldo sea la posición de «Disponible ahora».
- Si la persona se mueve dentro de las 4 horas, el feed sigue midiendo desde
  donde lo prendió hasta que lo vuelva a prender.
