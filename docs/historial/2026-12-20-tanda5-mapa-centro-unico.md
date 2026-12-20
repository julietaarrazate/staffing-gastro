# Un solo criterio para dónde abre un mapa (tanda 5, «mapa») (#931)

**Pedido:** Julieta (2026-12-20), tanda 5 de la recorrida previa a la beta. Cada
pantalla con mapa decidía por su cuenta dónde centrarlo y aparecían puntos
inventados (el comercio sin dirección veía Retiro; quien trabaja veía otra cosa).
Ya se habían arreglado casos sueltos (#915, encuadre de turnos; #920, Buscar del
comercio sin local); faltaba un criterio único, con arreglo de raíz.

**Qué cambió:**

- Lo que se ve: ningún mapa pone el punto azul ni el anillo de cercanía donde la
  persona no está. Sin referencia real el mapa abre en CABA de lejos, sin punto
  y sin distancias. Con resultados cerca, encuadra la referencia y los tres más
  cercanos (dentro de 15 km), también en Buscar personas.
  - Mapa de quien trabaja (`/map`) sin GPS ni zona en el perfil: antes, el
    Obelisco en zoom 14 con el punto azul y las tarjetas «a X km» medidos desde
    ahí; ahora CABA de lejos, sin punto, sin distancias y con los turnos más
    cercanos al centro encuadrados. Lo mismo para el admin sin GPS.
  - Buscar turnos en la compu (`/buscar`, `lg`): sin ubicación el mapa abría en
    el primer turno de la lista; además, si el perfil llegaba después del
    primer encuadre, el mapa se quedaba en ese turno. Ahora espera la
    referencia y aplica la misma cadena.
  - Buscar personas (`/search`): el admin sin ubicación ya no busca desde el
    Obelisco con el punto azul: busca en la ciudad, de lejos, sin punto, sin
    la distancia que manda la API (es desde el centro, no «de vos») y lo dice
    («No pudimos ubicarte: se busca en toda la ciudad»; título «N personas en
    Buenos Aires»). Con personas cerca, el mapa encuadra el local (o la
    ubicación) y las más cercanas.
  - En el celular el encuadre del Mapa deja libre arriba el título, los chips y
    el aviso (antes 150 px tapaban los pines de arriba; ahora 290 px; desde
    `md`, 56 px, porque el título va en el panel).
- Lo técnico: `frontend/lib/map/centro-del-mapa.ts` (`centroDelMapa`,
  `puntosDelEncuadre`, `origenDeLaVista`, `fuenteDe`, `CENTRO_CABA`,
  `ZOOM_AMPLIO`) con la cadena por rol, documentada en el archivo:
  - trabajador: GPS o «Estoy acá» → «Disponible ahora» vigente (ADR-0043) →
    zona del perfil → CABA de lejos;
  - comercio: dirección del local → ubicación actual con permiso → CABA de
    lejos (con el aviso para cargar la dirección, que ya existía);
  - admin: ubicación actual → CABA de lejos.
  Cada fuente es coordenadas, `null` (no hay) o `undefined` (todavía no se
  sabe); mientras falta una que podría ganar, la vista es `esperando` y el mapa
  no encuadra (así la referencia real sí lo mueve al llegar). El GPS tiene un
  tope de espera (`ESPERA_GPS_MS`, 8 s): un cartel de permiso sin contestar ya
  no deja la pantalla esperando para siempre, y si el GPS llega tarde igual
  manda. Cuando cambia la referencia (GPS tardío, «Estoy acá»), el mapa vuelve
  a encuadrar, salvo que la persona ya lo haya movido.
  `worker/ShiftMap` y `WorkerSearchMap` reciben `vista` en vez de
  `center`/`sinOrigen`/`showOrigin`/`zoom`; `app/map/page.tsx`,
  `app/buscar/page.tsx` y `app/search/page.tsx` arman sus fuentes y llaman a la
  función. `MapAddressPicker` usa `CENTRO_CABA` y `ZOOM_AMPLIO` sin pin.
  `encuadre.ts` acepta turnos o personas.
- Pruebas: `lib/map/centro-del-mapa.test.ts` (todos los casos de la cadena y del
  encuadre) y `e2e/mapa-centro-unico.spec.ts` (Mapa, Buscar personas y Buscar
  en la compu, con y sin referencia).

**Por qué así:** una función pura que recibe las fuentes y devuelve la vista,
para que cada pantalla sólo junte sus datos y no decida. Quedaron afuera, a
propósito:

- «Va en camino» (`employer/EnRouteMap`): modelo de privacidad deliberado
  (U072); encuadra el local y la posición compartida, sin cadena que aplicar.
- Los mapas chicos (`MiniMap`, en el detalle del turno, Mis turnos y el perfil
  del comercio): muestran un lugar fijo, no «dónde estás».
- `/buscar` no pide el GPS por su cuenta: su «ubicación actual con permiso» es
  «Estoy acá» de la barra de ubicación, que dice desde dónde se mide; pedir el
  GPS en silencio contradiría esa línea. El Mapa del celular sí lo pide, como
  siempre.
- Publicar turno y el admin no tienen otro mapa grande.

**Queda abierto:** el admin sin ubicación en `/search` busca en un radio desde
el centro de CABA (es una vista, no «su» punto); si se prefiere que no busque
hasta compartir la ubicación, es una decisión de producto.

**Arreglo de paso, «Sin conexión»:** la CI de este PR mostró que la página sin conexión podía quedar trabada con la red ya de vuelta (1 de cada 15 en la sesión): si la red volvía mientras «Reintentar» recargaba, el evento `online` pasaba antes de que la página lo escuchara. Ahora `public/offline.html`, con red, prueba cada 5 s si la app responde y recarga recién entonces (sin bucle si el servidor sigue caído). `sw.js` pasa a `oido-offline-v2` para que los teléfonos tomen la página nueva. `e2e/sin-conexion.spec.ts`: 60/60 al repetir.
