import { describe, expect, it } from "vitest";
import type { Shift } from "@/lib/types";
import { semanaArgentina } from "./semana";
import {
  diaParaFamilia,
  enMarchaAhora,
  estaSemana,
  paraAtender,
  pendientesDelComercio,
  postulantesEsperando,
  protagonista,
  familyOf,
  ordenMasAdelante,
  resumenPanel,
  tituloDelDia,
  turnosEnLaVista,
  ultimoTurno, vaAlRenglonDeCancelados } from "./panel-comercio";

// Mediodía en Buenos Aires.
const AHORA = new Date("2026-11-20T15:00:00Z");
const HOY = "2026-11-20T21:00:00-03:00";
const MANANA = "2026-11-21T21:00:00-03:00";
const AYER = "2026-11-19T23:00:00-03:00";

function turno(id: string, status: Shift["status"], extra: Partial<Shift> = {}): Shift {
  // El fin acompaña al inicio: un turno movido a otro día no queda «en curso»
  // de semanas (la vista muestra hoy lo que está en curso ahora).
  const start_at = extra.start_at ?? HOY;
  return { id, status, start_at, end_at: start_at, ...extra } as Shift;
}

describe("familyOf", () => {
  it("confirmado sigue en marcha y no cubierto va con los cancelados", () => {
    expect(familyOf("confirmado")).toBe("en_marcha");
    expect(familyOf("no_cubierto")).toBe("cancelado");
    expect(familyOf("publicado")).toBe("buscando");
  });
});

const dia = (n: number) => `2026-11-${String(n).padStart(2, "0")}T21:00:00-03:00`;

describe("resumenPanel", () => {
  it("sin turnos en curso el cielo no está en marcha, aunque haya historia", () => {
    const r = resumenPanel([turno("a", "pagado"), turno("b", "cancelado"), turno("c", "borrador")]);
    expect(r.enMarcha).toBe(false);
    expect(r.elegir).toBeNull();
    expect(r.nadie).toBeNull();
  });

  it("elegir: el turno con postulaciones pendientes que empieza antes", () => {
    const r = resumenPanel([
      turno("tarde", "publicado", { start_at: MANANA, pending_applicants_count: 5 }),
      turno("sin", "publicado", { pending_applicants_count: 0 }),
      turno("antes", "buscando_personal", { pending_applicants_count: 2 }),
      turno("asignado", "asignado", { pending_applicants_count: 3 }),
    ]);
    expect(r.elegir?.id).toBe("antes");
    expect(r.nadie).toBeNull();
  });

  it("nadie: hay turnos buscando y ninguno tiene postulaciones (o no llegó el dato)", () => {
    const r = resumenPanel([
      turno("b", "publicado", { start_at: MANANA, pending_applicants_count: null }),
      turno("a", "publicado", { pending_applicants_count: 0 }),
    ]);
    expect(r.elegir).toBeNull();
    expect(r.nadie?.id).toBe("a");
    expect(r.marchando).toBe(true);
  });

  it("con todo cubierto no late «Marchando» ni hay a quién elegir", () => {
    expect(resumenPanel([turno("a", "confirmado")])).toMatchObject({ enMarcha: true, marchando: false, elegir: null, nadie: null });
  });
});

