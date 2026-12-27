import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

/** Lo que dejó sin uso «Editar perfil» hecho a mano (2026-12-27) no vuelve. */
describe("sin restos de «Editar perfil» anterior", () => {
  const leer = (ruta: string) => readFileSync(join(__dirname, "..", ruta), "utf8");

  it.each([
    ["app/globals.css", /perfil-zona|tarjeta-compu-toggle/],
    ["components/ui/Modal.tsx", /conCruz/],
    ["components/LocationPicker.tsx", /export function shortProvince/],
  ])("%s", (ruta, resto) => {
    expect(leer(ruta)).not.toMatch(resto);
  });
});
