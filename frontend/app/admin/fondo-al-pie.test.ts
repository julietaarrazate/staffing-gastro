import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";

/**
 * jsdom no pinta: se mira la hoja de estilos. Lo que queda fuera de `main` (el
 * pie, cuando el teléfono mueve su barra o la pantalla rebota) lo pinta `body`;
 * en Administración tiene que ser del color de la página. En pantalla:
 * `e2e/admin-papel.spec.ts`.
 */
const css = readFileSync(path.resolve(import.meta.dirname, "../globals.css"), "utf8");

describe("Administración: el pie de la pantalla", () => {
  it("el fondo del `body` es el de la página de Administración", () => {
    expect(css).toMatch(
      /:root:root:has\(main \.estilo-suave\.admin-suave\) body \{\s*background: var\(--admin-pagina\);\s*\}/
    );
  });
});
