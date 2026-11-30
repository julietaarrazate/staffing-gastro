# ADR-0032 — La app en la compu, a todo el ancho

**Estado:** aceptado (Julieta aprobó las maquetas el 2026-11-30) · **Fecha:** 2026-11-30 ·
**Reemplaza:** la regla «ninguna pantalla más ancha que `--app-frame` (1024 px)» de
[`design/DESIGN_TOKENS.md`](../design/DESIGN_TOKENS.md) §3.bis y §4.0 (fase K), y adelanta el
pendiente de `STATUS.md` «subir el ancho a unos 1200 px después de la beta». **No toca:** el
celular (menos de 768 px), la marca ([`marca-hoy.md`](../design-system/marca-hoy.md)) ni la
dirección suave ([ADR-0028](./ADR-0028-direccion-suave.md)).

## Contexto

La tanda del 2026-11-24 ([`ESCRITORIO_PANTALLAS.md`](../planning/ESCRITORIO_PANTALLAS.md))
adaptó cada pantalla **adentro** de un marco de 1024 px. El marco quedó: a 1440 px sobra un
tercio de la pantalla y a 1920 px casi la mitad. Julieta lo resumió como «una app de celular
estirada». Medido el 2026-11-30, a 1440 y 1920 px en claro y oscuro:

- la barra de arriba es una píldora flotante del ancho del marco, con «Publicar turno» suelto afuera;
- el cielo es una tarjeta redondeada en el medio, no una franja;
- Panel: la tira de la semana ocupa la mitad izquierda del cielo y la derecha queda vacía; el vacío
  flota en una hoja blanca de 900 px de alto;
- Buscar turnos: los rubros ocupan dos renglones; la lista, media hoja; el mapa es una tarjeta
  cortada abajo con el degradé del cielo encima;
- Buscar del comercio (`/search`) ya es pantalla completa, pero su barra mide 1024: corta.

La regla de 1024 px resolvió un problema real (cada pantalla elegía su ancho y el contenido se
escapaba del header). Lo que se cambia es el **valor**, no la idea: sigue habiendo una sola
regla, por token, que el header y el contenido comparten.

## Decisión

### 1. La cáscara: barra y cielo de borde a borde

- **La barra de arriba es una franja**, de borde a borde, de 64 px de alto, en `--barra-fondo`
  con una raya de `--color-line` abajo. Adentro, alineado a la grilla (punto 2): el logo plano,
  las pestañas, y a la derecha la campanita, **«Publicar turno» adentro de la barra** (el ámbar de
  siempre, `--barra-ambar`, 40 px de alto; sólo el «+» en tablet) y «Salir». Se terminan la
  píldora flotante y el degradé de `.barra-compu-cielo`. (La maqueta mostraba un menú de la cuenta
  con la inicial y el nombre; al programar quedó «Salir» a la vista, como antes: un menú nuevo era
  una pieza más para tan poco, y con el nombre del comercio la barra no entra en una tablet.)
- **El cielo es una franja** de borde a borde debajo de la barra (`.app-cielo` sin radio ni
  margen en la compu). Lo que lleva adentro (título, saludo, resumen) se alinea a la grilla.
- **La hoja sube sobre el cielo** como hasta ahora (32 px de solape, 28 px de radio arriba), pero
  mide el ancho del contenido de la grilla, no 1024. Su alto es el de lo que lleva: no se estira
  hasta el pie de la ventana para que un vacío no flote en una hoja enorme.

### 2. La grilla

| Corte | Ancho | Margen lateral (`--app-margen`) | Columnas | Separación |
|---|---|---|---|---|
| celular | < 768 | 16 px | 1 | — (no cambia) |
| `md` tablet | 768 – 1023 | 24 px | 8 | 16 px |
| `lg` compu chica | 1024 – 1279 | 32 px | 12 | 24 px |
| `xl` notebook | 1280 – 1439 | 40 px | 12 | 24 px |
| `2xl` compu | 1440 – 1919 | 48 px | 12 | 32 px |
| `3xl` monitor ancho | ≥ 1920 | 64 px | 12 | 32 px |

- **Ancho máximo del contenido: `--app-ancho-max: 112rem` (1792 px)**, que es lo que queda a
  1920 px con 64 de margen. En un monitor más ancho el contenido se centra y la barra, el cielo
  y el mapa siguen de borde a borde.
- En Tailwind 4 se redefine `2xl` a 1440 px (hoy es 1536 y nadie lo usa: 0 apariciones el
  2026-11-30) y se agrega `3xl` a 1920 px, en el `@theme` de `globals.css`.
- Los tokens viven en `globals.css`: `--app-margen` (cambia en cada corte), `--app-ancho-max` y
  `--app-lista-mapa`; la clase `.app-ancho` aplica el margen y el máximo (la usa la barra).
- `--app-frame` (1024 px) queda como el marco de las pantallas que todavía no se migraron; cada PR
  de la tanda pasa las suyas a la grilla. Cuando no quede ninguna, se borra.

### 3. Los patrones por tipo de pantalla

1. **Mapa a pantalla completa** (`/buscar`, `/map`, `/search`; decidido el 2026-11-26): la lista
   fija a la izquierda, de **460 px**, con su propio encabezado de cielo (título y cuenta) y los
   filtros **en un renglón** (los rubros pasan a un desplegable «Puesto»; «Urgentes» y «Mejores
   pagos» quedan como chips); el mapa ocupa el resto, hasta el borde derecho y el pie, **sin el
   degradé del cielo encima** (en la compu se apaga la máscara de `.maplibregl-canvas`). Pasar el
   mouse por una fila resalta su pin y al revés, como hoy. En tablet sigue la lista con el
   conmutador Lista / Mapa.
