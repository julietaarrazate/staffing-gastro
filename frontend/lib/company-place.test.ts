import { renderHook, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { ApiError } from "@/lib/api";
import { companyPlaceFromProfile, useCompanyPlace } from "./company-place";

const get = vi.hoisted(() => vi.fn());
vi.mock("@/lib/api", async (original) => ({
  ...(await original<typeof import("@/lib/api")>()),
  api: { get },
}));

const local = {
  name: "Bar La Esquina",
  address: "Honduras 5200, Palermo",
  city: "Palermo",
  latitude: -34.5875,
  longitude: -58.43,
};

describe("companyPlaceFromProfile", () => {
  it("toma ciudad y coordenadas del local, y muestra la dirección", () => {
    expect(companyPlaceFromProfile(local)).toEqual({
      label: "Honduras 5200, Palermo",
      address: "Honduras 5200, Palermo",
      city: "Palermo",
      latitude: -34.5875,
      longitude: -58.43,
    });
  });

  it("sin dirección muestra la ciudad, y sin ciudad el nombre del comercio", () => {
    expect(companyPlaceFromProfile({ ...local, address: null })?.label).toBe("Palermo");
    // Sin dirección escrita no hay dirección exacta que mandar al publicar.
    expect(companyPlaceFromProfile({ ...local, address: null })?.address).toBeNull();
    expect(companyPlaceFromProfile({ ...local, address: null, city: null })).toMatchObject({
      label: "Bar La Esquina",
      city: "",
    });
  });

  it("un local sin coordenadas no es una zona", () => {
    expect(companyPlaceFromProfile({ ...local, latitude: null })).toBeNull();
    expect(companyPlaceFromProfile({ ...local, longitude: null })).toBeNull();
  });
});

describe("useCompanyPlace", () => {
  // Con llaves: si devolviera el mock, la prueba lo llamaría al terminar
  // como si fuera su limpieza.
  beforeEach(() => {
    get.mockReset();
  });

  it("el comercio que todavía no creó su perfil (404) no es un error para reintentar", async () => {
    get.mockImplementation(() => Promise.reject(new ApiError(404, "Perfil de comercio no encontrado")));
    const { result } = renderHook(() => useCompanyPlace("token"));
    await waitFor(() => expect(result.current.loaded).toBe(true));
    expect(result.current.sinPerfil).toBe(true);
    // Para el asistente y el evento sigue siendo «sin local».
    expect(result.current.error).toBe(true);
    expect(result.current.place).toBeNull();
  });

  it("si el pedido falla por otra cosa, es un error y no «sin perfil»", async () => {
    get.mockImplementation(() => Promise.reject(new ApiError(500, "Error interno")));
    const { result } = renderHook(() => useCompanyPlace("token"));
    await waitFor(() => expect(result.current.loaded).toBe(true));
    expect(result.current.sinPerfil).toBe(false);
    expect(result.current.error).toBe(true);

    get.mockImplementation(() => Promise.reject(new TypeError("Failed to fetch")));
    const sinRed = renderHook(() => useCompanyPlace("token"));
    await waitFor(() => expect(sinRed.result.current.loaded).toBe(true));
    expect(sinRed.result.current.sinPerfil).toBe(false);
  });

  it("con perfil, ni error ni «sin perfil»", async () => {
    get.mockResolvedValue(local);
    const { result } = renderHook(() => useCompanyPlace("token"));
    await waitFor(() => expect(result.current.loaded).toBe(true));
    expect(result.current.sinPerfil).toBe(false);
    expect(result.current.error).toBe(false);
    expect(result.current.place?.label).toBe("Honduras 5200, Palermo");
  });
});
