import { describe, expect, it } from "vitest";
import {
  formatPunctuality,
  formatPunctualityOrNone,
  formatRating,
  formatRatingOrNone,
  hasPaymentRate,
  hasPunctuality,
  hasRate,
  hasRating,
  punctualityDetail,
} from "./reputation";

// "Sin reseñas no es cero" (U020): la API manda 0 para quien todavía no tiene
// nota, y 0 no puede llegar a la pantalla como "0,0" ni como "0 %".
describe("hasRating", () => {
  it("0 significa sin reseñas", () => {
    expect(hasRating(0)).toBe(false);
    expect(hasRating(null)).toBe(false);
    expect(hasRating(undefined)).toBe(false);
    expect(hasRating(Number.NaN)).toBe(false);
    expect(hasRating(0.04)).toBe(false);
    expect(hasRating(0.99)).toBe(false);
  });
  it("una nota de 1 a 5 es una nota", () => {
    expect(hasRating(1)).toBe(true);
    expect(hasRating(4.5)).toBe(true);
  });
});

describe("formatRating", () => {
  it("usa coma decimal", () => {
    expect(formatRating(4.5)).toBe("4,5");
    expect(formatRating(4)).toBe("4,0");
  });
  it("en tablas de datos, sin reseñas dice «Sin reseñas», no 0,0", () => {
    expect(formatRatingOrNone(0)).toBe("Sin reseñas");
    expect(formatRatingOrNone(4.25)).toBe("4,3");
  });
});

describe("puntualidad (ADR-0047)", () => {
  const p = (punctuality_samples: number | undefined, events_completed: number, punctuality_rate = 0) => ({
    punctuality_samples,
    events_completed,
    punctuality_rate,
  });
  it("con menos de 3 turnos que cuentan no hay porcentaje: «sin datos todavía»", () => {
    expect(hasPunctuality(p(0, 0))).toBe(false);
    expect(hasPunctuality(p(2, 10, 1))).toBe(false);
    expect(formatPunctualityOrNone(p(2, 10, 1))).toBe("Sin datos todavía");
    expect(punctualityDetail(p(2, 10, 1))).toBe("puntualidad: sin datos todavía");
  });
  it("sin turnos hechos no se dice nada de la puntualidad", () => {
    expect(punctualityDetail(p(0, 0))).toBeNull();
  });
  it("con 3 o más turnos que cuentan se muestra, incluso si es 0 % de verdad", () => {
    expect(hasPunctuality(p(3, 3, 0.92))).toBe(true);
    expect(formatPunctualityOrNone(p(3, 5, 0.92))).toBe("92%");
    expect(formatPunctualityOrNone(p(4, 4, 0))).toBe("0%");
    expect(punctualityDetail(p(3, 3, 1))).toBe("puntualidad 100%");
    expect(formatPunctuality(0.925)).toBe("93%");
  });
  it("si el campo no viene (app vieja o caché) cae a los turnos hechos", () => {
    expect(hasPunctuality(p(undefined, 2, 1))).toBe(false);
    expect(hasPunctuality(p(undefined, 3, 1))).toBe(true);
  });
  it("hasRate sigue sirviendo para el pago a tiempo", () => {
    expect(hasRate(0)).toBe(false);
    expect(hasRate(3)).toBe(true);
  });
});

describe("hasPaymentRate (Pago a tiempo del comercio)", () => {
  it("sin pagos registrados no hay «Pago a tiempo», aunque haya turnos publicados", () => {
    expect(hasPaymentRate(0, 5)).toBe(false);
  });
  it("con pagos registrados se muestra", () => {
    expect(hasPaymentRate(1, 5)).toBe(true);
  });
  it("si el campo no viene (app vieja o caché) cae a los turnos publicados", () => {
    expect(hasPaymentRate(undefined, 0)).toBe(false);
    expect(hasPaymentRate(undefined, 3)).toBe(true);
  });
});
