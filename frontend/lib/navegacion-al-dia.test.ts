import { describe, expect, it, vi } from "vitest";
import { conNavegacionAlDia, instalarNavegacionAlDia } from "./navegacion-al-dia";

describe("conNavegacionAlDia", () => {
  it.each<HeadersInit>([{ rsc: "1" }, { RSC: "1" }, new Headers({ rsc: "1" })])(
    "un dato de navegación pregunta siempre al servidor",
    (headers) => {
      expect(conNavegacionAlDia({ headers, priority: "low" })).toEqual({ headers, priority: "low", cache: "no-cache" });
    },
  );

  it("no toca los demás pedidos ni una regla puesta a mano", () => {
    const api = { headers: { "Content-Type": "application/json" } };
    const propia: RequestInit = { headers: { rsc: "1" }, cache: "no-store" };
    expect(conNavegacionAlDia(api)).toBe(api);
    expect(conNavegacionAlDia(propia)).toBe(propia);
    expect(conNavegacionAlDia(undefined)).toBeUndefined();
  });
});

describe("instalarNavegacionAlDia", () => {
  it("envuelve el fetch de la ventana y devuelve su respuesta", async () => {
    const respuesta = new Response("ok");
    const original = vi.fn().mockResolvedValue(respuesta);
    const ventana = { fetch: original as unknown as typeof fetch };
    instalarNavegacionAlDia(ventana);
    await expect(ventana.fetch("/admin?_rsc=x", { headers: { rsc: "1" } })).resolves.toBe(respuesta);
    expect(original).toHaveBeenCalledWith("/admin?_rsc=x", { headers: { rsc: "1" }, cache: "no-cache" });
  });
});