// AHORA es viernes 20 de noviembre de 2026, mediodía en Buenos Aires.
describe("tituloDelDia", () => {
  it("hoy, sin tocar la tira: cuenta los de hoy; cancelados y borradores no cuentan", () => {
    const t = tituloDelDia(
      [turno("a", "publicado"), turno("b", "confirmado"), turno("c", "finalizado"), turno("d", "cancelado"), turno("e", "borrador"), turno("f", "pagado", { start_at: AYER, end_at: AYER })],
      null,
      AHORA
    );
    expect(t).toMatchObject({ antes: "Hoy tenés", destacado: "3 turnos", cuenta: 3, sinCubrir: 1, proximo: null, conSaludo: true });
  });

  it("singular y plural", () => {
    expect(tituloDelDia([turno("a", "confirmado")], null, AHORA).destacado).toBe("1 turno");
    expect(tituloDelDia([turno("a", "confirmado"), turno("b", "confirmado")], null, AHORA).destacado).toBe("2 turnos");
  });

  it("«sin cubrir» cuenta los que buscan personal; con todo cubierto es 0", () => {
    const t = tituloDelDia([turno("a", "publicado"), turno("b", "buscando_personal"), turno("c", "confirmado")], null, AHORA);
    expect(t.sinCubrir).toBe(2);
    expect(tituloDelDia([turno("c", "confirmado")], null, AHORA).sinCubrir).toBe(0);
  });

  it("con otro día elegido cuenta ese día y no saluda: «El sábado tenés 2 turnos»", () => {
    const t = tituloDelDia(
      [turno("hoy", "publicado"), turno("a", "publicado", { start_at: dia(21) }), turno("b", "confirmado", { start_at: dia(21) })],
      "2026-11-21",
      AHORA
    );
    expect(t).toMatchObject({ antes: "Mañana tenés", destacado: "2 turnos", sinCubrir: 1, conSaludo: false });
    const sabado = tituloDelDia([turno("a", "publicado", { start_at: dia(21) })], "2026-11-21", new Date("2026-11-19T15:00:00Z"));
    expect(sabado).toMatchObject({ antes: "El sábado tenés", destacado: "1 turno" });
  });

  it("un día de más de una semana lleva el número: «El lunes 30 tenés…»", () => {
    expect(tituloDelDia([turno("a", "publicado", { start_at: dia(30) })], "2026-11-30", AHORA).antes).toBe("El lunes 30 tenés");
  });

  it("un día sin turnos lo dice, y un día pasado va en pasado", () => {
    expect(tituloDelDia([turno("a", "publicado")], "2026-11-24", AHORA).antes).toBe("El martes no tenés turnos");
    expect(tituloDelDia([turno("a", "pagado", { start_at: AYER })], "2026-11-19", AHORA)).toMatchObject({ antes: "El jueves tuviste", destacado: "1 turno" });
    expect(tituloDelDia([], "2026-11-17", AHORA).antes).toBe("El martes no tuviste turnos");
  });

  it("elegir hoy a mano es lo mismo que no elegir", () => {
    expect(tituloDelDia([turno("a", "confirmado")], "2026-11-20", AHORA)).toMatchObject({ antes: "Hoy tenés", conSaludo: true });
  });

  it("hoy sin turnos: lo dice y avisa el próximo (que está en curso)", () => {
    const sin = tituloDelDia(
      [turno("p", "publicado", { start_at: dia(27) }), turno("q", "publicado", { start_at: dia(25) }), turno("x", "cancelado", { start_at: dia(23) })],
      null,
      AHORA
    );
    expect(sin).toMatchObject({ antes: "Hoy no tenés turnos", destacado: "", cuenta: 0, proximo: "El próximo es el miércoles" });
  });

  it("el próximo: mañana, lejos con número, y nada si no hay otro", () => {
    expect(tituloDelDia([turno("p", "publicado", { start_at: MANANA })], null, AHORA).proximo).toBe("El próximo es mañana");
    expect(tituloDelDia([turno("p", "publicado", { start_at: "2026-12-04T21:00:00-03:00" })], null, AHORA).proximo).toBe("El próximo es el viernes 4");
    expect(tituloDelDia([turno("p", "pagado", { start_at: AYER })], null, AHORA).proximo).toBeNull();
    expect(tituloDelDia([], null, AHORA)).toMatchObject({ antes: "Hoy no tenés turnos", proximo: null });
  });

  it("el próximo no se ofrece mirando otro día", () => {
    expect(tituloDelDia([turno("p", "publicado", { start_at: dia(27) })], "2026-11-24", AHORA).proximo).toBeNull();
  });

  it("un turno de anoche que sigue en marcha cuenta como de hoy", () => {
    const anoche = turno("anoche", "trabajando", { start_at: AYER, end_at: "2026-11-20T02:00:00-03:00" });
    expect(tituloDelDia([anoche], null, new Date("2026-11-20T04:00:00Z"))).toMatchObject({ cuenta: 1, destacado: "1 turno" });
    expect(tituloDelDia([anoche], null, AHORA).cuenta).toBe(0);
  });

  it("el día es el de Argentina: un turno a las 23:30 de allá no es de «mañana» por el UTC", () => {
    const tarde = turno("t", "confirmado", { start_at: "2026-11-20T23:30:00-03:00" });
    expect(tituloDelDia([tarde], null, AHORA)).toMatchObject({ cuenta: 1 });
  });
});

