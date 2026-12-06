# Mi comercio en tarjetas desde `lg` (ADR-0033)

**Pedido:** Julieta aprobó (2026-12-06) la maqueta de Mi comercio
(`docs/design-system/propuestas/compu-tarjetas/micomercio.png`): el perfil del
comercio en la compu sin cielo ni hoja, en tarjetas sobre el lienzo, como Panel,
Publicar, Candidatos y Mi plan. Celular y tablet no cambian; el perfil de quien
trabaja tampoco.

**Qué cambió:** desde 1024 px `/profile` con rol comercio muestra un encabezado
de una fila (logo de 64 px, nombre del local con las pastillas «Comercio» y, si
está aprobada la constancia, «Comercio verificado», rubro y barrio debajo, y el
lápiz de editar a la derecha) y una grilla 8 + 4. A la izquierda, «Reputación»
(tarjeta protagonista con el cielo difuso: el número grande, las estrellas y tres
recuadros con turnos publicados, pago a tiempo y cancelaciones tardías, cada uno
sólo si hay dato) y «Verificación del comercio» como tarjeta (más «Reseñas
recibidas» debajo, si hay). A la derecha, los accesos en una tarjeta y «A cargo»
con las iniciales, el nombre, el correo y su lápiz. La línea «23 turnos publicados
· pago a tiempo 96%» sólo queda en el celular y la tablet. «Reputación» es el único
texto nuevo (aprobado).

Técnico: `PerfilComercio` ramifica con `useEsCompu` y reusa las piezas de
siempre con una variante por prop: `BusinessVerificationCard enTarjeta`,
`LateCancellations enRecuadro`, `ReceivedReviews enTarjeta`,
`EditableName lapizAparte` (nombre como texto y lápiz cuadrado aparte, mismo
`aria-label` «Editar nombre») y `FilasSuaves enTarjeta`. En `globals.css`
(sección «Mi comercio en tarjetas»): `.boton-compu-chico.boton-compu-cuadrado`,
`.tarjeta-compu-filas` y `.perfil-filas-compu`; el resto son las piezas de
ADR-0033 (`.pantalla-compu`, `.encabezado-compu*`, `.tarjeta-protagonista`,
`.indicadores-ficha-compu`, `.boton-compu-cuadrado`, `.pastilla-compu*`).

**Por qué así:** el celular y la tablet tienen una estructura distinta (cielo,
hoja, logo a caballo), así que la compu es una rama del mismo componente (como
Candidatos y Mi plan) y no un componente paralelo; los datos, el estado y la
lógica se comparten. Sin dato no hay recuadro ni cero: con la reputación vacía
queda el texto de hoy («Tu reputación arranca con tu primer turno.»). La
verificación pendiente o rechazada conserva su texto y sus acciones; sólo la
aprobada lleva pastilla (no se inventaron textos de estado nuevos). El admin
tiene su propio perfil (no pasa por `PerfilComercio`) y no se tocó.

**Pruebas:** `e2e/compu-tarjetas-comercio.spec.ts` (nueva; 1440 y 1920 y 390). Se
actualizaron con comentario «ADR-0033» los que medían la cáscara vieja en la
compu: `perfil-comercio-suave` (dos columnas), `compu-revision-comercio` (R2: el
título de Mi comercio mide 38 px; R3: accesos y «A cargo» como tarjetas) y
`compu-grilla-g3` (los accesos en las 4 columnas de la derecha, con 20 px entre
tarjetas); ninguna aserción se borró ni se relajó, sólo cambiaron los selectores
y la cáscara medida.

**Queda abierto:** nada propio. La ficha pública del comercio (`companies/[id]`)
sigue en su renglón de `ESCRITORIO_PANTALLAS.md`.
