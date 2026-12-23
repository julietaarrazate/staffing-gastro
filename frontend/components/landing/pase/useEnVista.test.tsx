import { act, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { useEnVista } from "./useEnVista";

function Pieza() {
  const { ref, enVista } = useEnVista<HTMLDivElement>(0);
  return <div ref={ref}>{enVista ? "se ve" : "espera"}</div>;
}

describe("useEnVista", () => {
  afterEach(() => vi.unstubAllGlobals());

  /** Monta la pieza y devuelve cómo mandarle avisos, como el navegador: uno o varios juntos. */
  function montar() {
    let avisar: (entradas: { isIntersecting: boolean }[]) => void = () => {};
    const disconnect = vi.fn();
    vi.stubGlobal(
      "IntersectionObserver",
      class {
        constructor(f: typeof avisar) {
          avisar = f;
        }
        observe() {}
        disconnect = disconnect;
      }
    );
    render(<Pieza />);
    return { avisar: (...e: boolean[]) => act(() => avisar(e.map((isIntersecting) => ({ isIntersecting })))), disconnect };
  }

  it("espera mientras no entra, y después no vuelve atrás", () => {
    const { avisar, disconnect } = montar();
    avisar(false);
    expect(screen.getByText("espera")).toBeTruthy();
    avisar(true);
    expect(screen.getByText("se ve")).toBeTruthy();
    expect(disconnect).toHaveBeenCalled();
  });

  it("no se pierde la entrada si llega en el mismo aviso que el «todavía no»", () => {
    const { avisar } = montar();
    avisar(false, true);
    expect(screen.getByText("se ve")).toBeTruthy();
  });
});
