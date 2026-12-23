# Landing: las tarjetas crecen en computadoras de poca altura, y las preguntas sin título (#942)

**Pedido:** Julieta (2026-12-22), con el cambio ya armado y probado en una copia
(se aplicó tal cual). A 1280x577 la tarjeta del centro medía 115 px; en la
referencia, 244. Abril está al tanto.

**Por qué quedaba chica:** la tarjeta sólo crecía hasta donde entraba *entera*
entre el encabezado y la frase. Con poco alto no quedaba lugar y al pasar por el
centro hasta se achicaba.

**Qué cambió** (`components/landing/pase/Pasada.tsx` y el bloque `.pase-pasada`
de `globals.css`):

- El 23 % de arriba y de abajo de la bandeja está vacío (`BORDE`; el contenido
  ocupa el 54 % del alto, `.pase-mini`). Ese borde puede pasar por detrás del
  encabezado o salirse por abajo; el contenido, nunca. **Si cambia el alto de
  `.pase-mini`, cambia `BORDE`.**
- En la compu (desde 861 px): base `min(172px, 24vh)`, 18 px entre tarjetas, y
  más ritmo con poco alto (1,6 hasta 820 px; 1,95 hasta 680), para que el
  recorrido dure parecido en pantallas. La frase baja un poco (`--baja`).
- Con poco lugar, el aire entre la frase y la tarjeta baja de 28 a 14 px antes
  de achicar la tarjeta.
- En el celular siguen iguales la base, el ritmo y el espacio.

| Pantalla | Centro antes | Centro ahora | Contenido al encabezado |
|---|---|---|---|
| 1280x577 | 115 | 187 | 3,6 px |
| 1280x633 | 140 | 216 | 9 px |
| 1280x720 | 183 | 244 | 15 px |
| 1366x768 | 204 | 244 | 23 px |
| 1440x900 | 244 | 244 | 30 px |
| 390x664 | 170 | 188 | 47 px |
| 390x844 | 194 | 194 | 118 px |

**A tener en cuenta:** a 1440x900 el tamaño no cambia, pero el arco sube unos
34 px y el borde vacío pasa por detrás del encabezado; antes no lo tocaba.

**Pruebas:** una nueva a 1280x577, en los dos lados de la pastilla: las catorce
miden 180 px o más en el centro, ninguna toca la pastilla ni otra tarjeta, y el
contenido queda debajo del encabezado y dentro de la pantalla.

## Las preguntas, sin título y en una columna (2026-12-23)

**Pedido:** Julieta, con dos fotos de la referencia: que se vean así en el
celular y en la compu, y sin «Preguntas frecuentes», que «ya se sobreentiende».
Va en este PR para que las pruebas de GitHub corran una sola vez.

**Qué cambió** (`components/landing/pase/Preguntas.tsx` y `.pase-pregunta…` en
`globals.css`): una columna centrada
de 808 px, sin líneas ni cuadrados negros; la pregunta y un «+» fino que gira. El
renglón se pinta de gris, con las puntas redondeadas, al pasar, al tocarlo y
mientras está abierto, y se toca en todo su ancho. El título queda para los
lectores de pantalla. Siguen iguales el fondo papel, las cinco preguntas, las
respuestas y el contacto.

**Pruebas:** dos nuevas, a 390x844 y a 1440x900. La suite completa corrió sobre
las tarjetas: 1.874 pasaron, 21 salteadas y 1 falló (`compu-tarjetas-inicio`,
«con "Tu turno de hoy"…» a 1440). Repetida sola pasó 30 de 30: mide dos tarjetas
una después de la otra mientras la pantalla carga, y este PR no la toca. Sobre
las preguntas corrió la prueba corta de la ADR-0051 (#943): 407 pasaron, 4
salteadas y 1 falló, la del aro del cierre a 390x844.

**La del aro era de la prueba, no de la página:** medía el roce mientras los
botones terminaban de acomodarse (suben 20 px al aparecer), todavía fuera de la
pantalla y transparentes; según qué tan rápido cargara daba 4 o 12 px, también
en la web de antes. Ahora espera a que el título y los botones hayan entrado y
mide con el mismo límite de 8 px: 24 de 24 en los cuatro tamaños.
