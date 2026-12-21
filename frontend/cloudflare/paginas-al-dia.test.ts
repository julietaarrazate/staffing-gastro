// @vitest-environment node
import { describe, expect, it } from "vitest";
import { conPaginasAlDia, esPantallaConCopiaVieja, SIEMPRE_AL_DIA } from "./paginas-al-dia.mjs";

// Lo que manda OpenNext para lo prerenderizado (medido en producción, 2026-12-21).
const DE_OPENNEXT = "s-maxage=31536000, stale-while-revalidate=2592000";

const responder = (tipo: string, cache: string | null, init: ResponseInit = {}) => ({
  fetch: async () => {
    const r = new Response("cuerpo", { ...init, headers: { "Content-Type": tipo, ETag: '"abc"' } });
    if (cache) r.headers.set("Cache-Control", cache);
    return r;
  },
});

const pedir = (handler: { fetch: () => Promise<Response> }, url = "https://www.oido.com.ar/admin/seguridad") =>
  conPaginasAlDia(handler).fetch(new Request(url), {}, {});

describe("esPantallaConCopiaVieja", () => {
  it("reconoce el HTML y el RSC que salen con la regla de lo prerenderizado", () => {
    for (const tipo of ["text/html; charset=utf-8", "text/x-component", "Text/HTML"]) {
      const r = new Response("", { headers: { "Content-Type": tipo, "Cache-Control": DE_OPENNEXT } });
      expect(esPantallaConCopiaVieja(r)).toBe(true);
    }
  });

  it("no toca otros tipos ni las respuestas con otra regla", () => {
    const casos: [string, string | null][] = [
      ["image/jpeg", DE_OPENNEXT],
      ["application/xml", DE_OPENNEXT],
      ["text/plain", DE_OPENNEXT],
      ["text/html", "public, max-age=60"],
      ["text/html", "private, no-cache, no-store, max-age=0, must-revalidate"],
      ["text/html", null],
    ];
    for (const [tipo, cache] of casos) {
      const r = new Response("", { headers: { "Content-Type": tipo } });
      if (cache) r.headers.set("Cache-Control", cache);
      expect(esPantallaConCopiaVieja(r), `${tipo} · ${cache}`).toBe(false);
    }
  });
});

describe("conPaginasAlDia", () => {
  it("la pantalla prerenderizada sale con «consultá siempre» y conserva cuerpo, estado y ETag", async () => {
    const r = await pedir(responder("text/html; charset=utf-8", DE_OPENNEXT));
    expect(r.headers.get("Cache-Control")).toBe(SIEMPRE_AL_DIA);
    expect(r.headers.get("Cache-Control")).not.toMatch(/stale-while-revalidate|s-maxage|no-store/);
    expect(r.headers.get("ETag")).toBe('"abc"');
    expect(r.status).toBe(200);
    expect(await r.text()).toBe("cuerpo");
  });

  it("los datos de la navegación interna (RSC) también", async () => {
    const r = await pedir(responder("text/x-component", DE_OPENNEXT), "https://www.oido.com.ar/admin/seguridad?_rsc=abc");
    expect(r.headers.get("Cache-Control")).toBe(SIEMPRE_AL_DIA);
  });

  it("también con sólo `s-maxage` (lo que manda Next sin OpenNext)", async () => {
    const r = await pedir(responder("text/html", "s-maxage=31536000"));
    expect(r.headers.get("Cache-Control")).toBe(SIEMPRE_AL_DIA);
  });

  it("deja igual la caché corta de `/turno/[id]`, lo dinámico y lo que no es pantalla", async () => {
    expect((await pedir(responder("text/html", "public, max-age=60"))).headers.get("Cache-Control")).toBe("public, max-age=60");
    expect((await pedir(responder("text/html", "no-store"))).headers.get("Cache-Control")).toBe("no-store");
    expect((await pedir(responder("application/xml", DE_OPENNEXT))).headers.get("Cache-Control")).toBe(DE_OPENNEXT);
  });

  it("anda con una pantalla de cabeceras inmutables (no las edita: arma una copia)", async () => {
    const original = new Response("cuerpo", { headers: { "Content-Type": "text/html", "Cache-Control": DE_OPENNEXT } });
    // Como las de una respuesta que viene de `fetch`: escribir en ellas tira.
    const inmutable = () => {
      throw new TypeError("Can't modify immutable headers.");
    };
    Object.defineProperties(original.headers, { set: { value: inmutable }, delete: { value: inmutable } });
    const r = await pedir({ fetch: async () => original });
    expect(r.headers.get("Cache-Control")).toBe(SIEMPRE_AL_DIA);
    expect(original.headers.get("Cache-Control")).toBe(DE_OPENNEXT);
    expect(await r.text()).toBe("cuerpo");
  });

  it("deja pasar tal cual una redirección", async () => {
    const redireccion = Response.redirect("https://www.oido.com.ar/", 308);
    const r = await pedir({ fetch: async () => redireccion });
    expect(r).toBe(redireccion);
  });

  it("no toca un upgrade a WebSocket (status 101 o webSocket)", async () => {
    const ws = { status: 101, headers: new Headers({ "Content-Type": "text/html", "Cache-Control": DE_OPENNEXT }), webSocket: {} };
    const r = await pedir({ fetch: async () => ws as unknown as Response });
    expect(r).toBe(ws);
    expect(ws.headers.get("Cache-Control")).toBe(DE_OPENNEXT);
  });
});
