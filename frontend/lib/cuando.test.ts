import { describe, expect, it } from "vitest";
import {
  armarCuando,
  correrEntrada,
  correrHora,
  cuantoFalta,
  diaCompleto,
  esDia,
  esFechaYHora,
  FRANJAS,
  franjaDe,
  hoyEnArgentina,
  mesCorto,
  partesDe,
  sumarDias,
} from "@/lib/cuando";

describe("cuándo es", () => {
  it("arma los textos que se guardan, y si sale antes de lo que entra es al día siguiente", () => {
    expect(armarCuando({ dia: "2026-12-31", entra: "20:00", sale: "02:00" })).toEqual({
      inicio: "2026-12-31T20:00",
      fin: "2027-01-01T02:00",
    });
    expect(armarCuando({ dia: "2026-12-31", entra: "11:00", sale: "16:00" }).fin).toBe("2026-12-31T16:00");
    // La misma hora queda el mismo día: la regla del horario lo rechaza.
    expect(armarCuando({ dia: "2026-12-31", entra: "20:00", sale: "20:00" }).fin).toBe("2026-12-31T20:00");
  });

  it("no inventa un horario con las partes a medias", () => {
    expect(armarCuando({ dia: "2026-12-31", entra: "", sale: "02:00" })).toEqual({ inicio: "", fin: "" });
    expect(armarCuando({ dia: "", entra: "20:00", sale: "02:00" })).toEqual({ inicio: "", fin: "" });
    expect(armarCuando({ dia: "2026-12-31", entra: "20:00", sale: "" })).toEqual({ inicio: "2026-12-31T20:00", fin: "" });
  });

  it("lee lo guardado y completa con lo elegido a medias", () => {
    expect(partesDe("2026-12-31T20:00", "2027-01-01T02:00")).toEqual({ dia: "2026-12-31", entra: "20:00", sale: "02:00" });
    expect(partesDe("", "", { dia: "2026-12-31", entra: "", sale: "" }).dia).toBe("2026-12-31");
    expect(partesDe("2026-12-30T18:00", "", { dia: "2026-12-31", entra: "10:00", sale: "23:00" })).toEqual({
      dia: "2026-12-30",
      entra: "18:00",
      sale: "23:00",
    });
  });

  it("corre de a media hora y da la vuelta a la medianoche", () => {
    expect(correrHora("23:30", 30)).toBe("00:00");
    expect(correrHora("00:00", -30)).toBe("23:30");
    expect(correrHora("20:15", 30)).toBe("20:45");
  });

  it("«Mañana», de 8 a 16, es la primera de los horarios de siempre", () => {
    expect(franjaDe("08:00", "16:00")).toBe("manana");
    expect(FRANJAS.map((f) => f.id)).toEqual(["manana", "mediodia", "tarde", "noche"]);
  });

  it("marca la franja sólo si las horas coinciden", () => {
    expect(franjaDe("20:00", "02:00")).toBe("noche");
    expect(franjaDe("20:00", "02:30")).toBeNull();
  });

  it("dice los días en hora de Argentina", () => {
    // 02:00 UTC del 1 de enero todavía es 31 de diciembre en Argentina.
    expect(hoyEnArgentina(new Date("2027-01-01T02:00:00Z"))).toBe("2026-12-31");
    expect(diaCompleto("2026-12-31")).toBe("jueves 31 de diciembre");
    expect(mesCorto("2026-09-05")).toBe("SEP");
    expect(cuantoFalta("2026-12-31", "2026-12-27")).toBe("Faltan 4 días");
    expect(cuantoFalta("2026-12-28", "2026-12-27")).toBe("Mañana");
    expect(cuantoFalta("2026-12-26", "2026-12-27")).toBe("Ya pasó");
  });
});

describe("cuándo es, con datos rotos y en los bordes", () => {
  it("un día o una hora rotos quedan sin elegir y no tiran nada", () => {
    expect(esDia("20277-01-09")).toBe(false);
    expect(esDia("2027-02-30")).toBe(false);
    expect(esFechaYHora("2027-01-09T25:00")).toBe(false);
    expect(diaCompleto("20277-01-09")).toBe("");
    expect(mesCorto("roto")).toBe("");
    expect(cuantoFalta("roto", "2026-12-27")).toBe("");
    expect(correrHora("99:99", 30)).toBe("");
    expect(partesDe("20277-01-09T20:00", "roto", { dia: "x", entra: "y", sale: "02:00" })).toEqual({
      dia: "",
      entra: "",
      sale: "02:00",
    });
    expect(armarCuando({ dia: "20277-01-09", entra: "20:00", sale: "02:00" })).toEqual({ inicio: "", fin: "" });
    expect(sumarDias("9999-12-31", 1)).toBe("");
    expect(armarCuando({ dia: "9999-12-31", entra: "20:00", sale: "02:00" }).fin).toBe("");
  });

  it("«−»/«+» de «Entra» llevan el día al cruzar la medianoche", () => {
    expect(correrEntrada({ dia: "2026-12-31", entra: "00:00", sale: "02:00" }, -30)).toEqual({
      dia: "2026-12-30",
      entra: "23:30",
      sale: "02:00",
    });
    expect(correrEntrada({ dia: "2026-12-31", entra: "23:30", sale: "" }, 30)).toEqual({
      dia: "2027-01-01",
      entra: "00:00",
      sale: "",
    });
    expect(correrEntrada({ dia: "2026-12-31", entra: "20:00", sale: "" }, 30).dia).toBe("2026-12-31");
    expect(correrEntrada({ dia: "", entra: "00:00", sale: "" }, -30)).toEqual({ dia: "", entra: "23:30", sale: "" });
  });
});
