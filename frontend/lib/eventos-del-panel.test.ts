import { describe, expect, it } from "vitest";
import { estadoDelEvento, eventoEnVista, eventosDelPanel } from "./eventos-del-panel";
import type { Shift } from "./types";

// Domingo 27/12/2026 al mediodía de Argentina: la semana va del 21 al 27.
const AHORA = new Date("2026-12-27T12:00:00-03:00");

function turno(id: string, extra: Partial<Shift> = {}): Shift {
  return {
    id,
    position: "mozo",
    status: "buscando_personal",
    start_at: "2026-12-31T10:00:00-03:00",
    end_at: "2026-12-31T17:00:00-03:00",
    pay_amount: "50000",
    currency: "ARS",
    tips: false,
    meal: false,
    urgent: false,
    city: "Palermo, CABA",
    event_id: "e1",
    event_name: "Aperol",
    worker_name: null,
    ...extra,
  } as Shift;
}

const bar = { position: "bartender" as const, pay_amount: "60000" };

describe("eventosDelPanel", () => {
  it("un renglón por puesto, con su total y los que la tarjeta representa", () => {
    const [e] = eventosDelPanel(
      [turno("m1"), turno("m2"), turno("m3"), turno("b1", bar), turno("b2", bar)],
      AHORA,
    );
    expect(e.dia).toBe("2026-12-31");
    expect(e.clave).toBe("2026-12-31");
    expect(e.puestos.map((p) => [p.puesto, p.cubiertos, p.total, p.pago])).toEqual([
      ["mozo", 0, 3, "$50.000 c/u"],
      ["bartender", 0, 2, "$60.000 c/u"],
    ]);
    expect(e.totalPago).toBe("$270.000");
    expect([...e.absorbidos].sort()).toEqual(["b1", "b2", "m1", "m2", "m3"]);
    expect(estadoDelEvento(e)).toEqual({ texto: "Buscando · faltan 5 de 5", completo: false });
  });

  it("sólo representa a los que siguen buscando; los cancelados no cuentan", () => {
    const [e] = eventosDelPanel(
      [
        turno("m1", { status: "confirmado", worker_name: "Ana" }),
        turno("m2", { status: "finalizado" }),
        turno("m3"),
        turno("x", { status: "cancelado" }),
      ],
      AHORA,
    );
    expect([...e.absorbidos]).toEqual(["m3"]);
    expect(e.total).toBe(3);
    expect(e.totalPago).toBe("$150.000");
    expect(estadoDelEvento(e)).toEqual({ texto: "Falta 1 de 3", completo: false });
  });

  it("con todos confirmados está completo; terminado del todo no hay evento", () => {
    const [e] = eventosDelPanel([turno("m1", { status: "confirmado" })], AHORA);
    expect(estadoDelEvento(e)).toEqual({ texto: "Completo", completo: true });
    expect(eventosDelPanel([turno("m1", { status: "pagado" }), turno("m2", { status: "no_cubierto" })], AHORA)).toEqual([]);
  });

  it("un puesto movido a otra semana queda como tarjeta suelta", () => {
    const [e] = eventosDelPanel(
      [
        turno("m1"),
        turno("m2", { start_at: "2027-01-09T10:00:00-03:00", end_at: "2027-01-09T17:00:00-03:00" }),
      ],
      AHORA,
    );
    expect(e.clave).toBe("2026-12-31");
    expect([...e.absorbidos]).toEqual(["m1"]);
    expect([...e.deSuSemana]).toEqual(["m1"]);
  });

  it("«Ver postulantes» va al que tiene más postulaciones sin responder", () => {
    const [e] = eventosDelPanel(
      [turno("m1", { pending_applicants_count: 1 }), turno("b1", { ...bar, pending_applicants_count: 3 })],
      AHORA,
    );
    expect(e.paraPostulantes?.id).toBe("b1");
  });
});

describe("la tarjeta está donde estén los turnos que representa", () => {
  const dias = (...c: string[]) => new Set(c);
  const jueves = turno("j", { start_at: "2026-12-24T20:00:00-03:00", end_at: "2026-12-24T23:00:00-03:00" });
  const viernes = turno("v", { start_at: "2026-12-25T00:30:00-03:00", end_at: "2026-12-25T04:00:00-03:00" });

  it("evento en dos días: se ve en los dos, dice el rango y cada puesto su día", () => {
    const [e] = eventosDelPanel([jueves, viernes], new Date("2026-12-23T12:00:00-03:00"));
    expect(eventoEnVista(e, dias("2026-12-24"))).toBe(true);
    expect(eventoEnVista(e, dias("2026-12-25"))).toBe(true);
    expect(eventoEnVista(e, dias("2026-12-26"))).toBe(false);
    expect(e.rango).toBe("jue 24 – vie 25");
    expect(e.puestos[0].cuando).toBe("jue 24 · 20:00 → 23:00 y vie 25 · 00:30 → 04:00");
  });

  it("todos a la misma hora: sin rango ni día por puesto", () => {
    const [e] = eventosDelPanel([turno("a"), turno("b")], AHORA);
    expect(e.rango).toBeNull();
    expect(e.puestos[0].cuando).toBeNull();
  });

  it("domingo a la noche con alguien en camino: también está en la semana de los que buscan", () => {
    const lunes = { start_at: "2026-12-28T00:30:00-03:00", end_at: "2026-12-28T04:00:00-03:00" };
    const [e] = eventosDelPanel(
      [turno("c", { ...lunes, status: "en_camino", worker_name: "Ana" }), turno("b", lunes)],
      new Date("2026-12-27T23:30:00-03:00"),
    );
    expect(e.absorbidos.has("b")).toBe(true);
    expect(eventoEnVista(e, dias("2026-12-27"))).toBe(true);
    expect(eventoEnVista(e, dias("2026-12-28"))).toBe(true);
  });
});
