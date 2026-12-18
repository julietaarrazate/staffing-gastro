import { act, renderHook } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { useWebSocket, WS_STABLE_AFTER_MS } from "./useWebSocket";

const pedirPase = vi.fn();
const errores = vi.hoisted(() => ({
  ApiError: class ApiError extends Error {
    constructor(public status: number) {
      super("api");
    }
  },
}));
vi.mock("@/lib/api", () => ({
  ApiError: errores.ApiError,
  pedirPaseDeSocket: (...a: unknown[]) => pedirPase(...a),
}));

class FakeSocket {
  static all: FakeSocket[] = [];
  onopen: (() => void) | null = null;
  onclose: (() => void) | null = null;
  onmessage: ((e: { data: string }) => void) | null = null;
  onerror: (() => void) | null = null;
  constructor(public url: string) {
    FakeSocket.all.push(this);
  }
  close() {}
}

beforeEach(() => {
  vi.useFakeTimers();
  // La espera de reconexión lleva azar (entre la mitad y el total). Con 1,
  // es el total: los tiempos de estas pruebas son los topes.
  vi.spyOn(Math, "random").mockReturnValue(1);
  pedirPase.mockReset();
  let n = 0;
  pedirPase.mockImplementation(async () => `pase-${++n}`);
  FakeSocket.all = [];
  vi.stubGlobal("WebSocket", FakeSocket);
});
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe("useWebSocket: backoff", () => {
  it("la espera lleva azar: no todos vuelven en el mismo instante tras un corte", async () => {
    // Con el azar en 0 la espera es la mitad del tope (500 ms y no 1 s).
    vi.spyOn(Math, "random").mockReturnValue(0);
    renderHook(() => useWebSocket("/x", "tok", () => {}));
    await act(async () => {});
    const ws = FakeSocket.all[0];
    act(() => ws.onopen?.());
    act(() => ws.onclose?.());
    await act(async () => {
      await vi.advanceTimersByTimeAsync(499);
    });
    expect(FakeSocket.all.length).toBe(1);
    await act(async () => {
      await vi.advanceTimersByTimeAsync(1);
    });
    expect(FakeSocket.all.length).toBe(2);
  });

  it("si el servidor abre y cierra enseguida, el backoff crece (no vuelve a ~1 s)", async () => {
    renderHook(() => useWebSocket("/x", "tok", () => {}));
    await act(async () => {});
    const delays: number[] = [];
    for (let i = 0; i < 5; i++) {
      const ws = FakeSocket.all[FakeSocket.all.length - 1];
      act(() => ws.onopen?.());
      act(() => ws.onclose?.());
      // Cuánto falta para la próxima conexión: se mide avanzando de a poco.
      const before = FakeSocket.all.length;
      let waited = 0;
      while (FakeSocket.all.length === before && waited < 20_000) {
        await act(async () => {
          await vi.advanceTimersByTimeAsync(100);
        });
        waited += 100;
      }
      delays.push(waited);
    }
    expect(delays).toEqual([1000, 2000, 4000, 8000, 15000]);
  });

  it("una conexión estable que se cae reintenta rápido (reconexión normal)", async () => {
    renderHook(() => useWebSocket("/x", "tok", () => {}));
    await act(async () => {});
    // Primero fallos rápidos para subir el backoff...
    for (let i = 0; i < 3; i++) {
      const ws = FakeSocket.all[FakeSocket.all.length - 1];
      act(() => ws.onopen?.());
      act(() => ws.onclose?.());
      await act(async () => {
        await vi.advanceTimersByTimeAsync(20_000);
      });
    }
    // ...y una conexión que vive más que el umbral reinicia el backoff.
    const ws = FakeSocket.all[FakeSocket.all.length - 1];
    act(() => ws.onopen?.());
    act(() => vi.advanceTimersByTime(WS_STABLE_AFTER_MS + 1));
    const before = FakeSocket.all.length;
    act(() => ws.onclose?.());
    await act(async () => {
      await vi.advanceTimersByTimeAsync(1000);
    });
    expect(FakeSocket.all.length).toBe(before + 1);
  });
});

