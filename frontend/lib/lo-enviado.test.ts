import { renderHook } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { sinLoEnviado, useLoEnviado } from "./lo-enviado";

describe("sinLoEnviado", () => {
  it("vacía el campo si nadie escribió nada mientras salía", () => {
    expect(sinLoEnviado("Llego en 10", "Llego en 10")).toBe("");
  });

  it("deja lo que se escribió mientras el mensaje viajaba", () => {
    expect(sinLoEnviado("Llego en 10 ¿por dónde entro?", "Llego en 10")).toBe("¿por dónde entro?");
  });

  it("compara con el campo sin recortar: el espacio del final también salió", () => {
    expect(sinLoEnviado("Llego en 10 y aviso", "Llego en 10 ")).toBe("y aviso");
  });

  it("no toca nada si la persona cambió lo que ya había mandado", () => {
    expect(sinLoEnviado("Llego en 20", "Llego en 10")).toBe("Llego en 20");
  });

  it("no toca nada si borró todo y escribió otra cosa", () => {
    expect(sinLoEnviado("Perdón, me equivoqué de chat", "Llego en 10")).toBe("Perdón, me equivoqué de chat");
  });

  it("si lo que sigue va pegado a lo enviado es otro mensaje (pegado de una vez): no se quita nada", () => {
    expect(sinLoEnviado("Nos vemos a las 8", "No")).toBe("Nos vemos a las 8");
  });

  it("un salto de línea también separa", () => {
    expect(sinLoEnviado("Ya probé\ny sigue igual", "Ya probé")).toBe("y sigue igual");
  });
});


describe("useLoEnviado", () => {
  it("si lo enviado nunca dejó de estar al principio, se puede quitar", () => {
    const { result } = renderHook(() => useLoEnviado());
    result.current.sale("Voy");
    result.current.cambia("Voy ");
    result.current.cambia("Voy ¿por dónde?");
    expect(result.current.sigueAlPrincipio()).toBe(true);
  });

  it("si la persona lo borró y escribió otra cosa que empieza igual, no se le quita nada", () => {
    const { result } = renderHook(() => useLoEnviado());
    result.current.sale("No");
    result.current.cambia("N");
    result.current.cambia("");
    result.current.cambia("Nos vemos a las 8");
    expect(result.current.sigueAlPrincipio()).toBe(false);
  });

  it("sin un envío en viaje no hay nada que quitar, y cada envío empieza de cero", () => {
    const { result } = renderHook(() => useLoEnviado());
    expect(result.current.sigueAlPrincipio()).toBe(false);
    result.current.sale("Hola");
    result.current.cambia("");
    expect(result.current.sigueAlPrincipio()).toBe(false);
    result.current.sale("Hola");
    expect(result.current.sigueAlPrincipio()).toBe(true);
  });
});
