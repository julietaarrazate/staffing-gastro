import { describe, expect, it } from "vitest";
import type { Shift, ShiftStatus } from "@/lib/types";
import {
  canceladoTrasLaLlegada,
  estaEnElLocal,
  faltaLaSalida,
  faltaPagarLoTrabajado,
  hastaCuando,
  limiteParaConfirmar,
  plazoParaConfirmar,
  salidaSolaPhrase,
} from "./plazos-turno";

// Viernes 20 de noviembre de 2026, 12:00 en Buenos Aires.
const AHORA = new Date("2026-11-20T15:00:00Z");
const en = (min: number) => new Date(AHORA.getTime() + min * 60_000).toISOString();

const TODOS: ShiftStatus[] = [
  "borrador",
  "publicado",
  "buscando_personal",
  "asignado",
  "confirmado",
  "en_camino",
  "check_in",
  "trabajando",
  "check_out",
  "finalizado",
  "pagado",
  "cancelado",
  "no_cubierto",
];

describe("faltaLaSalida", () => {
  it("con la llegada marcada, desde la hora exacta del fin", () => {
    for (const status of ["check_in", "trabajando"] as const) {
      expect(faltaLaSalida({ status, end_at: en(1) }, AHORA.getTime())).toBe(false);
      expect(faltaLaSalida({ status, end_at: en(0) }, AHORA.getTime())).toBe(true);
      expect(faltaLaSalida({ status, end_at: en(-600) }, AHORA.getTime())).toBe(true);
    }
  });

  it("en cualquier otro estado no falta ninguna salida, aunque el horario haya terminado", () => {
    for (const status of TODOS.filter((s) => s !== "check_in" && s !== "trabajando")) {
      expect(faltaLaSalida({ status, end_at: en(-60) }, AHORA.getTime())).toBe(false);
      expect(estaEnElLocal({ status })).toBe(false);
    }
  });

  it("sin una hora de fin válida no inventa que terminó", () => {
    expect(faltaLaSalida({ status: "check_in", end_at: "" }, AHORA.getTime())).toBe(false);
  });
});

describe("canceladoTrasLaLlegada", () => {
  it("sólo un cancelado con la llegada marcada", () => {
    expect(canceladoTrasLaLlegada({ status: "cancelado", check_in_at: en(-60) })).toBe(true);
    expect(canceladoTrasLaLlegada({ status: "cancelado", check_in_at: null })).toBe(false);
    expect(canceladoTrasLaLlegada({ status: "cancelado" } as Shift)).toBe(false);
    expect(canceladoTrasLaLlegada({ status: "finalizado", check_in_at: en(-60) })).toBe(false);
  });
});

describe("faltaPagarLoTrabajado", () => {
  const DIA = 24 * 60;
  const cancelado = { status: "cancelado", check_in_at: en(-120), end_at: en(-60) };
  const falta = (extra: object) => faltaPagarLoTrabajado({ ...cancelado, ...extra }, AHORA.getTime());

  it("hasta que uno de los dos diga que está pago", () => {
    expect(falta({})).toBe(true);
    expect(falta({ worker_reported_unpaid_at: en(-10) })).toBe(true);
    expect(falta({ paid_at: en(-5) })).toBe(false);
    expect(falta({ worker_confirmed_paid_at: en(-5) })).toBe(false);
    expect(falta({ worker_reported_unpaid_at: en(-10), paid_at: en(-5) })).toBe(false);
  });

  it("si nadie dijo nada, deja de estar pendiente a los 30 días; con un «no cobré», no vence", () => {
    expect(falta({ end_at: en(-30 * DIA + 1) })).toBe(true);
    expect(falta({ end_at: en(-30 * DIA) })).toBe(false);
    expect(falta({ end_at: en(-90 * DIA), worker_reported_unpaid_at: en(-80 * DIA) })).toBe(true);
  });

  it("sin nadie en el local, o en cualquier otro estado, no hay nada que pagar", () => {
    expect(falta({ check_in_at: null })).toBe(false);
    for (const status of TODOS.filter((s) => s !== "cancelado")) expect(falta({ status }), status).toBe(false);
  });
});

describe("hastaCuando", () => {
  it("hoy dice sólo la hora; otro día, cuál", () => {
    expect(hastaCuando("2026-11-20T18:30:00Z", AHORA)).toBe("las 15:30");
    expect(hastaCuando("2026-11-21T03:15:00Z", AHORA)).toBe("mañana a las 00:15");
    expect(hastaCuando("2026-11-23T13:00:00Z", AHORA)).toBe("el lunes 23/11 a las 10:00");
  });
});

describe("limiteParaConfirmar", () => {
  it("dice hasta cuándo mientras el turno espera la respuesta", () => {
    expect(limiteParaConfirmar({ status: "asignado", confirm_by: en(60) }, AHORA)).toBe("las 13:00");
  });

  it("sin plazo (elegida antes de que existiera), vencido o con otro estado: nada", () => {
    expect(limiteParaConfirmar({ status: "asignado", confirm_by: null }, AHORA)).toBeNull();
    expect(limiteParaConfirmar({ status: "asignado" }, AHORA)).toBeNull();
    expect(limiteParaConfirmar({ status: "asignado", confirm_by: en(0) }, AHORA)).toBeNull();
    expect(limiteParaConfirmar({ status: "asignado", confirm_by: "no es una fecha" }, AHORA)).toBeNull();
    for (const status of TODOS.filter((s) => s !== "asignado")) {
      expect(limiteParaConfirmar({ status, confirm_by: en(60) }, AHORA)).toBeNull();
    }
  });
});

describe("plazoParaConfirmar", () => {
  // Los mismos cortes que `plazo_de_respuesta.py`: menos de 3 h, menos de 24 h.
  it("15 minutos, 1 hora o 4 horas según cuánto falte", () => {
    expect(plazoParaConfirmar(en(-30), AHORA)).toBe("15 minutos");
    expect(plazoParaConfirmar(en(179), AHORA)).toBe("15 minutos");
    expect(plazoParaConfirmar(en(180), AHORA)).toBe("1 hora");
    expect(plazoParaConfirmar(en(24 * 60 - 1), AHORA)).toBe("1 hora");
    expect(plazoParaConfirmar(en(24 * 60), AHORA)).toBe("4 horas");
  });
});

describe("salidaSolaPhrase", () => {
  it("12 horas después del fin; ya cumplidas, no dice una hora pasada", () => {
    expect(salidaSolaPhrase(en(-60), AHORA)).toBe("hoy a las 23:00");
    expect(salidaSolaPhrase(en(0), AHORA)).toBe("mañana a las 00:00");
    expect(salidaSolaPhrase(en(-12 * 60), AHORA)).toBeNull();
    expect(salidaSolaPhrase("", AHORA)).toBeNull();
  });
});
