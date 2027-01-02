import { useState } from "react";
import { fireEvent, render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import FilaQueSeAbre from "./FilaQueSeAbre";

function Prueba({ de = false }: { de?: boolean }) {
  const [abierta, setAbierta] = useState(de);
  return (
    <FilaQueSeAbre abierta={abierta} onCambiar={setAbierta} cabecera={<span>Evento</span>}>
      <a href="/x">Adentro</a>
    </FilaQueSeAbre>
  );
}

describe("FilaQueSeAbre", () => {
  it("cerrada no monta lo de adentro; al tocar se abre y al volver a tocar queda inerte", () => {
    render(<Prueba />);
    const boton = screen.getByRole("button", { name: "Evento" });
    expect(boton).toHaveAttribute("aria-expanded", "false");
    expect(screen.queryByText("Adentro")).toBeNull();

    fireEvent.click(boton);
    expect(boton).toHaveAttribute("aria-expanded", "true");
    const cuerpo = document.getElementById(boton.getAttribute("aria-controls")!)!;
    expect(cuerpo).toContainElement(screen.getByText("Adentro"));
    expect(cuerpo).not.toHaveAttribute("inert");

    fireEvent.click(boton);
    expect(boton).toHaveAttribute("aria-expanded", "false");
    expect(cuerpo).toHaveAttribute("inert");
    expect(screen.getByText("Adentro")).toBeInTheDocument();
  });

  it("puede nacer abierta", () => {
    render(<Prueba de />);
    expect(screen.getByRole("link", { name: "Adentro" })).toBeInTheDocument();
  });
});
