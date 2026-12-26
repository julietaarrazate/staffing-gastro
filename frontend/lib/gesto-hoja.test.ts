import { describe, expect, it } from "vitest";
import { pasaLaHoja, rumboDelGesto } from "./gesto-hoja";

describe("rumboDelGesto", () => {
  it("menos de 10 px es un toque", () => {
    expect(rumboDelGesto(8, 0)).toBeNull();
    expect(rumboDelGesto(-6, 6)).toBeNull();
  });
  it("de costado pasa la hoja; vertical o en diagonal justa baja la página", () => {
    expect(rumboDelGesto(-12, 4)).toBe("costado");
    expect(rumboDelGesto(4, -30)).toBe("vertical");
    expect(rumboDelGesto(20, 20)).toBe("vertical");
  });
});

describe("pasaLaHoja", () => {
  it("con un cuarto del ancho, sí; con menos y despacio, no", () => {
    expect(pasaLaHoja(100, 0, 360)).toBe(true);
    expect(pasaLaHoja(60, 0.1, 360)).toBe(false);
  });
  it("un latigazo corto alcanza, pero no un roce rápido de menos de 24 px", () => {
    expect(pasaLaHoja(24, 0.8, 360)).toBe(true);
    expect(pasaLaHoja(23, 2, 360)).toBe(false);
  });
  it("un latigazo de vuelta la deja en su lugar", () => {
    expect(pasaLaHoja(200, -0.8, 360)).toBe(false);
  });
});
