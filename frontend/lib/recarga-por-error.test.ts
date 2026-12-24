import { beforeEach, describe, expect, it } from "vitest";
import {
  CLAVE_RECARGA_POR_ERROR,
  debeReportarError,
  esErrorDeCarga,
  hayVersionDistinta,
  puedeRecargarPorError,
} from "./recarga-por-error";

describe("esErrorDeCarga", () => {
  it.each([
    Object.assign(new Error("Loading chunk 123 failed."), { name: "ChunkLoadError" }),
    new Error("Loading CSS chunk 7 failed."),
    new Error("Failed to load chunk /_next/static/chunks/abc.js from module 42"),
    new TypeError("Failed to fetch dynamically imported module: https://x/_next/static/a.js"),
    new TypeError("Importing a module script failed."),
    new TypeError("error loading dynamically imported module"),
    new Error("Module 843476 was instantiated because it was required from module 1, but the module factory is not available."),
    new TypeError("(0 , l.D) is not a function"), // Chrome y Firefox
    new TypeError("(0,l.D) is not a function. (In '(0,l.D)(J.worker)', '(0,l.D)' is undefined)"), // Safari
  ])("reconoce %s", (error) => {
    expect(esErrorDeCarga(error)).toBe(true);
  });

  it.each([
    new TypeError("Cannot read properties of undefined (reading 'map')"),
    new Error("Failed to fetch"),
    new TypeError("e.map is not a function"),
    null,
    "Loading chunk 1 failed",
  ])("no confunde %s", (error) => {
    expect(esErrorDeCarga(error)).toBe(false);
  });
});

describe("puedeRecargarPorError", () => {
  beforeEach(() => sessionStorage.clear());

  it("la primera vez sí, y deja la marca", () => {
    expect(puedeRecargarPorError(1_000_000)).toBe(true);
    expect(sessionStorage.getItem(CLAVE_RECARGA_POR_ERROR)).toBe("1000000");
  });

  it("no recarga de nuevo enseguida (sin loop si sigue sin conexión)", () => {
    expect(puedeRecargarPorError(1_000_000)).toBe(true);
    expect(puedeRecargarPorError(1_010_000)).toBe(false);
  });

  it("pasado el rato, vuelve a poder", () => {
    expect(puedeRecargarPorError(1_000_000)).toBe(true);
    expect(puedeRecargarPorError(1_031_000)).toBe(true);
  });
});

describe("hayVersionDistinta", () => {
  it("sólo si ambas existen y difieren", () => {
    expect(hayVersionDistinta("a", "b")).toBe(true);
    expect(hayVersionDistinta("a", "a")).toBe(false);
    expect(hayVersionDistinta("", "b")).toBe(false);
    expect(hayVersionDistinta("a", null)).toBe(false);
  });
});

describe("debeReportarError", () => {
  it("un error de una versión vieja que se va a recargar no se reporta (es ruido)", () => {
    expect(debeReportarError({ versionVieja: true, vaARecargar: true })).toBe(false);
  });

  it("un error de la versión actual se reporta siempre, recargue o no", () => {
    expect(debeReportarError({ versionVieja: false, vaARecargar: false })).toBe(true);
    expect(debeReportarError({ versionVieja: false, vaARecargar: true })).toBe(true);
  });

  it("de una versión vieja que no se puede recargar (ya recargó y sigue igual), se reporta", () => {
    expect(debeReportarError({ versionVieja: true, vaARecargar: false })).toBe(true);
  });
});
