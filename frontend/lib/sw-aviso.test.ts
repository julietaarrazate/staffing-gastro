// @vitest-environment node
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

/**
 * `public/sw.js`, la parte que abre un aviso del teléfono: con la app abierta
 * le pide a la página que vaya sola (sin recargar, para no perder lo escrito)
 * y sólo la recarga si la página no contesta.
 */
type Cliente = {
  url: string;
  visibilityState: "visible" | "hidden";
  focus: ReturnType<typeof vi.fn>;
  navigate: ReturnType<typeof vi.fn>;
  postMessage: ReturnType<typeof vi.fn>;
};

const ORIGEN = "https://www.oido.com.ar";

function cliente(extra: Partial<Cliente> = {}, contesta: boolean | null = true): Cliente {
  const c: Cliente = {
    url: `${ORIGEN}/chats/s1`,
    visibilityState: "visible",
    focus: vi.fn(),
    navigate: vi.fn().mockResolvedValue(null),
    // La página contesta por el puerto que le llega, como `AvisoDelTelefono`.
    postMessage: vi.fn((_mensaje: unknown, puertos: MessagePort[]) => {
      if (contesta !== null) puertos[0].postMessage({ ok: contesta });
    }),
    ...extra,
  };
  c.focus.mockResolvedValue(c);
  return c;
}

function cargarSw(ventanas: Cliente[]) {
  const escuchas: Record<string, (event: unknown) => void> = {};
  const openWindow = vi.fn().mockResolvedValue(null);
  const self = {
    location: { origin: ORIGEN },
    addEventListener: (tipo: string, fn: (event: unknown) => void) => {
      escuchas[tipo] = fn;
    },
    clients: { matchAll: vi.fn().mockResolvedValue(ventanas), openWindow, claim: vi.fn() },
    caches: {},
    registration: {},
    skipWaiting: vi.fn(),
  };
  const fuente = readFileSync(join(process.cwd(), "public/sw.js"), "utf8");
  new Function("self", fuente)(self);
  async function tocarAviso(url: string | undefined) {
    let espera: Promise<unknown> = Promise.resolve();
    escuchas.notificationclick({
      notification: { close: vi.fn(), data: url === undefined ? undefined : { url } },
      waitUntil: (p: Promise<unknown>) => {
        espera = p;
      },
    });
    return espera;
  }
  return { tocarAviso, openWindow };
}

describe("sw.js: tocar un aviso del teléfono", () => {
  beforeEach(() => vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] }));
  afterEach(() => vi.useRealTimers());

  it("con la app abierta, la página va sola: no se recarga", async () => {
    const abierta = cliente();
    const { tocarAviso, openWindow } = cargarSw([abierta]);
    await tocarAviso("/my-shifts?turno=t1");
    expect(abierta.focus).toHaveBeenCalledOnce();
    expect(abierta.postMessage.mock.calls[0][0]).toEqual({ type: "abrir-aviso", url: "/my-shifts?turno=t1" });
    expect(abierta.navigate).not.toHaveBeenCalled();
    expect(openWindow).not.toHaveBeenCalled();
  });

  it("si la página no contesta (una versión anterior), la recarga en la pantalla del aviso", async () => {
    const vieja = cliente({}, null);
    const { tocarAviso } = cargarSw([vieja]);
    const espera = tocarAviso("/my-shifts");
    await vi.advanceTimersByTimeAsync(1500);
    await espera;
    expect(vieja.navigate).toHaveBeenCalledExactlyOnceWith("/my-shifts");
  });

  it("si la página dice que no puede (el destino no es de la app), también la recarga", async () => {
    const abierta = cliente({}, false);
    const { tocarAviso } = cargarSw([abierta]);
    await tocarAviso("https://otro.example/x");
    expect(abierta.navigate).toHaveBeenCalledExactlyOnceWith("https://otro.example/x");
  });

  it("con dos ventanas, le habla a la que se está viendo", async () => {
    const oculta = cliente({ url: `${ORIGEN}/feed`, visibilityState: "hidden" });
    const visible = cliente();
    const { tocarAviso } = cargarSw([oculta, visible]);
    await tocarAviso("/notifications");
    expect(visible.postMessage).toHaveBeenCalledOnce();
    expect(oculta.postMessage).not.toHaveBeenCalled();
  });

  it("con la app cerrada, la abre en la pantalla del aviso; sin destino, en el inicio", async () => {
    const { tocarAviso, openWindow } = cargarSw([]);
    await tocarAviso("/my-shifts");
    await tocarAviso(undefined);
    expect(openWindow.mock.calls).toEqual([["/my-shifts"], ["/"]]);
  });
});
