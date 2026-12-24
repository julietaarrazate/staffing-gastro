import { act, renderHook, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const sentry = vi.hoisted(() => ({ captureException: vi.fn(), flush: vi.fn(async () => true), startSentry: vi.fn() }));
vi.mock("@/lib/sentry-client", () => sentry);

const version = vi.hoisted(() => ({ remota: null as string | null }));
vi.mock("@/lib/version-app", () => ({
  VERSION_LOCAL: "v1",
  pedirVersionRemota: vi.fn(async () => version.remota),
}));

import { CLAVE_RECARGA_POR_ERROR } from "./recarga-por-error";
import { useRecargaPorError } from "./use-recarga-por-error";

const reload = vi.fn();
const original = window.location;
const ERROR_DE_DIBUJO = new TypeError("e.map is not a function");
const ERROR_DE_MEZCLA = new TypeError("(0 , l.D) is not a function");
const ERROR_DE_CARGA = Object.assign(new Error("Loading chunk 7 failed."), { name: "ChunkLoadError" });

/** Deja correr la promesa del hook (versión → reporte → recarga). */
async function correr(error: unknown) {
  const r = renderHook(() => useRecargaPorError(error));
  await act(async () => {
    await new Promise((ok) => setTimeout(ok, 0));
  });
  return r;
}

beforeEach(() => {
  vi.stubEnv("NEXT_PUBLIC_SENTRY_DSN", "https://clave@o1.ingest.sentry.io/1");
  sessionStorage.clear();
  sentry.captureException.mockClear();
  reload.mockClear();
  Object.defineProperty(window, "location", { configurable: true, value: { ...original, reload } });
});

afterEach(() => {
  vi.unstubAllEnvs();
  Object.defineProperty(window, "location", { configurable: true, value: original });
});

describe("useRecargaPorError", () => {
  it("versión vieja (la servida es otra): recarga y NO lo manda a Sentry", async () => {
    version.remota = "v2";
    await correr(ERROR_DE_DIBUJO);
    await waitFor(() => expect(reload).toHaveBeenCalledTimes(1));
    expect(sentry.captureException).not.toHaveBeenCalled();
  });

  it("versión actual: lo manda a Sentry y no recarga", async () => {
    version.remota = "v1";
    await correr(ERROR_DE_DIBUJO);
    await waitFor(() => expect(sentry.captureException).toHaveBeenCalledWith(ERROR_DE_DIBUJO));
    expect(reload).not.toHaveBeenCalled();
  });

  it("error de carga en la versión actual: lo manda a Sentry (esperando que salga) y recarga", async () => {
    version.remota = "v1";
    await correr(ERROR_DE_CARGA);
    await waitFor(() => expect(reload).toHaveBeenCalledTimes(1));
    expect(sentry.captureException).toHaveBeenCalledWith(ERROR_DE_CARGA);
    expect(sentry.flush).toHaveBeenCalled();
  });

  it("código mezclado en la versión actual (una copia vieja guardada): lo manda a Sentry y recarga", async () => {
    version.remota = "v1";
    await correr(ERROR_DE_MEZCLA);
    await waitFor(() => expect(reload).toHaveBeenCalledTimes(1));
    expect(sentry.captureException).toHaveBeenCalledWith(ERROR_DE_MEZCLA);
  });

  it("versión vieja pero ya recargó hace un momento (sigue vieja): no insiste y lo reporta", async () => {
    version.remota = "v2";
    sessionStorage.setItem(CLAVE_RECARGA_POR_ERROR, String(Date.now()));
    await correr(ERROR_DE_DIBUJO);
    await waitFor(() => expect(sentry.captureException).toHaveBeenCalledWith(ERROR_DE_DIBUJO));
    expect(reload).not.toHaveBeenCalled();
  });

  it("sin saber la versión (sin conexión): lo reporta", async () => {
    version.remota = null;
    await correr(ERROR_DE_DIBUJO);
    await waitFor(() => expect(sentry.captureException).toHaveBeenCalledWith(ERROR_DE_DIBUJO));
    expect(reload).not.toHaveBeenCalled();
  });

  it("sin DSN no se carga Sentry", async () => {
    vi.stubEnv("NEXT_PUBLIC_SENTRY_DSN", "");
    version.remota = "v1";
    await correr(ERROR_DE_DIBUJO);
    expect(sentry.captureException).not.toHaveBeenCalled();
  });

  it("error de carga con versión vieja: recarga y NO lo manda a Sentry", async () => {
    version.remota = "v2";
    await correr(ERROR_DE_CARGA);
    await waitFor(() => expect(reload).toHaveBeenCalledTimes(1));
    expect(sentry.captureException).not.toHaveBeenCalled();
  });

  it("error de carga sin saber la versión (null: tope vencido o sin conexión): igual recarga y lo reporta", async () => {
    version.remota = null;
    await correr(ERROR_DE_CARGA);
    await waitFor(() => expect(reload).toHaveBeenCalledTimes(1));
    expect(sentry.captureException).toHaveBeenCalledWith(ERROR_DE_CARGA);
    // Arranca Sentry antes de reportar, por si el arranque diferido no corrió.
    expect(sentry.startSentry).toHaveBeenCalledWith("https://clave@o1.ingest.sentry.io/1");
  });
});
