import { describe, expect, it } from "vitest";
import {
  claveDeVista,
  claveDiaArgentina,
  diaCortoArgentina,
  diaEnPalabras,
  fechaCorta,
  rotuloSemana,
  semanaArgentina,
  semanasHasta,
  turnosPorDia,
} from "./semana";

describe("semanaArgentina", () => {
  it("va de lunes a domingo y marca hoy", () => {
    // Jueves 19/11/2026, 15:00 en Argentina.
    const semana = semanaArgentina(new Date("2026-11-19T18:00:00Z"));
    expect(semana.map((d) => `${d.corto} ${d.numero}`)).toEqual([
      "lun 16", "mar 17", "mié 18", "jue 19", "vie 20", "sáb 21", "dom 22",
    ]);
    expect(semana.filter((d) => d.esHoy).map((d) => d.clave)).toEqual(["2026-11-19"]);
  });

  it("usa el día de Argentina, no el de UTC (domingo 23:30 sigue siendo domingo)", () => {
    // Lunes 02:30 UTC = domingo 23:30 en Argentina.
    const semana = semanaArgentina(new Date("2026-11-23T02:30:00Z"));
    expect(semana[6]).toMatchObject({ clave: "2026-11-22", esHoy: true });
    expect(semana[0].clave).toBe("2026-11-16");
  });

  it("cruza de mes", () => {
    const semana = semanaArgentina(new Date("2026-12-01T15:00:00Z"));
    expect(semana.map((d) => d.numero)).toEqual([30, 1, 2, 3, 4, 5, 6]);
  });
});

describe("el día de un turno", () => {
  it("un turno de las 23:00 de Argentina cae en su día, no en el siguiente de UTC", () => {
    expect(claveDiaArgentina("2026-11-22T02:00:00Z")).toBe("2026-11-21");
    expect(diaCortoArgentina("2026-11-22T02:00:00Z")).toEqual({ corto: "sáb", numero: 21 });
  });
});

describe("semanas corridas", () => {
  const AHORA = new Date("2026-11-19T18:00:00Z"); // jueves 19/11/2026 15:00 en Argentina

  it("el offset corre de a siete días y siempre arranca en lunes", () => {
    expect(semanaArgentina(AHORA, 1).map((d) => d.numero)).toEqual([23, 24, 25, 26, 27, 28, 29]);
    expect(semanaArgentina(AHORA, -1).map((d) => d.numero)).toEqual([9, 10, 11, 12, 13, 14, 15]);
    for (const k of [-6, -1, 0, 1, 7]) expect(semanaArgentina(AHORA, k)[0].corto).toBe("lun");
  });

  it("hoy sólo está marcado en la semana de hoy", () => {
    expect(semanaArgentina(AHORA, 1).some((d) => d.esHoy)).toBe(false);
    expect(semanaArgentina(AHORA, 0).filter((d) => d.esHoy)).toHaveLength(1);
  });

  it("cruza de mes yendo para adelante y para atrás", () => {
    expect(semanaArgentina(AHORA, 2).map((d) => `${d.numero}/${d.clave.slice(5, 7)}`)).toEqual([
      "30/11", "1/12", "2/12", "3/12", "4/12", "5/12", "6/12",
    ]);
    expect(semanaArgentina(new Date("2026-12-03T15:00:00Z"), -1).map((d) => d.clave)).toEqual([
      "2026-11-23", "2026-11-24", "2026-11-25", "2026-11-26", "2026-11-27", "2026-11-28", "2026-11-29",
    ]);
  });

  it("cruza de año: la semana del 28 dic al 3 ene, con febrero bisiesto aparte", () => {
    const fin = semanaArgentina(new Date("2026-12-30T15:00:00Z"));
    expect(fin.map((d) => d.clave)).toEqual([
      "2026-12-28", "2026-12-29", "2026-12-30", "2026-12-31", "2027-01-01", "2027-01-02", "2027-01-03",
    ]);
    expect(rotuloSemana(fin)).toBe("28 dic – 3 ene");
    expect(semanaArgentina(new Date("2027-01-05T15:00:00Z"), -1)[6].clave).toBe("2027-01-03");
    // 2028 es bisiesto: el 29 de febrero existe.
    expect(semanaArgentina(new Date("2028-02-28T15:00:00Z")).map((d) => d.clave)).toContain("2028-02-29");
  });

  it("el lunes es el primer día aunque hoy sea domingo", () => {
    const semana = semanaArgentina(new Date("2026-11-22T15:00:00Z")); // domingo
    expect(semana[0]).toMatchObject({ clave: "2026-11-16", corto: "lun", esHoy: false });
    expect(semana[6]).toMatchObject({ clave: "2026-11-22", corto: "dom", esHoy: true });
  });

  it("cerca de la medianoche manda la hora de Argentina (UTC-3), no la de UTC", () => {
    // Sábado 21/11 23:59 ART = domingo 22 02:59 UTC.
    expect(semanaArgentina(new Date("2026-11-22T02:59:00Z")).find((d) => d.esHoy)?.clave).toBe("2026-11-21");
    // Un minuto después ya es domingo 22 en Argentina.
    expect(semanaArgentina(new Date("2026-11-22T03:00:00Z")).find((d) => d.esHoy)?.clave).toBe("2026-11-22");
    // Domingo 22 23:59 ART: sigue siendo la semana del 16; a las 00:00 ART del lunes, la del 23.
    expect(semanaArgentina(new Date("2026-11-23T02:59:00Z"))[0].clave).toBe("2026-11-16");
    expect(semanaArgentina(new Date("2026-11-23T03:00:00Z"))[0].clave).toBe("2026-11-23");
  });
});

