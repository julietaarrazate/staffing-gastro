import { act, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import Reveal from "./Reveal";
import PinVivo from "./pase/PinVivo";
import { montarRastro } from "./pase/rastroDelCierre";

/**
 * Con el hilo ocupado (la página recién arranca y la persona ya bajó) el navegador entrega juntos los avisos «todavía no» y
 * «ya entró». Mirando sólo el primero, el cierre de la landing quedaba negro: sin el título, sin los botones y sin las tarjetas.
 */
type Aviso = { isIntersecting: boolean };
let observadores: { avisar: (e: Aviso[]) => void; disconnect: ReturnType<typeof vi.fn> }[] = [];
const avisar = (...e: boolean[]) => act(() => observadores.at(-1)!.avisar(e.map((isIntersecting) => ({ isIntersecting }))));

beforeEach(() => {
  observadores = [];
  vi.stubGlobal(
    "IntersectionObserver",
    class {
      disconnect = vi.fn();
      constructor(f: (e: Aviso[]) => void) {
        observadores.push({ avisar: f, disconnect: this.disconnect });
      }
      observe() {}
    }
  );
  // Una compu con mouse y sin «reducir movimiento».
  vi.stubGlobal("matchMedia", (q: string) => ({ matches: q.includes("hover"), addEventListener() {}, removeEventListener() {} }));
});
afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe("Reveal", () => {
  function montar() {
    // Está debajo de la pantalla: arranca escondido.
    vi.spyOn(Element.prototype, "getBoundingClientRect").mockReturnValue({ top: window.innerHeight + 500 } as DOMRect);
    render(<Reveal>¿Te falta alguien hoy?</Reveal>);
    return screen.getByText("¿Te falta alguien hoy?");
  }

  it("espera escondido hasta que entra, y entra una sola vez", () => {
    const el = montar();
    expect(el.dataset.reveal).toBe("pending");
    avisar(false);
    expect(el.dataset.reveal).toBe("pending");
    avisar(true);
    expect(el.dataset.reveal).toBe("shown");
    expect(observadores.at(-1)!.disconnect).toHaveBeenCalled();
  });

  it("se muestra aunque «ya entró» llegue junto con «todavía no»", () => {
    const el = montar();
    avisar(false, true);
    expect(el.dataset.reveal).toBe("shown");
  });

  it("también si pasó de largo: entró y salió en el mismo aviso", () => {
    const el = montar();
    avisar(true, false);
    expect(el.dataset.reveal).toBe("shown");
  });
});

describe("el pin del pie", () => {
  it("se ve aunque «ya entró» llegue junto con «todavía no»", () => {
    render(<PinVivo>pin</PinVivo>);
    const el = screen.getByText("pin");
    expect(el.dataset.pin).toBe("espera");
    avisar(false, true);
    expect(el.dataset.pin).toBe("visto");
  });
});

describe("el cierre", () => {
  function montar() {
    const seccion = document.createElement("section");
    const animate = vi.fn();
    const tarjetas = [0, 1, 2].map(() => Object.assign(document.createElement("img"), { animate, getAnimations: () => [] }));
    seccion.append(...tarjetas);
    const desarmar = montarRastro(seccion, tarjetas);
    return { animate, desarmar };
  }

  it("arranca aunque «ya entró» llegue junto con «todavía no»", () => {
    const { animate, desarmar } = montar();
    expect(animate).not.toHaveBeenCalled();
    avisar(false, true);
    expect(animate).toHaveBeenCalledTimes(1);
    desarmar();
  });

  it("queda quieto si lo último es que salió", () => {
    const { animate, desarmar } = montar();
    avisar(true, false);
    expect(animate).not.toHaveBeenCalled();
    desarmar();
  });
});
