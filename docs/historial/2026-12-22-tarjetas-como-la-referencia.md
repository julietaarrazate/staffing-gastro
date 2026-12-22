# Landing: primero la frase, después entran, pasan y se van todas las tarjetas (#938)

**Pedido:** Julieta (2026-12-22), con un video de las dos webs. En antiwebslop.com el efecto de las tarjetas entra
distinto, es más pulido, dura un poco más y las tarjetas entran después del texto. Dejarlo igual en Oído. Después de
verlo: que al cambiar de lado las tarjetas vuelvan a pasar enteras, porque subir para verlas es raro, y que para quien
trabaja vayan de izquierda a derecha, como si volvieran. Y, comparando otra vez con esa portada: que las tarjetas rocen
apenas las palabras, la frase en dos tonos, catorce tarjetas, sus tiempos y posiciones, y adentro del recuadro gris algo
visual y con color que cuente lo que hace Oído.

**Qué cambió:**

- La frase llega sola. Cuando está por quedar en su lugar entra la primera tarjeta por la derecha, a la altura de la
  frase; cada una sube o baja en arco, crece al pasar por el centro (hasta 1,42) y vuelve a la línea del medio antes de
  irse por la izquierda. Antes las tarjetas ya estaban puestas al llegar y seguían ahí al final.
- La frase es más chica y angosta (36 px y tres renglones en compu; antes 43 px y dos) y va en dos tonos: «cerca de tu
  local» y «por turno y cerca tuyo», en gris. Las tarjetas la rozan por detrás hasta 9 px; la pastilla, nunca.
- Son catorce tarjetas por lado, como en la referencia; eran diez. Todas llevan un recuadro gris y adentro un rectángulo
  apaisado del mismo tamaño; lo que cambia es lo que muestra: foto, cara, número grande, mapa o color pleno. Del lado
  del local cuentan un turno, del pedido a «¡Oído!»; del otro, turnos publicados con el puesto, el pago y las cuadras.
- Pasan todas. Al final quedan la frase y la pastilla, y el botón «Necesito personal» o «Quiero trabajar» sube y se
  acomoda debajo. Las preguntas recién asoman después: ya no quedan tarjetas, botón y preguntas cortados a la vez.
- Dura más: el tramo fijo pasa de 1,4 a 3,2 pantallas en 1440x900 y de 1,1 a 2,4 en 390x844. De la primera tarjeta a la
  última son 3,4 pantallas; en la referencia, 3,3.
- Al tocar la pastilla, las tarjetas que se ven terminan de irse y vuelven por ese mismo borde con la otra cara, desde la
  primera. Las del local van de derecha a izquierda; las de quien trabaja, de izquierda a derecha. La frase no se mueve
  y se sigue bajando: pasan las catorce. Antes se daban vuelta en el lugar y, si ya habían pasado, había que subir.
- La fila va pegada al scroll, a velocidad pareja. Antes tenía 0,3 s de inercia y frenaba al entrar y al salir.
- En celular van en dos carriles, arriba y abajo de la frase: no hay ancho para un arco. En tablet vertical, en arco.
- Las tarjetas se dibujan al tamaño más grande que toman y se achican, así no se ven borrosas al crecer.
- Si la frase, las tarjetas y el botón no entran (letra del navegador muy grande en una pantalla chica), la sección queda
  quieta, en grilla, como con «reducir movimiento». Lo decide `Pasada` y lo dice `data-recorrido`.
- `/#preguntas` y recargar más abajo de esta sección caen donde tienen que caer. Antes la sección crecía al terminar de
  cargar y corría todo lo que sigue (1.844 px en 1280x800); ahora toma su lugar desde el HTML.

Archivos: `frontend/components/landing/pase/{Pasada,DosLados}.tsx`, el bloque «Los dos lados» de
`frontend/app/globals.css` y `frontend/e2e/landing.spec.ts`.

**Por qué así:**

