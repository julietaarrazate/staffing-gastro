import { readFile } from "node:fs/promises";
import { join } from "node:path";
import { ImageResponse } from "next/og";
import { OG_ISOTIPO } from "./og";

/**
 * La imagen que acompaña un link de Oído al compartirlo (WhatsApp, Slack, X).
 * Generada desde el código y no un PNG entero commiteado: si cambia la marca,
 * se cambia acá (colores y textos de abajo) o el isotipo de
 * `assets/og/isotipo-tinta.png`.
 *
 * Desde el 2026-12-13 va con la paleta «tinta» de la landing (ADR-0036): el
 * isotipo escrito a mano (crema con el pin tomate) sobre azul tinta, y el
 * tagline en crema con el «ya.» subrayado en tomate (el tomate como letra
 * sobre el azul no se lee). Del 2026-11-29 al 2026-12-13 fue el isotipo
 * geométrico sobre el cielo celeste, y antes el filete «cargado».
 *
 * Todo centrado: hasta el 2026-10-05 era apaisada con el logo a la izquierda
 * y una tarjeta de turno a la derecha, y WhatsApp la mostraba como miniatura
 * cuadrada recortando el centro, que dejaba afuera el logo. Centrada,
 * cualquier recorte cuadrado la conserva.
 *
 * Dos formatos: cuadrado para `og:image` (lo que WhatsApp, Facebook e
 * iMessage leen), servido como JPEG en `app/og/oido.jpg/route.ts`, y
 * apaisado para `twitter:image` (X recorta a 2:1).
 */
export const LIENZO = "#21338c";
const CREMA = "#f6f1e7";
const TOMATE = "#d63b22";
const TAGLINE = "Personal gastronómico,";
const TAGLINE_ACENTO = "ya.";
/** Proporción del PNG del isotipo. */
const ISOTIPO_ALTO = OG_ISOTIPO.height / OG_ISOTIPO.width;

export { OG_ALT, OG_SQUARE, OG_WIDE } from "./og";

export async function renderBrandImage(size: { width: number; height: number }) {
  const root = process.cwd();
  const [inter, isotipo] = await Promise.all([
    readFile(join(root, "assets/og/Inter-SemiBold.ttf")),
    readFile(join(root, "assets/og/isotipo-tinta.png")),
  ]);
  const isotipoSrc = `data:image/png;base64,${isotipo.toString("base64")}`;

  // Todo escala con el lado corto: el mismo diseño entra en 1200×1200 y en
  // 1200×630 sin tocar nada más.
  const u = Math.min(size.width, size.height) / 100;
  const isotipoAncho = Math.round(u * (size.width === size.height ? 70 : 80));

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
          color: CREMA,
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
              borderBottom: `${Math.max(3, Math.round(u * 0.7))}px solid ${TOMATE}`,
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
