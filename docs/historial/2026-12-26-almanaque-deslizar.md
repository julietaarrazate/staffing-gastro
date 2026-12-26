# El almanaque de vencimientos se pasa con el dedo

**Pedido:** Julieta (2026-12-26). Dijo: «poder deslizarlo con el dedo a la hoja y los botones que
ya están, que se queden», y que es el gesto más habitual e intuitivo.

**Criterio que queda para todo el sistema:** un gesto sólo donde el teléfono ya lo enseñó, siempre
con un botón a la vista que hace lo mismo, y el gesto nunca decide algo que no se puede deshacer.

**Qué cambió, para quien administra:** en «Servicios», deslizar la hoja hacia la izquierda pasa al
mes que sigue y hacia la derecha al anterior. La hoja sigue al dedo; al soltar termina de darse
vuelta o vuelve a su lugar. Las flechas quedan igual. Con «menos movimiento» cambia sin animación.

**Lo técnico:**

- `components/admin/AlmanaqueVencimientos.tsx`: eventos de puntero sobre el taco (dedo y mouse),
  que captura el puntero porque la hoja se redibuja a mitad del arrastre. El giro es el mismo que
  dispara la flecha, llevado por el dedo.
- `touch-action: pan-y pinch-zoom`: subir, bajar y agrandar la página siguen siendo del teléfono.
- `lib/gesto-hoja.ts`: menos de 10 px es un toque; pasa la hoja un cuarto del ancho, o un gesto
  rápido de 24 px como mínimo.
- Pruebas: `e2e/admin-servicios.spec.ts` (una con toque de verdad del navegador) y
  `lib/gesto-hoja.test.ts`.

**Por qué así:** de costado y no hacia arriba, porque hacia arriba es como se baja la página y el
almanaque ocupa casi toda la pantalla. No se compartió el criterio de `SwipeDeck` (8 px, sobre
`motion`): acá además hay que distinguir de costado de vertical.

**Lo que encontró la revisión (otro agente, leyendo el código) y qué se hizo:**

- Apretar una flecha y correrse 10 px o más arrancaba un arrastre y el clic se perdía. Arreglado:
  el gesto no arranca sobre las flechas. Prueba: «apretar una flecha y correrse unos píxeles
  sigue siendo apretarla».
- La tarjeta del día había heredado el «no seleccionar» de la hoja. Arreglado: vuelve a dejar
  seleccionar. Sirve para la cabecera de la tarjeta (fecha y total); los renglones son botones y
  ahí depende del navegador. Prueba: mira sólo el estilo, no que se copie.
- Sin arreglar, anotado: con la página agrandada con dos dedos, mover la vista de costado sobre
  el almanaque pasa de mes en vez de correr la vista. Salida posible: no arrancar el gesto
  mientras la página esté agrandada.

**Queda abierto:** probarlo en un teléfono de verdad y en Safari (se probó en Chromium), y el
punto de la página agrandada.
