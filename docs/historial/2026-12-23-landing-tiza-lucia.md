# Landing: a «¿Y ahora a quién llamás?» la contesta un mosaico de gente libre

**Pedido:** Julieta (2026-12-23). Primero, la tiza dibujada sobre una foto (idea que
salió de mirar webs del rubro con Igna, de Anti Web Slop). Después vio esa versión,
pidió más propuestas y mandó un video de Square: «el chat del mozo que no viene y este
efecto donde se transforma en múltiples tarjetas […] y la tiza puede mostrar datos
cuando tocan las tarjetas». Probó cuatro variantes en una página privada y eligió ésta.

**Por qué acá:** esta pantalla hacía la pregunta, dejaba la mitad de abajo en negro y no
contestaba nadie.

**Qué cambió** (`Problema.tsx`, `.pase-mosaico-…` en `globals.css`, `LIBRES` en
`datos.ts`):

- El mensaje de Martín ocupa la pantalla entera, sobre la foto de su delantal colgado
  (dos fotos generadas por Julieta, 65 KB cada una, y se baja una sola): `delantal-alta`
  abajo de la frase en una pantalla vertical, `delantal-ancha` a pantalla completa en una
  horizontal. Queda como la tarjeta de Martín, más oscura. Al bajar se achica hasta ser una
  tarjeta más, con su nombre tachado en tiza, y alrededor aparecen otras: gente que
  está libre, fotos y dibujos. En el medio, la pregunta.
- Al tocar una cara, la pregunta se convierte en la respuesta, en tiza y con una
  flecha: «Lucía, a 4 cuadras», «Diego, 12 turnos hechos». Cada persona contesta
  con un dato distinto. Tocarla de nuevo la suelta. Lucía contesta sola una vez, así
  se entiende que las caras se tocan.
- La sección queda fija mientras pasa: mide 2,2 pantallas. Es la excepción que pidió
  Julieta a «sin nada fijo en el problema» (2026-12-22). Subiendo se deshace.
- Pantalla vertical: cinco personas. Horizontal: siete. Celular acostado: cuatro, en
  dos filas. Fuera del delantal, las fotos ya estaban en la landing.
- La versión anterior de este mismo PR (la foto de Lucía con una nota al lado) no llegó
  a publicarse.

**Cómo entra en cualquier pantalla:** todo se mide contra el alto y el ancho de la
escena, sin el encabezado. Que quede fija lo decide sólo el CSS: hace falta que haya
movimiento, JavaScript y alto que alcance (en `em`, por la letra agrandada del
navegador). Si falta algo, van uno debajo del otro, el mensaje y el mosaico ya armado, y
las caras se tocan igual. La página no cambia de alto al cargar.

**Teclado y lector de pantalla:** las caras son botones («Lucía, moza, a 4 cuadras»); al
llegar con el teclado la página baja hasta el mosaico armado. El nombre del botón ya dice
el dato, así que la respuesta en tiza no se lee dos veces.

**Lo que encontró la revisión:** la página se movía sola al tocar una cara antes de que el
mosaico terminara de armarse, y al volver de otra ventana (el navegador le devuelve el foco
a la última cara tocada): ahora baja sólo cuando el foco llega con el teclado. Con la letra
del navegador agrandada, «Tocá una cara» quedaba escrito encima de dos fotos (los cortes
van en `em`). Con alguien elegido, el aro del teclado se apagaba junto con la foto (ahora se
apaga la foto y no el botón). Además: Lucía ya no gasta su ejemplo si uno pasó de largo,
tocarla mientras contesta la deja elegida, la flecha sigue a la foto si se mueve, y en
ventanas muy chicas las caras miden 44 px o más. Y con la letra agrandada, la hora pisaba a
«Martín, mozo» y la frase bajaba hasta los azulejos: la sombra ahora termina con la frase.

**Un error de antes:** muy de vez en cuando el mensaje quedaba escondido (3 de 39 cargas en
la copia de prueba, bajando apenas carga; la web publicada usa la misma pieza). `useEnVista` miraba sólo el primer aviso del
navegador, y con el hilo ocupado llegan dos juntos, «todavía no» y «ya entró». Ahora mira
todos, con su prueba (`useEnVista.test.tsx`). El mismo patrón sigue en `Reveal.tsx`,
`PinVivo.tsx`, `Pasada.tsx` y `rastroDelCierre.ts`: va en un PR aparte.

**Pruebas:** el recorrido completo (llega, se achica, queda del tamaño de las otras,
vuelve); elegir, cambiar y soltar; el teclado y su aro; que la página no se mueva sola; el
ejemplo de Lucía; la letra muy grande, llegar subiendo y cargar con el mensaje a la vista; y
dieciséis pantallas, de 320×300 a 2560×1080, donde nada pisa la pregunta ni ninguna
respuesta, quietas y con la escena fija (salvo las dos más chicas, que nunca la fijan), más
siete con la letra del navegador en 24 y en 32 px. Y que la frase se lea sobre los azulejos
(contraste de 4,5 o más) en once pantallas y con la letra en 16, 24 y 32 px, entera y
mientras se achica.
