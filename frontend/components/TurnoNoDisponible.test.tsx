import { render, screen, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import TurnoNoDisponible from "./TurnoNoDisponible";

/**
 * La pantalla de un turno que fue público y ya no está abierto (se tomó, se
 * canceló o pasó la hora). Antes ese link mostraba «404 | This page could not
 * be found.», en inglés y sin salida. `/turno/[id]` se arma en el servidor,
 * así que Playwright (API mockeada sólo en el navegador) no llega: acá se
 * prueba el componente, que es el que elige la salida según la sesión.
 */

const auth = vi.hoisted(() => ({
  value: { user: null as null | { role: string }, token: null as null | string, loading: false },
}));
const replace = vi.fn();
const get = vi.fn();
vi.mock("@/lib/auth-context", () => ({ useAuth: () => auth.value }));
vi.mock("next/navigation", () => ({ useRouter: () => ({ replace }) }));
vi.mock("@/lib/api", () => ({ api: { get: (...a: unknown[]) => get(...a) } }));

function link(name: string) {
  return screen.getByRole("link", { name });
}

beforeEach(() => {
  auth.value = { user: null, token: null, loading: false };
  replace.mockReset();
  get.mockReset();
});

describe("TurnoNoDisponible", () => {
  it("lo dice en castellano y explica por qué", () => {
    render(<TurnoNoDisponible id="s1" />);
    expect(
      screen.getByRole("heading", { level: 1, name: "Este turno ya no está disponible" }),
    ).toBeInTheDocument();
    expect(screen.getByText("Ya se cubrió o el comercio lo dio de baja.")).toBeInTheDocument();
    expect(screen.queryByText(/could not be found/i)).not.toBeInTheDocument();
  });

  it("a un trabajador con sesión lo lleva a ver otros turnos en su Inicio", () => {
    auth.value = { user: { role: "worker" }, token: "t", loading: false };
    render(<TurnoNoDisponible id="s1" />);
    expect(link("Ver otros turnos")).toHaveAttribute("href", "/feed");
    // Si era un turno al que se había postulado, el resultado está en Mis turnos.
    expect(link("Ver mis turnos")).toHaveAttribute("href", "/my-shifts");
  });

  it("sin sesión invita a crear el perfil (o a entrar, si ya tiene cuenta)", () => {
    render(<TurnoNoDisponible id="s1" />);
    expect(link("Crear mi perfil gratis")).toHaveAttribute("href", "/register?rol=trabajador");
    expect(link("Ya tengo cuenta")).toHaveAttribute("href", "/login");
    // El Inicio pide sesión: no se le ofrece un botón que rebota en el login.
    expect(screen.queryByRole("link", { name: "Ver otros turnos" })).not.toBeInTheDocument();
  });

  it("a un comercio lo devuelve a su panel", () => {
    auth.value = { user: { role: "employer" }, token: null, loading: false };
    render(<TurnoNoDisponible id="s1" />);
    expect(link("Ir a mi panel")).toHaveAttribute("href", "/shifts");
    expect(screen.queryByRole("link", { name: "Ver otros turnos" })).not.toBeInTheDocument();
  });

  it("al comercio dueño del turno lo manda a ese turno en su panel, no al mensaje", async () => {
    auth.value = { user: { role: "employer" }, token: "t", loading: false };
    get.mockResolvedValue({ id: "s1" });
    render(<TurnoNoDisponible id="s1" />);
    await waitFor(() => expect(replace).toHaveBeenCalledWith("/shifts/s1/candidates"));
    expect(get).toHaveBeenCalledWith("/shifts/s1", "t");
    expect(screen.queryByRole("link")).not.toBeInTheDocument();
  });

  it("al comercio que no es el dueño (404) le queda el aviso y su panel", async () => {
    auth.value = { user: { role: "employer" }, token: "t", loading: false };
    get.mockRejectedValue(new Error("404"));
    render(<TurnoNoDisponible id="s1" />);
    expect(await screen.findByRole("link", { name: "Ir a mi panel" })).toHaveAttribute("href", "/shifts");
    expect(replace).not.toHaveBeenCalled();
  });

  it("a la admin la devuelve a su panel", () => {
    auth.value = { user: { role: "admin" }, token: "t", loading: false };
    render(<TurnoNoDisponible id="s1" />);
    expect(link("Ir al panel")).toHaveAttribute("href", "/admin");
  });

  it("mientras no se sabe si hay sesión no muestra una salida equivocada", () => {
    auth.value = { user: null, token: null, loading: true };
    render(<TurnoNoDisponible id="s1" />);
    expect(screen.getByRole("heading", { level: 1 })).toBeInTheDocument();
    expect(screen.queryByRole("link")).not.toBeInTheDocument();
  });
});