describe("useWebSocket: pase de un solo uso (ADR-0035)", () => {
  it("conecta con ?ticket= del pase pedido con la sesión, nunca con ?token=", async () => {
    pedirPase.mockResolvedValue("pase/raro 1");
    renderHook(() => useWebSocket("/x", "sesion-en-cookie:1", () => {}));
    await act(async () => {});

    expect(pedirPase).toHaveBeenCalledTimes(1);
    expect(pedirPase).toHaveBeenCalledWith("sesion-en-cookie:1");
    expect(FakeSocket.all).toHaveLength(1);
    expect(FakeSocket.all[0].url).toContain("/x?ticket=" + encodeURIComponent("pase/raro 1"));
    expect(FakeSocket.all[0].url).not.toContain("token=");
  });

  it("sin token o sin path no pide pase ni conecta", async () => {
    const { result } = renderHook(() => useWebSocket("/x", null, () => {}));
    await act(async () => {});
    expect(pedirPase).not.toHaveBeenCalled();
    expect(FakeSocket.all).toHaveLength(0);
    expect(result.current.status).toBe("closed");
  });

  it("pide un pase nuevo en cada reconexión", async () => {
    renderHook(() => useWebSocket("/x", "tok", () => {}));
    await act(async () => {});
    act(() => FakeSocket.all[0].onopen?.());
    act(() => vi.advanceTimersByTime(WS_STABLE_AFTER_MS + 1));
    act(() => FakeSocket.all[0].onclose?.());
    await act(async () => {
      await vi.advanceTimersByTimeAsync(1000);
    });

    expect(pedirPase).toHaveBeenCalledTimes(2);
    expect(FakeSocket.all).toHaveLength(2);
    expect(FakeSocket.all[0].url).toContain("ticket=pase-1");
    expect(FakeSocket.all[1].url).toContain("ticket=pase-2");
  });

  it("si al pedir el pase la sesión terminó (401), queda cerrado y no reintenta", async () => {
    pedirPase.mockRejectedValue(new errores.ApiError(401));
    const { result } = renderHook(() => useWebSocket("/x", "tok", () => {}));
    await act(async () => {});
    await act(async () => {
      await vi.advanceTimersByTimeAsync(60_000);
    });

    expect(pedirPase).toHaveBeenCalledTimes(1);
    expect(FakeSocket.all).toHaveLength(0);
    expect(result.current.status).toBe("closed");
  });

  it("si el pedido del pase falla por otra causa, reintenta con backoff", async () => {
    pedirPase.mockRejectedValue(new Error("sin red"));
    renderHook(() => useWebSocket("/x", "tok", () => {}));
    await act(async () => {});
    expect(pedirPase).toHaveBeenCalledTimes(1);

    await act(async () => {
      await vi.advanceTimersByTimeAsync(999);
    });
    expect(pedirPase).toHaveBeenCalledTimes(1);
    await act(async () => {
      await vi.advanceTimersByTimeAsync(1);
    });
    expect(pedirPase).toHaveBeenCalledTimes(2);
    // El segundo intento espera 2 s.
    await act(async () => {
      await vi.advanceTimersByTimeAsync(1999);
    });
    expect(pedirPase).toHaveBeenCalledTimes(2);
    await act(async () => {
      await vi.advanceTimersByTimeAsync(1);
    });
    expect(pedirPase).toHaveBeenCalledTimes(3);
    expect(FakeSocket.all).toHaveLength(0);

    // Cuando el pedido por fin sale, conecta.
    pedirPase.mockResolvedValue("pase-ok");
    await act(async () => {
      await vi.advanceTimersByTimeAsync(4000);
    });
    expect(FakeSocket.all).toHaveLength(1);
    expect(FakeSocket.all[0].url).toContain("ticket=pase-ok");
  });

  it("un ApiError que no es 401 (p. ej. 429) también reintenta", async () => {
    pedirPase.mockRejectedValueOnce(new errores.ApiError(429));
    renderHook(() => useWebSocket("/x", "tok", () => {}));
    await act(async () => {});
    await act(async () => {
      await vi.advanceTimersByTimeAsync(1000);
    });
    expect(pedirPase).toHaveBeenCalledTimes(2);
    expect(FakeSocket.all).toHaveLength(1);
  });

  it("si se desmonta mientras espera el pase, no abre el socket", async () => {
    let soltar: (t: string) => void = () => {};
    pedirPase.mockImplementation(() => new Promise<string>((r) => (soltar = r)));
    const { unmount } = renderHook(() => useWebSocket("/x", "tok", () => {}));
    unmount();
    soltar("tarde");
    await act(async () => {});
    expect(FakeSocket.all).toHaveLength(0);
  });
});
