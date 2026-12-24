import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { ApiError } from "@/lib/api";
import type { User } from "@/lib/types";

const get = vi.fn();
vi.mock("@/lib/api", async (orig) => {
  const real = await orig<typeof import("@/lib/api")>();
  return { ...real, api: { get: (...a: unknown[]) => get(...a) } };
});

import {
  avisarSiFaltaPerfil,
  destinoTrasIngreso,
  faltaPerfil,
  faltaPerfilTras400,
  setPerfilFaltanteHandler,
} from "./perfil-faltante";

const usuario = (role: User["role"]) => ({ id: "u", role }) as User;

describe("faltaPerfil", () => {
  beforeEach(() => get.mockReset());

  it("404 del perfil = falta; con perfil = no falta", async () => {
    get.mockRejectedValueOnce(new ApiError(404, "Todavía no creaste tu perfil de trabajador"));
    expect(await faltaPerfil("t", "worker")).toBe(true);
    expect(get).toHaveBeenLastCalledWith("/workers/me/profile", "t");
    get.mockResolvedValueOnce({});
    expect(await faltaPerfil("t", "employer")).toBe(false);
    expect(get).toHaveBeenLastCalledWith("/companies/me/profile", "t");
  });

  it("un error de red o un 500 no manda a nadie a la bienvenida", async () => {
    get.mockRejectedValueOnce(new ApiError(500, "boom"));
    expect(await faltaPerfil("t", "worker")).toBe(false);
    get.mockRejectedValueOnce(new Error("offline"));
    expect(await faltaPerfil("t", "employer")).toBe(false);
  });

  it("el admin no tiene perfil y ni se consulta", async () => {
    expect(await faltaPerfil("t", "admin")).toBe(false);
    expect(get).not.toHaveBeenCalled();
  });
});

describe("destinoTrasIngreso", () => {
  beforeEach(() => get.mockReset());

  it("sin perfil va a /bienvenida y conserva `next`", async () => {
    get.mockRejectedValueOnce(new ApiError(404, "x")).mockRejectedValueOnce(new ApiError(404, "x"));
    const s = { token: "t", user: usuario("employer") };
    expect(await destinoTrasIngreso(s, "/turno/abc")).toBe("/bienvenida?next=%2Fturno%2Fabc");
    expect(await destinoTrasIngreso(s, null)).toBe("/bienvenida");
  });

  it("con perfil sigue al destino de siempre", async () => {
    get.mockResolvedValue({});
    const s = { token: "t", user: usuario("worker") };
    expect(await destinoTrasIngreso(s, "/turno/abc")).toBe("/turno/abc");
    expect(await destinoTrasIngreso(s, null)).toBe("/");
  });

  it("sin sesión abierta no consulta nada", async () => {
    expect(await destinoTrasIngreso(undefined, null)).toBe("/");
    expect(get).not.toHaveBeenCalled();
  });
});

describe("faltaPerfilTras400", () => {
  beforeEach(() => get.mockReset());

  it("un 400 se confirma con el perfil de ese rol: 404 = falta; con perfil, es otro error", async () => {
    get.mockRejectedValueOnce(new ApiError(404, "x"));
    expect(await faltaPerfilTras400(new ApiError(400, "cualquier texto"), "t", "employer")).toBe(true);
    expect(get).toHaveBeenLastCalledWith("/companies/me/profile", "t");
    get.mockResolvedValueOnce({});
    expect(await faltaPerfilTras400(new ApiError(400, "Primero creá tu perfil"), "t", "worker")).toBe(false);
    expect(get).toHaveBeenLastCalledWith("/workers/me/profile", "t");
  });

  it("lo que no es un 400 no consulta nada", async () => {
    expect(await faltaPerfilTras400(new ApiError(500, "boom"), "t", "employer")).toBe(false);
    expect(await faltaPerfilTras400(new Error("offline"), "t", "worker")).toBe(false);
    expect(get).not.toHaveBeenCalled();
  });
});

describe("avisarSiFaltaPerfil", () => {
  const aviso = vi.fn();
  beforeEach(() => {
    get.mockReset();
    aviso.mockReset();
    setPerfilFaltanteHandler(aviso);
  });
  afterEach(() => setPerfilFaltanteHandler(null));

  it("sin perfil abre el aviso, que después vuelve a ese turno", async () => {
    get.mockRejectedValueOnce(new ApiError(404, "x"));
    expect(await avisarSiFaltaPerfil(new ApiError(400, "x"), "t", "abc")).toBe(true);
    expect(aviso).toHaveBeenCalledExactlyOnceWith("/turno/abc");
  });

  it("con perfil es otro error, y sin quien lo muestre queda el de siempre", async () => {
    get.mockResolvedValueOnce({});
    expect(await avisarSiFaltaPerfil(new ApiError(400, "x"), "t", "abc")).toBe(false);
    setPerfilFaltanteHandler(null);
    expect(await avisarSiFaltaPerfil(new ApiError(400, "x"), "t", "abc")).toBe(false);
    expect(aviso).not.toHaveBeenCalled();
  });
});
