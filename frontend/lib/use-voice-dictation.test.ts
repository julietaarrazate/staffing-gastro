import { describe, expect, it } from "vitest";
import { MENSAJE_SIN_DICTADO, mensajeDeErrorDeDictado } from "./use-voice-dictation";

describe("avisos del dictado", () => {
  it("con el permiso denegado dice dónde habilitarlo", () => {
    const m = mensajeDeErrorDeDictado("permiso");
    expect(m).toContain("candado");
    expect(m).toContain("Micrófono");
    expect(m).toContain("Permitir");
  });
  it("sin soporte propone escribir o probar con Chrome", () => {
    expect(MENSAJE_SIN_DICTADO).toMatch(/escribilo/);
    expect(MENSAJE_SIN_DICTADO).toMatch(/Chrome/);
  });
});