describe("la vista y «Más adelante»", () => {
  const semana = semanaArgentina(AHORA);
  it("sin día: la semana (de lunes a domingo); con día: sólo ese día", () => {
    const lista = [turno("l", "publicado", { start_at: dia(16) }), turno("v", "publicado"), turno("d", "publicado", { start_at: dia(22) }), turno("sig", "publicado", { start_at: dia(23) })];
    expect(turnosEnLaVista(lista, semana, null).map((s) => s.id)).toEqual(["l", "v", "d"]);
    expect(turnosEnLaVista(lista, semana, "2026-11-22").map((s) => s.id)).toEqual(["d"]);
  });

  it("«Más adelante»: los que buscan personal primero, cada grupo por fecha; lo de esta semana y antes no entra", () => {
    const lista = [
      turno("conf-26", "confirmado", { start_at: dia(26) }),
      turno("busca-30", "publicado", { start_at: dia(30) }),
      turno("hoy", "publicado"),
      turno("conf-24", "confirmado", { start_at: dia(24) }),
      turno("busca-25", "buscando_personal", { start_at: dia(25) }),
      turno("ayer", "pagado", { start_at: AYER }),
    ];
    expect(ordenMasAdelante(lista, "2026-11-22").map((s) => s.id)).toEqual(["busca-25", "busca-30", "conf-24", "conf-26"]);
    expect(ordenMasAdelante([], "2026-11-22")).toEqual([]);
  });
});

describe("diaParaFamilia (los enlaces con ?tab=)", () => {
  const semana = semanaArgentina(AHORA);
  it("si el grupo ya está en la semana que se ve, no hace falta saltar", () => {
    expect(diaParaFamilia([turno("a", "publicado")], "buscando", semana, AHORA)).toBeNull();
  });
  it("si no, salta al primero que viene", () => {
    const lista = [turno("pasado", "publicado", { start_at: dia(2) }), turno("b", "publicado", { start_at: dia(30) }), turno("a", "buscando_personal", { start_at: dia(25) })];
    expect(diaParaFamilia(lista, "buscando", semana, AHORA)).toBe("2026-11-25");
  });
  it("y si todos son pasados, al último", () => {
    const lista = [turno("a", "pagado", { start_at: dia(2) }), turno("b", "pagado", { start_at: dia(9) })];
    expect(diaParaFamilia(lista, "terminado", semana, AHORA)).toBe("2026-11-09");
  });
  it("sin ninguno de ese grupo, null", () => {
    expect(diaParaFamilia([turno("a", "publicado")], "cancelado", semana, AHORA)).toBeNull();
  });
});

describe("turnosEnLaVista con un turno que cruza la medianoche", () => {
  it("el lunes a la 1, el turno en marcha desde el domingo 21 está en la semana nueva", () => {
    const ahora = new Date("2026-11-23T01:00:00-03:00");
    const enCurso = { ...turno("noche", "trabajando"), start_at: "2026-11-22T21:00:00-03:00", end_at: "2026-11-23T03:00:00-03:00" };
    const semana = semanaArgentina(ahora);
    expect(turnosEnLaVista([enCurso], semana, null, ahora).map((s) => s.id)).toEqual(["noche"]);
    expect(turnosEnLaVista([enCurso], semana, "2026-11-23", ahora).map((s) => s.id)).toEqual(["noche"]);
  });
});

