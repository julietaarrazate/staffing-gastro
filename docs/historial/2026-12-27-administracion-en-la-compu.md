# Administración en la compu con el estilo claro, y tres efectos (#977)

**Pedido:** Julieta (2026-12-27). Preguntó si los cambios del #976 habían entrado en la compu (no)
y qué había pasado con «gestos que suman y los efectos que teníamos preparado» (cinco no habían
salido). Aprobó los dibujos de la compu y sumar tres de esos efectos en Administración, que es
donde se prueba la estética.

**Qué cambió en la compu:**

- Página blanca; tarjetas, menú y botones en el mismo gris con biselado fino; filtros con la
  esquina de los botones, y el prendido con un borde en vez de negro lleno; el selector, con la
  pista gris y la marca blanca del teléfono.
- «Aprobar» y «Rechazar» claros, con el tilde verde y la cruz roja.
- «Hoy»: las cifras dejan de ser cajas adentro de cajas y llevan el ícono del teléfono.
- «Personas»: del email se dice sólo lo que falta; confirmado es lo normal.
- **No lleva el bloque negro grande** (ya están en negro la barra de arriba y la sección elegida
  del menú) y no cambian el orden de las pantallas ni el menú.

**Toda la pantalla.** Julieta lo recordó al ver el avance: «en computadora dijimos que tiene que
ocupar todo el espacio»; «cambiar el estilo no significa dejar de optimizar el tamaño de la
pantalla». Es la regla del [ADR-0032](../adr/ADR-0032-la-app-en-la-compu-a-todo-el-ancho.md), y se
había mirado sólo a 1280 px. Desde ahora se mira también a 1440 y 1920:

- Turnos en vivo, Soporte y Crecimiento dejan las tres columnas fijas: con pocas tarjetas se
  reparten todo el ancho; con muchas, entran tres por fila a 1440 y cuatro a 1920. Una sola ocupa
  la mitad: de punta a punta quedaba desarmada
  ([ADR-0033](../adr/ADR-0033-la-compu-en-tarjetas.md), 5).
- «Hoy» entra entera en 1440 × 800: los números del día y la promesa van en la misma fila, y el
  aviso «los avisos están apagados» pasa a la derecha del título.
- A 1920, Personas muestra tres columnas, los servicios van de a dos y las herramientas de
  Crecimiento comparten renglón con sus filtros.
- Las tarjetas de una misma fila terminan a la misma altura (Métricas, Seguridad).

**Los tres efectos** (los nombres, en [`hecha-a-mano.md`](../design-system/hecha-a-mano.md)):

- **La cabecera se achica**, en el teléfono: cuando el bloque negro se fue para arriba queda un
  renglón pegado a la barra con el nombre y el dato. Con el teléfono acostado no aparece.
- **Tirar para actualizar**, en Turnos en vivo y Soporte (teléfono y tablet). Vuelve a pedir la
  lista, no recarga la app, y siempre hay un botón que hace lo mismo: el de Soporte es nuevo.
- **Los minutos que suben**, en Turnos en vivo: el turno que más apura cuenta desde cero al entrar,
  una sola vez; en todos, el minuto nuevo entra desde abajo. Mientras cuenta, la página ya dice el
  número de verdad para quien usa lector de pantalla.

**De paso, en Soporte:** si se cambiaba de filtro con un pedido en viaje podía quedar la lista del
filtro anterior; ahora vale sólo la última respuesta. Si falla al actualizar, la lista sigue a la
vista con el aviso arriba.

**Lo que encontró la revisión, ya arreglado y con prueba:** un segundo dedo a mitad del tirón
dejaba la lista corrida; con la página agrandada con dos dedos el gesto no dejaba volver arriba;
en Soporte, tirar mientras cargaba otro filtro, si fallaba, dejaba la lista del anterior; y en la
compu las tarjetas habían dejado de contestar al mouse.

**Pruebas:** `e2e/admin-efectos.spec.ts`, `e2e/compu-tarjetas-admin.spec.ts`,
`MinutosSinCubrir.test.tsx`, `gesto-tirar.test.ts`.

**Falta de los efectos aprobados:** la tarjeta que se abre y las filas que se abren (van en el
detalle del turno de quien trabaja), elegir el puesto con los íconos a la vista (con «Publicar un
turno») y la palabra que cambia en los botones del comercio y de quien trabaja.

**Sin comprobar:** en un teléfono de verdad y con lector de pantalla.

**Una prueba que fallaba a veces.** La suite de GitHub se puso en rojo por
`admin-servicios.spec.ts` («editar uno de una marca suelta»): al ensanchar la ventana, por un
instante siguen los íconos del teléfono, con el mismo rótulo que la lista de la compu, y la prueba
los tomaba por la lista. Ahora pide la lista. Se comprobó atrasando a propósito el aviso del cambio
de ancho: antes fallaba siempre, ahora pasa.
