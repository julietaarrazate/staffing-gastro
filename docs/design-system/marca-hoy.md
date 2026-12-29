# La marca hoy (ficha corta)

> **Archivo (2026-12-18):** el celeste, el ámbar y la letra Shrikhand de esta ficha son de antes del 2026-12-14; la app y la landing llevan hoy la estética «Pase» con un solo acento, el tomate (ADR-0037 y ADR-0039). Vale como historia, no como guía de colores.
>
> Estado al **2026-11-29** (el ícono nuevo: la palabra «oído» geométrica sobre el cielo; el reparto del ámbar y el «oído» crema en la app son del 2026-11-28; letra Shrikhand del 2026-11-17; la landing «con convicción» es del 2026-11-13). Una página para arrancar sin leer el historial.
> Cómo habla la app (avisos, vacíos, mails) y dónde va la silueta del isotipo: [`voz.md`](./voz.md) (2026-11-28).
> Brand system navegable para el diseñador (colores en los dos temas,
> tipografía, piezas y logos en vector): https://claude.ai/artifact/J8s5yUUpW3Ufz2hbWKYYns
> (privado: compartirlo desde su menú Share). Los vectores, con la letra
> convertida a trazos (se abren en Illustrator o Figma sin la fuente), están
> en [`marca/`](./marca/): `oido-filete` (con adornos, nivel «medio»),
> `oido-filete-cargado` (el de la miniatura hasta el 2026-11-29), `oido-filete-marca`
> (sola, con relieve), `oido-filete-cinta` («¡Oído!»), `oido-plano` y
> `oido-plano-blanco`, e `isotipo-oido` (el ícono vigente, con sus variantes
> `-chico`, `-maskable`, `-silueta` y `-o-silueta`; los `isotipo-pinche*` y
> `isotipo-oi*` son los íconos anteriores, de archivo), más el manual en
> PDF para el diseñador (`oido-manual-de-marca.pdf`, todavía con el «oí»).

> **2026-12-27, de qué color es el producto (Julieta):** Oído es un producto **gastronómico**. En la
> versión clara la marca es **blanca, gris y tomate**. El negro no es el color del producto: es la
> versión oscura, para quien usa el teléfono en modo oscuro. En la app clara hay **un solo negro por
> pantalla, el bloque de arriba**; abajo todo es claro y el color va en el ícono. En la landing hay
> partes en negro a propósito («que no sea todo blanca»). No se elige una referencia porque sea negra.

> **2026-12-15:** el logotipo es el del diseñador (Juani Obregón): la palabra
> «oido» geométrica con el pin del mapa como punto de la «i». Va en la
> landing, el ícono de la app, los mails, la miniatura para compartir y, por
> `components/Logo.tsx`, en toda la app. Originales en
> `docs/design-system/marca/logotipo-2026-12/`. El «oído» escrito a mano del
> que hablan las notas de abajo queda sólo en `/historia`.

> **2026-12-13:** la **landing** pasa a la paleta «tinta» (azul tinta,
> blanco de mármol, tomate, azul lapicera, el isotipo escrito a mano y
> Archivo para el texto): [ADR-0036](../adr/ADR-0036-landing-paleta-tinta.md).
> Lo de esta ficha sigue valiendo para la app. La celeste de la landing
> vuelve cambiando una palabra (`components/landing/paleta.ts`).

> **2026-12-14, el adentro:** toda la app pasa a la estética de la landing
> «Pase» ([ADR-0039](../adr/ADR-0039-adentro-pase.md)): negro arriba (sin
> nubes ni estrellas), hoja de papel `#f0eded` con tarjetas blancas, letra
> Archivo, títulos cortos de pantalla en tiza, tinta negra y **un solo
> acento, el tomate** (`#b8321c` con letra blanca para la acción principal).
> De noche: negro, hoja `#161616`, tarjetas `#1f1f1f`. **Las reglas de color
> de más abajo (celeste, azul marino, ámbar, el «oído» crema) quedan como
> archivo:** valen sólo para `/historia`. Los colores de estado (verde,
> rojo, aviso) no cambiaron.

> **2026-12-14, el «oído» de la app:** la barra de arriba y los encabezados
> de la app llevan el «oído» escrito a mano, el mismo de la landing, el
> acceso, los mails y el ícono (`components/Logo.tsx`; antes, la palabra en
> Shrikhand). Tomate en la versión clara y blanco en la oscura
> ([historial](../historial/2026-12-14-oido-firma-en-la-app.md),
> [color](../historial/2026-12-14-oido-tomate-en-claro.md)). La
> Shrikhand queda sólo en `/historia`.

