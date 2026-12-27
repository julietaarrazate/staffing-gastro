import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";
import { RESPALDO } from "./planes";

/** El catálogo del servidor, sin los comentarios. */
const servidor = readFileSync(resolve(__dirname, "../../../backend/app/modules/subscription/domain/plans.py"), "utf8").replace(/^\s*#.*$/gm, "");

describe("los planes de la landing", () => {
  it("son los del servidor: los mismos beneficios, en el mismo orden", () => {
    const delServidor = [...servidor.matchAll(/features=\(([\s\S]*?)\),/g)].map((m) => [...m[1].matchAll(/"([^"]+)"/g)].map((t) => t[1]));
    expect(delServidor).toHaveLength(3);
    expect(RESPALDO.map((p) => p.features)).toEqual(delServidor);
  });

  it("no ofrecen lo que la app todavía no hace", () => {
    expect(RESPALDO.flatMap((p) => p.features).join(" · ")).not.toMatch(/prioritari|destacad/i);
  });
});
