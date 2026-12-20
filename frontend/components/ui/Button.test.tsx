import { render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import Button from "./Button";

describe("Button · motivo del botón apagado", () => {
  it("apagado con motivo: lo muestra debajo y lo ata con aria-describedby", () => {
    render(
      <Button disabled motivoApagado="Elegí un puesto para seguir.">
        Continuar
      </Button>
    );
    const boton = screen.getByRole("button", { name: "Continuar" });
    expect(boton).toBeDisabled();
    expect(boton).toHaveAccessibleDescription("Elegí un puesto para seguir.");
  });

  it("habilitado (o con motivo null) no muestra ningún motivo", () => {
    const { rerender } = render(<Button motivoApagado="Elegí un puesto para seguir.">Continuar</Button>);
    expect(screen.queryByText("Elegí un puesto para seguir.")).toBeNull();
    expect(screen.getByRole("button")).not.toHaveAttribute("aria-describedby");
    rerender(
      <Button disabled motivoApagado={null}>
        Continuar
      </Button>
    );
    expect(screen.getByRole("button")).not.toHaveAttribute("aria-describedby");
  });

  it("mientras carga no muestra el motivo: el botón está mandando, no le falta nada", () => {
    render(
      <Button disabled loading motivoApagado="Elegí un puesto para seguir.">
        Continuar
      </Button>
    );
    expect(screen.queryByText("Elegí un puesto para seguir.")).toBeNull();
  });

  it("al habilitarse no se vuelve a montar (no pierde el foco)", () => {
    const { rerender } = render(
      <Button disabled motivoApagado="Falta algo.">
        Continuar
      </Button>
    );
    const antes = screen.getByRole("button");
    rerender(<Button motivoApagado={null}>Continuar</Button>);
    expect(screen.getByRole("button")).toBe(antes);
  });

  it("suma un aria-describedby externo (el motivo que la pantalla muestra en otro lugar)", () => {
    render(
      <>
        <p id="motivo-afuera">Completá lo que falta para publicar.</p>
        <Button disabled aria-describedby="motivo-afuera">
          Publicar turno
        </Button>
      </>
    );
    expect(screen.getByRole("button")).toHaveAccessibleDescription("Completá lo que falta para publicar.");
  });

  it("con motivo, márgenes y ancho de `className` van al envoltorio (que es flex, no inline)", () => {
    render(
      <Button disabled className="mt-3 w-full boton-compu" motivoApagado="Subí la selfie para enviar.">
        Enviar a revisión
      </Button>
    );
    const boton = screen.getByRole("button", { name: "Enviar a revisión" });
    const envoltorio = boton.parentElement!;
    expect(envoltorio).toHaveClass("flex", "w-full", "mt-3");
    expect(envoltorio).not.toHaveClass("inline-flex");
    expect(boton).toHaveClass("w-full", "boton-compu");
    expect(boton).not.toHaveClass("mt-3");
  });

  it("sin motivo, `className` queda entero en el botón", () => {
    render(<Button className="mt-3 w-full">Enviar</Button>);
    expect(screen.getByRole("button")).toHaveClass("mt-3", "w-full");
  });
});
