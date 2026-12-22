# Landing: las tarjetas crecen también en computadoras de poca altura (#942)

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
