import { afterEach, describe, expect, it, vi } from "vitest";
import { ESPERA_CARGA_MS, cargarTurnstile, setTurnstileToken, turnstileHeaders } from "./turnstile";

describe("turnstileHeaders", () => {
  afterEach(() => setTurnstileToken(null));

  it("sin token no manda nada", () => {
    expect(turnstileHeaders("/auth/login")).toEqual({});
  });

  it("manda el token sólo a login, registro, recuperar contraseña y el reenvío sin sesión", () => {
    setTurnstileToken("tok");
    expect(turnstileHeaders("/auth/login")).toEqual({ "X-Turnstile-Token": "tok" });
    expect(turnstileHeaders("/auth/register")).toEqual({ "X-Turnstile-Token": "tok" });
    expect(turnstileHeaders("/auth/forgot-password")).toEqual({ "X-Turnstile-Token": "tok" });
    expect(turnstileHeaders("/auth/resend-verification")).toEqual({ "X-Turnstile-Token": "tok" });
    // El reenvío de quien ya entró va con la sesión, sin control de robot.
    expect(turnstileHeaders("/auth/me/resend-verification")).toEqual({});
    expect(turnstileHeaders("/auth/reset-password")).toEqual({});
    expect(turnstileHeaders("/shifts/feed")).toEqual({});
    expect(turnstileHeaders("/auth/refresh")).toEqual({});
  });
});

// X6 (2026-12-27): el script que ni carga ni falla (una red que se queda
// colgada) dejaba la promesa pendiente para siempre, y el reintento esperaba
// a la misma.
describe("cargarTurnstile", () => {
  afterEach(() => {
    vi.useRealTimers();
    document.head.querySelectorAll("script").forEach((s) => s.remove());
    delete (window as { turnstile?: unknown }).turnstile;
  });

  it("si el script no contesta, se da por fallado y el próximo intento lo baja de nuevo", async () => {
    vi.useFakeTimers();
    const primero = cargarTurnstile();
    const fallo = expect(primero).rejects.toThrow("turnstile");
    expect(document.head.querySelectorAll("script")).toHaveLength(1);
    await vi.advanceTimersByTimeAsync(ESPERA_CARGA_MS);
    await fallo;
    expect(document.head.querySelectorAll("script")).toHaveLength(0);

    const segundo = cargarTurnstile();
    expect(segundo).not.toBe(primero);
    expect(document.head.querySelectorAll("script")).toHaveLength(1);
    const api = { render: () => "w", reset: () => {}, remove: () => {} };
    (window as { turnstile?: unknown }).turnstile = api;
    document.head.querySelector("script")?.dispatchEvent(new Event("load"));
    await expect(segundo).resolves.toBe(api);
    // Ya cargado, el reloj de espera no lo tira abajo.
    await vi.advanceTimersByTimeAsync(ESPERA_CARGA_MS);
    await expect(cargarTurnstile()).resolves.toBe(api);
  });
});
