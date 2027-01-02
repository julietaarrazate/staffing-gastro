import { describe, expect, it } from "vitest";
import { camposDelSupuesto, conflictosDelTexto } from "./conflictos-turno";
import type { CampoTurno } from "./borrador-turno";

const tocados = new Set<CampoTurno>(["dia", "startAt", "payAmount"]);

describe("conflictosDelTexto", () => {
  it("sólo lo tocado que llega distinto", () => {
    expect(
      conflictosDelTexto(
        { dia: "2027-01-05", startAt: "20:00", payAmount: "45000", endAt: "02:00" },
        { dia: "2027-01-02", startAt: "20:00", payAmount: "50000", endAt: "03:00" },
        tocados,
        ["Entendí el sábado 02/01"]
      )
    ).toEqual([
      { campo: "dia", nuevo: "2027-01-02", notas: ["Entendí el sábado 02/01"] },
      { campo: "payAmount", nuevo: "50000", notas: [] },
    ]);
  });

  it("un día que puso el servidor porque el texto no lo dijo no es conflicto", () => {
    expect(
      conflictosDelTexto({ dia: "2027-01-05" }, { dia: "2027-01-02" }, tocados, ["No dijiste el día: lo tomé para hoy"])
    ).toEqual([]);
  });
});

describe("camposDelSupuesto", () => {
  it("reconoce de qué dato habla", () => {
    expect(camposDelSupuesto("Supuse que es este sábado")).toEqual(["dia"]);
    expect(camposDelSupuesto('Entendí 18:00 (dijiste "a las 6")')).toEqual(["startAt"]);
    expect(camposDelSupuesto("Calculé el fin: 01:00 del día siguiente (6 horas)")).toEqual(["endAt"]);
    expect(camposDelSupuesto("Copié tu turno de Mozo del viernes 25/12")).toEqual([]);
  });
});
