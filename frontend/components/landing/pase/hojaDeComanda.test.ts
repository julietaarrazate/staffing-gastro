import { describe, expect, it } from "vitest";
import { PEDIDOS, PUESTOS } from "./datos";
import { dibujarHoja } from "./hojaDeComanda";

/** Un lienzo de mentira que anota lo que se escribe y dónde: acá no hay uno de verdad. */
function lienzoQueAnota() {
  const escrito: { texto: string; y: number }[] = [];
  const contexto = new Proxy(
    { measureText: (t: string) => ({ width: t.length * 40 }), fillText: (texto: string, _x: number, y: number) => escrito.push({ texto, y }) } as Record<string, unknown>,
    { get: (o, k) => o[k as string] ?? (() => {}), set: () => true }
  );
  return { escrito, lienzo: { width: 0, height: 0, getContext: () => contexto } as unknown as HTMLCanvasElement };
}
const letras = { texto: "a", mono: "b", papel: "#fff", sello: "#f00" };

describe("lo que imprime la comanda de papel", () => {
  it.each(PUESTOS)("%s: dice el puesto, el día, el horario y el pago, en la hoja larga y en la corta", (puesto) => {
    const { cuando, pago, puesto: impreso } = PEDIDOS[puesto];
    const [, dia, desde, hasta] = cuando.match(/^(.+), de (\d+) a (\d+) h$/)!;
    for (const [lugar, horario] of [[1.26, [desde, "a", hasta]], [0.66, [`${desde} a ${hasta} h`]]] as const) {
      const { escrito, lienzo } = lienzoQueAnota();
      dibujarHoja(lienzo, puesto, lugar, letras);
      const textos = escrito.map((e) => e.texto);
      expect(textos).toEqual(expect.arrayContaining([impreso, dia, pago, ...horario]));
      expect(textos).not.toContain("¡Oído!");
      expect(Math.max(...escrito.map((e) => e.y))).toBeLessThan(lienzo.height);
      dibujarHoja(lienzo, puesto, lugar, letras, 1);
      expect(escrito.map((e) => e.texto)).toContain("¡Oído!");
    }
  });
});
