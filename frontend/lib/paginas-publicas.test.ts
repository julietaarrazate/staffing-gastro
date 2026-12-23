import { describe, expect, it } from "vitest";
import { X_IMAGE_URL } from "@/lib/og";
import { WORKER_SKILLS } from "@/lib/types";
import {
  ALTA_LOCAL,
  ALTA_TRABAJO,
  PAGINAS_FIJAS,
  PUESTOS_PUBLICOS,
  TODAS_LAS_PAGINAS,
  metadataDe,
  migas,
  preguntasFrecuentes,
  puestoPorSlug,
  servicioDePuesto,
  BUENOS_AIRES,
  COMO_FUNCIONA,
  CONTENIDO_ACTUALIZADO,
  PARA_COMERCIOS,
  listaDePuestos,
  puestosDelGrupo,
} from "./paginas-publicas";
import { PREGUNTAS } from "@/components/landing/preguntas";
import { organizacionOido } from "./seo";

const textoDe = (p: (typeof TODAS_LAS_PAGINAS)[number]) =>
  [p.titulo, p.descripcion, p.h1, p.bajada, p.resumen, p.principal.label, ...p.preguntas.flatMap((q) => [q.pregunta, q.respuesta])].join(" ");

const contenidoDe = (p: (typeof PUESTOS_PUBLICOS)[number]) => [...p.tareas, ...p.piden, p.turno, p.pregunta.pregunta, p.pregunta.respuesta];

