# Landing: a «¿Y ahora a quién llamás?» la contesta Lucía

**Pedido:** Julieta (2026-12-23). Igna, de Anti Web Slop, le aconsejó mirar webs
del rubro. De ahí salió la idea de dibujar en tiza sobre las fotos (Burnt dibuja
una línea blanca a mano sobre una foto). Primero se probó en el inicio y Julieta
preguntó si no quedaba mejor donde faltara información.

**Por qué acá y no en el inicio:** esta pantalla hacía la pregunta, dejaba la mitad
de abajo en negro y no contestaba nadie. En el inicio la nota tenía un segundo para
leerse (el oficio cambia cada 2,2 s) y competía con el título.

**Qué cambió** (`Problema.tsx`, `.pase-chat-…` en `globals.css`):

- Después de la pregunta se enciende la foto de Lucía y se escribe sola una nota en
  tiza, «Lucía, libre hoy, a 4 cuadras», con una flecha. Es la misma Lucía de las
  tarjetas que vienen después, a las mismas cuatro cuadras. Pasa una sola vez.
- **Pantalla vertical** (celular y tablet parada): el chat sube y ella ocupa lo que
  queda abajo, con la foto vertical. **Horizontal** (compu, tablet y celular
  acostados): la foto horizontal a la derecha y el chat a la izquierda, con la
  pregunta en dos renglones. Primero iba a ser sólo en el celular; Julieta pidió
  verla también en la compu.
- El chat arranca un poco antes: «está escribiendo» dura 0,95 s (era 1,3). Así,
  con la foto y la nota incluidas, está todo a los 4,3 s de que empieza.
- Las fotos son las de la moza del inicio, sin archivos nuevos en el repo. En el
  celular y en la compu ya estaban bajadas; en una tablet parada se baja una más
  (58 KB), porque el inicio usa ahí la horizontal y esta pantalla, la vertical.

**Cómo queda la nota al lado de la cara en cualquier pantalla:** la escena mide lo
mismo que la foto entera (aunque se vea sólo una parte) y la nota se ubica en partes
de su ancho. Si cambia la foto, hay que volver a ubicarla.

**Con «reducir movimiento» o sin JavaScript** está todo a la vista desde el
principio. La nota es texto de verdad: un lector de pantalla la lee después de la
pregunta.

**Lo que encontró la revisión:** con la letra del navegador muy grande y la pantalla
acostada, el chat le tapaba la cara (ahora, con esa letra, la foto va abajo: el corte
está en `em`); en un celular acostado de 568 px la pregunta quedaba cortada (ahora
Lucía va al lado desde ahí); y a quien llegaba subiendo le aparecía un hueco negro
hasta que el chat entraba en pantalla (ahora arranca apenas asoma la sección).

**Pruebas:** una nueva mide la nota en trece pantallas (320×568 a 1920×1080): se ve,
entra entera, no tapa la cara, no toca la pregunta ni el encabezado. Las del chat, «una
idea por pantalla», «reducir movimiento» y «sin JavaScript» también la miran.