describe("rotuloSemana, fechaCorta y diaEnPalabras", () => {
  it("rotula la semana, con o sin cambio de mes", () => {
    expect(rotuloSemana(semanaArgentina(new Date("2026-11-19T18:00:00Z")))).toBe("16 – 22 nov");
    expect(rotuloSemana(semanaArgentina(new Date("2026-12-01T15:00:00Z")))).toBe("30 nov – 6 dic");
  });
  it("da la fecha corta y el día en palabras", () => {
    expect(fechaCorta("2026-11-23")).toBe("lun 23 nov");
    expect(fechaCorta("2027-01-01")).toBe("vie 1 ene");
    expect(diaEnPalabras("2026-11-17")).toBe("martes 17");
    expect(diaEnPalabras("2026-11-22")).toBe("domingo 22");
  });
});

describe("semanasHasta", () => {
  const AHORA = new Date("2026-11-19T18:00:00Z");
  it("cuenta semanas de lunes a lunes", () => {
    expect(semanasHasta("2026-11-16", AHORA)).toBe(0);
    expect(semanasHasta("2026-11-22", AHORA)).toBe(0);
    expect(semanasHasta("2026-11-23", AHORA)).toBe(1);
    expect(semanasHasta("2026-11-15", AHORA)).toBe(-1);
    expect(semanasHasta("2027-01-04", AHORA)).toBe(7);
  });
  it("usa el día de Argentina de `ahora`: el domingo 23:59 todavía es la semana vieja", () => {
    expect(semanasHasta("2026-11-23", new Date("2026-11-23T02:59:00Z"))).toBe(1);
    expect(semanasHasta("2026-11-23", new Date("2026-11-23T03:00:00Z"))).toBe(0);
  });
  it("concuerda con semanaArgentina", () => {
    for (const k of [-3, 0, 2, 5]) {
      const dias = semanaArgentina(AHORA, k);
      for (const d of dias) expect(semanasHasta(d.clave, AHORA)).toBe(k);
    }
  });
});

describe("turnosPorDia", () => {
  it("cuenta los turnos de cada día", () => {
    const m = turnosPorDia(["2026-11-18", "2026-11-18", "2026-11-20"]);
    expect(m.get("2026-11-18")).toBe(2);
    expect(m.get("2026-11-20")).toBe(1);
    expect(m.get("2026-11-19")).toBeUndefined();
  });
});