> **2026-12-14, los mails:** el mismo look
> ([historial](../historial/2026-12-14-mails-pase.md)). Encabezado negro
> con el isotipo escrito a mano en blanco y el título en blanco, fondo papel
> `#f0eded`, tarjeta blanca, letra Archivo (con Arial de respaldo) y el
> tomate sólo en el botón, con letra blanca. El isotipo va también en el
> pie, en negro. Las dos imágenes son PNG del sitio
> (`frontend/public/mail/isotipo-blanco.png` e `isotipo-tinta.png`, de
> `scripts/build-icono-app.py`): Gmail no muestra SVG. El título no va en
> tiza porque los programas de correo no cargan letras de la web.

> **2026-12-29:** en las pantallas de acceso la hoja pasa de papel a blanca, y
> las teclas, los botones secundarios y los campos, a gris con el relieve fino
> ([ADR-0038](../adr/ADR-0038-acceso-pase.md), nota del mismo día).

> **2026-12-14:** las pantallas de acceso (ingresar, crear cuenta, recuperar
> y restablecer la contraseña, confirmar el email) pasan a la estética de la
> landing: negro arriba, tiza, hoja de papel y tomate como único acento
> ([ADR-0038](../adr/ADR-0038-acceso-pase.md)). Es el primer paso para
> acercar la app a la landing; de adentro para adelante sigue valiendo esta
> ficha.

> **2026-12-13, por la noche:** la landing que se ve en «/» pasa a «Pase»
> (negra, con el título en tiza, la foto del riel de comandas y el tomate
> como único acento): [ADR-0037](../adr/ADR-0037-landing-pase.md). La azul
> queda guardada (`components/landing/vigente.ts`).

> **2026-11-19:** la app pasa, pantalla por pantalla, a la **dirección suave**
> ([ADR-0028](../adr/ADR-0028-direccion-suave.md)): el cielo arriba y una hoja
> blanca encima, teclas y campos suaves, el título en letra normal grande y la
> brocha sólo para la marca. Las reglas de color de abajo siguen.

## En una frase

**Celeste y blanco con un solo ámbar**, porteña y gastronómica: el cielo de
Buenos Aires, el papel de la comanda y el filete de los carteles de bodegón.
(El rojo y el rosa existen sólo en las flores del filete y, desde el
2026-12-10, el rojo también en la cinta «¡Oído!» de la comanda de la landing:
regla 3.)

## Reglas

