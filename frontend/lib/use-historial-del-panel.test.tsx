import { act, renderHook, waitFor } from "@testing-library/react";
import { useState } from "react";
import { beforeEach, describe, expect, it, vi } from "vitest";

const get = vi.fn();
vi.mock("@/lib/api", async (real) => ({
  ...(await real<typeof import("@/lib/api")>()),
  api: { get: (...args: unknown[]) => get(...args) },
}));

import { HISTORIAL_POR_PAGINA, SIN_TURNOS, conCarga } from "./historial-del-panel";
import { useHistorialDelPanel } from "./use-historial-del-panel";
import type { Shift } from "./types";

/** Un turno pagado por día, hacia atrás desde el 30 de noviembre: 120 en total. */
const TODOS = Array.from(
  { length: 120 },
  (_, i) =>
    ({ id: `h${i}`, status: "pagado", start_at: new Date(Date.UTC(2026, 10, 30, 15) - i * 86_400_000).toISOString() }) as Shift
);
const pagina = (offset: number) => TODOS.slice(offset, offset + HISTORIAL_POR_PAGINA);

function montar(inicial: { inicioDeSemana: string; listo?: boolean }) {
  return renderHook(
    ({ inicioDeSemana, listo = true }: { inicioDeSemana: string; listo?: boolean }) => {
      const [turnos, setTurnos] = useState(() => conCarga(SIN_TURNOS, pagina(0)));
      return { turnos, historial: useHistorialDelPanel({ token: "tok", listo, turnos, setTurnos, inicioDeSemana }) };
    },
    { initialProps: inicial }
  );
}

beforeEach(() => {
  get.mockReset();
  get.mockImplementation(async (path: string) => pagina(Number(new URLSearchParams(path.split("?")[1]).get("offset"))));
});

describe("el historial del panel", () => {
  it("si la semana que se ve ya está completa no pide nada", async () => {
    const { result } = montar({ inicioDeSemana: "2026-11-23" });
    await act(async () => {});
    expect(result.current.historial.falta).toBe(false);
    expect(get).not.toHaveBeenCalled();
  });

  it("al ir a una semana de antes pide de a una página, hasta cubrirla", async () => {
    const { result, rerender } = montar({ inicioDeSemana: "2026-11-23" });
    rerender({ inicioDeSemana: "2026-08-03" });
    expect(result.current.historial.falta).toBe(true);
    await waitFor(() => expect(result.current.historial.falta).toBe(false));
    expect(get.mock.calls.map(([path]) => path)).toEqual([
      "/shifts/me?limit=50&offset=50",
      "/shifts/me?limit=50&offset=100",
    ]);
    expect(result.current.turnos.shifts).toHaveLength(120);
  });

  it("si falla no insiste, avisa, y sigue al reintentar", async () => {
    get.mockRejectedValueOnce(new Error("sin red"));
    const { result } = montar({ inicioDeSemana: "2026-09-28" });
    await waitFor(() => expect(result.current.historial.error).not.toBeNull());
    await act(async () => {});
    expect(get).toHaveBeenCalledTimes(1);
    expect(result.current.historial.falta).toBe(true);

    act(() => result.current.historial.reintentar());
    await waitFor(() => expect(result.current.historial.falta).toBe(false));
    expect(result.current.historial.error).toBeNull();
    expect(get).toHaveBeenCalledTimes(2);
  });

  it("no pide mientras el panel se está cargando", async () => {
    const { result } = montar({ inicioDeSemana: "2026-08-03", listo: false });
    await act(async () => {});
    expect(result.current.historial.falta).toBe(false);
    expect(get).not.toHaveBeenCalled();
  });
});
