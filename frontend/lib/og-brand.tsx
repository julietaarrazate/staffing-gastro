import { readFile } from "node:fs/promises";
import { join } from "node:path";
import { ImageResponse } from "next/og";
import { OG_ISOTIPO } from "./og";

/**
 * La imagen que acompaña un link de Oído al compartirlo (WhatsApp, Slack, X).
 * Generada desde el código y no un PNG entero commiteado: si cambia la marca,
 * se cambia acá (colores y textos de abajo) o el isotipo de
 * `assets/og/isotipo-oido.png`.
 *
 * Desde el 2026-11-29 lleva el isotipo de la app (la palabra «oído»
 * geométrica: crema con borde azul hondo, tilde y cinta en ámbar) y el tagline
 * sobre el cielo de la app, como el ícono. Julieta lo eligió frente al filete
 * «cargado» que iba desde el 2026-11-18, porque en la miniatura chica de
 * WhatsApp el filete quedaba diminuto y la frase no se leía. El PNG lo escribe
 * `node scripts/build-icons.mjs` (después de `python3
 * scripts/build-isotipo-oido.py`); satori no dibuja SVG con máscaras, por eso
 * va como PNG. Todo centrado: hasta el 2026-10-05 era apaisada con el logo a
 * la izquierda y una tarjeta de turno a la derecha, y en WhatsApp se veía como
 * "un pedazo recortado del ticket": WhatsApp la mostraba como miniatura
 * cuadrada recortando el centro, que caía justo entre las dos mitades y
 * dejaba afuera el logo. Centrada, cualquier recorte cuadrado la conserva.
 *
 * Dos formatos: cuadrado para `og:image` (lo que WhatsApp, Facebook e
 * iMessage leen), servido como JPEG en `app/og/oido.jpg/route.ts`, y
 * apaisado para `twitter:image` (X recorta a 2:1).
 */
// El cielo de la app (`--app-cielo-*`); el tagline va abajo, sobre el tono más
// claro, en la tinta del cielo (#0f3a5b da 9,6 sobre #bfe1f6) con el «ya.» en
// el ámbar como texto (#b45309, 4,0 sobre #bfe1f6: alcanza para texto grande).
export const LIENZO = "#84c0ec";
const CIELO = "linear-gradient(180deg, #5ba8e0 0%, #84c0ec 55%, #bfe1f6 100%)";
const TINTA = "#0f3a5b";
const AMBAR_TEXTO = "#b45309";
const TAGLINE = "Personal gastronómico,";
const TAGLINE_ACENTO = "ya.";
/** Proporción del PNG del isotipo. */
const ISOTIPO_ALTO = OG_ISOTIPO.height / OG_ISOTIPO.width;

export { OG_ALT, OG_SQUARE, OG_WIDE } from "./og";

export async function renderBrandImage(size: { width: number; height: number }) {
  const root = process.cwd();
  const [inter, isotipo] = await Promise.all([
    readFile(join(root, "assets/og/Inter-SemiBold.ttf")),
    readFile(join(root, "assets/og/isotipo-oido.png")),
  ]);
  const isotipoSrc = `data:image/png;base64,${isotipo.toString("base64")}`;

  // Todo escala con el lado corto: el mismo diseño entra en 1200×1200 y en
  // 1200×630 sin tocar nada más.
  const u = Math.min(size.width, size.height) / 100;
  const isotipoAncho = Math.round(u * 78);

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
          backgroundImage: CIELO,
          fontFamily: "Inter",
          color: TINTA,
        }}
      >
        <img
          src={isotipoSrc}
          width={isotipoAncho}
          height={Math.round(isotipoAncho * ISOTIPO_ALTO)}
          alt=""
        />
        <div style={{ display: "flex", fontSize: Math.round(u * 6), marginTop: Math.round(u * 6) }}>
          {TAGLINE}&nbsp;<span style={{ color: AMBAR_TEXTO }}>{TAGLINE_ACENTO}</span>
        </div>
      </div>
    ),
    {
      ...size,
      fonts: [{ name: "Inter", data: inter, weight: 600, style: "normal" }],
    }
  );
}
