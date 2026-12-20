import { describe, expect, it } from "vitest";
import type { Shift } from "@/lib/types";
import {
  PLAZO_TURNO_DEL_DIA_MS,
  PLAZO_TURNO_INMINENTE_MS,
  PLAZO_TURNO_LEJANO_MS,
  cuentaEsperando,
  elegibles,
  hrefInvitar,
  lineaDeInvitaciones,
  pideInvitar,
  plazoPorUrgencia,
  soloSinVerificar,
  tramoDeMinutos,
} from "./invitaciones";
import { paraAtender, resumenPanel } from "./panel-comercio";

const AHORA = new Date("2026-12-20T15:00:00Z");
const enHoras = (h: number) => new Date(AHORA.getTime() + h * 3_600_000).toISOString();
const haceMin = (m: number) => new Date(AHORA.getTime() - m * 60_000).toISOString();

function turno(extra: Partial<Shift> = {}): Shift {
  return {
    id: "t1",
    status: "publicado",
    position: "mozo",
    start_at: enHoras(30),
    end_at: enHoras(35),
    ...extra,
  } as Shift;
}

describe("plazoPorUrgencia (espejo de shift/domain/invitacion.py)", () => {
  it("menos de 3 h: 15 min; menos de 24 h: 1 h; si no, 4 h", () => {
    expect(plazoPorUrgencia(enHoras(2), AHORA)).toBe(PLAZO_TURNO_INMINENTE_MS);
    expect(plazoPorUrgencia(enHoras(10), AHORA)).toBe(PLAZO_TURNO_DEL_DIA_MS);
    expect(plazoPorUrgencia(enHoras(48), AHORA)).toBe(PLAZO_TURNO_LEJANO_MS);
  });
});

describe("elegibles y soloSinVerificar", () => {
  it("sin el dato de elegibles, cuentan los pendientes", () => {
    expect(elegibles(turno({ pending_applicants_count: 2 }))).toBe(2);
  });
  it("con postulantes pero ninguno elegible", () => {
    const t = turno({ pending_applicants_count: 2, eligible_applicants_count: 0 });
    expect(elegibles(t)).toBe(0);
    expect(soloSinVerificar(t)).toBe(true);
  });
});

describe("pideInvitar (el empujón del panel)", () => {
  it("todavía no pasó el plazo: no empuja", () => {
    // Empieza en 30 h → 4 h de espera; publicado hace 1 h.
    expect(pideInvitar(turno({ published_at: haceMin(60) }), AHORA)).toBe(false);
  });
  it("pasó el plazo sin nadie elegible: empuja", () => {
    expect(pideInvitar(turno({ published_at: haceMin(5 * 60) }), AHORA)).toBe(true);
    // Inminente: 15 minutos alcanzan.
    expect(pideInvitar(turno({ start_at: enHoras(2), published_at: haceMin(20) }), AHORA)).toBe(true);
  });
  it("con invitaciones esperando, o con alguien para elegir, no empuja", () => {
    expect(pideInvitar(turno({ published_at: haceMin(300), invitations_waiting_count: 1 }), AHORA)).toBe(false);
    expect(pideInvitar(turno({ published_at: haceMin(300), pending_applicants_count: 1 }), AHORA)).toBe(false);
  });
  it("un turno cubierto no empuja", () => {
    expect(pideInvitar(turno({ status: "confirmado", published_at: haceMin(300) }), AHORA)).toBe(false);
  });
});

describe("textos", () => {
  it("la línea de invitaciones del panel", () => {
    expect(lineaDeInvitaciones(turno())).toBeNull();
    expect(
      lineaDeInvitaciones(turno({ invitations_waiting_count: 2, invitations_declined_count: 1, invitations_expired_count: 1 }))
    ).toBe("2 invitaciones esperando · 1 dijo que no · 1 no respondió a tiempo");
  });
  it("el link a Buscar lleva el turno y el puesto", () => {
    expect(hrefInvitar(turno())).toBe("/search?turno=t1&skill=mozo");
  });
  it("los tramos de minutos no mandan el número exacto", () => {
    expect(tramoDeMinutos(haceMin(3), AHORA)).toBe("0-5");
    expect(tramoDeMinutos(haceMin(30), AHORA)).toBe("15-60");
    expect(tramoDeMinutos(haceMin(600), AHORA)).toBe("240+");
    expect(cuentaEsperando(14)).toBe("10");
  });
});

describe("panel con postulantes sin verificar (eligible_applicants_count = 0)", () => {
  const sinVerificar = turno({ pending_applicants_count: 2, eligible_applicants_count: 0, published_at: haceMin(10) });
  it("no es «Para elegir»: es «sin verificar» y ofrece invitar", () => {
    const r = resumenPanel([sinVerificar], AHORA);
    expect(r.elegir).toBeNull();
    expect(r.sinVerificar?.id).toBe("t1");
    expect(r.nadie).toBeNull();
    expect(r.invitar).toBe(true);
    expect(paraAtender([sinVerificar])).toEqual([]);
  });
  it("con uno elegible, vuelve a ser «Para elegir»", () => {
    const r = resumenPanel([{ ...sinVerificar, eligible_applicants_count: 1 }], AHORA);
    expect(r.elegir?.id).toBe("t1");
    expect(r.sinVerificar).toBeNull();
  });
});
