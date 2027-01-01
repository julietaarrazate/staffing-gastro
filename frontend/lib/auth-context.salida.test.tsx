import { act, renderHook, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { AuthProvider, useAuth } from "@/lib/auth-context";
import { bindSessionToken } from "@/lib/api";
import type { User } from "@/lib/types";

/**
 * «Cerrar sesión» sin conexión: las cookies son `HttpOnly` y sólo las borra el
 * servidor, así que la salida queda pendiente y sale cuando vuelve la señal.
 */

vi.mock("@/lib/push", () => ({
  claimPushForAccount: vi.fn(),
  releasePushFromAccount: vi.fn(async () => true),
  retryPendingPushReleases: vi.fn(async () => true),
}));
vi.mock("next/navigation", () => {
  const router = { replace: vi.fn() };
  return { useRouter: () => router };
});

const USUARIA: User = {
  id: "u-1",
  email: "una@example.com",
  full_name: "De prueba",
  role: "worker",
  status: "active",
  is_verified: true,
};

/** Sin señal, todo pedido falla; con señal, contesta `salida` o el ingreso. */
let conSenal = true;
let salida = 204;
const fetchMock = vi.fn(async (url: string) => {
  if (!conSenal) throw new TypeError("Failed to fetch");
  if (url.endsWith("/auth/logout")) return new Response(null, { status: salida });
  return new Response(JSON.stringify({ access_token: "t", user: USUARIA }), {
    headers: { "Content-Type": "application/json" },
  });
});
const salidas = () => fetchMock.mock.calls.filter(([url]) => url.endsWith("/auth/logout")).length;
const vuelveLaSenal = () =>
  act(async () => {
    conSenal = true;
    window.dispatchEvent(new Event("online"));
  });

async function abrir() {
  const { result, unmount } = renderHook(() => useAuth(), { wrapper: AuthProvider });
  await waitFor(() => expect(result.current.loading).toBe(false));
  return { auth: () => result.current, unmount };
}

async function salirSinSenal() {
  const app = await abrir();
  await act(() => app.auth().login(USUARIA.email, "una-clave").then(() => {}));
  conSenal = false;
  await act(() => app.auth().logout());
  expect(salidas()).toBe(1);
  return app;
}

beforeEach(() => {
  conSenal = true;
  salida = 204;
  fetchMock.mockClear();
  vi.stubGlobal("fetch", fetchMock);
  localStorage.clear();
  sessionStorage.clear();
});
afterEach(() => {
  vi.unstubAllGlobals();
  bindSessionToken(null);
});

describe("AuthProvider: cerrar sesión sin conexión", () => {
  it("se vuelve a mandar cuando vuelve la conexión, y una sola vez", async () => {
    await salirSinSenal();
    await vuelveLaSenal();
    await waitFor(() => expect(salidas()).toBe(2));
    await vuelveLaSenal();
    expect(salidas()).toBe(2);
  });

  it("también al volver a abrir la app", async () => {
    const app = await salirSinSenal();
    app.unmount();
    conSenal = true;
    await abrir();
    await waitFor(() => expect(salidas()).toBe(2));
  });

  it("si mientras tanto se volvió a ingresar, no se manda: cerraría la sesión nueva", async () => {
    const app = await salirSinSenal();
    conSenal = true;
    await act(() => app.auth().login(USUARIA.email, "una-clave").then(() => {}));
    await vuelveLaSenal();
    expect(salidas()).toBe(1);
  });

  it("si el servidor ya no reconoce la sesión (401), no insiste", async () => {
    await salirSinSenal();
    salida = 401;
    await vuelveLaSenal();
    await waitFor(() => expect(salidas()).toBe(2));
    await vuelveLaSenal();
    expect(salidas()).toBe(2);
  });
});