describe("claveDeVista", () => {
  const turno = { start_at: "2026-11-22T21:00:00-03:00", end_at: "2026-11-23T03:00:00-03:00" };
  it("un turno en curso que cruzó la medianoche se muestra hoy", () => {
    expect(claveDeVista(turno, new Date("2026-11-23T01:00:00-03:00"))).toBe("2026-11-23");
  });
  it("antes de empezar y después de terminar, el día de su inicio", () => {
    expect(claveDeVista(turno, new Date("2026-11-22T20:00:00-03:00"))).toBe("2026-11-22");
    expect(claveDeVista(turno, new Date("2026-11-23T03:00:00-03:00"))).toBe("2026-11-22");
  });
  it("en curso el mismo día de su inicio: ese día", () => {
    expect(claveDeVista(turno, new Date("2026-11-22T22:00:00-03:00"))).toBe("2026-11-22");
  });
  it("sin fin conocido, el día de su inicio", () => {
    expect(claveDeVista({ start_at: turno.start_at, end_at: null }, new Date("2026-11-23T01:00:00-03:00"))).toBe("2026-11-22");
  });

  // El domingo 22 a la noche, visto desde la semana que sigue (lunes 23 a domingo 29).
  const lunes = new Date("2026-11-23T10:00:00-03:00");
  const miercoles = new Date("2026-11-25T10:00:00-03:00");
  it("de la semana pasada, terminado y sin cerrar ni pagar: se muestra hoy", () => {
    for (const status of ["confirmado", "check_in", "trabajando", "check_out", "finalizado"]) {
      expect(claveDeVista({ ...turno, status }, lunes), status).toBe("2026-11-23");
      expect(claveDeVista({ ...turno, status }, miercoles), status).toBe("2026-11-25");
    }
  });
  it("de la semana pasada y pagado hoy: sigue hoy; pagado otro día, vuelve a su día", () => {
    const pagado = { ...turno, status: "pagado", paid_at: "2026-11-23T09:30:00-03:00" };
    expect(claveDeVista(pagado, lunes)).toBe("2026-11-23");
    expect(claveDeVista(pagado, miercoles)).toBe("2026-11-22");
    expect(claveDeVista({ ...turno, status: "pagado", paid_at: null }, lunes)).toBe("2026-11-22");
  });
  it("de la semana pasada y ya resuelto (cancelado, sin cubrir, sin nadie): su día", () => {
    for (const status of ["cancelado", "no_cubierto", "publicado", "buscando_personal", "borrador"]) {
      expect(claveDeVista({ ...turno, status }, lunes), status).toBe("2026-11-22");
    }
  });
  it("cancelado con la persona ya en el local: se muestra hoy mientras falte pagarle lo que trabajó (ADR-0053)", () => {
    const cancelado = { ...turno, status: "cancelado", check_in_at: "2026-11-22T20:58:00-03:00" };
    expect(claveDeVista(cancelado, lunes)).toBe("2026-11-23");
    expect(claveDeVista({ ...cancelado, worker_reported_unpaid_at: "2026-11-24T10:00:00-03:00" }, miercoles)).toBe("2026-11-25");
    // Resuelto hoy, sigue a la vista; otro día, vuelve al suyo.
    for (const resuelto of ["paid_at", "worker_confirmed_paid_at"]) {
      const listo = { ...cancelado, [resuelto]: "2026-11-23T09:30:00-03:00" };
      expect(claveDeVista(listo, lunes), resuelto).toBe("2026-11-23");
      expect(claveDeVista(listo, miercoles), resuelto).toBe("2026-11-22");
    }
  });
  it("de esta semana, terminado y sin pagar: se queda en su día", () => {
    const martes = { start_at: "2026-11-24T12:00:00-03:00", end_at: "2026-11-24T16:00:00-03:00", status: "finalizado" };
    expect(claveDeVista(martes, miercoles)).toBe("2026-11-24");
  });
  it("domingo 23:30, el turno del lunes 00:30: con alguien en camino o ya ahí se muestra hoy", () => {
    const domingo = new Date("2026-11-22T23:30:00-03:00");
    const lunesTemprano = { start_at: "2026-11-23T00:30:00-03:00", end_at: "2026-11-23T04:00:00-03:00" };
    expect(claveDeVista({ ...lunesTemprano, status: "confirmado" }, domingo)).toBe("2026-11-23");
    for (const salio of [
      { status: "en_camino" },
      { status: "check_in" },
      { status: "confirmado", en_route_at: "2026-11-22T23:10:00-03:00" },
      { status: "confirmado", arrival_reported_at: "2026-11-22T23:20:00-03:00" },
    ]) {
      expect(claveDeVista({ ...lunesTemprano, ...salio }, domingo), JSON.stringify(salio)).toBe("2026-11-22");
    }
  });
  it("sin estado (un turno guardado o una postulación): el día de su inicio", () => {
    expect(claveDeVista(turno, lunes)).toBe("2026-11-22");
  });
});
