import type { Metadata } from "next";

type OpenGraph = NonNullable<Metadata["openGraph"]>;
type TarjetaDeX = Extract<NonNullable<Metadata["twitter"]>, { card: "summary_large_image" }>;

/**
 * Datos de la imagen de vista previa que necesitan las páginas (sin el
 * renderizador, que vive en `lib/og-brand.tsx` y trae fuentes y `next/og`).
 */
export const OG_ALT = "oído — Personal gastronómico, ya.";
export const OG_SQUARE = { width: 1200, height: 1200 };
export const OG_WIDE = { width: 1200, height: 630 };
/**
 * La fecha del dibujo, que va en la dirección de las dos miniaturas: WhatsApp,
 * X y las demás la guardan por dirección, y sin cambiarla siguen mostrando la
 * anterior. Cambiarla cuando cambie el dibujo (`lib/og.test.ts` avisa).
 */
export const OG_DIBUJO = "2026-12-15";
/** La cuadrada, para WhatsApp, Facebook e iMessage (`app/og/oido.jpg/route.ts`). */
export const OG_IMAGE_URL = `/og/oido.jpg?v=${OG_DIBUJO}`;
/**
 * La apaisada, para X (`app/og/oido-x.jpg/route.ts`). Hasta el 2026-12-23 era
 * `app/twitter-image.tsx`: Next le ponía a la dirección un código que sale de
 * ese archivo y no del dibujo, así que fue la misma con todos los logos.
 */
export const X_IMAGE_URL = `/og/oido-x.jpg?v=${OG_DIBUJO}`;
/**
 * Medidas del PNG del isotipo que va adentro de la miniatura desde el
 * 2026-12-13 (`assets/og/isotipo-blanco.png`: la palabra «oído» escrita a
 * mano, en blanco y sin fondo; es `isotipo-tinta.png` con otro color, así
 * que miden lo mismo; ver `assets/og/README.md`).
 */
export const OG_ISOTIPO = { width: 1200, height: 795 };
/**
 * Medidas del PNG del logotipo que va adentro de la miniatura desde el
 * 2026-12-15 (`assets/og/logotipo-blanco.png`: el logotipo del diseñador en
 * blanco, recortado a su caja; lo escribe `scripts/build-icono-app.py`).
 * `OG_ISOTIPO` queda para la palabra escrita a mano, de archivo.
 */
export const OG_LOGOTIPO = { width: 1200, height: 484 };
/**
 * Medidas del PNG del filete «cargado» (`assets/og/filete-oido.png`, lo
 * escribe `scripts/build-filete.mjs`). Fue la miniatura del 2026-11-18 al
 * 2026-11-29; queda de archivo y lo sigue cuidando `build-filete.test.ts`.
 */
export const OG_FILETE = { width: 1200, height: 676 };

/**
 * Lo que comparte toda tarjeta de vista previa (nombre del sitio, idioma,
 * tipo e imagen). Una página que declara su propio `openGraph` reemplaza el
 * del layout entero, no lo mezcla: sin esto perdería la imagen.
 */
export const OG_COMUN: OpenGraph = {
  siteName: "Oído",
  locale: "es_AR",
  type: "website",
  // Diseño en `lib/og-brand.tsx`; ver `app/og/oido.jpg/route.ts`.
  images: [{ url: OG_IMAGE_URL, width: OG_SQUARE.width, height: OG_SQUARE.height, alt: OG_ALT, type: "image/jpeg" }],
};

/**
 * Lo mismo para X. También acá un `twitter` propio reemplaza el del layout
 * entero, y sin imagen X usa la cuadrada y la recorta arriba y abajo.
 */
export const X_COMUN: TarjetaDeX = {
  card: "summary_large_image",
  images: [{ url: X_IMAGE_URL, width: OG_WIDE.width, height: OG_WIDE.height, alt: OG_ALT, type: "image/jpeg" }],
};
