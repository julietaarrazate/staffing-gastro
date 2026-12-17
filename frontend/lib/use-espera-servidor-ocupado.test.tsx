import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, renderHook } from "@testing-library/react";
import { ApiError, SERVER_BUSY_CODE, SERVER_BUSY_MESSAGE } from "@/lib/api";
import { useEsperaServidorOcupado } from "@/lib/use-espera-servidor-ocupado";

const ocupado = (segundos?: number) => new ApiError(503, SERVER_BUSY_MESSAGE, SERVER_BUSY_CODE, segundos);

beforeEach(() => vi.useFakeTimers());
afterEach(() => vi.useRealTimers());

describe("useEsperaServidorOcupado", () => {
  it("espera los segundos pedidos y se habilita sola al vencer", () => {
    const { result } = renderHook(() => useEsperaServidorOcupado());
    expect(result.current.esperando).toBe(false);
    let fue = false;
    act(() => {
      fue = result.current.esperar(ocupado(5));
    });
    expect(fue).toBe(true);
    expect(result.current.esperando).toBe(true);
    act(() => vi.advanceTimersByTime(4_999));
    expect(result.current.esperando).toBe(true);
    act(() => vi.advanceTimersByTime(1));
    expect(result.current.esperando).toBe(false);
  });

  it("respeta un plazo distinto del de siempre", () => {
    const { result } = renderHook(() => useEsperaServidorOcupado());
    act(() => {
      result.current.esperar(ocupado(12));
    });
    act(() => vi.advanceTimersByTime(11_999));
    expect(result.current.esperando).toBe(true);
    act(() => vi.advanceTimersByTime(1));
    expect(result.current.esperando).toBe(false);
  });

  it("sin segundos en el error espera 5", () => {
    const { result } = renderHook(() => useEsperaServidorOcupado());
    act(() => {
      result.current.esperar(ocupado());
    });
    act(() => vi.advanceTimersByTime(4_999));
    expect(result.current.esperando).toBe(true);
    act(() => vi.advanceTimersByTime(1));
    expect(result.current.esperando).toBe(false);
  });

  it("un segundo 503 durante la espera rearma el plazo", () => {
    const { result } = renderHook(() => useEsperaServidorOcupado());
    act(() => {
      result.current.esperar(ocupado(5));
    });
    act(() => vi.advanceTimersByTime(3_000));
    act(() => {
      result.current.esperar(ocupado(5));
    });
    act(() => vi.advanceTimersByTime(3_000));
    // Pasaron 6 s desde el primero, pero el plazo nuevo recién va por 3.
    expect(result.current.esperando).toBe(true);
    act(() => vi.advanceTimersByTime(2_000));
    expect(result.current.esperando).toBe(false);
  });

  it("un error que no es server_busy no espera", () => {
    const { result } = renderHook(() => useEsperaServidorOcupado());
    for (const err of [new ApiError(503, "Render arrancando"), new ApiError(429, "x"), new Error("x"), null]) {
      let fue = true;
      act(() => {
        fue = result.current.esperar(err);
      });
      expect(fue).toBe(false);
    }
    expect(result.current.esperando).toBe(false);
    expect(vi.getTimerCount()).toBe(0);
  });

  it("al desmontar con la espera activa no queda ningún temporizador", () => {
    const { result, unmount } = renderHook(() => useEsperaServidorOcupado());
    act(() => {
      result.current.esperar(ocupado(5));
    });
    expect(vi.getTimerCount()).toBe(1);
    unmount();
    expect(vi.getTimerCount()).toBe(0);
  });
});
