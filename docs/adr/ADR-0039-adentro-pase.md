# ADR-0039 — El adentro de la app lleva la estética de la landing «Pase»

**Estado:** aceptado (Abril, 2026-12-14) · **Fecha:** 2026-12-14 ·
**Sigue a** [ADR-0037](./ADR-0037-landing-pase.md) (la landing) y
[ADR-0038](./ADR-0038-acceso-pase.md) (el acceso). **Reemplaza la paleta** de
la dirección suave ([ADR-0028](./ADR-0028-direccion-suave.md)): celeste,
azul marino y ámbar pasan a negro, papel y tomate. La estructura de esa
dirección (cielo arriba y hoja abajo, teclas, cajas) y la grilla de tarjetas
de la compu ([ADR-0033](./ADR-0033-la-compu-en-tarjetas.md)) se mantienen.

## Contexto

- Desde el 2026-12-14 la landing y las pantallas de acceso son negras, con
  tomate y tiza. Al crear la cuenta se pasaba de ahí a una app celeste con
  ámbar: dos marcas en un toque.
- Abril, que lleva la identidad visual de la app con autorización de Julieta
  (`CLAUDE.md` → «Quién autoriza»), pidió seguir por el adentro.
- Se maquetaron cinco pantallas sobre la app real (inicio de quien trabaja,
  detalle del turno, panel del comercio, perfil y bienvenida), de día y de
  noche, en celular y compu. La maqueta pasó por la crítica de Impeccable
  (24 de 36) y los revisores de Hallmark; se corrigieron los seis problemas
  graves y los diez medios, y Abril aprobó esa segunda versión y el plan:
  todo el adentro de una vez, sin pasar por una app mitad celeste.

## Decisión

Es una piel: no cambia la estructura, los textos ni lo que hace cada
pantalla.

- **Arriba, el negro de la landing** (`#0a0a0a`) en lugar del cielo, sin
  nubes ni estrellas. Lo que va encima se lee en blanco, sobre «vidrio»
  blanco al 12 % con un filete.
- **Los títulos cortos de pantalla, en tiza** (Covered By Your Grace, en
  mayúsculas). Las frases largas (el saludo del panel) quedan en Archivo.
- **La letra es Archivo** en toda la app (era Inter, con Young Serif en los
  títulos). **La tinta es negra** (era azul marino).
- **La hoja es papel** (`#f0eded`) y las tarjetas, blancas encima, con un
  filete en lugar de sombra de color. De noche: negro, hoja `#161616` y
  tarjetas `#1f1f1f`.
- **Un solo acento, el tomate.** La acción principal es un relleno
  `#b8321c` con letra blanca (5,98:1), plano. La acción de fila sigue
  «honda», ahora negra (blanca de noche). Las estrellas y los enlaces (con
  la raya debajo) también van en tomate.
- **Lo elegido** (un filtro prendido, una tecla, una casilla, el paso en el
  que estás) va lleno: negro con letra blanca de día, blanco con letra
  negra de noche. La letra y el tilde salen de dos tokens
  (`--suave-elegido-letra`, `--suave-tilde`).
- **Los filtros del mapa** van llenos en negro con letra blanca, porque
  apoyan sobre el mapa mismo; el elegido, blanco con letra negra.
- **Las barras:** la de abajo del celular es blanca, con la pestaña en la
  que estás marcada por una raya tomate y el «+» en tomate; la de arriba de
  la compu es negra, como la de la landing. La cabecera de quien no inició
  sesión (las legales, el 404) es negra en todos los anchos.
- **En la compu** la tarjeta protagonista es negra con su título en tiza;
  como en la pantalla ya hay una acción en tomate, la suya va en blanco.
  Las pantallas que apoyan el encabezado en el lienzo (`.cielo-compu`) lo
  llevan en tinta, sin fondo.
- **Lo que tenía color escrito a mano** también cambia: el conmutador
  Lista / Mapa, los pines y el radio del mapa, las burbujas del chat (lo
  propio, lleno en la tinta), el velo de las ventanas y el sello «¡Oído!»
  (la misma letra fileteada, con cara blanca y relieve tomate). La encuesta
  para locales lleva el encabezado negro también en el celular.
