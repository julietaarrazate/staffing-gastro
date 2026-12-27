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

**Pruebas:** `e2e/admin-efectos.spec.ts`, `MinutosSinCubrir.test.tsx`, `gesto-tirar.test.ts`.

**Falta de los efectos aprobados:** la tarjeta que se abre y las filas que se abren (van en el
detalle del turno de quien trabaja), elegir el puesto con los íconos a la vista (con «Publicar un
turno») y la palabra que cambia en los botones del comercio y de quien trabaja.

**Sin comprobar:** en un teléfono de verdad y con lector de pantalla.
