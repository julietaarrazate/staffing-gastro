import { describe, expect, it } from "vitest";
import {
  avisoDeCierre,
  cuantasOtras,
  detalleDeLaSesion,
  haceCuanto,
  preguntaDeCierre,
  sesionesDe,
  type SesionAbierta,
} from "./sesiones";

const AHORA = new Date("2026-12-19T15:00:00Z");

const sesion = (parcial: Partial<SesionAbierta>): SesionAbierta => ({
  id: "s1",
  device: "Chrome en Android",
  started_at: "2026-12-12T13:00:00Z",
  last_used_at: "2026-12-19T12:00:00Z",
  current: false,
  ...parcial,
});

describe("haceCuanto", () => {
  it.each([
    ["2026-12-19T14:59:40Z", "recién"],
    ["2026-12-19T14:40:00Z", "hace 20 min"],
    ["2026-12-19T12:00:00Z", "hace 3 h"],
    ["2026-12-18T12:00:00Z", "ayer"],
    ["2026-12-14T12:00:00Z", "hace 5 días"],
    ["2026-11-12T12:00:00Z", "el 12 nov"],
    // Un reloj del dispositivo atrasado no da tiempos negativos.
    ["2026-12-19T15:05:00Z", "recién"],
    ["no es una fecha", ""],
  ])("%s → %s", (iso, esperado) => {
    expect(haceCuanto(iso, AHORA)).toBe(esperado);
  });
});

describe("detalleDeLaSesion", () => {
  it("la de este dispositivo lo dice, sin «última actividad»", () => {
    expect(detalleDeLaSesion(sesion({ current: true }), AHORA)).toBe(
      "Este dispositivo · Abierta el 12 dic"
    );
  });

  it("las demás dicen cuándo se usaron por última vez", () => {
    expect(detalleDeLaSesion(sesion({}), AHORA)).toBe(
      "Última actividad: hace 3 h · Abierta el 12 dic"
    );
  });

  it("el día es el de Argentina, no el de UTC", () => {
    // 01:30 UTC del 13 son las 22:30 del 12 en Argentina.
    expect(
      detalleDeLaSesion(sesion({ current: true, started_at: "2026-12-13T01:30:00Z" }), AHORA)
    ).toBe("Este dispositivo · Abierta el 12 dic");
  });

  it("sin fechas no inventa nada", () => {
    expect(detalleDeLaSesion(sesion({ started_at: null, last_used_at: null }), AHORA)).toBe("");
  });
});

describe("lo que se pregunta y se avisa", () => {
  it("cuenta las que no son la de este dispositivo", () => {
    expect(cuantasOtras([sesion({ current: true }), sesion({ id: "s2" }), sesion({ id: "s3" })])).toBe(2);
  });

  it("la pregunta nombra uno o varios dispositivos", () => {
    expect(preguntaDeCierre(1)).toContain("en el otro dispositivo");
    expect(preguntaDeCierre(3)).toContain("en los otros 3 dispositivos");
  });

  it("el aviso concuerda en número", () => {
    expect(avisoDeCierre(1)).toBe("Listo: se cerró 1 sesión.");
    expect(avisoDeCierre(2)).toBe("Listo: se cerraron 2 sesiones.");
    expect(avisoDeCierre(0)).toBe("No había otras sesiones abiertas.");
  });
});

describe("sesionesDe", () => {
  it("una respuesta que no trae la lista es ninguna sesión", () => {
    expect(sesionesDe([])).toEqual([]);
    expect(sesionesDe(null)).toEqual([]);
    expect(sesionesDe({ sessions: [sesion({})] })).toHaveLength(1);
  });
});