2. **Lista con su detalle al lado** (Candidatos, Chats, Soporte, Mis turnos): la lista de 380 a
   460 px y el detalle en el resto; el detalle, si es texto, con ancho de lectura y una columna de
   datos al costado.
3. **Tablero** (Panel; admin): el cielo con el título a la izquierda y un resumen a la derecha (la
   mitad derecha nunca queda vacía); en la hoja, 8 columnas para el trabajo (los turnos del día
   elegido) y 4 para lo que hay que atender y los accesos.
4. **Grilla de tarjetas** (Inicio, Favoritos, Mis turnos): `repeat(auto-fill, minmax(296px, 1fr))`,
   que da 3 columnas a 1024, 4 a 1440 y 5 a 1920. Una tarjeta no pasa de 400 px de ancho ni de
   360 de alto: si sobra lugar entra otra columna, no se estira.
5. **Formulario y texto largo** (Publicar, Editar perfil, Ajustes, legales): la columna de
   escribir o leer mide **640 px** (`--app-reading` pasa de 672 a 640) y lo que sobra se usa con
   una vista previa, una ayuda o un índice al costado, alineados a la grilla.

### 4. Reglas de detalle

- **Renglones de texto de 75 caracteres como mucho** (`max-width: 68ch` en los párrafos).
- **Los vacíos** van en la columna que les toca, con su dibujo, una frase y una acción, nunca en
  el medio de una hoja de alto de ventana.
- **Mouse y teclado**: toda fila o tarjeta que se toca tiene `hover` (el fondo pasa a
  `--suave-campo`, el cursor a mano) y el contorno de foco de siempre (uno solo).
- **Ningún color nuevo**: todo con los tokens de `globals.css`; los tres tokens nuevos son de
  medida (`--app-margen`, `--app-ancho-max`, `--app-lista-mapa: 460px`).
- **Todo detrás de `md:`, `lg:`, `xl:`, `2xl:` y `3xl:`**. El celular no cambia: lo cuida la
  prueba de cada PR a 390 px.

## Cómo se ejecuta

Un PR por grupo chico, cada uno con capturas a 390, 1024, 1440 y 1920 px en claro y oscuro, y su
renglón de [`ESCRITORIO_PANTALLAS.md`](../planning/ESCRITORIO_PANTALLAS.md):

1. la cáscara (barra, cielo, grilla y tokens) y las tres pantallas con mapa — con el «sí» de Julieta;
2. el Panel, Candidatos y Mis turnos;
3. Inicio, perfiles y fichas;
4. Chats, Publicar, Mi plan, Favoritos, Soporte y Ajustes;
5. la admin.

Maquetas aprobadas: https://claude.ai/artifact/MjFkBMeue2JP9tdCbrJsFk (privado).

## Consecuencias

- Mientras dure la tanda conviven pantallas a todo el ancho y pantallas que todavía piensan en
  1024: la barra ya es de borde a borde, y una pantalla no migrada queda centrada en su marco de
  1024 debajo, hasta su PR. Se eligió así (y no ensanchar `--app-frame` para todas de una) porque
  ensanchar sin rediseñar es justo lo que se lee como «un celular estirado».
- `DESIGN_TOKENS.md` §3.bis y §4.0 se reescribieron en el PR de la cáscara.
- En `/buscar` los diez rubros pasan en la compu a un desplegable que dice «Puesto» sin elegir y
  usa los nombres cortos de las teclas («Todos los puestos» no entraba al lado de los dos chips en
  460 px). En el celular y la tablet siguen las teclas.
- La regla de fondo sigue: **el contenido alinea con la barra**; sólo cambia cuánto mide.

## Nota de cierre (2026-11-30)

Se ejecutaron los cinco grupos el mismo día (#772 la cáscara y los mapas; #773 Panel, Candidatos y
Mis turnos; #774 Inicio, perfiles, fichas y detalle del turno; #775 publicar, plan, favoritos,
chats, soporte, ajustes, acceso, legales y encuesta; #776 la admin). Todas las pantallas de los
tres roles usan la grilla, con tres piezas comunes en `globals.css`: `.pagina-compu`,
`.cielo-franja` y `.hoja-grilla` (más `--app-borde`), que sólo valen en pantalla (al imprimir no
aplican). Cada pantalla tiene su prueba a 1024, 1440 y 1920 px y su comparación a 390 px contra el
celular anterior. La landing y `/historia` quedan como estaban (decisión del 2026-11-24).

Distinto de lo escrito arriba, decidido al programar:

- `--app-reading` siguió en 672 px: las columnas de lectura de 640 px (legales, formularios,
  ticket de soporte) se escriben como `640px`/`max-w-[640px]` donde hacen falta.
- El Panel vacío del primer día lleva el «Publicar turno» ámbar en el cuerpo (además del «+» de la
  barra): es la acción principal de esa pantalla y la barra sola dejaba el arranque sin acción
  visible.
- En `/feed` las tarjetas de la compu miden ~393 px de alto (no ≤ 360): conservan «Cómo llegar» y
  «Compartir».

Queda abierto (chico): `--app-frame` sólo lo usan ya esqueletos de carga y el test
`anchos-de-contenedor` para `/chats` y `/support`; cuando se migren esos esqueletos se borra el
token y su test.

