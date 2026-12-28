# Si el teléfono no logra ubicarse, se prueba de nuevo y se dice qué pasó (#983)

**Pedido:** Abril (2026-12-28): repasar todo lo que tenga que ver con geolocalización antes de la
beta y arreglar lo que se pueda. Es la segunda parte del GEO2 de la lista privada.

**Qué pasaba:** la posición se pedía una sola vez, con precisión alta y diez segundos. Cualquier
falla decía «No pudimos acceder a tu ubicación. Activá los permisos de ubicación.», también con el
permiso dado y el teléfono sin señal bajo techo. Al marcar la llegada adentro de un local, la
persona iba a buscar un ajuste que no tenía nada mal.

**Qué cambió:** `frontend/lib/geolocation.ts`. Lo usan la llegada y la salida, «Usar mi ubicación»
del perfil y del local, el mapa, «Estoy acá» (`lib/current-location.ts`), «Va en camino»
(`lib/use-en-route-sharing.ts`) y «Disponible ahora» (`lib/use-available-now.ts`). Estos dos
últimos mandan la posición al servidor: con el segundo intento puede tener hasta un minuto.

- Si el primer intento falla por algo que no es el permiso, hay un segundo que acepta la posición
  por wifi o antenas y una de hace hasta un minuto, siempre que el teléfono informe un error de
  menos de 200 metros. La de una antena sola puede caer a un kilómetro: con esa, la llegada se
  rechazaría «por estar lejos» a quien está en la puerta, así que se toma como no encontrada.
- Con el permiso negado, el mensaje de siempre. Si tampoco el segundo intento: «No encontramos tu
  ubicación. Probá de nuevo cerca de una ventana o al aire libre.».

**Lo que queda pendiente (con decisión):** que se pueda marcar la llegada «sin ubicación» para que
la confirme el comercio, y sumar al radio el margen de error que informa el teléfono.

**Pruebas:** `frontend/lib/geolocation.test.ts` (10); cinco fallan con el código de antes.
