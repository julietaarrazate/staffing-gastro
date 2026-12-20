import { describe, expect, it } from "vitest";
import { mensajeDeErrorDeDictado } from "./use-voice-dictation";

describe("avisos del dictado", () => {
  it("sin voz y otros errores proponen volver a probar o escribir", () => {
    expect(mensajeDeErrorDeDictado("sin_voz")).toMatch(/No te escuchamos.*escribilo/);
    expect(mensajeDeErrorDeDictado("otro", "escribí el pedido")).toMatch(/escribí el pedido/);
  });
});
