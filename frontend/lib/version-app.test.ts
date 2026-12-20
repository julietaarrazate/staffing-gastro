import { afterEach, describe, expect, it, vi } from "vitest";
import {
  CLAVE_RECARGADO,
  debeRecargar,
  marcarRecargadoPor,
  pedirVersionRemota,
} from "./version-app";

describe("debeRecargar", () => {
  it("no recarga si las versiones son iguales", () => {
    expect(debeRecargar({ local: "a", remota: "a", yaRecargadoPor: null })).toBe(false);
  });
  it("recarga si difieren", () => {
    expect(debeRecargar({ local: "a", remota: "b", yaRecargadoPor: null })).toBe(true);
  });
  it("no recarga dos veces por la misma versión", () => {
    expect(debeRecargar({ local: "a", remota: "b", yaRecargadoPor: "b" })).toBe(false);
  });
  it("recarga si salió otra versión distinta a la ya recargada", () => {
    expect(debeRecargar({ local: "a", remota: "c", yaRecargadoPor: "b" })).toBe(true);
  });
  it("no recarga sin versión local o remota", () => {
    expect(debeRecargar({ local: "", remota: "b", yaRecargadoPor: null })).toBe(false);
    expect(debeRecargar({ local: "a", remota: null, yaRecargadoPor: null })).toBe(false);
  });
});

describe("marcarRecargadoPor", () => {
  afterEach(() => {
    vi.restoreAllMocks();
    sessionStorage.clear();
  });
  it("guarda la marca", () => {
    expect(marcarRecargadoPor("b")).toBe(true);
    expect(sessionStorage.getItem(CLAVE_RECARGADO)).toBe("b");
  });
  it("devuelve false si sessionStorage falla (no hay anti-loop, no se recarga)", () => {
    vi.spyOn(Storage.prototype, "setItem").mockImplementation(() => {
      throw new Error("bloqueado");
    });
    expect(marcarRecargadoPor("b")).toBe(false);
  });
});

describe("pedirVersionRemota", () => {
  afterEach(() => vi.unstubAllGlobals());
  it("lee la versión", async () => {
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue({ ok: true, json: async () => ({ version: "v2" }) }));
    expect(await pedirVersionRemota()).toBe("v2");
  });
  it("devuelve null si falla la red", async () => {
    vi.stubGlobal("fetch", vi.fn().mockRejectedValue(new Error("offline")));
    expect(await pedirVersionRemota()).toBeNull();
  });
});

describe("pedirVersionRemota con la red colgada", () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it("devuelve null al vencer el tope en vez de quedar esperando", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(
        (_url: string, init?: RequestInit) =>
          new Promise((_ok, falla) => {
            init?.signal?.addEventListener("abort", () => falla(new DOMException("abort", "AbortError")));
          }),
      ),
    );
    await expect(pedirVersionRemota(20)).resolves.toBeNull();
  });
});
