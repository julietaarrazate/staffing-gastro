# La administración en tarjetas, desde 1024 px (ADR-0033)

**Pedido:** Julieta pidió llevar la compu en tarjetas (ADR-0033) a las 10 pantallas del panel de administración. El celular (390) y la tableta (820) no se tocan.

**Qué cambió:** desde `lg` (1024 px) cada pantalla de `/admin/*` es una grilla de tarjetas, con las maquetas de `docs/design-system/propuestas/compu-tarjetas/admin-*.html`.

- Cáscara (`components/admin/PantallaAdmin.tsx`): cielo `cielo-compu` con el título grande, la bajada y, a la derecha, los controles de la pantalla; el menú es una tarjeta fija a la izquierda (232 px) con los mismos links, contadores, permisos y marca de sección. Los controles llegan al encabezado por dos portales (`AdminCola`, `AdminBajadaExtra`) que dibujan el mismo JSX con los mismos manejadores que en el celular.
- Hoy: «Turnos de hoy» (4) y «Pendientes» (8); la promesa abajo, como protagonista.
- Turnos en vivo: filtros y «Actualizar» en el encabezado; grilla de 3.
- Personas: buscador y filtros en una tarjeta; la gente en dos columnas. Ficha: identidad y Soporte (4) y datos, plan y turnos (8); las acciones en el encabezado.
- Verificación 2×2. Soporte: pestañas en el encabezado y grilla de 3.
- Leads: «Traer comercios del barrio» (el único ámbar) en la tarjeta de herramientas; pestañas Comercios / Encuesta en el encabezado. La encuesta, con cuatro indicadores, cuatro distribuciones y los contactos.
- Métricas: indicadores, tablas, Usuarios junto a la promesa, producto y suscripciones; sin gráficos nuevos.
- Herramientas: una tarjeta ancha. Seguridad: estado (5) y acciones (7), con «Código actual» debajo de las acciones, en la misma tarjeta; el alta (sin menú) con QR y código 6 + 6, y los códigos de recuperación.
- Pieza compartida nueva: `components/admin/CompuAdmin.tsx` (`TarjetaAdmin`, `RecAdmin`). El CSS está al final de `app/globals.css`, en el bloque «Administración en tarjetas».
- Entre 1024 y 1279 px la columna mide ~700 px: las grillas de 3 pasan a 2 y las de 5 + 7 se apilan.
- Tests: `e2e/compu-tarjetas-admin.spec.ts` (nuevo) y los específicos que medían el diseño anterior en compu (comentados con «ADR-0033»).

**Por qué así:** el mismo árbol de React sirve a las dos versiones (variables compartidas y una rama `compu` sólo para el diseño), así que ningún manejador, permiso, confirmación ni llamada al backend cambió. No hay datos nuevos. El menú es CSS puro sobre `AdminNav`, y se descartó un segundo componente para no duplicarlo. En Seguridad el formulario del código se abre dentro de la tarjeta de acciones y no en una tercera tarjeta, para que la 2FA siga leyéndose como un solo flujo.

**Queda abierto:** nada de producto. Una nota: la nota de «Métricas» ahora es un solo nodo de texto, y eso cambia un glifo por antialiasing a 390 y 820 (sin cambio de diseño).
