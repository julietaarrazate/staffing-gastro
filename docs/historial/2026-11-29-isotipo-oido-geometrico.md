# El ícono nuevo: la palabra «oído» geométrica sobre el cielo

**Pedido:** Julieta, después de comparar el pinche con «oído», un ícono con la
Shrikhand, dos carteles fileteados en 3D y una lámina propia de un ícono
geométrico: se quedó con el de su lámina («se entiende más que dice oído»), con
los colores de la app («el fondo puede ser el cielo, el acento está bien el
naranja y oído puede ir en el crema») y el borde azul del «oído» de la app.
«Ese va a ser el isotipo de la app.»

**Qué cambió:** el ícono de la app en el celular, el de Android, el favicon, el
badge de las notificaciones, el ícono de los mails y la silueta de los vacíos,
los avisos y el cargando.
- La palabra «oído» hecha con trazos redondos: la «í» y la «d» comparten una U
  (el palo de la «í» hace el piso de la «d»), la panza de la «d» es un arco
  abierto que no toca la «í» y una cinta ámbar pasa por debajo de la «d» y por
  encima de la última «o». Sobre el cielo de la app, en crema con borde y
  relieve azul hondo y la tilde y la cinta en el ámbar del botón.
- `frontend/scripts/build-isotipo-oido.py` (sólo geometría, sin fuentes)
  escribe `public/logo-mark.svg`, `logo-maskable.svg` (a sangre, sobre el
  celeste liso, para la zona segura de Android), `logo-mark-chico.svg` (la «o»
  con su cinta, de 48 px para abajo), `logo-figure.svg` (silueta con los bordes
  calados) y `logo-o.svg` (la «o» en silueta), con copias en
  `docs/design-system/marca/isotipo-oido*.svg`. Se borró
  `build-isotipo-pinche.py`, que escribía los mismos archivos.
- `frontend/scripts/build-icons.mjs`: el badge de Android sale de `logo-o.svg`
  (la palabra entera no se lee a 24 dp). PNG regeneradas.
- `frontend/app/manifest.ts`: `background_color` pasa de `#1c5478` al celeste
  `#5ba8e0`, el fondo del ícono con margen, para que en el arranque de Android
  no se vea un cuadrado.
- `LogoGlyph` (`frontend/components/Logo.tsx`): cuando va la palabra entera,
  la caja es una vez y media más ancha que alta (en un cuadrado quedaba chica).
- **La miniatura al compartir un link** (WhatsApp, X; `frontend/lib/og-brand.tsx`)
  pasa del filete «cargado» al isotipo con «Personal gastronómico, ya.» abajo,
  sobre el cielo de la app (Julieta, después de verlas como las muestra
  WhatsApp: en la miniatura chica el filete quedaba diminuto y la frase no se
  leía). El PNG del isotipo sin fondo (`assets/og/isotipo-oido.png`) lo escribe
  `build-icons.mjs` desde `marca/isotipo-oido-simbolo.svg`; el filete queda de
  archivo.
- Docs: `docs/design-system/marca-hoy.md` (reglas 3 y 4), `voz.md`, las filas
  del `Logo` y de la miniatura en `docs/reference/MAPA_DEL_CODIGO.md`,
  `assets/og/README.md`.

**Por qué así:** la lámina venía como imagen y su SVG no tenía el palo de la
«d» (se leía «óbo»); se redibujó midiendo la lámina píxel por píxel. El celeste
de la app es más suave que el de la lámina y el crema solo se lavaba: el borde
y el relieve azul hondo de `.marca-crema` lo resolvieron y lo hacen de la misma
familia que el «oído» de la app. La letra de la marca sigue siendo la
Shrikhand; el ícono es el único lugar donde la palabra va geométrica.

**Queda abierto:** el manual de marca en PDF (`marca/oido-manual-de-marca.pdf`)
sigue con el «oí»; la foto de perfil de Instagram y del correo (la misma
palabra a sangre sobre el cielo) se le pasó a Julieta en la sesión y no está en
el repo.
