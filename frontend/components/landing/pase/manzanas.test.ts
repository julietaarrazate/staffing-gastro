import { describe, expect, it } from "vitest";
import { CERCA, LIBRES, MANZANAS } from "./datos";

/** El plano de `Manzanas` y lo que se dice de cada persona y de cada turno son datos distintos: tienen que contar lo mismo. */
describe("el plano de cómo funciona", () => {
  it.each(MANZANAS.map((m, i) => ({ ...m, i })))("las calles de la manzana $i suman las cuadras que dice", ({ i, calles }) => {
    const largo = calles.slice(1).reduce((suma, [x, y], j) => {
      const [dx, dy] = [Math.abs(x - calles[j][0]), Math.abs(y - calles[j][1])];
      // Por la calle: nunca en diagonal.
      expect(Math.min(dx, dy)).toBe(0);
      return suma + dx + dy;
    }, 0);
    expect(largo).toBe(LIBRES[i].cuadras);
    expect(largo).toBe(CERCA[i].cuadras);
  });

  it("cada una sale de una esquina de su manzana y llega a la misma del bar", () => {
    for (const { centro, calles } of MANZANAS) {
      expect(calles[0].map((n, k) => Math.abs(n - centro[k]))).toEqual([0.5, 0.5]);
      expect(calles.at(-1)).toEqual([0.5, 0.5]);
    }
  });
});
