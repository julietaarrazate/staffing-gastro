import { cleanup, render, screen, within } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";
import PreChequeoAsistente, { faltanDe, type RenglonChequeo } from "./PreChequeoAsistente";

afterEach(cleanup);

// El caso de Julieta (2026-12-20) antes del arreglo del servidor: el inicio
// cargado, sin fin ni pago.
const renglones: RenglonChequeo[] = [
  { clave: "puesto", etiqueta: "Puesto", valor: "Mozo/a", falta: null },
  { clave: "dia", etiqueta: "Día", valor: "Domingo, 20 de diciembre", falta: null },
  { clave: "desde", etiqueta: "Desde", valor: "20:00", falta: null },
  { clave: "hasta", etiqueta: "Hasta", valor: null, falta: "Cuándo termina" },
  { clave: "pago", etiqueta: "Pago", valor: null, falta: "El pago" },
  { clave: "extras", etiqueta: "Extras", valor: "Sin propinas" },
  { clave: "donde", etiqueta: "Dónde", valor: "Gorriti 5000", falta: null },
];

describe("faltanDe", () => {
  it("lista lo que falta de los mismos renglones, sin repetir", () => {
    expect(faltanDe(renglones)).toEqual(["Cuándo termina", "El pago"]);
    expect(
      faltanDe([
        { clave: "dia", etiqueta: "Día", valor: null, falta: "Cuándo empieza" },
        { clave: "desde", etiqueta: "Desde", valor: null, falta: "Cuándo empieza" },
      ])
    ).toEqual(["Cuándo empieza"]);
  });

  it("un renglón sin valor y sin `falta` se lista con su etiqueta", () => {
    expect(faltanDe([{ clave: "x", etiqueta: "Nombre", valor: null }])).toEqual(["Nombre"]);
  });

  it("con valor, sólo si dice qué está mal (lista de un rol)", () => {
    expect(
      faltanDe([{ clave: "r", etiqueta: "Puesto", valor: "2 × Mozo/a", falta: ["El pago de Mozo/a"] }])
    ).toEqual(["El pago de Mozo/a"]);
  });
});

describe("PreChequeoAsistente", () => {
  it("cada «Falta completar» del lado de un dato está en el recuadro, y al revés", () => {
    render(<PreChequeoAsistente renglones={renglones} supuestos={[]} confirmado={false} onConfirmar={() => {}} />);
    const sinCompletar = screen
      .getAllByText("Falta completar", { selector: "span" })
      .map((el) => el.closest("div")?.querySelector("dt")?.textContent);
    expect(sinCompletar).toEqual(["Hasta", "Pago"]);
    const recuadro = within(screen.getByTestId("pre-chequeo-faltan"));
    expect(recuadro.getAllByRole("listitem").map((li) => li.textContent)).toEqual(["Cuándo termina", "El pago"]);
    expect(screen.getByRole("switch", { name: "Está todo bien" })).toBeDisabled();
  });

  it("completo, sin recuadro y se puede confirmar", () => {
    const completos = renglones.map((r) => ({ ...r, valor: r.valor ?? "listo", falta: null }));
    render(<PreChequeoAsistente renglones={completos} supuestos={[]} confirmado={false} onConfirmar={() => {}} />);
    expect(screen.queryByTestId("pre-chequeo-faltan")).toBeNull();
    expect(screen.getByRole("switch", { name: "Está todo bien" })).toBeEnabled();
  });
});
