# ADR-0006 — Alta de local desde el mapa (geocoder gratis)

**Estado:** aprobado (operadora, 2026-07-13). Extiende ADR-0001 (MapLibre).

## Contexto
El alta del comercio hoy carga la ubicación con selects de provincia/localidad
(`LocationPicker`) — funcional pero con fricción y geolocalización aproximada.
El matching de Staffya es **por cercanía**, así que una ubicación imprecisa
degrada el producto. El mapa (MapLibre) ya existe mostrando turnos/trabajadores.

## Decisión
Onboarding del comercio **desde el mapa**: el comercio **busca su dirección**,
ve un **pin arrastrable** sobre el mapa, lo confirma, y eso fija
`address/city/latitude/longitude` del perfil. Reemplaza al `LocationPicker` en
el alta del comercio (se mantiene como fallback si el geocoder no responde).

- **Geocoder GRATIS**: Nominatim/Photon sobre OpenStreetMap (o el geocoding del
  proveedor de tiles ya en uso). **NO Google Places** — cobra por búsqueda y la
  operadora no quiere costos de API. Respetar el rate-limit y política de uso de
  Nominatim (User-Agent propio, no abusar; debounce en el input).
- **La credencial sigue siendo mail+contraseña** — el mapa es el paso de
  ubicación/alta, no el login. No se mezcla con auth.
- **Pin arrastrable**: si el geocoder erra unos metros, el comercio ajusta a
  mano; la posición final del pin es la fuente de verdad de lat/lng.

## Fuera de alcance (futuro, no ahora)
Pre-cargar POIs gastronómicos de OpenStreetMap para "reclamar tu local" (jugada
Google Business Profile) — es un motor de adquisición, se evalúa después.

## Consecuencias
A favor: menos fricción, geolocalización correcta (mejor matching), se siente
moderno. En contra: dependencia del geocoder gratis (mitigada por el fallback y
el pin manual); rate-limits de Nominatim (mitigados con debounce + uso propio).

## Actualización 2026-12-28: se busca al tocar «Buscar», y por ahora sólo Capital

**Pedido:** Abril (dibujo «hoy / propuesta» número 9 de la auditoría antes de la beta).

- **Ya no hay búsqueda mientras se escribe.** La política de Nominatim no permite
  sugerir a cada tecla, con o sin pausa: lo que acá decía «debounce en el input» no
  alcanzaba. Ahora sale **un pedido por búsqueda**, cuando la persona toca «Buscar» o
  la tecla «Buscar» del teclado (`MapAddressPicker`). Se mantiene el piso de un pedido
  por segundo y se suma un tiempo máximo de 8 segundos; si no contesta, la pantalla
  ofrece cargar la dirección a mano, como antes.
- **Resultados cortos, con el barrio.** Hasta tres, sin repetir: la calle con su altura
  arriba («Thames 1810») y el barrio abajo, como lo guarda el resto de la app («Palermo,
  CABA»). El barrio sale del que nombra el servicio si está en la lista de
  `lib/locations.ts`; si no, la comuna; si tampoco, el barrio cuyo centro queda más
  cerca. El campo queda editable.
- **Por ahora sólo Capital**, porque la beta abre ahí: el pedido va acotado al
  rectángulo de la ciudad y se descarta lo que no sea de CABA. Un local de otro lado
  usa «Usar mi ubicación actual» o carga la dirección a mano. Cuando se abra otra zona
  se cambia en `lib/geocoder.ts`.
- **Queda para después:** pasar al servicio oficial de direcciones del Estado (Georef),
  que normaliza mejor las alturas. Cambiar de proveedor obliga a nombrarlo en
  `/privacidad`, así que va con la próxima versión de los textos legales.
