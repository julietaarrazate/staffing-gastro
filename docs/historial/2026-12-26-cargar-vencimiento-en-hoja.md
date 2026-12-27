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
- Si la hoja se cierra sin guardar, lo escrito sigue ahí mientras no se salga de la pantalla, al
  cargar uno nuevo y al editar (cada edición guarda lo suyo). Una edición retomada avisa «Tenés
  cambios sin guardar» y ofrece «Descartar cambios». Se limpia al guardar, borrar o descartar.

De 768 px para arriba sigue el diálogo de siempre.

**Lo técnico:**

- `components/admin/HojaVencimiento.tsx`, sobre `components/ui/Sheet.tsx`. El estado, las reglas
  y el pedido al servidor siguen en `app/admin/servicios/page.tsx` y no cambiaron de forma.
- `Sheet` suma `sigueAlTeclado`: con `visualViewport`, sube la hoja por encima del teclado.
- Las pruebas anteriores del diálogo corren ahora a 1280 px; las de la hoja, a 390 px, en
  `e2e/admin-servicios.spec.ts`.

**Queda abierto:** probar en un teléfono de verdad el teclado y el selector de fecha, y la hoja con
un lector de pantalla.

**Ajustes de la revisión:**

- Editar un vencimiento de Google, Linear o Claude marca su ícono y ya no «Otro» (el diálogo de la
  compu, cuya lista no los ofrece, sigue igual).
- Un guardado o un borrado lento ya no cierra ni marca la hoja que se haya abierto después: cada
  envío sabe a qué apertura pertenece. Si falla y esa hoja ya no está, el error sale en la
  pantalla, con el nombre del vencimiento. Lo que se está mandando no se puede mandar dos veces.
- Girar el teléfono no parte el borrador en dos: lo que viene de la hoja se conserva al cerrar y
  se descarta con «Cancelar» o «Descartar», en los dos anchos. En la compu, sin nada de la hoja,
  cerrar el diálogo descarta como antes.
- Se eligió conservar los cambios de una edición en vez de preguntar al cerrar: la hoja se cierra
  con un gesto, preguntar ahí pedía frenar el gesto o abrir otra capa, y así uno nuevo y una
  edición se comportan igual. Reemplaza a «editar arranca siempre de lo guardado».
- La hoja se desplaza sola sólo cuando cambia de tamaño lo visible y el campo quedó tapado.

**Segunda revisión:**

- Mientras viaja un envío no se puede mandar otra cosa del mismo vencimiento (ni otra alta, si es
  uno nuevo), aunque se cierre, se vuelva a abrir y se corrija: «Guardar» dice «Guardando…».
- Lo escrito después de tocar «Guardar» no se pierde: queda como cambios sin guardar de ese
  vencimiento. Si era un alta, la hoja pasa a editar el que se creó, así no se crea otro.
- El aviso de un envío que falló con la hoja ya cerrada es el aviso flotante de la app, anunciado
  como alerta: se ve desde cualquier punto de la pantalla, se cierra al tocarlo (o solo, a los
  12 s) y dice el motivo una sola vez.
- La hoja se recoloca también cuando lo visible se corre sin cambiar de tamaño.

**Tercera revisión:**

- Si al responder un guardado quedan correcciones sin guardar, ya no dice «Vencimiento guardado»:
  «Se guardó «X». Tus últimos cambios todavía no: tocalo para guardarlos.», flotante y, con la hoja
  abierta, fijo dentro de ella.
- Guardar y borrar se dan por muertos a los 90 s (el mismo tope que la renovación de la sesión).
  «Descartar» y «Cancelar» no se apagan; otra alta dice «Esperando el anterior…».
- Abrir y cerrar sin escribir no inventa cambios, y la lista toma la respuesta del guardado sin
  esperar la relectura.
- Con la sesión vencida no sale el aviso: la app ya lleva al ingreso.

**Queda abierto:** si el tope vence y el servidor igual había recibido un alta, volver a tocar
«Guardar» la carga dos veces; la lista se vuelve a leer para que se vea.

**Cuarta revisión:** la relectura de después de guardar o borrar se corta a los 12 s, así «Guardando…»
se libera siempre; un alta cortada por tiempo avisa que se mire «Próximos» antes de repetir. Anotado:
el renglón con fecha cambiada queda en su posición vieja hasta la relectura, y en una edición en
viaje, volver a los valores originales y cerrar descarta esa vuelta atrás sin avisar.
