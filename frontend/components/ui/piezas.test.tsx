import { fireEvent, render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { WORKER_SKILLS } from "@/lib/types";
import { SKILL_HERO_TONE, tonoOficio } from "@/lib/skill-style";
import BloqueNegro, { Cifra, Cifras } from "./BloqueNegro";
import BotonPaso from "./BotonPaso";
import { CuadroOficio } from "./Cuadro";

describe("piezas compartidas «hechas a mano»", () => {
  it("cada oficio lleva su tono con letra blanca; el mozo va en negro y no en el gris claro de la marca", () => {
    for (const oficio of WORKER_SKILLS) {
      expect(tonoOficio(oficio)).toContain("text-white");
      expect(tonoOficio(oficio)).not.toContain("bg-brand");
      if (oficio !== "mozo") expect(tonoOficio(oficio)).toContain(SKILL_HERO_TONE[oficio]);
    }
  });

  it("el cuadradito es un dibujo: no se lee en voz alta", () => {
    const { container } = render(<CuadroOficio position="bartender" />);
    expect(container.querySelector('[data-oficio="bartender"]')).toHaveAttribute("aria-hidden", "true");
  });

  it("− y + dicen qué hacen y en el tope siguen recibiendo el foco", () => {
    const sumar = vi.fn();
    render(<BotonPaso signo="mas" aria-label="Sumar un mozo" aria-disabled onClick={sumar} />);
    const boton = screen.getByRole("button", { name: "Sumar un mozo" });
    boton.focus();
    expect(boton).toHaveFocus();
    fireEvent.click(boton);
    // Quien lo usa decide qué hacer en el tope (avisar), no el botón.
    expect(sumar).toHaveBeenCalledOnce();
  });

  it("el bloque muestra su título y sus cifras con el rótulo", () => {
    render(
      <BloqueNegro titulo="Nuevo evento">
        <Cifras>
          <Cifra ancha valor="$ 125.000" rotulo="en total" testId="total" />
          <Cifra valor={8} rotulo="personas" />
        </Cifras>
      </BloqueNegro>
    );
    expect(screen.getByText("Nuevo evento")).toBeVisible();
    expect(screen.getByTestId("total")).toHaveTextContent("$ 125.000");
    expect(screen.getByText("personas")).toBeVisible();
  });
});