describe("estaSemana y paraAtender (la tarjeta «Esta semana» de la compu)", () => {
  const semana = semanaArgentina(AHORA);
  it("cuenta turnos, cubiertos y por cubrir de la semana, sin cancelados ni borradores", () => {
    const r = estaSemana(
      [
        turno("a", "confirmado"),
        turno("b", "publicado"),
        turno("c", "pagado", { start_at: AYER }),
        turno("d", "cancelado"),
        turno("e", "borrador"),
        turno("f", "publicado", { start_at: "2026-12-20T21:00:00-03:00" }),
      ],
      semana,
      AHORA
    );
    expect(r).toMatchObject({ turnos: 3, cubiertos: 2, porCubrir: 1, proximo: null });
  });
  it("los números cierran: Turnos = Cubiertos + Por cubrir + Sin confirmar (con un asignado y uno en curso)", () => {
    const r = estaSemana(
      [turno("a", "asignado"), turno("b", "trabajando", { start_at: AYER, end_at: "2026-11-21T02:00:00-03:00" }), turno("c", "publicado"), turno("d", "confirmado")],
      semana,
      AHORA
    );
    expect(r).toMatchObject({ turnos: 4, cubiertos: 2, porCubrir: 1, sinConfirmar: 1 });
    expect(r.cubiertos + r.porCubrir + r.sinConfirmar).toBe(r.turnos);
  });
  it("con otra semana (offset) cuenta sólo esa", () => {
    const sig = semanaArgentina(AHORA, 1);
    const r = estaSemana(
      [turno("hoy", "asignado"), turno("sig1", "asignado", { start_at: "2026-11-24T21:00:00-03:00" }), turno("sig2", "confirmado", { start_at: "2026-11-25T21:00:00-03:00" })],
      sig,
      AHORA
    );
    expect(r).toMatchObject({ turnos: 2, cubiertos: 1, porCubrir: 0, sinConfirmar: 1 });
  });
  it("con la semana vacía devuelve el próximo turno que sigue", () => {
    const r = estaSemana(
      [turno("lejos", "publicado", { start_at: "2026-12-20T21:00:00-03:00" }), turno("cerca", "publicado", { start_at: "2026-12-10T21:00:00-03:00" })],
      semana,
      AHORA
    );
    expect(r.turnos).toBe(0);
    expect(r.proximo?.id).toBe("cerca");
  });
  it("paraAtender: sólo los que buscan y tienen postulantes, el que empieza antes primero", () => {
    const r = paraAtender([
      turno("tarde", "publicado", { start_at: MANANA, pending_applicants_count: 2 }),
      turno("sin", "publicado", { pending_applicants_count: 0 }),
      turno("ya", "confirmado", { pending_applicants_count: 3 }),
      turno("antes", "buscando_personal", { pending_applicants_count: 1 }),
    ]);
    expect(r.map((s) => s.id)).toEqual(["antes", "tarde"]);
  });
});

describe("ultimoTurno (el vacío del Panel en la compu)", () => {
  it("devuelve el que empezó más tarde de los pasados, sin cancelados ni borradores", () => {
    const shifts = [
      turno("a", "pagado", { start_at: dia(10) }),
      turno("b", "finalizado", { start_at: AYER }),
      turno("c", "cancelado", { start_at: dia(19) }),
      turno("d", "publicado", { start_at: MANANA }),
    ];
    expect(ultimoTurno(shifts, AHORA)?.id).toBe("b");
  });
  it("sin turnos pasados, null", () => {
    expect(ultimoTurno([turno("d", "publicado", { start_at: MANANA })], AHORA)).toBeNull();
  });
});

// ADR-0033: lo que arma el Panel en la compu.
describe("protagonista", () => {
  const fin = (iso: string) => new Date(new Date(iso).getTime() + 3 * 3_600_000).toISOString();
  const t = (id: string, status: Shift["status"], start_at: string, extra: Partial<Shift> = {}) =>
    turno(id, status, { start_at, end_at: fin(start_at), ...extra });

  it("primero el de hoy sin cubrir con postulantes, aunque otro sin cubrir empiece antes", () => {
    const p = protagonista(
      [t("antes", "publicado", "2026-11-20T13:00:00-03:00"), t("elegir", "publicado", HOY, { pending_applicants_count: 3 })],
      AHORA
    );
    expect(p).toEqual({ shift: expect.objectContaining({ id: "elegir" }), motivo: "elegir-hoy" });
  });

  it("después el próximo sin cubrir, después el que está en marcha y al final el próximo turno", () => {
    const marcha = t("marcha", "trabajando", "2026-11-20T11:00:00-03:00");
    const proximo = t("prox", "confirmado", MANANA);
    expect(protagonista([marcha, proximo, t("busca", "publicado", MANANA)], AHORA)?.motivo).toBe("sin-cubrir");
    expect(protagonista([marcha, proximo], AHORA)).toEqual({ shift: marcha, motivo: "en-marcha" });
    expect(protagonista([proximo], AHORA)).toEqual({ shift: proximo, motivo: "proximo" });
  });

  it("sin nada por delante es null (la protagonista es el vacío)", () => {
    expect(protagonista([t("viejo", "pagado", AYER), t("c", "cancelado", MANANA)], AHORA)).toBeNull();
  });

  it("no cuentan un publicado que ya terminó, un borrador ni un cancelado", () => {
    const vencido = turno("vencido", "publicado", {
      start_at: "2026-11-20T06:00:00-03:00",
      end_at: "2026-11-20T10:00:00-03:00",
      pending_applicants_count: 3,
    });
    expect(protagonista([vencido, t("borr", "borrador", MANANA), t("canc", "cancelado", MANANA)], AHORA)).toBeNull();
  });

  it("el día es el de Argentina: un turno a las 00:30 de allá (03:30 UTC) es de mañana, no de hoy", () => {
    // Hoy 20/11 a la noche en UTC ya es 21/11; en Buenos Aires sigue siendo 20.
    const ahora = new Date("2026-11-20T23:00:00-03:00");
    const madrugada = t("madrugada", "publicado", "2026-11-21T00:30:00-03:00", { pending_applicants_count: 2 });
    const hoyNoche = t("hoy", "publicado", "2026-11-20T23:30:00-03:00");
    // El de hoy (sin postulantes) no gana el primer lugar; el de la madrugada no es «de hoy».
    expect(protagonista([madrugada, hoyNoche], ahora)).toEqual({ shift: hoyNoche, motivo: "sin-cubrir" });
  });
});

