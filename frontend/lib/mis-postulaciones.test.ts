import { readdirSync, readFileSync, statSync } from "node:fs";
import { join, relative } from "node:path";
import { describe, expect, it } from "vitest";

/**
 * En un evento cada «Postularme» gasta una fila por lugar (ADR-0064): con el
 * tope por defecto del servidor (50) las postulaciones viejas se caen de la
 * lista. Toda pantalla tiene que pedir el máximo que admite (100).
 */
const ROOT = join(__dirname, "..");
const archivos = (dir: string): string[] =>
  readdirSync(dir).flatMap((nombre) => {
    const ruta = join(dir, nombre);
    if (statSync(ruta).isDirectory()) return archivos(ruta);
    return /\.tsx?$/.test(nombre) && !/\.test\.tsx?$/.test(nombre) ? [ruta] : [];
  });

describe("GET /applications/mine", () => {
  it("siempre se pide con el tope máximo", () => {
    const sinTope = ["app", "components"]
      .flatMap((d) => archivos(join(ROOT, d)))
      .filter((ruta) => /["`]\/applications\/mine(?!\?limit=100)["`?]/.test(
        readFileSync(ruta, "utf8").replace(/^\s*(\/\/|\*|\/\*).*$/gm, "")
      ))
      .map((ruta) => relative(ROOT, ruta));
    expect(sinTope).toEqual([]);
  });
});
