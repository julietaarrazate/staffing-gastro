# Panel del comercio: botones claros, el botón que contesta y «Repetir» o «Seguir»

**Pedido:** Julieta (2026-12-27): abajo del bloque negro del Panel se veía todo muy cargado.
Quería botones claros con el color sólo en el ícono, los efectos ya aprobados y una salida para
la semana vacía.

**Qué cambió:**

- Botones claros (`.panel-fino` en `frontend/app/globals.css`), con el color sólo en el ícono:
  tomate para elegir o publicar, verde para lo que avanza el turno o el pago. Reemplaza la regla
  COM-03 del 2026-12-19 (la acción más urgente, en tomate lleno) y el botón negro del 2026-11-20.
- El botón contesta: dice qué está haciendo («Cerrando…»), después qué pasó («Turno cerrado») y
  recién ahí ofrece lo que sigue (`components/ShiftActions.tsx`, `app/shifts/page.tsx`).
- El círculo del día corre hasta el que se toca (`components/SemanaTira.tsx`); con «reducir
  movimiento», no.
- Semana vacía: «Repetir» el último turno (`components/employer/RepetirTurno.tsx`; en la compu,
  «Repetir el último» en `components/employer/PanelCompu.tsx`).
- Si en la pestaña quedó un turno a medio cargar, en lugar de «Repetir» se ofrece **seguir con
  ése** («Seguir»; en la compu, «Seguir con el que dejaste»), porque «Repetir» abre publicar con
  otros datos y lo borraba. Lo decide `hayBorradorTurno` (`lib/borrador-turno.ts`): haber abierto
  la pantalla sin cargar nada no cuenta.
- Arreglos de la revisión: en «¿Llegó a horario?» la opción elegida quedaba con letra blanca sobre
  gris claro (en el teléfono), y los dos botones van con esquinas de 12 px; el foco de teclado de
  las flechas y de «Volver a esta semana» quedaba negro sobre el bloque negro.

**Pruebas (en la sesión):** typecheck y build en verde; lint sin errores; 2060 pruebas unitarias;
151 E2E del área (`panel-*`, `shifts-panel-*`, `compu-tarjetas-panel`, `compu-panel-*`,
`mis-turnos-*`, `puntualidad-y-uso-del-plan`). El guardián de
diseño pide ahora en `/shifts` exactamente un tomate en la compu («Publicar turno») y ninguno en
el celular, donde ese lugar es el «+» de la barra (`tomatesCelular`). La E2E completa no se corrió. Las nuevas están en `e2e/panel-botones.spec.ts`,
`e2e/puntualidad-y-uso-del-plan.spec.ts` y `lib/borrador-turno.test.ts`.

**Queda abierto:**

- «Duplicar», en el menú «Más» de un turno y en la pantalla de editar, sigue abriendo publicar
  con los datos de ese turno y borra lo que hubiera a medio cargar.
