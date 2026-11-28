# Pantallas con contraste: el «oído» crema, letra azul marino y el ámbar en lugares fijos

**Pedido:** Julieta, con una captura de referencia (Panel, Buscar con el mapa,
Perfil y Buscar turnos): «hoy está todo muy monocromático, sin contraste ni
acentos». Sin tonos nuevos: el cielo con nubes arriba, el «oído» en crema sobre
el celeste, tarjetas claras con letra azul marino y un solo acento ámbar en el
«+», la pestaña activa, el día elegido, las estrellas y el pin del mapa. «La
corrección va en todas las pantallas.»

**Qué cambió:** como todo vive en piezas compartidas, llega a todas las
pantallas de la app (no a la landing):

- **Letra azul marino:** `--color-ink` y `--foreground` claros pasan de
  `#111111` a `#0F3A5B`, la tinta del cielo (`frontend/app/globals.css`, bloque
  `:root` claro). La landing y `/historia` conservan el negro
  (`.estilo-relieve[data-theme="light"]`). Con el azul marino, la tinta
  transparente pierde contraste (`text-ink/60` bajaba de 4,9 a 3,7 sobre
  blanco), así que en la app `text-ink/60` y `/65` pasan a `text-ink-soft`
  (7,6) y `/35` a `/55` a `text-ink-mute` (5,6; ya no llegaban a 4,5 con el
  negro). Desde `/70` siguen igual (4,8 o más).
- **El «oído» crema:** `Logo sobreCielo` usa `.marca-crema` (la cara crema de
  la letra fileteada, con borde y relieve azul hondo) y crece de 30 a 44
  (Julieta, al verlo: «¿no debería verse más grande?»; en la referencia ocupa
  un cuarto del ancho y a 30 el trazo crema se perdía). Se suma al cielo del
  Perfil de quien trabaja y del comercio (`worker/PerfilTrabajador.tsx`,
  `company/PerfilComercio.tsx`), como en la referencia; en la compu sigue en la
  barra de arriba, plano y azul.
- **Ámbar:** la pestaña activa (`--barra-activa`, `--barra-activa-fondo`), el
  «+» de la barra y «Publicar turno» de la compu (`--barra-ambar`, el degradé
  del botón principal, con el signo en azul marino), el día marcado de
  `SemanaTira` (hoy mientras no hay otro elegido, y el elegido), las estrellas
  (`Estrellas` pasa a `text-rating`, y `--color-rating` a `#D97706`; también la
  nota de los pines), el punto del origen del mapa (`.puck-*`: el local en
  Buscar del comercio, dónde estás en el mapa) y el local del mapa chico
  (`--mapa-local`; su etiqueta sigue azul), y los íconos de «Urgentes» y
  «Mejores pagos» (`.chip-icono-ambar`).
- **Los vacíos con color** (Julieta, después de ver la primera vuelta: «está
  mejor la referencia en el dibujo de nada esta semana, combina colores, no es
  tan gris como la actual»): «Nada en esta semana» del Panel y de Mis turnos
  lleva un dibujo nuevo, una hoja de almanaque con dos tildes ámbar y trazos
  alrededor (`components/ui/DibujoAlmanaque.tsx`, tonos en `--dibujo-*`, con
  versión de noche), y la letra pasa de gris a la tinta. `EmptyState` (los
  demás vacíos) deja la tecla gris: el ícono va sobre una tecla celeste con los
  mismos trazos ámbar al costado.

**Por qué así:** Julieta pidió no cambiar tonos sino repartirlos, y que el
cambio llegue a todas las pantallas: por eso se tocó lo compartido (tokens y
piezas) y no pantalla por pantalla. El signo del «+» va en azul marino y no en
blanco como en la captura: el blanco sobre ámbar da 2,4 y un ícono pide 3. El
crema del «oído» lleva borde azul hondo porque solo, sobre el celeste, da 2,3.
Las estrellas usan `#D97706` y no el ámbar claro del botón (`#E58E0F` da 2,4
sobre blanco). Las reglas nuevas quedaron en `docs/design-system/marca-hoy.md`
(reglas 2 y 3) y `color-system.md`, y los specs que pedían «sin ámbar» o la
pestaña celeste se actualizaron a la regla nueva.

**Revisión independiente:** encontró que las estrellas de la landing también
se volvían ámbar (se sumó `--color-rating` al reset de la landing) y dos
contrastes justos: los íconos de los chips pasaron a `#B45309` (4,5) y los aros
y pines a `#D97706` (3,2; el `#E58E0F` daba 2,6).

**Queda abierto:** nada de este pedido.
