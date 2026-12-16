Archivos para la imagen de vista previa (`lib/og-brand.tsx`). Satori necesita
TTF/OTF/WOFF, no WOFF2, y el build no debería depender de la red.

- `Inter-SemiBold.ttf` — Inter (peso 600), SIL Open Font License 1.1. Bajada
  de Google Fonts el 2026-09-23.
- `logotipo-blanco.png` — lo que lleva la miniatura desde el 2026-12-15: el
  logotipo del diseñador en blanco, recortado a su caja, 1200 × 484 con fondo
  transparente. No se edita a mano: lo escribe
  `python3 scripts/build-icono-app.py` desde `logotipo-2026-12.png` (el
  `positivo.svg` del diseñador pasado a PNG). Si cambia el alto, cambiarlo
  también en `lib/og.ts` (`OG_LOGOTIPO`).
- `isotipo-blanco.png` — de archivo (fue la miniatura del 2026-12-13 al 15): la misma palabra «oído» escrita a mano, toda en blanco (el pin
  también), 1200 × 795 con fondo transparente, para ir sobre el tomate. No se
  edita a mano: la escribe `python3 scripts/build-icono-app.py` desde la
  transparencia de `isotipo-tinta.png`.
- `isotipo-tinta.png` — la forma de la que salen el ícono de la app y
  `isotipo-blanco.png` (fue la miniatura la mañana del 2026-12-13): la palabra
  «oído» escrita a mano, crema con el pin tomate, 1200 × 795 con fondo
  transparente. Sale de `docs/design-system/marca/isotipo-tinta-tomate.png`
  recortando el azul (cada píxel se separa en fondo y letra, crema o tomate,
  con su transparencia). Si cambia el alto, cambiarlo también en `lib/og.ts`
  (`OG_ISOTIPO`).
- `isotipo-oido.png` — de archivo (fue la miniatura del 2026-11-29 al
  2026-12-13; la sigue escribiendo `scripts/build-icons.mjs`): el isotipo de la app (la palabra «oído» geométrica, crema
  con borde azul hondo, tilde y cinta en ámbar), 1200 × 613 con fondo
  transparente: es lo que lleva la miniatura desde el 2026-11-29. No se edita a
  mano: la escribe `node scripts/build-icons.mjs` desde
  `docs/design-system/marca/isotipo-oido-simbolo.svg` (que escribe
  `python3 scripts/build-isotipo-oido.py`). Si cambia el alto, cambiarlo
  también en `lib/og.ts` (`OG_ISOTIPO`).
- `filete-oido.png` — de archivo (fue la miniatura del 2026-11-18 al
  2026-11-29): la palabra "oído" fileteada en su nivel «cargado»
  (volutas celestes, filete dorado, flores, cinta celeste y blanca), 1200 × 676
  con fondo transparente, en paleta de 256 colores. Va como PNG porque satori
  no dibuja el texto que hay dentro de un SVG. No se edita a mano: la escribe
  `node scripts/build-filete.mjs` desde el mismo dibujo que usa
  `components/landing/Filete.tsx`. Si cambia el alto, cambiarlo también en
  `lib/og.ts` (`OG_FILETE`); `scripts/build-filete.test.ts` avisa.