- Los números salen de medir la referencia en cinco tamaños: la ola es un coseno al cuadrado que se apaga a 0,42 del
  ancho, la altura es 0,34 del alto (con tope de 340 px), la fila avanza 1,32 px por cada uno que se baja y no hay
  inercia. Se tomó el movimiento, no sus imágenes ni sus textos.
- La primera versión se veía menos pulida por la frase: era tan ancha que hubo que estirar la cresta del arco para no
  pisarla, y las tarjetas iban planas y caían de golpe. Con la frase angosta el arco es el de la referencia.
- Dos diferencias a propósito. Abajo de nuestra frase está la pastilla, así que `Pasada` ensancha el arco lo justo para
  que ninguna tarjeta la toque. Y la frase llega sola: allá las primeras tarjetas suben junto con ella.
- El gris de la frase es una excepción, pedida por Julieta, a que el texto sobre negro va en blanco pleno. Pasa el
  contraste mínimo en los dos fondos (6,0 sobre negro y 5,9 sobre blanco).
- Sobre una foto va siempre un puesto de un solo renglón: con dos, el primero caía donde la foto ya no está apagada y
  no se leía (2,1 de contraste en la peor). Hoy el texto más flojo sobre foto da 6,3. Lo encontró la revisión.
- Las fotos de las tarjetas se piden tres cuartos de pantalla antes de llegar a la sección, y no al abrir la página. Antes cada una esperaba a que su tarjeta
  asomara por el costado y, con mala conexión, entraba vacía.
- Las fotos de `public/landing/pase/turnos/` son recortes de las que ya estaban en `public/landing/`, a manos, copas y
  platos, sin caras que se reconozcan. Entran en el reemplazo pendiente de `docs/design-system/fotos-landing.md`.
- El alto de la sección sale de una cuenta en `globals.css` (los pasos entre tarjetas y el ancho que cruzan), no de un
  número a ojo: en cualquier pantalla pasan todas a la misma velocidad.
- Para que haya recorrido por delante, al cambiar de lado el scroll vuelve al principio del tramo fijo. No se nota
  porque ahí la frase está siempre en el mismo lugar de la pantalla; si ya se estaba yendo por arriba, vuelve de a poco.
- Los dos últimos puntos los encontró la revisión independiente. El de la letra grande era nuevo de este cambio; el del
  salto ya estaba y este cambio lo agrandaba.
- Reemplaza tres decisiones de #936: que la sección no entrara ni se fuera vacía, la distancia fija a la frase en compu, y
  que al tocar la pastilla el scroll no se moviera. Sigue igual que el color lo cambia sólo la pastilla.

**Queda abierto:**

- Verla en un iPhone de verdad.
- Con la letra del navegador al doble en un celular, los dos botones del cierre se salen de la pantalla. Es de antes.
- Con la sección quieta por falta de lugar (letra muy grande en pantalla chica), `/#preguntas` sigue cayendo corrido: el
  lugar que se reserva es el del recorrido. Antes de este cambio les pasaba a todas las pantallas.

## La letra tiza, con más aire

Pedido: Julieta, con dos capturas de su celular («la letra tiza no está muy junto de lo demás y queda raro»), mirando cómo
lo resuelven las referencias de Anti Web Slop.

- Había más espacio entre las palabras que entre los renglones, y las tildes tocaban el renglón de arriba. En Vizcom y The
  Drake la letra a mano va sola, con vacío alrededor. `.pase-tiza` pasa de 0,98 a 1,14 de interlineado y junta un poco las
  palabras; vale para el inicio, la pregunta del problema y el cierre.
- Medido en 384x701: del logo al título, de 15 a 35 px; del mensaje de Martín a la pregunta, de 25 a 56; entre los dos
  renglones de la pregunta, de 3 a 12. «Viernes, 20:46» queda más cerca del mensaje: van juntos.
- El tamaño de la letra no cambia y los botones del inicio siguen enteros en la primera pantalla desde 320x568. Con el
  celular acostado el aire es menor, para que cada sección entre en la pantalla.
- Queda anotado: el título rota cinco oficios y las fotos de fondo son cuatro, así que «bachero» sale con la foto de cocina.
