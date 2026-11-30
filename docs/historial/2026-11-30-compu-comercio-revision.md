# La compu del comercio, revisada: Panel, Favoritos, Mi plan, Mi comercio y Publicar ordenados

**Pedido:** Julieta, el 2026-11-30, mirando en producción a 1920 px cinco pantallas del comercio:
«mal distribuidas, administrá mejor los espacios, que sea coherente».

**Qué cambió:** las reglas R1–R6 quedaron escritas en el
[ADR-0032](../adr/ADR-0032-la-app-en-la-compu-a-todo-el-ancho.md) («Revisión del 2026-11-30») y se
aplicaron a las cinco pantallas, sólo desde `md`/`lg` (el celular, comparado con Pillow a 390 px
contra `origin/main`, no cambia):

- **Panel** (`app/shifts/page.tsx`, `components/employer/CieloPanel.tsx`,
  `components/employer/TarjetaSemana.tsx` nuevo): desde `lg` el cielo lleva el título en 32 px (como
  las demás pantallas), la tarjeta de elegir en las 4 columnas de la derecha y la tira de los 7 días a
  lo ancho de las 12; el chip «Evento» se esconde (queda el atajo). «Esta semana» sale del cielo y es
  una tarjeta suave en la hoja: la primera del costado (y en tablet, arriba de la lista). Con la
  semana vacía, el vacío se compone centrado en las 8 columnas: el almanaque de 120 px, «Nada en esta
  semana», «Tu próximo turno es …» o «Tu último turno fue …» (`ultimoTurno` en
  `lib/panel-comercio.ts`, con su prueba) y las acciones «Publicar turno» (el ámbar, salvo que el
  cielo ya pida «Elegir a quién va») e «Ver el próximo turno» (lleva a la semana del turno más cercano) si hay turnos más adelante. De
  paso: el «+» de «Publicar turno» del vacío medía 112 px en tablet y en la compu (la regla del
  dibujo tomaba cualquier `svg`); ahora sólo el dibujo.
- **Favoritos** (`app/favorites/page.tsx`): el vacío centrado en la hoja, con aire, la frase en dos
  renglones y «Buscar personal» (a `/search`); `EmptyState` acepta `className`.
- **Mi plan** (`app/subscription/page.tsx`, `components/subscription/SubscriptionStatusCard.tsx`):
  «Tu plan» es una franja a todo el ancho en las mismas tres columnas que los planes (nombre y
  precio / uso del mes / «Activo» y la nota de la beta) y los tres planes ocupan el ancho entero, con
  los mismos bordes. Textos, precios y lógica, los mismos.
- **Mi comercio** (`components/company/PerfilComercio.tsx`): «A cargo» en una tarjeta suave debajo
  de los accesos y los textos de la verificación en ancho de lectura.
- **Publicar turno y evento** (`app/shifts/new`, `app/shifts/new-event`): el formulario en sus 7
  columnas (sin el tope de 640 px; en tablet sigue) y el contenedor pegado de la vista previa con
  lugar para la sombra de la tarjeta: la «caja gris» era esa sombra recortada.
- **Sin vuelta «‹» desde `md`** en Favoritos y Mi plan (`SubpaginaSuave enBarra`).

Pruebas: `e2e/compu-revision-comercio.spec.ts` (nuevo, a 1440 y 1920, más 390 y 768 para la
vuelta); se actualizaron, con la nota «ADR-0032, revisión del 2026-11-30», lo que medía lo viejo en
`compu-panel-candidatos-mis-turnos`, `mi-plan-suave`, `publicar-suave` y `panel-suave`.

**Por qué así:** cada pantalla había pasado a la grilla sola y cada una resolvió el ancho a su
manera; el resultado era incoherente en una compu grande. Las reglas son pocas y medibles (tamaño del
título, bordes, centro del vacío, hueco) para que la próxima pantalla las cumpla sin mirar las
otras. El aviso del plan elegido quedó arriba de la franja (a todo el ancho) y no debajo de los
planes como pedía el borrador: es la acción principal de la pantalla cuando se llega desde la landing
y debajo quedaba fuera de la vista.

**Queda abierto:** R5 en Buscar, Mensajes y las pantallas de quien trabaja queda fuera de este grupo (no se tocaron). En el
Panel con la semana vacía el próximo turno se nombra en el cielo, en la tarjeta «Esta semana» y en el
vacío: si molesta, sacarlo del cielo desde `lg`.
