import { describe, expect, it } from "vitest";
import { claveDeLugar, postulacionesAgrupadas, sinElGrupo, unoPorLugar } from "@/lib/lugares-iguales";
import type { Shift, ShiftApplication } from "@/lib/types";

const turno = (id: string, cambios: Partial<Shift> = {}) =>
  ({
    id,
    event_id: "ev",
    position: "mozo",
    start_at: "2027-03-01T20:00:00Z",
    end_at: "2027-03-02T02:00:00Z",
    pay_amount: "50000.00",
    currency: "ARS",
    status: "publicado",
    ...cambios,
  }) as Shift;

const postulacion = (shift_id: string) =>
  ({ id: `a-${shift_id}`, shift_id, status: "pendiente" }) as ShiftApplication;

describe("lugares iguales", () => {
  it("la clave une evento, puesto, horario y pago, como el servidor", () => {
    const base = claveDeLugar(turno("1"));
    expect(claveDeLugar(turno("2", { pay_amount: "50000", start_at: "2027-03-01T17:00:00-03:00" }))).toBe(base);
    for (const distinto of [
      { pay_amount: "60000.00" },
      { position: "bartender" as const },
      { start_at: "2027-03-01T21:00:00Z" },
      { end_at: "2027-03-02T03:00:00Z" },
      { event_id: "otro" },
    ]) {
      expect(claveDeLugar(turno("3", distinto))).not.toBe(base);
    }
  });

  it("un turno sin evento nunca se agrupa", () => {
    const sueltos = [turno("1", { event_id: null }), turno("2", { event_id: null })];
    expect(unoPorLugar(sueltos, (s) => s)).toHaveLength(2);
  });

  it("saca los lugares iguales a uno, quedándose con él si se pide", () => {
    const lista = [turno("1"), turno("2"), turno("3", { event_id: null })];
    expect(sinElGrupo(lista, lista[1]).map((s) => s.id)).toEqual(["3"]);
    expect(sinElGrupo(lista, lista[1], true).map((s) => s.id)).toEqual(["2", "3"]);
  });

  it("deja el primero de cada grupo, en orden", () => {
    const lista = [turno("1"), turno("2", { position: "bartender" }), turno("3")];
    expect(unoPorLugar(lista, (s) => s).map((s) => s.id)).toEqual(["1", "2"]);
  });

  it("muestra una postulación por grupo y cuenta sus lugares", () => {
    const turnos = Object.fromEntries(["1", "2", "3"].map((id) => [id, turno(id)]));
    const [grupo, ...resto] = postulacionesAgrupadas(["1", "2", "3"].map(postulacion), turnos, []);
    expect(resto).toEqual([]);
    expect(grupo).toMatchObject({ lugares: 3, turnoIds: ["1", "2", "3"] });
  });

  it("la muestra un lugar que siga abierto", () => {
    const turnos = { "1": turno("1", { status: "cancelado" }), "2": turno("2") };
    const [grupo] = postulacionesAgrupadas(["1", "2"].map(postulacion), turnos, []);
    expect(grupo.postulacion.id).toBe("a-2");
    expect(grupo.lugares).toBe(1);
  });

  it("con un lugar a su nombre, los otros no figuran", () => {
    const turnos = { "2": turno("2") };
    expect(postulacionesAgrupadas([postulacion("2")], turnos, [turno("1", { status: "asignado" })])).toEqual([]);
    expect(postulacionesAgrupadas([postulacion("2")], turnos, [turno("1", { status: "cancelado" })])).toHaveLength(1);
  });
});
