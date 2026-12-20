import { readdirSync, readFileSync, statSync } from "node:fs";
import { join, relative } from "node:path";
import { describe, expect, it } from "vitest";
import { buscarJerga } from "./glosario";
import { pareceFrase, textosVisibles } from "./textos-visibles";

/**
 * Ningún texto que lee la gente usa una palabra del glosario (`glosario.ts`).
 * Los textos en inglés y la jerga se arreglaban a mano y volvían; esta prueba
 * evita la recaída. Criterio: `docs/design-system/voz.md` → «Glosario».
 */

const ROOT = join(__dirname, "..");

/** Carpetas y archivos que no se revisan, con motivo. */
const FUERA = [
  // Legales: se revisan al final, con su propio proceso (versión de términos).
  "app/terminos/",
  "app/privacidad/",
  // El glosario y su lector contienen las palabras a propósito.
  "lib/glosario.ts",
  "lib/textos-visibles.ts",
];

/** Excepciones puntuales: archivo → palabras permitidas ahí, con motivo. */
const EXCEPCIONES_POR_ARCHIVO: Record<string, string[]> = {};

function archivos(dir: string): string[] {
  return readdirSync(dir).flatMap((nombre) => {
    const ruta = join(dir, nombre);
    if (statSync(ruta).isDirectory()) return archivos(ruta);
    return /\.tsx?$/.test(nombre) && !/\.(test|spec)\.tsx?$/.test(nombre) && !/\.d\.ts$/.test(nombre) ? [ruta] : [];
  });
}

describe("glosario: buscarJerga", () => {
  it("encuentra las palabras en cualquier forma y da el reemplazo", () => {
    expect(buscarJerga("Hacé el check-in al llegar")[0]).toMatchObject({ palabra: "check-in" });
    expect(buscarJerga("Check in")).toHaveLength(1);
    expect(buscarJerga("Dress code: negro")[0].reemplazo).toContain("vestimenta");
    expect(buscarJerga("Pago c/u")[0].reemplazo).toContain("por persona");
    expect(buscarJerga("Activá las notificaciones push")).toHaveLength(1);
    expect(buscarJerga("Abrí un ticket")[0].reemplazo).toContain("consulta");
  });

  it("no confunde palabras que sólo contienen la prohibida", () => {
    expect(buscarJerga("Staffya")).toEqual([]);
    expect(buscarJerga("Pushkin y las fichas")).toEqual([]);
    expect(buscarJerga("c/una")).toEqual([]);
    expect(buscarJerga("reviewer")).toEqual([]);
  });

  it("no marca las marcas", () => {
    expect(buscarJerga("Seguir con Google · Mercado Pago · WhatsApp")).toEqual([]);
  });
});

describe("glosario: textosVisibles", () => {
  it("toma el texto JSX, los atributos que se leen y las frases en variables", () => {
    const codigo = `
      import x from "push";
      const TITULO = "Tu feed de turnos";
      export function A() {
        return <div className="flex push-2" aria-label="Abrir ticket">Hacé el check-in<Avatar name={n ?? "Mi staff"} /></div>;
      }`;
    const textos = textosVisibles(codigo, "a.tsx").map((t) => t.texto);
    expect(textos).toEqual(["Tu feed de turnos", "Abrir ticket", "Hacé el check-in", "Mi staff"]);
  });

  it("deja afuera claves, rutas, clases, comparaciones, tipos, imports y comentarios", () => {
    const codigo = `
      "use client";
      import { feed } from "@/lib/feed";
      // un comentario con check-in y feed
      /* otro con dress code */
      type Estado = "check_in" | "no show";
      const MAPA = { "check-in": 1, feed: "/feed" };
      const clases = cn("rounded-xl px-4 push-1", "boton boton-quieto min-h-[40px] shrink-0");
      const base = "boton boton-hondo flex min-h-[48px] w-full items-center";
      if (estado === "check out") hacer();
      switch (estado) { case "no show": break; }
      const url = \`/shifts/\${id}/feed\`;
      const q = \`?status=\${s}\`;
      console.log("token vencido en el feed");
      const sel = 'a[href^="/login"], a[href^="/register"]';
      const p = \`shift_id=\${id}\`;
      localStorage.getItem("ticket abierto");
      export function A() {
        return <a href="/feed" className="text-sm feed" data-tour="feed deck" id="ticket" />;
      }`;
    expect(textosVisibles(codigo, "a.tsx")).toEqual([]);
  });

  it("lee bien los genéricos de un .ts (no los toma por JSX)", () => {
    const codigo = `const get = <T,>(path: string, token?: string) => request<T>(path, { token });`;
    expect(textosVisibles(codigo, "a.ts")).toEqual([]);
  });

  it("pareceFrase: frases sí, identificadores no", () => {
    expect(pareceFrase("Marcar la llegada")).toBe(true);
    expect(pareceFrase("Inicio")).toBe(true);
    expect(pareceFrase("feed")).toBe(false);
    expect(pareceFrase("workerFeed")).toBe(false);
    expect(pareceFrase("WORKER_FEED")).toBe(false);
    expect(pareceFrase("push-activar: …")).toBe(false);
  });
});

describe("glosario en los textos del producto", () => {
  it("ningún texto visible de app/, components/ ni lib/ usa una palabra del glosario", () => {
    const hallazgos: string[] = [];
    const rutas = ["app", "components", "lib"].flatMap((d) => archivos(join(ROOT, d)));
    for (const ruta of rutas) {
      const rel = relative(ROOT, ruta).split("\\").join("/");
      if (FUERA.some((f) => rel === f || rel.startsWith(f))) continue;
      const permitidas = EXCEPCIONES_POR_ARCHIVO[rel] ?? [];
      for (const { texto, linea } of textosVisibles(readFileSync(ruta, "utf8"), rel)) {
        for (const h of buscarJerga(texto)) {
          if (permitidas.includes(h.palabra.toLowerCase())) continue;
          hallazgos.push(`${rel}:${linea} «${h.palabra}» → ${h.reemplazo}  (en: «${texto.slice(0, 80)}»)`);
        }
      }
    }
    expect(hallazgos, `Hay palabras del glosario en textos visibles:\n${hallazgos.join("\n")}`).toEqual([]);
  });
});
