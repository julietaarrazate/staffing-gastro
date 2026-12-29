import { describe, expect, it } from "vitest";
import { cuandoLaVe, plazoCerrado } from "./resenas";

const CIERRE = "2026-07-13T03:00:00+00:00";

describe("plazo para calificar", () => {
  it("está abierto hasta el instante del cierre y cerrado después", () => {
    expect(plazoCerrado(CIERRE, new Date("2026-07-13T03:00:00Z"))).toBe(false);
    expect(plazoCerrado(CIERRE, new Date("2026-07-13T03:00:01Z"))).toBe(true);
  });

  it("sin fecha no se da por cerrado: decide el servidor", () => {
    expect(plazoCerrado(null)).toBe(false);
    expect(plazoCerrado(undefined)).toBe(false);
  });
});

describe("cuándo ve la otra parte una reseña sin publicar", () => {
  it("dice el día del cierre en hora argentina", () => {
    // Las 03:00 UTC del 13 son las 00:00 del 13 en Buenos Aires.
    // El cero del mes depende del navegador: «13/7» o «13/07».
    expect(cuandoLaVe(CIERRE)).toMatch(
      /^cuando también califique, o el 13\/0?7, cuando cierra el plazo$/
    );
    // Las 02:00 UTC del 13 todavía son el 12 en Buenos Aires.
    expect(cuandoLaVe("2026-07-13T02:00:00+00:00")).toMatch(/el 12\/0?7,/);
  });

  it("sin fecha lo dice sin día", () => {
    expect(cuandoLaVe(null)).toBe("cuando también califique o cuando cierre el plazo");
  });
});
