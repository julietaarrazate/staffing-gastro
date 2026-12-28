import { describe, expect, it } from "vitest";
import { alcanceDelEvento, buscandoSinNadie, lineaDeAlcance, sinGenteCerca } from "./alcance";
import type { EventResult, Shift, WorkerSkill } from "./types";

describe("a cuánta gente se le avisó", () => {
  it("dice el número real", () => {
    expect(lineaDeAlcance({ notified_count: 12 })).toBe("Le avisamos a 12 personas cerca.");
    expect(lineaDeAlcance({ notified_count: 1 })).toBe("Le avisamos a 1 persona cerca.");
    expect(sinGenteCerca({ notified_count: 12 })).toBe(false);
  });

  it("con el dato, separa a quien estaba disponible ahora de la gente de la zona (ADR-0059)", () => {
    const linea = (notified_count: number, notified_live_count: number) =>
      lineaDeAlcance({ notified_count, notified_live_count });
    expect(linea(5, 1)).toBe("Le avisamos a 5 personas: 1 disponible ahora y 4 de la zona.");
    expect(linea(7, 3)).toBe("Le avisamos a 7 personas: 3 disponibles ahora y 4 de la zona.");
    // Todas de un solo grupo: se dice cuál, sin «cerca».
    expect(linea(4, 0)).toBe("Le avisamos a 4 personas de la zona.");
    expect(linea(1, 0)).toBe("Le avisamos a 1 persona de la zona.");
    expect(linea(2, 2)).toBe("Le avisamos a 2 personas disponibles ahora.");
    expect(linea(1, 1)).toBe("Le avisamos a 1 persona disponible ahora.");
    // Nunca más disponibles que avisadas, aunque el dato venga mal.
    expect(linea(2, 5)).toBe("Le avisamos a 2 personas disponibles ahora.");
    // Sin nadie, lo de siempre.
    expect(linea(0, 0)).toBe("Todavía no encontramos gente cerca para este turno.");
  });

  it("sin saber cuántas estaban disponibles ahora (turnos de antes), dice sólo el total", () => {
    expect(lineaDeAlcance({ notified_count: 12, notified_live_count: null })).toBe("Le avisamos a 12 personas cerca.");
  });

  it("si no había nadie, lo dice", () => {
    expect(lineaDeAlcance({ notified_count: 0 })).toBe("Todavía no encontramos gente cerca para este turno.");
    expect(sinGenteCerca({ notified_count: 0 })).toBe(true);
  });

  it("sin el dato no afirma nada", () => {
    for (const turno of [{ notified_count: null }, {}, null, undefined]) {
      expect(lineaDeAlcance(turno)).toBeNull();
      expect(sinGenteCerca(turno)).toBe(false);
      expect(buscandoSinNadie(turno)).toBe("todavía nadie se postuló");
    }
  });

  it("en la fila del turno, sigue la frase «Buscando · …»", () => {
    expect(buscandoSinNadie({ notified_count: 0 })).toBe("todavía no encontramos gente cerca");
    expect(buscandoSinNadie({ notified_count: 1 })).toBe("le avisamos a 1 persona y todavía nadie se postuló");
    expect(buscandoSinNadie({ notified_count: 12 })).toBe("le avisamos a 12 personas y todavía nadie se postuló");
  });
});

describe("a cuánta gente se le avisó de un evento", () => {
  const evento = (total: number | null, ...puestos: [WorkerSkill, number | null][]): EventResult => ({
    event_id: "e",
    requested: puestos.length,
    notified_count: total,
    shifts: puestos.map(([position, notified_count]) => ({ position, notified_count }) as Shift),
  });

  it("cuenta personas, no avisos por puesto", () => {
    expect(alcanceDelEvento(evento(14, ["mozo", 12], ["bachero", 5]))).toEqual({
      linea: "Le avisamos a 14 personas cerca.",
      faltan: null,
    });
  });

  it("dice para qué puestos no había nadie", () => {
    expect(alcanceDelEvento(evento(12, ["mozo", 12], ["bachero", 0], ["bachero", 0], ["cajero", 0]))).toEqual({
      linea: "Le avisamos a 12 personas cerca.",
      faltan: "Todavía no encontramos gente cerca para: Bachero/a (2), Cajero/a. Ya le avisamos al equipo de Oído.",
    });
  });

  it("si no había nadie para ninguno, no promete nada", () => {
    expect(alcanceDelEvento(evento(0, ["mozo", 0], ["bachero", 0])).linea).toBe(
      "Todavía no encontramos gente cerca para estos turnos.",
    );
    expect(alcanceDelEvento(evento(0, ["mozo", 0])).linea).toBe("Todavía no encontramos gente cerca para este turno.");
  });

  it("sin el dato no dice nada", () => {
    expect(alcanceDelEvento(evento(null, ["mozo", null]))).toEqual({ linea: null, faltan: null });
  });
});
