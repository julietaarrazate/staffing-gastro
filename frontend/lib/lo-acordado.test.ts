import { describe, expect, it } from "vitest";
import { ApiError } from "@/lib/api";
import { claveDeLoVisto, esTurnoCambio, loQueVio } from "./lo-acordado";

const turno = {
  id: "t1",
  position: "mozo",
  start_at: "2026-12-30T23:00:00Z",
  end_at: "2026-12-31T05:00:00Z",
  pay_amount: "70000.50",
};

describe("loQueVio", () => {
  it("manda el horario y el pago tal cual vinieron, y nada más", () => {
    expect(loQueVio(turno)).toEqual({
      start_at: "2026-12-30T23:00:00Z",
      end_at: "2026-12-31T05:00:00Z",
      pay_amount: "70000.50",
    });
  });
});

describe("claveDeLoVisto", () => {
  it("el mismo sí a otros datos es otro intento", () => {
    const antes = claveDeLoVisto("t1:confirm", turno);
    expect(claveDeLoVisto("t1:confirm", { ...turno })).toBe(antes);
    expect(claveDeLoVisto("t1:confirm", { ...turno, pay_amount: "80000.00" })).not.toBe(antes);
    expect(claveDeLoVisto("t1:confirm", { ...turno, end_at: "2026-12-31T07:00:00Z" })).not.toBe(antes);
    expect(claveDeLoVisto("t2:confirm", turno)).not.toBe(antes);
  });
});

describe("esTurnoCambio", () => {
  it("sólo el 409 con su código: los demás 409 dicen otra cosa", () => {
    expect(esTurnoCambio(new ApiError(409, "Cambió", "turno_cambio"))).toBe(true);
    expect(esTurnoCambio(new ApiError(409, "Este turno ya se cubrió"))).toBe(false);
    expect(esTurnoCambio(new ApiError(400, "Cambió", "turno_cambio"))).toBe(false);
    expect(esTurnoCambio(new Error("Cambió"))).toBe(false);
  });
});
