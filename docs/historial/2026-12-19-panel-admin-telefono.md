# El panel de admin pensado para el teléfono

**Pedido:** Julieta, con una captura del panel en el teléfono: «me parece un poco
slop ai con esas píldoras arriba y poco práctico desde el teléfono, hay que
optimizar para la funcionalidad y experiencia»; criterio: lo más simple para
quien administre, que pueda resolver cosas prácticamente.

**Qué cambió (sólo por debajo de 768 px; tablet y compu quedan igual):**

- **Cabecera de una línea** (`components/admin/PantallaAdmin.tsx`): en la portada
  «Administración · Hoy»; en las pantallas de adentro «‹ Panel · Título» (en la
  ficha de una persona, «‹ Personas»). Sin el saludo grande ni la bajada; el
  título grande en tiza queda para la tablet y la compu (clase
  `.admin-no-celular` en `globals.css`).
- **Fin de las píldoras** (`app/admin/PanelAdmin.tsx`): el menú ya no se dibuja
  en el celular. La lista de secciones y sus contadores se sacó a
  `components/admin/secciones.ts` para que la usen el menú de la tablet/compu y
  la portada.
- **«Hoy» como lista de pendientes** (`app/admin/page.tsx`, `HoyCelular`): filas
  con el número y un toque («Revisar →») sólo para lo que espera una acción;
  lo que está en cero se resume en una línea («Todo al día. Sin urgentes, sin
  ausencias…»). Un contador que no cargó queda como fila «No pudimos cargar» y
  no entra en la línea de ceros. Debajo, la grilla de dos columnas con las diez
  secciones y su contador (Turnos en vivo, Verificación, Soporte), todo a la
  vista sin arrastrar.
- **«Hoy en números»** (`components/admin/HoyEnNumeros.tsx`) en el celular es una
  lista de etiqueta y número, no cinco cajas.
- **Barra de abajo del admin** (`components/BottomNav.tsx`): Panel · Personas ·
  Soporte · Perfil (antes Panel · Mapa · Buscar · Perfil). «Panel» queda activa
  en el resto de las secciones. Ícono nuevo `UserIcon` (`components/icons.tsx`).
- Hook `useEsCelular` en `lib/use-es-compu.ts`.

**Por qué así:** una sola navegación (la portada es el menú; adentro, volver al
panel) en lugar de duplicar píldoras y barra. El Mapa y Buscar no son tareas de
admin: Personas y Soporte sí.

**Pruebas:** `e2e/admin-hoy.spec.ts` (cabecera corta, secciones sin arrastrar
en 390 px, línea de ceros), `e2e/errores-de-carga.spec.ts` (un contador caído no
dice «Al día», celular y compu), `components/BottomNav.test.tsx`; ajustados
`admin-suave`, `admin-en-vivo`, `admin-dos-pasos`.

**Queda abierto:** nada pedido. Las pantallas de adentro (listas de Personas,
Verificación, Soporte) no se rediseñaron: sólo cambió el marco.
