import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";
import EmptyState from "./EmptyState";

describe("EmptyState · siempre dice qué hacer", () => {
  it("sin acción, muestra el «qué hacer»", () => {
    render(<EmptyState title="No hay tickets acá" queHacer="Cuando alguien reporte un problema, aparece en esta lista." />);
    expect(screen.getByRole("heading", { name: "No hay tickets acá" })).toBeInTheDocument();
    expect(screen.getByText("Cuando alguien reporte un problema, aparece en esta lista.")).toBeInTheDocument();
  });

  it("con acción: la principal va en tomate salvo `liso`", async () => {
    const onClick = vi.fn();
    const { rerender } = render(
      <EmptyState title="Todavía no hay turno a tu nombre" primaryAction={{ label: "Buscar turnos", onClick }} />
    );
    const boton = screen.getByRole("button", { name: "Buscar turnos" });
    expect(boton).toHaveClass("boton-relieve");
    await userEvent.click(boton);
    expect(onClick).toHaveBeenCalledTimes(1);
    rerender(<EmptyState title="Todavía no hay turno a tu nombre" primaryAction={{ label: "Buscar turnos", onClick, liso: true }} />);
    expect(screen.getByRole("button", { name: "Buscar turnos" })).not.toHaveClass("boton-relieve");
  });

  it("compacto: sin ícono, con el mismo contrato", () => {
    const { container } = render(<EmptyState compacto title="Todavía no tiene reseñas." queHacer="Aparecen después de un turno." />);
    expect(container.querySelector(".empty-state-icono")).toBeNull();
    expect(screen.getByText("Aparecen después de un turno.")).toBeInTheDocument();
  });

  it("el tipo no deja un vacío sin acción ni «qué hacer»", () => {
    // Estas líneas no compilan a propósito: si un día compilan, el contrato se rompió
    // (`npm run typecheck` lo marca como «@ts-expect-error sin uso»).
    // @ts-expect-error — falta `queHacer` o una acción.
    const soloTitulo = <EmptyState title="No hay nada" />;
    // @ts-expect-error — un subtítulo suelto no alcanza: sin acción va `queHacer`.
    const conSubtitulo = <EmptyState title="No hay nada" subtitle="Nada por acá." />;
    expect([soloTitulo, conSubtitulo]).toHaveLength(2);
  });
});
