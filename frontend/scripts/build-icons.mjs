// Regenera los íconos raster desde los SVG de marca. Correr a mano después de
// tocar el logo:
//   node scripts/build-icons.mjs
//
// Existe porque los PNG y el favicon.ico se rasterizaban una vez y se
// commiteaban planos, así que el rebrand al ámbar los dejó con el naranja
// viejo durante semanas (el .ico, además, porque `sharp` no escribe ICO).
// El .ico se arma a mano: un ICO puede contener PNG tal cual (Vista+ y todos
// los navegadores), así que alcanza con un encabezado + un directorio.
// Desde el 2026-11-29 el ícono es la palabra «oído» geométrica sobre el cielo
// (crema con borde y relieve azul hondo, la tilde y la cinta en ámbar): entera
// en los grandes (logo-mark.svg), la «o» sola con su cinta en el favicon
// (logo-mark-chico.svg: a 16–48 px la palabra no se lee) y esa «o» en silueta
// blanca para el badge de las notificaciones de Android (logo-o.svg: Android
// usa sólo el alfa). Antes fue el pinche con «oído» (2026-11-18 al 2026-11-29).
// Los SVG los escribe `python3 scripts/build-isotipo-oido.py`; este script sólo
// los rasteriza.
import { mkdir, readFile, writeFile } from "node:fs/promises";
import sharp from "sharp";

const pub = new URL("../public/", import.meta.url);
const mark = await readFile(new URL("logo-mark.svg", pub));
const chico = await readFile(new URL("logo-mark-chico.svg", pub));
const maskable = await readFile(new URL("logo-maskable.svg", pub));
const silueta = await readFile(new URL("logo-o.svg", pub));

const png = (svg, size) => sharp(svg, { density: 384 }).resize(size, size).png().toBuffer();

for (const [file, svg, size] of [
  ["icon-192.png", mark, 192],
  ["icon-512.png", mark, 512],
  ["apple-icon.png", mark, 180],
  ["icon-maskable-512.png", maskable, 512],
  ["badge-96.png", silueta, 96],
]) {
  await writeFile(new URL(file, pub), await png(svg, size));
}

const sizes = [16, 32, 48];
const images = await Promise.all(sizes.map((s) => png(chico, s)));
const header = Buffer.alloc(6);
header.writeUInt16LE(0, 0); // reservado
header.writeUInt16LE(1, 2); // tipo 1 = ícono
header.writeUInt16LE(sizes.length, 4);
let offset = 6 + 16 * sizes.length;
const entries = sizes.map((s, i) => {
  const e = Buffer.alloc(16);
  e.writeUInt8(s, 0); // ancho
  e.writeUInt8(s, 1); // alto
  e.writeUInt8(0, 2); // sin paleta
  e.writeUInt8(0, 3);
  e.writeUInt16LE(1, 4); // planos
  e.writeUInt16LE(32, 6); // bits por pixel
  e.writeUInt32LE(images[i].length, 8);
  e.writeUInt32LE(offset, 12);
  offset += images[i].length;
  return e;
});
await writeFile(new URL("favicon.ico", pub), Buffer.concat([header, ...entries, ...images]));

// Las imágenes de los mails: la plantilla
// (`backend/app/modules/notification/domain/email_templates.py`) las pide a
// `https://www.oido.com.ar/mail/…`. Van como PNG porque Gmail no muestra SVG,
// ni en línea ni como `<img>`. Desde el 2026-12-14 (los mails con la estética
// «Pase») son la palabra «oído» plana dos veces: en blanco para el encabezado
// negro (`oido-blanco.png`, a 30 px de alto) y en la tinta para el pie
// (`oido.png`, a 26 px; hasta ese día iba en azul hondo). Salen al triple
// para pantallas densas. `mail/pinche.png` (el ícono de la app, que llevaba
// el encabezado hasta ese día) ya no lo pide ningún mail nuevo: lo escribe
// `scripts/build-icono-app.py`, para que los mails ya enviados muestren el
// ícono de hoy.
await mkdir(new URL("mail/", pub), { recursive: true });
const marca = new URL("../../docs/design-system/marca/", import.meta.url);
const palabra = (await readFile(new URL("oido-plano.svg", marca), "utf8")).replaceAll("#0f3a5b", "#0a0a0a");
const palabraBlanca = await readFile(new URL("oido-plano-blanco.svg", marca));
await writeFile(
  new URL("mail/oido.png", pub),
  await sharp(Buffer.from(palabra), { density: 384 }).resize({ height: 78 }).png().toBuffer(),
);
await writeFile(
  new URL("mail/oido-blanco.png", pub),
  await sharp(palabraBlanca, { density: 384 }).resize({ height: 90 }).png().toBuffer(),
);

// La palabra en color, sin fondo, para la imagen que acompaña un link al
// compartirlo (`lib/og-brand.tsx`; satori la pide como PNG). 1200 px de ancho.
const simbolo = await readFile(new URL("../../docs/design-system/marca/isotipo-oido-simbolo.svg", import.meta.url));
await writeFile(
  new URL("../assets/og/isotipo-oido.png", import.meta.url),
  await sharp(simbolo, { density: 384 }).resize({ width: 1200 }).png().toBuffer(),
);
console.log(
  "íconos regenerados: icon-192/512, apple-icon, icon-maskable-512, badge-96, favicon.ico (16/32/48), mail/oido.png, mail/oido-blanco.png, assets/og/isotipo-oido.png",
);
