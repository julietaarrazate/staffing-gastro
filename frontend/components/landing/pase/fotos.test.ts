import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { FOTO_DEL_PUESTO, FOTOS_DE_OFICIO, PERFILES, PUESTOS } from "./datos";

const raiz = process.cwd();
const css = readFileSync(join(raiz, "app/globals.css"), "utf8");
const publica = (ruta: string) => existsSync(join(raiz, "public/landing", ruta));

describe("las fotos de la landing «Pase»", () => {
  it("cada puesto del título tiene una foto de las del fondo", () => {
    const fotos = FOTOS_DE_OFICIO.map((f) => f.foto);
    expect(PUESTOS.filter((p) => !fotos.includes(FOTO_DEL_PUESTO[p]))).toEqual([]);
  });

  it.each(FOTOS_DE_OFICIO.map((f) => f.foto))("%s: están las dos fotos y la regla que la muestra", (foto) => {
    expect(publica(`pase/oficios/${foto}-alta.webp`)).toBe(true);
    expect(publica(`pase/oficios/${foto}-ancha.webp`)).toBe(true);
    // Sin su renglón en `globals.css`, ese puesto sale con el fondo negro.
    expect(css).toContain(`.pase-fondo[data-oficio="${foto}"] img[data-foto="${foto}"]`);
  });

  it("están las caras de las tarjetas", () => {
    expect(PERFILES.map((p) => p.foto).filter((foto) => !publica(`${foto}.webp`))).toEqual([]);
  });
});
