import { describe, expect, it } from "vitest";
import { fechaReal } from "./fecha-real";

describe("fechaReal", () => {
  it("acepta una fecha que existe", () => {
    expect(fechaReal("2026-12-19")).toBe("2026-12-19");
    expect(fechaReal("2028-02-29")).toBe("2028-02-29");
  });
  it("descarta fechas imposibles o mal formadas", () => {
    for (const mala of ["2026-02-31", "2026-13-45", "2027-02-29", "2026-1-5", "hola", "", null]) {
      expect(fechaReal(mala)).toBeNull();
    }
  });
});
