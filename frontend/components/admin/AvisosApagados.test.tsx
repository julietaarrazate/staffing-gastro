import { render, screen, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { EstadoCapacidad, Plataforma } from "@/lib/capacidades";
import AvisosApagados from "./AvisosApagados";

let capacidad: { listo: boolean; estado: EstadoCapacidad; plataforma: Plataforma };
vi.mock("@/lib/capacidades", () => ({ useCapacidad: () => capacidad }));
const suscripcion = vi.fn();
vi.mock("@/lib/push", () => ({ getCurrentPushSubscription: () => suscripcion() }));

const linea = () => screen.queryByTestId("avisos-apagados");

beforeEach(() => {
  capacidad = { listo: true, estado: "pendiente", plataforma: "android" };
  suscripcion.mockReset().mockResolvedValue(null);
});

describe("AvisosApagados", () => {
  it("si este aparato no tiene avisos, lo dice y lleva a prenderlos", async () => {
    render(<AvisosApagados />);
    await waitFor(() => expect(linea()).toHaveTextContent("En este teléfono los avisos están apagados."));
    expect(screen.getByRole("link", { name: "Prenderlos" })).toHaveAttribute("href", "/profile/settings");
  });

  it.each<[string, EstadoCapacidad, Plataforma]>([
    ["en la compu", "pendiente", "compu"],
    ["si los bloqueó", "denegado", "android"],
    ["en un iPhone sin Oído en la pantalla de inicio", "instalar", "iphone"],
    ["en un iPhone viejo", "sin_soporte", "iphone"],
  ])("también %s", async (_, estado, plataforma) => {
    capacidad = { listo: true, estado, plataforma };
    render(<AvisosApagados />);
    await waitFor(() => expect(linea()).toHaveTextContent(plataforma === "compu" ? "En esta compu" : "En este teléfono"));
  });

  it("con los avisos prendidos no dice nada", async () => {
    suscripcion.mockResolvedValue({ endpoint: "x" });
    render(<AvisosApagados />);
    await waitFor(() => expect(suscripcion).toHaveBeenCalled());
    await Promise.resolve();
    expect(linea()).toBeNull();
  });

  it.each<[string, EstadoCapacidad]>([
    ["sin conexión", "sin_conexion"],
    ["en un navegador que no los tiene", "sin_soporte"],
  ])("%s no ofrece algo que no va a andar", async (_, estado) => {
    capacidad = { listo: true, estado, plataforma: "android" };
    render(<AvisosApagados />);
    await waitFor(() => expect(suscripcion).toHaveBeenCalled());
    await Promise.resolve();
    expect(linea()).toBeNull();
  });

  it("si no se puede leer, no afirma nada", async () => {
    suscripcion.mockRejectedValue(new Error("sin permiso"));
    render(<AvisosApagados />);
    await waitFor(() => expect(suscripcion).toHaveBeenCalled());
    await Promise.resolve();
    expect(linea()).toBeNull();
  });
});
