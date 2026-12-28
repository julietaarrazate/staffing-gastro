# «Cerca» sólo si es cerca, y la llegada con el margen de error del teléfono

**Pedido:** Abril (2026-12-28), al aprobar la tabla de geolocalización: C34 («a la vuelta» sólo a
menos de 3 km; si no, «a N km») y la segunda parte de C32 (sumar al radio de la llegada el margen
de error que informa el teléfono, hasta 300 m más). Son GEO7 y parte de GEO2 de la lista privada.

**Qué pasaba:**

- El Inicio de quien trabaja muestra turnos hasta 40 km y el título decía «Hay turno a la vuelta»
  con cualquiera. El aviso de un turno llega hasta 25 km (40 si no hay nadie) y a todas esas
  personas les decía «cerca tuyo».
- Adentro de un local el teléfono se ubica con 50 a 200 metros de error. Quien estaba en la puerta
  podía figurar a 350 m y la llegada se le rechazaba «por estar lejos».

**Qué cambió:**

- **El título del Inicio** (`lib/inicio-estado.ts`, `tituloConTurnos`): «Hay turno a la vuelta»
  sólo si el más cercano de los que se muestran está a menos de 3 km; más lejos, «Hay turno a 12
  km»; y si no hay desde dónde medir (sin zona ni ubicación), «Hay turnos abiertos». La distancia
  sale del mismo origen que la de las tarjetas.
- **El aviso** (`shift/application/tandas.py`, `_donde`): «cerca tuyo» a menos de 3 km; más
  lejos, «a 12 km de tu zona» o, con «Disponible ahora», «a 12 km de donde estás»; sin distancia
  medida (entró por la ciudad), «en tu zona». Es la distancia con la que se decidió avisarle.
- **La llegada y la salida anticipada** (`Shift._ensure_at_venue`): la app manda el error que
  informa el teléfono (`accuracy`, en metros) y se suma al radio de 300 m, con tope en 300 m más.
  Una app vieja no lo manda y para ella nada cambia. El dato no se guarda.

**Lo que queda de C32:** marcar la llegada «sin ubicación» cuando el teléfono no logra ubicarse,
para que el comercio la confirme con «Ya llegó». Cambia una pantalla: va con su dibujo.

**Pruebas:** `backend/tests/test_cerca_solo_si_es_cerca.py` (5) y cuatro nuevas en
`backend/tests/test_attendance.py` (tres fallan sin el margen); `frontend/lib/inicio-estado.test.ts`
y `frontend/lib/geolocation.test.ts`; `frontend/e2e/inicio-titulo.spec.ts` (dos nuevas).
