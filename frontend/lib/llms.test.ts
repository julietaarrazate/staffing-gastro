import { describe, expect, it } from "vitest";
import { textoLlms, textoLlmsCompleto } from "./llms";
import { PAGINAS_FIJAS, PUESTOS_PUBLICOS } from "./paginas-publicas";
import { REDES } from "./redes";

describe("llms.txt", () => {
  const texto = textoLlms();

  it("dice qué es Oído, dónde, que es gratis para quien trabaja y que no es el empleador", () => {
    expect(texto).toMatch(/^# Oído\n\n> /);
    expect(texto).toContain("Ciudad de Buenos Aires (CABA)");
    expect(texto).toContain("No es empleador");
    expect(texto).toContain("gratis para quien trabaja");
    expect(texto).toContain("Muy pronto en toda la Ciudad de Buenos Aires");
    // Las redes son @oidoapp: la presentación dice los otros nombres con que la buscan.
    expect(texto.split("\n")[2]).toContain("también «Oído app», @oidoapp en redes");
    expect(textoLlmsCompleto().split("\n")[2]).toContain("@oidoapp");
  });

  it("lista todas las páginas públicas, los 20 puestos y las redes, siempre con www", () => {
    for (const p of PAGINAS_FIJAS) expect(texto).toContain(`(https://www.oido.com.ar${p.ruta})`);
    for (const p of PUESTOS_PUBLICOS) expect(texto).toContain(`(https://www.oido.com.ar${p.pagina.ruta})`);
    for (const r of REDES) expect(texto).toContain(r.url);
    expect(texto).toContain("https://www.oido.com.ar/llms-full.txt");
    expect(texto).not.toMatch(/https:\/\/oido\.com\.ar|\/historia|\/login/);
  });

  it("trae preguntas frecuentes sin repetir", () => {
    const preguntas = texto.match(/^- \*\*¿[^*]+\*\*/gm) ?? [];
    expect(preguntas.length).toBeGreaterThanOrEqual(8);
    expect(new Set(preguntas).size).toBe(preguntas.length);
    expect(texto).toContain("¿Oído cobra comisión por cada turno?");
  });
});

describe("llms-full.txt", () => {
  it("tiene el contenido propio de cada puesto y de cada página", () => {
    const texto = textoLlmsCompleto();
    for (const p of PUESTOS_PUBLICOS) {
      expect(texto).toContain(`## ${p.pagina.h1}`);
      expect(texto).toContain(p.tareas[0]);
      expect(texto).toContain(p.turno);
    }
    for (const p of PAGINAS_FIJAS) expect(texto).toContain(p.resumen);
    expect(texto).not.toMatch(/\$\s?\d/);
  });
});
