# Landing: primero la frase, después entran, pasan y se van todas las tarjetas (#938)

**Pedido:** Julieta (2026-12-22), con un video de las dos webs. En antiwebslop.com el efecto de las tarjetas entra
distinto, es más pulido, dura un poco más y las tarjetas entran después del texto. Dejarlo igual en Oído. Después de
verlo: que al cambiar de lado las tarjetas vuelvan a pasar enteras, porque subir para verlas es raro, y que para quien
trabaja vayan de izquierda a derecha, como si volvieran.

**Qué cambió:**

- La frase llega sola. Cuando está por quedar en su lugar entra la primera tarjeta por la derecha, a la altura de la
  frase; cada una sube o baja en arco, crece al pasar por el centro (hasta 1,42) y vuelve a la línea del medio antes de
  irse por la izquierda. Antes las tarjetas ya estaban puestas al llegar y seguían ahí al final.
- Pasan todas. Al final quedan la frase y la pastilla, y el botón «Necesito personal» o «Quiero trabajar» sube y se
  acomoda debajo. Las preguntas recién asoman después: ya no quedan tarjetas, botón y preguntas cortados a la vez.
- Dura un poco más: el tramo fijo pasa de 1,4 a 2,3 pantallas en 1440x900 y de 1,1 a 1,5 en 390x844.
- Al tocar la pastilla, las tarjetas que se ven terminan de irse y vuelven por ese mismo borde con la otra cara, desde la
  primera. Las del local van de derecha a izquierda; las de quien trabaja, de izquierda a derecha. La frase no se mueve
  y se sigue bajando: pasan las diez. Antes se daban vuelta en el lugar y, si ya habían pasado, había que subir.
- La fila va pegada al scroll, a velocidad pareja. Antes tenía 0,3 s de inercia y frenaba al entrar y al salir.
- En celular y tablet vertical siguen los dos carriles, arriba y abajo de la frase: no hay ancho para un arco.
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
- Tres diferencias a propósito. Nuestra frase es más ancha y lleva la pastilla, así que `Pasada` ensancha la cresta del
  arco lo justo para que ninguna tarjeta la pise. La fila avanza 1,5 (1,65 en celular), para que diez tarjetas pasen
  enteras sin alargar de más. Y la frase llega sola: allá las primeras tarjetas suben junto con ella.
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
- Con la sección quieta por falta de lugar (letra muy grande en pantalla chica), `/#preguntas` sigue cayendo corrido: el
  lugar que se reserva es el del recorrido. Antes de este cambio les pasaba a todas las pantallas.
