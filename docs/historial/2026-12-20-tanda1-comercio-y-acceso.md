# Tanda 1 de la recorrida: comercio y acceso (#PR_TANDA1)

**Pedido:** Julieta («arreglá todo» tras la recorrida previa a la beta): COM-04, COM-02, COM-06/16, ADM-09, COM-03 y COM-11.

**Qué cambió:**
- `/buscar` es del trabajador: el comercio que entra por URL va a `/search` (personas). `useRequireAuth` acepta `desvio` por rol (`lib/use-require-auth.ts`); `app/buscar/page.tsx` pide `roles: ["worker"]`. El «Ver todos en Buscar» del mapa de la admin va a `/search`.
- El dueño que abre `/turno/<id>` de su turno ya cubierto va a `/shifts/<id>/candidates` en vez del aviso «ya no está disponible» (`components/TurnoNoDisponible.tsx`, del lado del cliente: pide `GET /shifts/{id}` con su sesión; ajeno = 404 y queda el aviso).
- Español llano: «Vestimenta (opcional)», «Pago por persona» / «por persona», «marca que llegó y que se fue» en lugar de «check-in/check-out» (publicar, evento, asistente, tarjeta del mapa).
- Sin conexión, login, registro y restablecer usan `getErrorMessage`: «No se pudo iniciar sesión: no hay conexión con el servidor…».
- Una sola acción en tomate: con un turno terminado sin cerrar o cobrar, ese botón (`ShiftActions` `destacada`) lleva el tomate y «Elegir a quién va» del cielo va en negro (`CieloPanel` `elegirNeutro`); en candidatos a 1280 el «Publicar turno» de la barra se oculta (`Navbar`).
- «Marchando» pasa a «Buscando personal» y el aviso del panel empieza con «Para elegir ·», para que no parezca el turno del título.

**Por qué así:** el «+» de la barra de abajo queda como excepción (ADR-0039). No se rediseñó el aviso para mostrar el turno de hoy: es una acción pendiente de otro día y se aclaró con el texto.

**Queda abierto:** `/privacidad` y `/terminos` siguen diciendo «check-in/check-out» (van últimos, con versión legal nueva). «Guardar cambios» y «Mejorá tu plan» también compiten con la barra en el celular según la recorrida: no se tocaron.

**Excepción anotada:** en candidatos a 1280 el «Publicar turno» de la barra se oculta siempre, no sólo cuando hay algo para elegir: saber si hay postulantes obliga a pasar el estado de la página al `Navbar`, y se dejó así por no complicarlo. Sin postulantes, «Publicar turno» sigue en el «+» de la barra de abajo (celular) y en el panel.
**Ajustes de la revisión:** el turno urgente se busca sólo entre los turnos que se dibujan (semana y día a la vista); y `TurnoNoDisponible` trata el id aún sin resolver como «esperando» para un comercio, sin parpadeo del aviso.