describe("enMarchaAhora, postulantesEsperando y pendientesDelComercio", () => {
  it("en marcha: lo que pasa ahora o empieza en las próximas 2 h, no lo de mañana", () => {
    const ya = turno("ya", "trabajando", { start_at: "2026-11-20T11:00:00-03:00", end_at: "2026-11-20T16:00:00-03:00" });
    const pronto = turno("pronto", "confirmado", { start_at: "2026-11-20T13:30:00-03:00", end_at: "2026-11-20T18:00:00-03:00" });
    const manana = turno("manana", "confirmado", { start_at: MANANA, end_at: MANANA });
    expect(enMarchaAhora([pronto, manana, ya], AHORA).map((s) => s.id)).toEqual(["ya", "pronto"]);
  });

  it("los postulantes que esperan suman sólo los turnos que buscan", () => {
    expect(
      postulantesEsperando([
        turno("a", "publicado", { pending_applicants_count: 4 }),
        turno("b", "buscando_personal", { pending_applicants_count: 2 }),
        turno("c", "confirmado", { pending_applicants_count: 9 }),
        turno("d", "publicado"),
      ])
    ).toBe(6);
  });

  it("para atender: primero elegir, después asistencia, cerrar, pagar y publicar por fecha", () => {
    const r = pendientesDelComercio(
      [
        turno("pagar", "finalizado", { start_at: AYER }),
        turno("elegir", "publicado", { pending_applicants_count: 2 }),
        turno("nadie", "publicado"),
        turno("cerrar", "check_out", { start_at: HOY }),
        turno("ok", "confirmado"),
        turno("borrador", "borrador", { start_at: MANANA }),
        // Confirmado y con el fin pasado: falta marcar si vino.
        turno("vino", "confirmado", { start_at: "2026-11-20T08:00:00-03:00", end_at: "2026-11-20T11:00:00-03:00" }),
      ],
      AHORA
    );
    expect(r.map((p) => [p.shift.id, p.que])).toEqual([
      ["elegir", "elegir"],
      ["pagar", "pagar"],
      ["vino", "asistencia"],
      ["cerrar", "cerrar"],
      ["borrador", "publicar"],
    ]);
  });

  it("para atender: un turno en pausa por un aviso de problema no pide «cerrar» (ADR-0057)", () => {
    const salida = { start_at: HOY, check_out_at: HOY };
    expect(
      pendientesDelComercio(
        [
          turno("comun", "check_out", salida),
          // Avisó el comercio: no espera nada de él.
          turno("avisoYo", "check_out", { ...salida, problem_open: true, problem_reported_by: "comercio" }),
          // Avisó la persona: le queda contar su versión.
          turno("avisoElla", "check_out", { ...salida, problem_open: true, problem_reported_by: "persona" }),
          // Resuelto: ya no es una pausa.
          turno("resuelto", "finalizado", { ...salida, problem_open: false, problem_resolution: "trabajado" }),
        ],
        AHORA
      ).map((p) => [p.shift.id, p.que])
    ).toEqual([
      ["comun", "cerrar"],
      ["avisoElla", "problema"],
      ["resuelto", "pagar"],
    ]);
  });

  it("para atender: terminó el horario y nadie marcó la salida (ADR-0053)", () => {
    const horario = { start_at: "2026-11-20T06:00:00-03:00", end_at: "2026-11-20T11:00:00-03:00" };
    expect(
      pendientesDelComercio(
        [
          turno("olvidada", "check_in", horario),
          turno("enCurso", "trabajando", { start_at: horario.start_at, end_at: "2026-11-20T13:00:00-03:00" }),
        ],
        AHORA
      ).map((p) => [p.shift.id, p.que])
    ).toEqual([["olvidada", "salida"]]);
  });

  it("para atender: pagar lo que se trabajó antes de cancelar, hasta que esté pago (ADR-0053)", () => {
    const horario = { start_at: "2026-11-20T06:00:00-03:00", end_at: "2026-11-20T11:00:00-03:00" };
    const check_in_at = "2026-11-20T05:58:00-03:00";
    expect(
      pendientesDelComercio(
        [
          turno("falta", "cancelado", { ...horario, check_in_at }),
          turno("pagado", "cancelado", { ...horario, check_in_at, paid_at: HOY }),
          turno("cobrado", "cancelado", { ...horario, check_in_at, worker_confirmed_paid_at: HOY }),
          turno("sinLlegar", "cancelado", horario),
        ],
        AHORA
      ).map((p) => [p.shift.id, p.que])
    ).toEqual([["falta", "pagar"]]);
  });

  it("un borrador cuyo inicio ya pasó no se ofrece para publicar", () => {
    expect(pendientesDelComercio([turno("viejo", "borrador", { start_at: AYER })], AHORA)).toEqual([]);
  });

  it("un asignado sin confirmar no está en marcha", () => {
    const asignado = turno("a", "asignado", { start_at: "2026-11-20T11:00:00-03:00", end_at: "2026-11-20T16:00:00-03:00" });
    expect(enMarchaAhora([asignado], AHORA)).toEqual([]);
  });
});

