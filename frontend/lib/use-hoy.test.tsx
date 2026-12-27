import { act, renderHook } from "@testing-library/react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { useHoy } from "./use-hoy";

beforeEach(() => {
  vi.useFakeTimers();
  vi.setSystemTime(new Date("2026-12-27T23:59:30-03:00"));
});
afterEach(() => vi.useRealTimers());

it("con la pantalla abierta, «Hoy» cambia solo al pasar la medianoche", () => {
  const { result } = renderHook(() => useHoy());
  expect(result.current).toBe("2026-12-27");
  act(() => vi.advanceTimersByTime(61_000));
  expect(result.current).toBe("2026-12-28");
});

it("al salir de la pantalla deja de mirar", () => {
  const { unmount } = renderHook(() => useHoy());
  unmount();
  expect(vi.getTimerCount()).toBe(0);
});