- **Los nombres** (de una persona, de un comercio) no van en tiza: Archivo
  (`.titulo-nombre`).
- **La barra del celular** (la del sistema) se pinta de negro en los dos
  temas (`lib/theme-color.ts`, `app/manifest.ts`).

**Cómo está hecho.** Un bloque en `frontend/app/globals.css`, «El adentro de
la app con la estética de "Pase"», que vuelve a declarar los tokens de
`:root` (claro) y de `:root[data-theme="dark"]` después de los bloques que
los definen, y ajusta las pocas piezas con color propio (`.app-cielo`,
`.hoja`, `.boton-relieve`, `.barra-app`, `.barra-compu`,
`.tarjeta-protagonista`). Casi todo cambia solo porque ya salía de los
tokens. Las letras de «Pase» (`components/landing/pase/letras.ts`) se
cargan ahora en `app/layout.tsx`. El bloque va antes del del acceso, que
ajusta los suyos adentro de `.acceso-pase`.

**Lo que no cambia:** los colores de estado (verde, rojo, el aviso), la
landing, las pantallas de acceso y `/historia` (la landing anterior,
guardada para grabar reels), que redeclara en su raíz los valores que tenía.

## Lo que marcó la revisión y entró

- El «+» de la barra y el principal de la compu tenían letra oscura sobre
  tomate (1,98 y 3,12:1): van en blanco.
- El aro de foco no se veía sobre el negro: ahí es blanco.
- Los botones mínimos del celular miden 44 px de alto, igual que las
  estrellas de «Calificar».
- El título en tiza se achica con el ancho para entrar en dos renglones a
  360 y 320 px.
- Los grises son neutros (los fríos dejaban un lienzo lavanda).

## Lo que marcó la segunda revisión, sobre la app ya compilada

La maqueta se había hecho inyectando estilos sobre la app; con el cambio ya
en el código se volvió a pasar por Hallmark (dieciséis pantallas, celular y
compu, de día y de noche, más Términos y Privacidad) y entró esto:

- La letra de `<html>` seguía siendo Inter: salía de
  `--default-font-family`, no de `--font-sans`. Ahora es Archivo de verdad.
- El saludo del panel salía en tiza (una regla le ganaba a otra): vuelve a
  Archivo.
- Letra que no llegaba a leerse: la inicial de quien no tiene foto en la
  tarjeta negra, «Publicar turno» de la barra de la compu, las flechas de la
  semana, los botones apagados y la letra negra sobre tomate de los chips
  (ahora blanca).
- Un rojo menos: «Urgente» va en el tomate, la «✕» de «No, gracias» en gris
  (no destruye nada) y la raya de la pestaña activa, de día, en el mismo
  tomate del botón.
- Términos y Privacidad: el cuerpo pasa de 14 a 16 px (17 en la compu, donde
  el renglón tenía unos 95 caracteres).
- Restos de azul, ámbar y verde azulado: sombras, el halo de «estás acá», el
  escudo de identidad verificada y la selección de texto.

## Cómo se vuelve

Se borra el bloque de `globals.css` y `LETRAS_PASE` de `app/layout.tsx`, y
`theme-color.ts` y `manifest.ts` vuelven al blanco. En los componentes sólo
cambiaron siete colores sueltos (el radio y el camino del mapa, el velo del
recorrido guiado, el tilde de «¡Oído!», la pantalla de error general, la «✕»
de «No, gracias») y tres clases de título.

## Consecuencias

- La regla «celeste y blanco con un solo ámbar» de `CLAUDE.md` deja de
  valer: la app es negra y papel con un solo tomate.
- Los nombres viejos quedan en el código (`.app-cielo`, `--barra-ambar`,
  `.boton-compu-ambar`, `--color-cielo`…): dicen qué pieza es, no de qué
  color. Renombrarlos es un cambio aparte, sin efecto para quien usa la app.
- Los valores viejos siguen declarados más arriba en `globals.css` y este
  bloque los pisa. Limpiarlos es también un cambio aparte.
- Quedan para después: los mails (bienvenida, recuperar contraseña,
  confirmar email) y un repaso pantalla por pantalla de lo que la revisión
  dejó fuera de alcance (acciones repetidas en el panel, huecos en la compu,
  botones de texto de menos de 44 px).
