import { describe, expect, it } from "vitest";
import { ApiError } from "@/lib/api";
import { claveDeLoVisto, esTurnoCambio, loQueVio, trabaParaRehacer } from "./lo-acordado";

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

describe("trabaParaRehacer: no se cancela un turno para quedarse sin ninguno", () => {
  const ahora = new Date("2026-12-24T18:00:00-03:00");
  const traba = (inicio: string, fin: string) => trabaParaRehacer(inicio, fin, ahora);

  it("con un horario que se puede publicar, nada lo traba", () => {
    expect(traba("2026-12-24T21:00", "2026-12-25T02:00")).toBeNull();
    expect(traba("2026-12-24T18:10", "2026-12-24T23:00")).toBeNull();
  });

  it("dice lo mismo que diría el asistente de publicar", () => {
    expect(traba("2026-12-23T21:00", "2026-12-24T02:00")).toContain("Ese inicio ya pasó");
    expect(traba("2026-12-24T21:00", "2026-12-24T21:30")).toContain("al menos 1 hora");
    expect(traba("2026-12-24T21:00", "2026-12-25T21:00")).toContain("hasta 16 horas");
    expect(traba("", "2026-12-25T02:00")).toBe("Completá el inicio y el fin.");
  });

  it("si empieza en minutos no da el tiempo de revisar y publicar", () => {
    expect(traba("2026-12-24T18:09", "2026-12-24T23:00")).toBe("Empieza en minutos y no llegás a publicar otro.");
    // Ya empezado, pero dentro de la tolerancia del servidor.
    expect(traba("2026-12-24T17:58", "2026-12-24T23:00")).toBe("Empieza en minutos y no llegás a publicar otro.");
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