describe("vaAlRenglonDeCancelados", () => {
  const AHORA = Date.parse("2026-12-27T12:00:00-03:00");
  const s = (extra: Record<string, unknown>) =>
    ({ status: "cancelado", end_at: "2026-12-24T17:00:00-03:00", ...extra }) as unknown as Parameters<typeof vaAlRenglonDeCancelados>[0];

  it("cancelados y no cubiertos van al renglón", () => {
    expect(vaAlRenglonDeCancelados(s({}), AHORA)).toBe(true);
    expect(vaAlRenglonDeCancelados(s({ status: "no_cubierto" }), AHORA)).toBe(true);
    expect(vaAlRenglonDeCancelados(s({ status: "pagado" }), AHORA)).toBe(false);
  });

  it("el que todavía pide algo se queda con su tarjeta", () => {
    const llego = { check_in_at: "2026-12-24T10:00:00-03:00" };
    expect(vaAlRenglonDeCancelados(s(llego), AHORA)).toBe(false);
    expect(vaAlRenglonDeCancelados(s({ ...llego, paid_at: "2026-12-25T10:00:00-03:00" }), AHORA)).toBe(true);
    expect(vaAlRenglonDeCancelados(s({ problem_open: true }), AHORA)).toBe(false);
  });

  it("marcado pagado y la persona dice que no cobró: arriba hasta que confirme", () => {
    const reclamo = {
      check_in_at: "2026-12-24T10:00:00-03:00",
      paid_at: "2026-12-24T18:00:00-03:00",
      worker_reported_unpaid_at: "2026-12-25T10:00:00-03:00",
    };
    expect(vaAlRenglonDeCancelados(s(reclamo), AHORA)).toBe(false);
    expect(vaAlRenglonDeCancelados(s({ ...reclamo, worker_confirmed_paid_at: "2026-12-26T10:00:00-03:00" }), AHORA)).toBe(true);
  });

  it("lo pagado hoy no desaparece debajo del dedo", () => {
    const pagado = { check_in_at: "2026-12-24T10:00:00-03:00", paid_at: "2026-12-27T11:00:00-03:00" };
    expect(vaAlRenglonDeCancelados(s(pagado), AHORA)).toBe(false);
    expect(vaAlRenglonDeCancelados(s(pagado), AHORA + 86_400_000)).toBe(true);
  });
});

describe("en camino antes de las 12 de la noche del domingo", () => {
  const domingo = new Date("2026-11-22T23:30:00-03:00");
  const s = turno("n1", "en_camino", { start_at: "2026-11-23T00:30:00-03:00", end_at: "2026-11-23T04:00:00-03:00" });

  it("cuenta como de hoy y no se repite en «Más adelante»", () => {
    expect(ordenMasAdelante([s], "2026-11-22", domingo)).toEqual([]);
    expect(tituloDelDia([s], null, domingo).cuenta).toBe(1);
  });
});
