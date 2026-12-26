# Cargar un vencimiento, en una hoja que sube

**Pedido:** Julieta (2026-12-26). Lo marcó al ver el almanaque: cargar un vencimiento «se ve como
si fuese una lista, un formulario normal».

**Qué cambió, para quien administra (sólo por debajo de 768 px):**

- «Cargar un vencimiento» y editar uno abren una hoja que sube desde abajo.
- El servicio se elige tocando su ícono; «Otro» deja escribir el nombre. El elegido queda con aro,
  tilde y el nombre resaltado.
- La moneda y «Se repite» son opciones que se tocan. La nota se abre con «Agregar una nota».
- «Guardar» queda siempre a la vista, también con el teclado abierto.
- Cada error aparece al lado de su campo y el cursor va al primero.
- Si la hoja de uno nuevo se cierra sin guardar, lo escrito sigue ahí mientras no se salga de la
  pantalla; se limpia al guardar o con «Descartar». Editar arranca siempre de lo guardado.

De 768 px para arriba sigue el diálogo de siempre.

**Lo técnico:**

- `components/admin/HojaVencimiento.tsx`, sobre `components/ui/Sheet.tsx`. El estado, las reglas
  y el pedido al servidor siguen en `app/admin/servicios/page.tsx` y no cambiaron de forma.
- `Sheet` suma `sigueAlTeclado`: con `visualViewport`, sube la hoja por encima del teclado.
- Las pruebas anteriores del diálogo corren ahora a 1280 px; las de la hoja, a 390 px, en
  `e2e/admin-servicios.spec.ts`.

**Queda abierto:** probar en un teléfono de verdad el teclado y el selector de fecha, y la hoja con
un lector de pantalla.
