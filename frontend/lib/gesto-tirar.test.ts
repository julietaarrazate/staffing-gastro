import { describe, expect, it } from "vitest";
import { TIRON_QUE_ACTUALIZA, TOPE_DEL_TIRON, altoDelTiron, esTiron } from "./gesto-tirar";

describe("tirar para actualizar: las cuentas", () => {
  it("la lista baja la mitad que el dedo, con tope", () => {
    expect(altoDelTiron(40)).toBe(20);
    expect(altoDelTiron(1000)).toBe(TOPE_DEL_TIRON);
    expect(altoDelTiron(-30)).toBe(0);
  });

  it("el tope alcanza para actualizar", () => {
    expect(TOPE_DEL_TIRON).toBeGreaterThan(TIRON_QUE_ACTUALIZA);
  });

  it("subir o correr de costado no es tirar", () => {
    expect(esTiron(0, 12)).toBe(true);
    expect(esTiron(3, 12)).toBe(true);
    expect(esTiron(0, -12)).toBe(false);
    expect(esTiron(14, 12)).toBe(false);
    expect(esTiron(0, 0)).toBe(false);
  });
});
