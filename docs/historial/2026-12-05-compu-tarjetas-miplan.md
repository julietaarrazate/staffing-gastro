# Mi plan en tarjetas en la compu (ADR-0033)

**Pedido:** Julieta aprobó (2026-12-05) la maqueta de Mi plan en tarjetas
(`docs/design-system/propuestas/compu-tarjetas/miplan.png`), para migrar la pantalla como el Panel, Publicar y
Candidatos. Cambio de presentación desde `lg`: sin cambiar textos, precios, nombres de planes ni lógica.

**Qué cambió:** desde `lg` (1024 px) «Mi plan» es el lienzo con el título de una fila alineado al logo (sin
cielo, nube ni hoja) y todo va en tarjetas de la familia ADR-0033. Fila 1: «Tu plan» (8 columnas, protagonista con
`--cielo-difuso`: el estado a la derecha, el nombre, el precio, la nota de la beta y los avisos con su acción) y
«Este mes» (4: el número grande y su frase, con la barra si hay tope). Fila 2: «Planes disponibles» y los tres
planes de 4 columnas a la misma altura, con los nombres, precios, listas y botones alineados (botón al pie); el plan
actual lleva un anillo interno de 2 px azul hondo y la pastilla «Tu plan actual». Abajo, «Baja y arrepentimiento»
en su tarjeta a todo el ancho cuando corresponde. El celular y la tablet (< 1024 px) no cambian: se comparó el
render a 390 y 820 contra `origin/main` y es idéntico píxel a píxel.

- `frontend/components/subscription/SubscriptionStatusCard.tsx`: prop `enTarjetas` que devuelve las dos tarjetas
  de la fila 1 (misma lógica: estados, avisos de pagar y de límite, quién lleva el ámbar). Los textos (`textoUso`,
  `textoPagado`) salen de una sola fuente para las dos disposiciones.
- `frontend/components/subscription/PlanCard.tsx`: prop `enTarjetas` (tarjeta `.tarjeta-compu`, anillo en el plan
  actual, botones `.boton-compu`).
- `frontend/components/profile/ProfileParts.tsx`: `SubpaginaSuave` suma `tarjetas` (clases de ADR-0033:
  `pantalla-compu`, `lienzo-compu`, `cielo-compu`, `hoja-tarjetas`); sólo lo usa Mi plan.
- `frontend/app/subscription/page.tsx`: `useEsCompu()` decide la disposición; avisos de vuelta de Mercado Pago y del
  plan elegido en el ancho de la grilla; la baja como tarjeta.
- `frontend/app/globals.css` (sección ADR-0033): piezas reutilizables `.cielo-compu-solo` (encabezado sin la vuelta,
  para pantallas que están en la barra), `.tarjeta-compu-actual` (anillo de lo que está en uso) y
  `.tarjeta-compu-actual .boton-compu-sec:disabled` («Plan actual» apagado; acotado a esa tarjeta para no
  cambiar el «Elegir» deshabilitado de Candidatos, que marcó la revisión). `PlanCard` comparte el tope y el
  botón del pie entre las dos disposiciones.
- Specs: `e2e/compu-tarjetas-miplan.spec.ts` (nuevo, 1440 y 1920, y 390); actualizados con comentario ADR-0033
  `mi-plan-suave.spec.ts` y `compu-revision-comercio.spec.ts` (R2: Mi plan mide 38 px; R3+R5: los bordes de la
  fila de dos tarjetas y los tres planes).

**Por qué así:** una variante por prop y no un componente paralelo, para que la lógica de cobro, baja,
arrepentimiento, `ambarArriba` y el plan elegido siga en un solo lugar. `useEsCompu` (y no sólo clases) porque en la
compu la franja pasa de una tarjeta a dos; la pantalla carga sus datos del lado del cliente, así que no hay
desajuste de hidratación.

**Queda abierto:** nada propio. Siguen sin migrar a tarjetas las demás pantallas de
`docs/planning/ESCRITORIO_PANTALLAS.md`.
