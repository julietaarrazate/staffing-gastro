import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import type { ReactNode } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

// X6 (auditoría previa a la beta, 2026-12-27): si el control de robot no carga
// (navegador de adentro de Instagram, redes con filtro), los botones de entrar
// y crear cuenta quedaban apagados para siempre, sin nada para tocar.

const turnstile = vi.hoisted(() => ({ cargar: vi.fn(), guardarToken: vi.fn() }));
vi.mock("@/lib/turnstile", () => ({
  TURNSTILE_SITE_KEY: "clave-de-prueba",
  TURNSTILE_ORIGIN: "https://challenges.cloudflare.com",
  TURNSTILE_SCRIPT_SRC: "https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit",
  cargarTurnstile: turnstile.cargar,
  setTurnstileToken: turnstile.guardarToken,
}));
vi.mock("react-dom", async (original) => ({ ...(await original<typeof import("react-dom")>()), preconnect: vi.fn(), preload: vi.fn() }));
vi.mock("@/components/ui", () => ({
  Button: ({ children, onClick, type }: { children: ReactNode; onClick?: () => void; type?: "button" | "submit" }) => (
    <button type={type} onClick={onClick}>
      {children}
    </button>
  ),
}));

import TurnstileWidget from "./TurnstileWidget";

type Opciones = Record<string, (valor?: string) => unknown>;

function apiDePrueba() {
  const opciones: { actuales: Opciones | null } = { actuales: null };
  const api = {
    render: vi.fn((_el: HTMLElement, o: Opciones) => {
      opciones.actuales = o;
      return "widget-1";
    }),
    reset: vi.fn(),
    remove: vi.fn(),
  };
  return { api, opciones };
}

describe("TurnstileWidget cuando el control de robot falla", () => {
  beforeEach(() => {
    turnstile.cargar.mockReset();
    turnstile.guardarToken.mockReset();
  });
  afterEach(() => {
    cleanup();
    delete (window as { turnstile?: unknown }).turnstile;
  });

  it("mientras carga no muestra ningún aviso", async () => {
    turnstile.cargar.mockReturnValue(new Promise(() => {}));
    render(<TurnstileWidget />);
    await act(async () => {});
    expect(screen.queryByRole("alert")).toBeNull();
    expect(screen.queryByRole("button", { name: "Reintentar" })).toBeNull();
  });

  it("si no carga, lo dice, deja reintentar y dice qué hacer si sigue sin andar", async () => {
    turnstile.cargar.mockRejectedValueOnce(new Error("turnstile"));
    const alCambiar = vi.fn();
    render(<TurnstileWidget onTokenChange={alCambiar} />);

    const aviso = await screen.findByRole("alert");
    expect(aviso.textContent).toContain("No pudimos cargar el control de seguridad");
    expect(aviso.textContent).toContain("Chrome o Safari");
    expect(alCambiar).toHaveBeenLastCalledWith(null);

    // «Reintentar» lo baja de nuevo; si ahora carga, el aviso se va.
    const { api } = apiDePrueba();
    turnstile.cargar.mockResolvedValueOnce(api);
    const boton = screen.getByRole("button", { name: "Reintentar" });
    expect(boton.getAttribute("type")).toBe("button"); // no envía el formulario
    await act(async () => {
      fireEvent.click(boton);
    });
    expect(turnstile.cargar).toHaveBeenCalledTimes(2);
    expect(api.render).toHaveBeenCalledTimes(1);
    expect(screen.queryByRole("alert")).toBeNull();
  });

  it("si reintenta y vuelve a fallar, el aviso sigue ahí", async () => {
    turnstile.cargar.mockRejectedValue(new Error("turnstile"));
    render(<TurnstileWidget />);
    await screen.findByRole("alert");
    await act(async () => {
      fireEvent.click(screen.getByRole("button", { name: "Reintentar" }));
    });
    expect(turnstile.cargar).toHaveBeenCalledTimes(2);
    expect(screen.getByRole("alert").textContent).toContain("No pudimos cargar el control de seguridad");
    expect(screen.queryByRole("status")).toBeNull();
  });

  it("mientras reintenta lo dice, para que el toque conteste", async () => {
    turnstile.cargar.mockRejectedValueOnce(new Error("turnstile"));
    render(<TurnstileWidget />);
    await screen.findByRole("alert");
    turnstile.cargar.mockReturnValueOnce(new Promise(() => {}));
    await act(async () => {
      fireEvent.click(screen.getByRole("button", { name: "Reintentar" }));
    });
    expect(screen.queryByRole("alert")).toBeNull();
    expect(screen.getByRole("status").textContent).toContain("Probando de nuevo");
  });

  it("si el control llega tarde (después del tope de espera), se dibuja solo", async () => {
    turnstile.cargar.mockRejectedValueOnce(new Error("turnstile"));
    render(<TurnstileWidget />);
    await screen.findByRole("alert");

    // El script que se dio por perdido termina de bajar y deja `window.turnstile`.
    const { api } = apiDePrueba();
    turnstile.cargar.mockResolvedValue(api);
    (window as { turnstile?: unknown }).turnstile = api;
    await waitFor(() => expect(api.render).toHaveBeenCalledTimes(1), { timeout: 3000 });
    expect(screen.queryByRole("alert")).toBeNull();
  });

  it("si carga pero el control da error, deja reintentar sin bajarlo de nuevo, y al resolverse el aviso se va", async () => {
    const { api, opciones } = apiDePrueba();
    turnstile.cargar.mockResolvedValue(api);
    const alCambiar = vi.fn();
    render(<TurnstileWidget onTokenChange={alCambiar} />);
    await act(async () => {});
    (window as { turnstile?: unknown }).turnstile = api;
    expect(screen.queryByRole("alert")).toBeNull();

    act(() => {
      opciones.actuales?.["error-callback"]("300030");
    });
    expect(screen.getByRole("alert").textContent).toContain("El control de seguridad no pudo terminar");
    expect(alCambiar).toHaveBeenLastCalledWith(null);

    await act(async () => {
      fireEvent.click(screen.getByRole("button", { name: "Reintentar" }));
    });
    expect(api.reset).toHaveBeenCalledWith("widget-1");
    expect(turnstile.cargar).toHaveBeenCalledTimes(1);

    act(() => {
      opciones.actuales?.callback("un-token");
    });
    expect(alCambiar).toHaveBeenLastCalledWith("un-token");
    expect(screen.queryByRole("alert")).toBeNull();
  });

  it("si el control baja pero no se puede dibujar, lo dice y no queda reintentando solo", async () => {
    const { api } = apiDePrueba();
    api.render.mockImplementation(() => {
      throw new Error("parámetro inválido");
    });
    turnstile.cargar.mockResolvedValue(api);
    (window as { turnstile?: unknown }).turnstile = api;
    render(<TurnstileWidget />);
    expect((await screen.findByRole("alert")).textContent).toContain("El control de seguridad no pudo terminar");
    await new Promise((r) => setTimeout(r, 1300));
    expect(api.render).toHaveBeenCalledTimes(1);
  });

  it("en un navegador que el control no soporta, también lo dice", async () => {
    const { api, opciones } = apiDePrueba();
    turnstile.cargar.mockResolvedValue(api);
    render(<TurnstileWidget />);
    await act(async () => {});
    act(() => {
      opciones.actuales?.["unsupported-callback"]();
    });
    expect(screen.getByRole("alert").textContent).toContain("Chrome o Safari");
  });
});
