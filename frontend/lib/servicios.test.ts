import { describe, expect, it } from "vitest";
import { anchoDeBarra, cuandoVence, fechaCorta, textoDeUso } from "./servicios";

describe("servicios", () => {
  it("dice cuándo vence en palabras", () => {
    expect(cuandoVence(30)).toBe("Vence en 30 días");
    expect(cuandoVence(1)).toBe("Vence mañana");
    expect(cuandoVence(0)).toBe("Vence hoy");
    expect(cuandoVence(-1)).toBe("Venció ayer");
    expect(cuandoVence(-12)).toBe("Venció hace 12 días");
  });

  it("escribe la fecha como se lee acá", () => {
    expect(fechaCorta("2027-01-18")).toBe("18/01/2027");
  });

  it("cada semáforo tiene su texto", () => {
    expect(textoDeUso("verde")).toBe("Bien");
    expect(textoDeUso("amarillo")).toBe("Cerca del tope");
    expect(textoDeUso("rojo")).toBe("Al límite");
    expect(textoDeUso("sin_dato")).toBe("Sin dato");
    expect(textoDeUso("a_mano")).toBe("Se mira a mano");
  });

  it("la barra no se pasa del ancho ni desaparece con un uso chico", () => {
    expect(anchoDeBarra(0)).toBe(0);
    expect(anchoDeBarra(0.4)).toBe(2);
    expect(anchoDeBarra(55)).toBe(55);
    expect(anchoDeBarra(140)).toBe(100);
  });
});