1. **Una idea por sección** en la landing: título y una cosa. Sin subtítulos,
   etiquetas ni textos grises que repitan la imagen. Vale también para lo que
   se anima: un solo movimiento por sección (Julieta, 2026-11-13: "llamativa
   pero clara"). **Una excepción desde el 2026-12-12**, en azul hondo:
   **una sola línea bajo el título del inicio**, que dice qué es Oído y
   dónde, sin tiempos («Personal gastronómico por turno en Buenos Aires.»)
   ([historial](../historial/2026-12-12-landing-critica-tanda-1.md)). El
   aviso de la apertura y el rótulo «Así se ve en la app» se sacaron el
   2026-12-13 (Julieta: redundantes, «muy IA»); la apertura queda en las
   preguntas ([historial](../historial/2026-12-13-landing-para-trabajar.md)).
2. **Un solo acento: el ámbar** (`--color-primary` `#D97706`, letra en
   tinta), en lugares fijos (Julieta, 2026-11-28, con su captura de
   referencia: «hoy está todo muy monocromático, sin contraste ni acentos»):
   la acción principal de la pantalla, el «+» de «Publicar turno», la pestaña
   activa de la barra (ícono y nombre en `#B45309` sobre un tinte ámbar), el
   día marcado de la tira de la semana (hoy, o el día elegido: aro y número en
   ámbar), las estrellas de una nota (`text-rating`, `Estrellas`), el pin del
   origen en el mapa (el local, o dónde estás) y el del local en el mapa chico,
   los íconos de «Urgentes» y «Mejores pagos» de Buscar turnos y los trazos de
   los dibujos de los vacíos (`ui/DibujoAlmanaque`, el almanaque con tildes de
   «Nada en esta semana»; en `EmptyState`, el ícono va sobre una tecla celeste
   con esos trazos al costado). Nada más:
   links, chips, avatares e íconos de rubro siguen en celeste con azul hondo
   `#1C5478`. **La letra de la app es azul marino** (`--color-ink` `#0F3A5B`,
   la tinta del cielo; era negra) sobre tarjetas claras; la landing conserva
   el negro. **En la compu (desde `lg`, ADR-0033) la letra es la noche azul**
   `#0D131A` en claro (se lee como negro; de noche no cambia), y el cielo va
   **difuminado** (`--cielo-difuso`: el celeste que entra desde arriba a la
   derecha sobre la tarjeta blanca) sólo en la tarjeta protagonista y en la
   del asistente; el fondo es el lienzo y todo lo demás, tarjetas blancas. Lo "actual" de un indicador (el paso del
   `ShiftLifecycleStepper`, el círculo de comparar) es `bg-primary-text
   text-card`, nunca `bg-primary`. Un botón desactivado no usa opacidad:
   `surface` + `ink-mute` (`Button`: `primary`, `surface` y `ghost`).
3. **La marca es una sola: el «oído» en Shrikhand**, gorda e inclinada como la
   letra fantasía del fileteado (desde el 2026-11-17; antes Sancreek, que se
   iba al Far West y se parecía a la letra de otra marca del rubro). Fileteada en
   `components/landing/Filete.tsx`:
   - `firma` (con adornos): pantalla de inicio;
   - el final de la landing: la misma `firma`, entera, apoyada sobre un banco
     de nubes, que cierra el panel de cielo de «¿Te falta alguien hoy?»;
     sobre las nubes, sólo lo legal y el ©. Desde el 2026-11-18 (antes iba
     gigante y cortada por el borde, con el Sol de Mayo detrás: Julieta, «queda
     raro ese oído cortado»);
   - en el **encabezado de la landing y de la barra de la compu** va la misma
     letra, **plana y en azul hondo** (`.landing-marca` desde el 2026-11-13;
     `components/Logo.tsx` desde el 2026-11-17, celeste en oscuro): con el
     relieve y el dorado chocaba con el resto, que es liso. El fileteado
     completo se ve una sola vez, al cierre;
   - **sobre el cielo de la app** (Inicio, Panel y Perfil en el celular;
     `Logo sobreCielo`, desde el 2026-11-28) va **en crema**, la cara de la
     letra fileteada (`#FFF9DC` → `#F2DC9A`), con borde y relieve azul hondo
     (`.marca-crema`), sin adornos y a 44 (41 px de letra);
   - `cinta` («¡Oído!»): la comanda de la app. En la landing, desde el
     2026-12-10, la comanda lleva una cinta roja lisa con «¡Oído!» en crema
     (`.landing-cinta`), sin volutas ni guarda.
   **Los adornos tienen cuerpo** (Julieta, 2026-11-18: los de línea fina
   dorada «quedaron demasiado finos»; eligió sobre una prueba con tres
   cargas, https://claude.ai/artifact/TYzBvehuyCPXNM7pNhrh6R, y pidió más
   profundidad). Son un dibujo propio en la tradición del filete porteño:
   volutas celestes con volumen (sombra, media luz y brillo, luz de arriba a
   la izquierda), relieve duro azul hondo y sombra proyectada, alas de hojas
   en las esquinas, filete dorado por dentro y flores de cinco pétalos con
   botón azul. Dos niveles, y no se mezclan:
   - **medio** en el final de la landing y en la bienvenida (la bienvenida
     se sacó el 2026-12-13): cuatro volutas,
     una flor roja arriba y una rosa abajo;
   - **cargado** (fue la miniatura para compartir del 2026-11-18 al
     2026-11-29; desde entonces la miniatura lleva el isotipo y el tagline
     sobre el cielo, `lib/og-brand.tsx`, y el cargado queda de archivo en
     `assets/og/filete-oido.png`): suma el ramo
     de tres flores, una flor a cada costado, la cinta celeste y blanca y
     rulos dorados arriba.
   **El rojo y el rosa viven sólo adentro del filete**, en las flores, igual
   que el crema vive sólo adentro de la letra: no son colores de la interfaz
   y el ámbar sigue siendo el único acento de las pantallas. La única
   excepción es la cinta roja de la comanda de la landing (Julieta,
   2026-12-10). **La letra no
   cambió**: crema con relieve azul hondo (el relieve rojo se probó y se
   descartó: compite con las flores y obliga a rehacer el ícono y la cinta).
   El dibujo no se toca a mano: lo escribe
   `frontend/scripts/build-filete.mjs` (el módulo que usa `Filete.tsx`, los
   dos vectores de [`marca/`](./marca/) y el PNG de la miniatura).
   No va en ningún otro lugar ni con otra palabra.
4. **El ícono es la palabra «oído» geométrica** (Julieta, 2026-11-29, sobre
   una lámina propia y después de compararla con el pinche, con un ícono en
   Shrikhand y con dos carteles fileteados en 3D: «se entiende más que dice
   oído»). Es la palabra hecha con trazos redondos: la «o», la «í» y la «d»
   comparten una U (el palo de la «í» baja y hace el piso de la «d»), la panza
   de la «d» es un arco abierto que no toca la «í» (ese hueco hace que se lea
   «í»), la última «o» se apoya en el palo de la «d» y una **cinta ámbar** pasa
   por debajo de la «d» y por encima de la última «o»: el encuentro entre el
   local y la persona. Con los colores de la app: **el cielo** de fondo
   (`#5BA8E0` → `#84C0EC`, con la luz arriba a la derecha), la letra en el
   **crema** del «oído» con **borde y relieve azul hondo** (`#14456A` /
   `#0F3A5B`, como `.marca-crema`) y la tilde y la cinta en el **ámbar** del
   botón (`#F6A92A` → `#E58E0F`). **Grande**, con la palabra entera: app en el
   celular, Apple, 192 y 512, mails (`public/logo-mark.svg`). **Con margen**
   para Android (`logo-maskable.svg`): a sangre sobre el celeste liso
   `#5BA8E0`, que es también el `background_color` del manifiesto. **Chica**,
   de 48 px para abajo (favicon, `LogoMark`): la «o» sola con su cinta
   (`logo-mark-chico.svg`), porque a ese tamaño la palabra no se lee. **En
   silueta** de un color con los bordes calados (`logo-figure.svg`, la que
   tiñe `LogoGlyph` en los vacíos y los avisos, de 24 px para arriba) y la «o»
   con su cinta en silueta por debajo de 24 px y para el badge de las
   notificaciones de Android (`logo-o.svg`). Es sólo geometría, sin fuentes:
   `frontend/scripts/build-isotipo-oido.py` escribe los vectores (en `public/`
   y en [`marca/`](./marca/), `isotipo-oido*.svg`) y
   `node scripts/build-icons.mjs` las PNG, el `.ico` y el ícono de los mails.
   **La letra de la marca sigue siendo la Shrikhand** (regla 3): el ícono es
   el único lugar donde la palabra va geométrica. El pinche con «oído»
   (2026-11-18 al 2026-11-29, `marca/isotipo-pinche*.svg`) y el «oí» anterior
   (`isotipo-oi*`) quedan de archivo.
   **El ícono de la app instalada cambió el 2026-12-13** (Julieta: "quiero
   que la miniatura de la app se lea oído en el medio, el nuevo"): «oído»
   escrito a mano, con un pin en lugar del punto de la «í», **en blanco sobre
   tomate** `#B8321C` (el tomate de los botones de la landing; Julieta, esa
   tarde: "fondo tomate, el más oscuro, y la letra blanca"). Esa mañana fue
   crema `#FCF5EA` sobre azul tinta `#14268A` con el pin tomate, que es como
   está el original,
   [`marca/isotipo-tinta-tomate.png`](./marca/isotipo-tinta-tomate.png).
   `python3 frontend/scripts/build-icono-app.py` (con Pillow) escribe
   `icon-192.png`, `icon-512.png`, `apple-icon.png`, `icon-maskable-512.png`
   y `favicon.ico`, con la palabra recortada, centrada y agrandada, y el
   isotipo blanco de la miniatura al compartir; el `background_color` del
   manifiesto va en el mismo tomate. **Sólo el ícono**:
   adentro de la app, la landing y los mails siguen con lo de arriba, y
   `build-icons.mjs` ya no se corre para esos cinco archivos (los pisaría con
   el isotipo anterior). Si la marca grande también cambia, se decide aparte.
   **En los mails, hasta el 2026-12-14** (lo de hoy está arriba de todo; lo
   que sigue vale para los ya enviados, cuyas imágenes siguen publicadas),
   iba el ícono grande arriba, a 56 px, y la palabra «oído»
   plana en azul hondo en el pie, las dos como PNG del sitio
   (`frontend/public/mail/`; el archivo del ícono se sigue llamando
   `pinche.png` porque la plantilla del backend lo pide con ese nombre):
   Gmail no muestra SVG. El resto del mail sigue las reglas de pantalla:
   lienzo claro sin brillos ámbar, título en Inter gruesa y el ámbar sólo en
   el botón.
5. **Lo que no se hace, para no parecerse a otra marca del rubro** (crema,
   azul francia, grabados y un ticket; análisis del 2026-11-17 en el
   historial): el crema
   vive sólo adentro de la letra fileteada, nunca como fondo; el ámbar nunca
   va en notas, garabatos ni subrayados (eso va en azul hondo); la comanda es
   papel de cocina, no un ticket (sin número, sin raya punteada, datos en
   Inter); nada de ilustración de línea en azul.
6. **Modo oscuro = noche azul** (lienzo `#0D131A`, tarjeta `#151D26`, grises
   fríos, brillo celeste). Nada de café ni resplandor naranja.
7. Barra del celular (`theme-color`) blanca en claro, noche azul en oscuro.
8. **La landing usa tres superficies con borde claro, sin degradés que se
   lavan** (2026-11-13), en paneles con margen y esquinas redondas:
   **cielo pleno** con nubes para abrir y cerrar, **celeste plano** para el
   plan del medio (y, hasta el 2026-12-10, el panel de la comanda, que desde
   ese día va sobre el cielo intenso del cierre, con el título en Anton
   blanco con relieve azul hondo), y **noche azul** para «Turnos
   cerca tuyo» (ahí se le habla a quien trabaja). El resto, blanco. El mapa
   va en celeste, no en beige. El ámbar queda sólo en la palabra que cambia
   del inicio y, desde el 2026-12-10, en el botón principal del cierre (uno
   por pantalla). Ese día la landing cambió la brocha por Anton
   ([`typography.md`](./typography.md)) y el final dejó los adornos del
   filete: va la palabra «oído» sola, con su relieve.

**Foco: un solo indicador por elemento.** El contorno global de
`globals.css` (`:focus-visible`, 2px, `--focus-ring`: azul de marca en claro,
celeste en oscuro) es el único. Los campos y botones NO suman un anillo propio
(`focus:ring-2 focus:ring-primary/40` y similares): se veían dos juntos, ámbar
sobre celeste, y en el celular el tap enfoca los campos. De reposo queda el
borde fino (`ring-1 ring-line`) y, en error, `ring-danger`. Dos excepciones, con
clase en `globals.css`: `.foco-contenedor` (el contenedor de un campo sin borde
propio dibuja el contorno y el input lleva `data-foco-contenedor`) y
`.foco-propio` (un enlace que cubre una tarjeta y dibuja su ring por dentro;
apaga el global). `outline-none` de Tailwind no apaga el global (no tiene
capa). Lo cuida `frontend/e2e/un-solo-foco.spec.ts`.

## Paleta

| Rol | Claro | Oscuro |
|---|---|---|
| Lienzo | `#F8FBFC` | `#0D131A` |
| Tarjeta | `#FFFFFF` | `#151D26` |
| Recesado | `#E5EEF1` | `#1C2631` |
| Tinta / suave / apagada (la tinta clara es azul marino desde el 2026-11-28; la landing sigue en `#111111`) | `#0F3A5B` / `#4B5563` / `#686572` | `#EEF3F6` / `#A9B6C2` / `#8494A3` |
| Celeste / fuerte / tinte | `#C4E3ED` / `#9AC9E7` / `#DEECF0` | velo celeste 12–14 % / `#9AC9E7` |
| Azul hondo (links, letra sobre celeste) | `#1C5478` | `#9AC9E7` |
| Ámbar (acción) / como texto | `#D97706` / `#B45309` | `#D97706` / `#E8920F` |
| Cielo de la app (desde el 2026-11-19; `--app-cielo-*`): de arriba a abajo, con una luz suave arriba a la derecha; tinta | `#5BA8E0` → `#84C0EC` → `#BFE1F6`; `#0F3A5B` (4,6 sobre el tono más oscuro) | `#0B1A28` → `#0F2233` → `#12283B`, con estrellas y sin nubes; `#EEF3F6` |
| Landing (2026-11-13; variables `--l-*` en `globals.css`): cielo de arriba a abajo, celeste plano, noche, azul de la marca plana | `#6FB0DF` → `#8CC2E7` → `#B4D8EF` → `#DCEDF7`, `#E2EEF6`, `#0D131A`, `#0F3A5B` | igual (la landing es siempre clara) |
| Filete, la letra (desde el 2026-10-23): cara crema, filete interior blanco, borde y relieve azul hondo, canto dorado | `#FFF9DC` → `#F2DC9A`, `#FFFFFF`, `#14456A` / `#1C5478`, `#C98A1A` | igual |
| Filete, los adornos (desde el 2026-11-18; sólo adentro del dibujo): volutas celestes, relieve, filete dorado, flor roja, flor rosa, botón | `#D6EEFC` → `#74B8E8` → `#2B7CC0`, `#0F3A5B`, `#FBE69A` → `#EEBB4A` → `#C98A1A`, `#F2685F` → `#D8262F` → `#8F1420`, `#FDE3E8` → `#F29BB0` → `#C9486B`, `#9AC9E7` → `#1C5478` | igual |

Detalle y contrastes: [`color-system.md`](./color-system.md).

## Tipografía

| Familia | Uso |
|---|---|
| **Young Serif** | Títulos de la landing y de pantalla (desde el 2026-11-16: el medidor marcó la letra neutra de Schibsted Grotesk, que regía desde el 2026-10-18; un solo peso) |
| **Inter** | Texto, botones, inputs |
| **DM Mono** | Rótulos de la comanda, horarios |
| **Shrikhand** | Sólo la palabra «oído», fileteada o plana, y la «o» del ícono (no va como fuente en el ícono: está convertida a trazos; desde el 2026-11-17; antes Sancreek; recorte local de 1,5 KB) |

Detalle: [`typography.md`](./typography.md).

## Piezas propias

La comanda impresa con la cinta «¡Oído!», el mapa «va en camino» sobre
Palermo dibujado y la rueda de fotos del inicio. La miniatura al compartir
lleva desde el 2026-12-13 el isotipo escrito a mano en blanco sobre el
mismo tomate del ícono de la app, con el tagline en blanco y el «ya.»
subrayado (`lib/og-brand.tsx`; esa mañana, crema con el pin tomate sobre azul
tinta); del 2026-11-29 al 2026-12-13 fue el isotipo geométrico
sobre el cielo. La pantalla de bienvenida (el filete sobre el cielo al abrir)
ya no existe desde el 2026-12-13.

## Pendiente

- **El manual de marca en PDF** sigue con el «oí»: regenerarlo con el ícono
  vigente (`marca/isotipo-oido*.svg`, regla 4) y la letra Shrikhand.
- **La dirección «con relieve» ya no rige en la app** (2026-11-21): la app
  entera usa la dirección suave ([ADR-0028](../adr/ADR-0028-direccion-suave.md):
  el cielo, la hoja y sombras difusas). El relieve del filete
  ([ADR-0027](../adr/ADR-0027-relieve-como-profundidad.md)) sigue sólo en la
  landing (`/` y `/historia`, con la letra mixta de
  [`typography.md`](./typography.md)) hasta que se decida aparte.
- **Fotos propias** de locales porteños (hoy son de banco); qué va en cada
  lugar, en [`fotos-landing.md`](./fotos-landing.md).
- Una **cita real** de un local cuando haya locales usando Oído.

## Descartado

La noche atada al scroll, personajes de gelatina, vidrio y burbujas, el mapa
de puntos, paletas coral/albahaca/menta/rosa, la barra fija abajo, el cartel
fileteado entero en la comanda, el modo oscuro café. (Los botones por plan
estuvieron acá del 2026-10-18 al 2026-10-30: volvieron, "Empezar con
<plan>", en tinta o con borde, sin ámbar.)

## Dónde se decidió

`docs/historial/`: `2026-10-18-landing-cielo`, `2026-10-18-miniatura-filete`,
`2026-10-18-titulos-schibsted`, `2026-10-19-app-noche-azul`,
`2026-10-19-marca-filete-header`, `2026-10-19-splash-filete`,
`2026-11-18-filete-adornos-con-cuerpo`.
