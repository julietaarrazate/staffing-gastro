import { act, render } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const motion = vi.hoisted(() => ({ reduced: false }));
vi.mock("motion/react", () => ({ useInView: () => true, useReducedMotion: () => motion.reduced }));

import MinutosSinCubrir from "./MinutosSinCubrir";

const seVe = (c: HTMLElement) => c.querySelector('[aria-hidden="true"]')?.textContent ?? c.textContent;

describe("MinutosSinCubrir", () => {
  beforeEach(() => {
    motion.reduced = false;
    vi.useFakeTimers({ toFake: ["requestAnimationFrame", "cancelAnimationFrame", "performance"] });
  });
  afterEach(() => vi.useRealTimers());

  it("el que apura sube desde cero, y mientras tanto la página ya dice los minutos de verdad", () => {
    const { container } = render(<MinutosSinCubrir minutos={25} cuenta />);
    expect(seVe(container)).toBe("0 min");
    expect(container.querySelector(".sr-only")).toHaveTextContent("25 min");
    act(() => vi.advanceTimersByTime(1000));
    expect(container).toHaveTextContent(/^25 min$/);
  });

  it("los demás no cuentan", () => {
    const { container } = render(<MinutosSinCubrir minutos={50} />);
    expect(container).toHaveTextContent(/^50 min$/);
  });

  it("con reducir movimiento no cuenta", () => {
    motion.reduced = true;
    const { container } = render(<MinutosSinCubrir minutos={25} cuenta />);
    expect(container).toHaveTextContent(/^25 min$/);
  });

  it("lo que lleva más de un día no cuenta desde cero", () => {
    const { container } = render(<MinutosSinCubrir minutos={3 * 24 * 60} cuenta />);
    expect(container).toHaveTextContent(/^3 d$/);
  });

  it("pasado un minuto entra la cifra nueva, sin volver a contar", () => {
    const { container, rerender } = render(<MinutosSinCubrir minutos={25} cuenta />);
    act(() => vi.advanceTimersByTime(1000));
    rerender(<MinutosSinCubrir minutos={26} cuenta />);
    expect(container).toHaveTextContent(/^26 min$/);
  });

  it("una tarjeta que queda primera después no empieza a contar", () => {
    const { container, rerender } = render(<MinutosSinCubrir minutos={50} />);
    rerender(<MinutosSinCubrir minutos={50} cuenta />);
    expect(container).toHaveTextContent(/^50 min$/);
  });
});