describe("páginas públicas", () => {
  it("hay una página por cada puesto de la app, con dirección única", () => {
    expect(PUESTOS_PUBLICOS.map((p) => p.skill)).toEqual([...WORKER_SKILLS]);
    const rutas = TODAS_LAS_PAGINAS.map((p) => p.ruta);
    expect(new Set(rutas).size).toBe(rutas.length);
    for (const p of PUESTOS_PUBLICOS) expect(p.slug).toMatch(/^[a-z]+(-[a-z]+)*$/);
  });

  it("títulos y descripciones entran en el resultado de Google", () => {
    for (const p of TODAS_LAS_PAGINAS) {
      expect(p.titulo.length, p.titulo).toBeLessThanOrEqual(60);
      expect(p.descripcion.length, p.descripcion).toBeLessThanOrEqual(160);
      expect(p.descripcion.length, p.descripcion).toBeGreaterThanOrEqual(70);
    }
  });

  it("los títulos y las descripciones no se repiten entre páginas", () => {
    const titulos = TODAS_LAS_PAGINAS.map((p) => p.titulo);
    const descripciones = TODAS_LAS_PAGINAS.map((p) => p.descripcion);
    expect(new Set(titulos).size).toBe(titulos.length);
    expect(new Set(descripciones).size).toBe(descripciones.length);
  });

  // El local «contrata» y se puede aclarar que Oído no es una agencia de
  // empleo; lo que nunca va es Oído contratando o mandando gente (Abril,
  // 2026-12-17).
  it("ningún texto presenta a Oído como agencia o empleador, ni muestra montos ni cantidades", () => {
    for (const p of TODAS_LAS_PAGINAS) {
      const puesto = PUESTOS_PUBLICOS.find((x) => x.pagina === p);
      const t = [textoDe(p), ...(puesto ? contenidoDe(puesto) : [])].join(" ").toLowerCase();
      // Sin cifras salvo los 20 puestos: ni sueldos, ni usuarios, ni minutos.
      expect(t.replace(/\b20 (puestos|perfiles)/g, ""), p.ruta).not.toMatch(/\d/);
      expect(t, p.ruta).not.toMatch(/contratamos|te contratamos|oído contrata|te mandamos|enviamos personal|\$\s?\d/);
      expect(t.replace(/agencia de empleo/g, ""), p.ruta).not.toMatch(/empleo\b/);
    }
  });

  it("los botones llevan al alta con el rol que corresponde", () => {
    for (const p of TODAS_LAS_PAGINAS) {
      expect([ALTA_LOCAL, ALTA_TRABAJO]).toContain(p.principal.href);
      if (p.secundario) expect([ALTA_LOCAL, ALTA_TRABAJO]).toContain(p.secundario.href);
    }
    // Los puestos hablan primero con quien trabaja (la beta capta trabajadores
    // primero) y ofrecen el alta del local como segunda salida.
    for (const p of PUESTOS_PUBLICOS) {
      expect(p.pagina.principal.href).toBe(ALTA_TRABAJO);
      expect(p.pagina.secundario?.href).toBe(ALTA_LOCAL);
    }
  });

  it("cada página abre con una respuesta directa que dice dónde (CABA) y cuánto cuesta", () => {
    for (const p of TODAS_LAS_PAGINAS) {
      expect(p.resumen, p.ruta).toMatch(/Ciudad (Autónoma )?de Buenos Aires/);
      expect(p.resumen, p.ruta).toMatch(/gratis|comisión/);
      expect(p.resumen.length, p.ruta).toBeLessThanOrEqual(300);
    }
  });

  // Antes las 20 eran la misma plantilla con otro nombre (contenido pobre).
  it("cada puesto tiene contenido propio, que no se repite en otro puesto", () => {
    const vistos = new Map<string, string>();
    for (const p of PUESTOS_PUBLICOS) {
      expect(p.tareas.length, p.slug).toBeGreaterThanOrEqual(3);
      expect(p.piden.length, p.slug).toBeGreaterThanOrEqual(3);
      for (const t of [...p.tareas, p.turno, p.pregunta.pregunta]) {
        expect(vistos.get(t), `${p.slug} repite «${t}» de ${vistos.get(t)}`).toBeUndefined();
        vistos.set(t, p.slug);
      }
      expect(p.pagina.preguntas[0]).toEqual(p.pregunta);
    }
  });

  it("los puestos enlazan a los otros de su grupo, y la lista de puestos va como ItemList", () => {
    const mozo = puestoPorSlug("mozo")!;
    const otros = puestosDelGrupo(mozo).map((p) => p.slug);
    expect(otros).not.toContain("mozo");
    expect(otros).toContain("runner");
    expect(otros.every((s) => puestoPorSlug(s)?.grupo === "Salón")).toBe(true);
    const lista = listaDePuestos() as { itemListElement: { position: number; url: string }[] };
    expect(lista.itemListElement).toHaveLength(PUESTOS_PUBLICOS.length);
    expect(lista.itemListElement[0]).toMatchObject({ position: 1, url: "https://www.oido.com.ar/puestos/mozo" });
  });

  it("la fecha del contenido es una fecha real y no del futuro", () => {
    expect(CONTENIDO_ACTUALIZADO).toMatch(/^\d{4}-\d{2}-\d{2}$/);
    expect(new Date(CONTENIDO_ACTUALIZADO).getTime()).toBeLessThanOrEqual(Date.now());
  });

  it("cada página fija salvo la lista de puestos tiene preguntas frecuentes", () => {
    for (const p of PAGINAS_FIJAS.filter((x) => x.ruta !== "/puestos")) expect(p.preguntas.length, p.ruta).toBeGreaterThan(0);
  });

  it("«¿Oído ya está disponible?» abre Cómo funciona y Para locales, igual que en la portada", () => {
    expect(PREGUNTAS[0].pregunta).toBe("¿Oído ya está disponible?");
    for (const p of [COMO_FUNCIONA, PARA_COMERCIOS]) expect(p.preguntas[0], p.ruta).toEqual(PREGUNTAS[0]);
  });

  it("fuera de CABA: se responde en positivo", () => {
    const fuera = BUENOS_AIRES.preguntas.find((q) => q.pregunta === "¿Oído funciona fuera de CABA?");
    expect(fuera?.respuesta).toBe("Por el momento, la operación está concentrada en la Ciudad de Buenos Aires.");
  });

  it("cada puesto tiene su Service: Oído como proveedor (la Organization de la portada), sin precio ni oferta de trabajo", () => {
    for (const p of PUESTOS_PUBLICOS) {
      const s = servicioDePuesto(p) as { provider: Record<string, unknown> } & Record<string, unknown>;
      expect(s).toMatchObject({
        "@type": "Service",
        serviceType: p.nombre,
        url: `https://www.oido.com.ar/puestos/${p.slug}`,
        areaServed: { "@type": "City", name: "Ciudad Autónoma de Buenos Aires" },
      });
      expect(s.provider["@id"]).toBe(organizacionOido()["@id"]);
      expect(JSON.stringify(s)).not.toMatch(/JobPosting|offers|price|EmploymentAgency|contrat|empleo/i);
    }
  });

  it("metadataDe: título absoluto, canónica propia y vista previa con imagen", () => {
    const m = metadataDe(PUESTOS_PUBLICOS[0].pagina);
    expect(m.title).toEqual({ absolute: "Trabajo de mozo por turno en CABA | Oído" });
    expect(m.alternates?.canonical).toBe("/puestos/mozo");
    expect((m.openGraph as { images?: unknown[] }).images?.length).toBeGreaterThan(0);
    // Sin la suya, X usa la cuadrada de WhatsApp y la recorta.
    expect((m.twitter as { images?: { url: string }[] }).images?.[0].url).toBe(X_IMAGE_URL);
  });

  it("el título de un puesto dice la búsqueda de quien trabaja y dónde", () => {
    expect(puestoPorSlug("maestranza-y-limpieza")?.pagina.titulo).toBe("Trabajo en maestranza y limpieza por turno en CABA | Oído");
    expect(puestoPorSlug("personal-de-eventos")?.pagina.h1).toBe("Personal de eventos por turno en CABA");
    expect(puestoPorSlug("no-existe")).toBeUndefined();
  });

  it("datos estructurados: preguntas y migas", () => {
    expect(preguntasFrecuentes([])).toBeNull();
    const faq = preguntasFrecuentes([{ pregunta: "¿A?", respuesta: "B." }]) as { mainEntity: unknown[] };
    expect(faq.mainEntity).toEqual([{ "@type": "Question", name: "¿A?", acceptedAnswer: { "@type": "Answer", text: "B." } }]);
    const m = migas("https://x.ar", [{ nombre: "Puestos", ruta: "/puestos" }]) as { itemListElement: { item: string; position: number }[] };
    expect(m.itemListElement.map((i) => [i.position, i.item])).toEqual([
      [1, "https://x.ar"],
      [2, "https://x.ar/puestos"],
    ]);
  });
});
