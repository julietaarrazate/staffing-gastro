import { describe, expect, it } from "vitest";
import manifest from "./manifest";

describe("la descripción de la app al instalarla", () => {
  it("no promete en cuánto tiempo llegan los candidatos", () => {
    const { description } = manifest();
    expect(description).toContain("recibe candidatos por cercanía y reputación");
    expect(description).not.toMatch(/minuto|hora|enseguida|al instante/i);
  });
});
