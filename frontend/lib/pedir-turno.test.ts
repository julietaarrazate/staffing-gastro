import { describe, expect, it } from "vitest";
import type { Local } from "@/lib/locales";
import {
  diasPedidos,
  esRechazoDelLugar,
  localPorDefecto,
  motivoDelLocal,
  puestosDelSector,
  SECTORES,
  ultimoPagoDe,
  ultimoPedido,
} from "@/lib/pedir-turno";
import { WORKER_SKILLS, type Shift } from "@/lib/types";

const turno = (extra: Partial<Shift>) =>
  ({
    id: "t",
    position: "mozo",
    status: "publicado",
    pay_amount: "70000.00",
    start_at: "2027-01-10T20:00:00-03:00",
    created_at: "2027-01-01T10:00:00Z",
    ...extra,
  }) as Shift;

describe("lo que se trae de la última vez", () => {
  it("es el último que se publicó, no el de fecha más lejana ni un borrador", () => {
    const turnos = [
      turno({ id: "viejo", start_at: "2027-03-01T20:00:00-03:00", created_at: "2026-12-01T10:00:00Z" }),
      turno({ id: "nuevo", created_at: "2026-12-20T10:00:00Z", status: "finalizado" }),
      turno({ id: "borrador", created_at: "2026-12-31T10:00:00Z", status: "borrador" }),
    ];
    expect(ultimoPedido(turnos)?.id).toBe("nuevo");
    expect(ultimoPedido([])).toBeNull();
  });

  it("el pago de la última vez es el de ese puesto", () => {
    const turnos = [turno({ pay_amount: "70000.00" }), turno({ position: "barista", pay_amount: "50000.00" })];
    expect(ultimoPagoDe(turnos, "barista")).toBe(50000);
    expect(ultimoPagoDe(turnos, "bachero")).toBeNull();
  });
});

it("marca de hoy en adelante, sin borradores ni cancelados, un color por sector", () => {
  const turnos = [
    turno({}),
    turno({ position: "cocinero" }),
    turno({ position: "runner" }),
    turno({ status: "cancelado", position: "bartender" }),
    turno({ status: "borrador", position: "bartender" }),
    turno({ start_at: "2026-12-01T20:00:00-03:00" }),
  ];
  expect(diasPedidos(turnos, "2027-01-01")).toEqual({ "2027-01-10": ["salon", "cocina"] });
});

it("cada puesto cae en un sector y no se pierde ninguno", () => {
  expect(SECTORES.flatMap(puestosDelSector).sort()).toEqual([...WORKER_SKILLS].sort());
});

describe("el local", () => {
  const local = (id: string, status: Local["status"], is_main = false) => ({ id, status, is_main }) as Local;
  const locales = [local("p", "en_revision", true), local("s", "validado")];

  it("con la regla apagada, el de la última vez o el principal, en cualquier estado", () => {
    expect(localPorDefecto(locales, "s", false)?.id).toBe("s");
    expect(localPorDefecto(locales, null, false)?.id).toBe("p");
    expect(motivoDelLocal(locales[0], false)).toBeNull();
    expect(localPorDefecto([], null, false)).toBeNull();
  });

  it("con la regla prendida, uno validado antes que el que no lo está", () => {
    expect(localPorDefecto(locales, "p", true)?.id).toBe("s");
    expect(localPorDefecto([locales[0]], "p", true)?.id).toBe("p");
    expect(motivoDelLocal(locales[0], true)).toMatch(/Estamos validando tu local/);
    expect(motivoDelLocal(local("r", "rechazado"), true)).toMatch(/No pudimos validar/);
  });

  it("reconoce el rechazo del servidor por el lugar", () => {
    expect(esRechazoDelLugar(400, "Tu local «Palermo» todavía está en revisión.")).toBe(true);
    expect(esRechazoDelLugar(400, "El turno ya está publicado")).toBe(false);
    expect(esRechazoDelLugar(500, "Tu local falló")).toBe(false);
  });
});
