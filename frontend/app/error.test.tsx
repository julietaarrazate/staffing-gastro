import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, describe, expect, it, vi } from "vitest";
import ErrorGeneral from "./error";

const original = window.location;
afterEach(() => {
  Object.defineProperty(window, "location", { configurable: true, value: original });
});

describe("app/error.tsx", () => {
  it("dice qué pasó, ofrece «Probar de nuevo» y un link a inicio, sin mostrar el error técnico", async () => {
    const reset = vi.fn();
    const reload = vi.fn();
    Object.defineProperty(window, "location", { configurable: true, value: { ...original, reload } });
    render(<ErrorGeneral error={new Error("boom interno")} reset={reset} />);
    expect(screen.getByRole("heading", { name: "Algo salió mal" })).toBeInTheDocument();
    expect(screen.queryByText(/boom interno/)).toBeNull();
    expect(screen.getByRole("link", { name: "Ir al inicio" })).toHaveAttribute("href", "/");
    // «Probar de nuevo» recarga la página entera: el `reset` de Next vuelve a
    // dibujar con lo que ya está en memoria y, si eso falla, se rompe igual.
    await userEvent.click(screen.getByRole("button", { name: "Probar de nuevo" }));
    expect(reload).toHaveBeenCalledTimes(1);
    expect(reset).not.toHaveBeenCalled();
  });
});
