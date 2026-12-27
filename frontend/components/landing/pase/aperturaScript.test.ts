import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";
import { APERTURA_SCRIPT } from "./aperturaScript";

describe("el script de la apertura", () => {
  it("mira la misma marca de cuenta abierta que `lib/auth-context.tsx`", () => {
    const sesion = readFileSync(resolve(__dirname, "../../../lib/auth-context.tsx"), "utf8");
    const marca = sesion.match(/const HAS_SESSION_KEY = "([^"]+)"/)?.[1];
    expect(marca).toBeTruthy();
    expect(APERTURA_SCRIPT).toContain(`localStorage.getItem("${marca}")`);
  });
});
