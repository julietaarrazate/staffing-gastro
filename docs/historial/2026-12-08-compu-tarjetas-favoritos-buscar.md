# La compu en tarjetas: Favoritos y Buscar personal (ADR-0033)

**Pedido:** Julieta aprobó (2026-12-08) las maquetas de Favoritos y de Buscar personal del comercio en tarjetas, con dos novedades: el botón «Buscar personal» en el encabezado de Favoritos y la nota y los trabajos hechos en cada tarjeta.

**Qué cambió (sólo desde `lg`; celular y tablet igual):**
- **Favoritos** (`frontend/app/favorites/page.tsx`): el encabezado de una fila sobre el lienzo, alineado al logo, con «Buscar personal» a la derecha (lleva a `/search`); una grilla de 3 tarjetas de la misma altura con la foto de 72 px, el nombre cortado en una línea, las estrellas con la nota («4,5») y «N trabajos», los puestos y «Disponible» en pastillas, y al pie los turnos juntos con «Quitar» y «Ver perfil». Sin nota y sin trabajos dice «Nuevo en Oído»; sin turnos juntos, «Todavía sin turnos juntos».
- **Buscar personal** (`frontend/app/search/page.tsx`): el título y la línea de origen sobre el lienzo y dos tarjetas de la misma altura que llenan la ventana (sin scroll de la página a 1440×900): a la izquierda los filtros y la lista (4 columnas, con scroll propio) y a la derecha el mapa recortado con esquinas redondeadas (8). Mismos filtros, filas, pines y textos.
- Piezas nuevas en la sección ADR-0033 de `frontend/app/globals.css`: `.tarjeta-compu-persona`, `.pastillas-compu`, `.pie-tarjeta-compu`, `.boton-compu-fantasma`, `.tarjeta-compu-mapa`, `.buscar-compu`, y `cola` en `SubpaginaSuave` (la acción del encabezado). `Avatar` suma el tamaño `grande` (72 px).
- Pruebas: `e2e/compu-tarjetas-favoritos-buscar.spec.ts` (1440, 1920 y 390). Maquetas en `docs/design-system/propuestas/compu-tarjetas/favoritos.*` y `buscar-comercio.*`.

**Por qué así:** reusar las piezas de ADR-0033 y la misma lista de Buscar (`PersonaCerca`, el panel de la compu pasa a ser la tarjeta con `display: contents` en lugar de un segundo árbol) para no copiar lógica. Favoritos elige las clases con `useEsCompu` (cargan del lado del cliente), como Mi comercio.

**Queda abierto:** nada de esta pantalla; siguen las demás del tablero `docs/planning/ESCRITORIO_PANTALLAS.md`.
