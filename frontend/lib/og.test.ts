// @vitest-environment node
import { createHash } from "node:crypto";
import { describe, expect, it } from "vitest";
import { OG_DIBUJO, OG_IMAGE_URL, X_COMUN, X_IMAGE_URL } from "./og";
import { OG_SQUARE, OG_WIDE, renderBrandImage, respuestaConLaMiniatura } from "./og-brand";

/** El dibujo de cada fecha: el resumen de los PNG de la cuadrada y la apaisada. */
const DIBUJOS: Record<string, string> = {
  // Mismo dibujo; la huella cambió al subir Next de 16.5.1 a 16.5.3 (suaviza
  // distinto el borde de las letras). Se compararon las dos a ojo y por punto.
  "2026-12-15": "66e99fa9325aa89c",
};

async function huella() {
  const resumen = createHash("sha256");
  for (const medida of [OG_SQUARE, OG_WIDE]) resumen.update(Buffer.from(await (await renderBrandImage(medida)).arrayBuffer()));
  return resumen.digest("hex").slice(0, 16);
}

describe("la miniatura para compartir", () => {
  it("si cambia el dibujo, cambia la dirección", async () => {
    expect(
      await huella(),
      "Cambió la miniatura. WhatsApp y X la guardan por dirección: poné la fecha de hoy en OG_DIBUJO (lib/og.ts) y sumá acá su huella. Si se ve igual (por ejemplo, subió Next), alcanza con la huella."
    ).toBe(DIBUJOS[OG_DIBUJO]);
  }, 20_000);

  it("las dos direcciones llevan la fecha del dibujo, y X recibe la apaisada", () => {
    expect(OG_IMAGE_URL).toBe(`/og/oido.jpg?v=${OG_DIBUJO}`);
    expect(X_IMAGE_URL).toBe(`/og/oido-x.jpg?v=${OG_DIBUJO}`);
    expect(X_COMUN).toMatchObject({ card: "summary_large_image", images: [{ url: X_IMAGE_URL, width: 1200, height: 630 }] });
  });

  it("se sirve en JPEG y liviana", async () => {
    for (const medida of [OG_SQUARE, OG_WIDE]) {
      const respuesta = await respuestaConLaMiniatura(medida);
      const imagen = Buffer.from(await respuesta.arrayBuffer());
      expect(respuesta.headers.get("Content-Type")).toBe("image/jpeg");
      expect([...imagen.subarray(0, 3)]).toEqual([0xff, 0xd8, 0xff]);
      expect(imagen.length).toBeLessThan(300_000);
    }
  }, 20_000);
});
