import { readFile } from "node:fs/promises";
import { join } from "node:path";
import { ImageResponse } from "next/og";
import sharp from "sharp";
import { OG_LOGOTIPO } from "./og";

/**
 * La imagen que acompaña un link de Oído al compartirlo (WhatsApp, Slack, X).
 * Generada desde el código y no un PNG entero commiteado: si cambia la marca,
 * se cambia acá (colores y textos de abajo) o el logotipo de
 * `assets/og/logotipo-blanco.png`.
 *
 * Desde el 2026-12-15 lleva el logotipo del diseñador (Juani Obregón), en
 * blanco sobre el mismo tomate; hasta ese día, el isotipo escrito a mano.
 *
 * Desde la tarde del 2026-12-13 va igual que el ícono de la app (Julieta:
 * "la miniatura para compartir con el nuevo color"): el isotipo escrito a
 * mano en blanco sobre el tomate de los botones de la landing, y el tagline
 * en blanco con el «ya.» subrayado en blanco (blanco sobre ese tomate da
 * 5,98:1). Esa mañana fue crema con el pin tomate sobre azul tinta; del
 * 2026-11-29 al 2026-12-13, el isotipo geométrico sobre el cielo celeste, y
 * antes el filete «cargado».
 *
 * Todo centrado: hasta el 2026-10-05 era apaisada con el logo a la izquierda
 * y una tarjeta de turno a la derecha, y WhatsApp la mostraba como miniatura
 * cuadrada recortando el centro, que dejaba afuera el logo. Centrada,
 * cualquier recorte cuadrado la conserva.
 *
 * Dos formatos, los dos en JPEG: cuadrado para `og:image` (lo que WhatsApp,
 * Facebook e iMessage leen), en `app/og/oido.jpg/route.ts`, y apaisado para
 * `twitter:image` (X recorta a 2:1), en `app/og/oido-x.jpg/route.ts`.
 *
 * Si cambia el dibujo, cambiar `OG_DIBUJO` en `lib/og.ts`.
 */
export const LIENZO = "#b8321c";
const BLANCO = "#ffffff";
const TAGLINE = "Personal gastronómico,";
const TAGLINE_ACENTO = "ya.";
/** Proporción del PNG del isotipo. */
const ISOTIPO_ALTO = OG_LOGOTIPO.height / OG_LOGOTIPO.width;

export { OG_ALT, OG_SQUARE, OG_WIDE } from "./og";

export async function renderBrandImage(size: { width: number; height: number }) {
  const root = process.cwd();
  const [inter, isotipo] = await Promise.all([
    readFile(join(root, "assets/og/Inter-SemiBold.ttf")),
    readFile(join(root, "assets/og/logotipo-blanco.png")),
  ]);
  const isotipoSrc = `data:image/png;base64,${isotipo.toString("base64")}`;

  // Todo escala con el lado corto: el mismo diseño entra en 1200×1200 y en
  // 1200×630 sin tocar nada más.
  const u = Math.min(size.width, size.height) / 100;
  const isotipoAncho = Math.round(u * (size.width === size.height ? 66 : 96));

  return new ImageResponse(
    (
      <div
        style={{
          width: "100%",
          height: "100%",
          display: "flex",
          flexDirection: "column",
          alignItems: "center",
          justifyContent: "center",
          backgroundColor: LIENZO,
          fontFamily: "Inter",
          color: BLANCO,
        }}
      >
        <img
          src={isotipoSrc}
          width={isotipoAncho}
          height={Math.round(isotipoAncho * ISOTIPO_ALTO)}
          alt=""
        />
        <div style={{ display: "flex", fontSize: Math.round(u * 6.2), marginTop: Math.round(u * 7) }}>
          {TAGLINE}&nbsp;
          <span
            style={{
              display: "flex",
              paddingBottom: Math.round(u * 0.6),
              borderBottom: `${Math.max(3, Math.round(u * 0.7))}px solid ${BLANCO}`,
            }}
          >
            {TAGLINE_ACENTO}
          </span>
        </div>
      </div>
    ),
    {
      ...size,
      fonts: [{ name: "Inter", data: inter, weight: 600, style: "normal" }],
    }
  );
}

/** La miniatura como la sirven las dos rutas de `app/og/`: JPEG, sin transparencia. */
export async function respuestaConLaMiniatura(size: { width: number; height: number }) {
  const png = Buffer.from(await (await renderBrandImage(size)).arrayBuffer());
  const jpg = await sharp(png).flatten({ background: LIENZO }).jpeg({ quality: 85 }).toBuffer();
  return new Response(new Uint8Array(jpg), {
    headers: {
      "Content-Type": "image/jpeg",
      "Cache-Control": "public, max-age=3600, must-revalidate",
    },
  });
}
