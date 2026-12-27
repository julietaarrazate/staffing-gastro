import { render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import BloqueNegro, { Cifra, Cifras } from "./BloqueNegro";
import { CuadroPapel } from "./Cuadro";

describe("piezas compartidas «hechas a mano»", () => {
  it("el cuadradito es un dibujo: no se lee en voz alta", () => {
    render(<CuadroPapel>dibujo</CuadroPapel>);
    expect(screen.getByText("dibujo")).toHaveAttribute("aria-hidden", "true");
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
