import { describe, expect, it } from "vitest";
import { sectorDelPuesto, trabajanPorSector } from "./sector-del-puesto";
import { SKILL_LABELS } from "./types";

const de = (sector: string) => Object.keys(SKILL_LABELS).filter((p) => sectorDelPuesto(p) === sector).sort();

describe("sectorDelPuesto", () => {
  it("reparte los veinte oficios en salón, cocina y barra", () => {
    expect(de("salon")).toEqual(
      ["cajero", "encargado_salon", "maestranza", "mozo", "personal_eventos", "personal_salon", "recepcionista", "runner"]
    );
    expect(de("cocina")).toEqual(
      ["ayudante_cocina", "bachero", "cocinero", "panadero", "parrillero", "pastelero", "pizzero", "sushiman"]
    );
    expect(de("barra")).toEqual(["ayudante_barra", "barista", "bartender", "sommelier"]);
  });

  it("un oficio que no está en la tabla, o ninguno, no tiene sector", () => {
    expect(sectorDelPuesto("florista")).toBeNull();
    expect(sectorDelPuesto("toString")).toBeNull();
    expect(sectorDelPuesto(null)).toBeNull();
    expect(sectorDelPuesto(undefined)).toBeNull();
  });
});

describe("trabajanPorSector", () => {
  it("suma por sector y manda al gris los sin oficio y los desconocidos", () => {
    expect(trabajanPorSector({ mozo: 30, runner: 4, cocinero: 22, bartender: 14, florista: 1 }, 3)).toEqual({
      salon: 34,
      cocina: 22,
      barra: 14,
      gris: 4,
      desconocidos: 1,
    });
  });

  it("sin nadie, todo en cero", () => {
    expect(trabajanPorSector({})).toEqual({ salon: 0, cocina: 0, barra: 0, gris: 0, desconocidos: 0 });
  });
});
