import { act, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { LISTO_MS, useListo } from "@/lib/use-listo";
import Button from "./Button";

describe("Button · contesta", () => {
  it("mientras manda dice qué está haciendo, con el botón apagado", () => {
    render(
      <Button loading textoCargando="Guardando…">
        Guardar cambios
      </Button>
    );
    const boton = screen.getByRole("button", { name: "Guardando…" });
    expect(boton).toBeDisabled();
    expect(boton).toHaveAttribute("aria-busy", "true");
    // Lo de antes sigue ahí, invisible: el botón no se achica.
    expect(screen.getByText("Guardar cambios")).toHaveClass("invisible");
  });

  it("sin texto propio conserva lo de antes, invisible, para no cambiar de ancho", () => {
    render(<Button loading>Ver más</Button>);
    const boton = screen.getByRole("button", { name: "Cargando…" });
    expect(boton).toBeDisabled();
    const deAntes = screen.getByText("Ver más");
    expect(deAntes).toHaveClass("invisible");
    expect(deAntes).toHaveAttribute("aria-hidden", "true");
  });

  it("cuando salió bien cambia la palabra, no sólo el dibujo, y se le avisa a quien usa lector", () => {
    const { rerender } = render(<Button listo={null}>Copiar</Button>);
    expect(screen.getByRole("status")).toBeEmptyDOMElement();
    const antes = screen.getByRole("button", { name: "Copiar" });
    rerender(<Button listo="Copiado">Copiar</Button>);
    // El mismo botón: no se vuelve a montar ni pierde el foco.
    expect(screen.getByRole("button", { name: "Copiado" })).toBe(antes);
    expect(screen.getByRole("status")).toHaveTextContent("Copiado");
    expect(antes).toBeEnabled();
  });

  it("con `aria-label`, al terminar se lee la palabra nueva y no la etiqueta vieja", () => {
    render(
      <Button listo="Copiada" aria-label="Copiar la clave">
        Copiar
      </Button>
    );
    expect(screen.getByRole("button", { name: "Copiada" })).toBeVisible();
  });

  it("mandando y listo a la vez, gana lo que está pasando", () => {
    render(
      <Button loading textoCargando="Guardando…" listo="Guardado">
        Guardar
      </Button>
    );
    expect(screen.getByRole("button", { name: "Guardando…" })).toBeDisabled();
    expect(screen.getByRole("status")).toBeEmptyDOMElement();
  });
});

describe("useListo", () => {
  beforeEach(() => void vi.useFakeTimers());
  afterEach(() => void vi.useRealTimers());

  function Copiar() {
    const [copiado, avisar] = useListo("Copiado");
    return (
      <Button listo={copiado} onClick={avisar}>
        Copiar
      </Button>
    );
  }

  it("se apaga solo, y otro toque vuelve a contar desde cero", () => {
    render(<Copiar />);
    fireEvent.click(screen.getByRole("button", { name: "Copiar" }));
    act(() => void vi.advanceTimersByTime(LISTO_MS - 100));
    fireEvent.click(screen.getByRole("button", { name: "Copiado" }));
    act(() => void vi.advanceTimersByTime(LISTO_MS - 100));
    expect(screen.getByRole("button", { name: "Copiado" })).toBeVisible();
    act(() => void vi.advanceTimersByTime(200));
    expect(screen.getByRole("button", { name: "Copiar" })).toBeVisible();
  });
});
