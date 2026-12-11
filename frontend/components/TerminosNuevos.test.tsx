import { act, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { ReactNode } from "react";
import {
  api,
  bindSessionToken,
  nuevaSesionEnCookie,
  sesionFrenadaPorTerminos,
  setSessionAccount,
  setTermsRequiredHandler,
  TERMS_REQUIRED_CODE,
} from "@/lib/api";

const authState = vi.hoisted(() => ({
  current: {
    user: null as unknown,
    token: null as string | null,
    impersonating: null as unknown,
    logout: () => {},
  },
}));
vi.mock("@/lib/auth-context", () => ({ useAuth: () => authState.current }));
vi.mock("next/navigation", () => ({ usePathname: () => "/my-shifts" }));
vi.mock("next/link", () => ({
  default: ({ children, href }: { children: ReactNode; href: string }) => <a href={href}>{children}</a>,
}));
const reload = vi.fn();
vi.mock("@/lib/restart-at-home", () => ({
  reloadCurrentPage: () => reload(),
  restartAtHome: () => {},
}));
vi.mock("@/components/ui", () => ({
  Modal: ({ open, children, title }: { open: boolean; children: ReactNode; title: string }) =>
    open ? <div role="dialog" aria-label={title}>{children}</div> : null,
  Button: ({
    children,
    onClick,
    disabled,
    loading,
  }: {
    children: ReactNode;
    onClick?: () => void;
    disabled?: boolean;
    loading?: boolean;
  }) => (
    <button onClick={onClick} disabled={disabled || loading}>
      {children}
    </button>
  ),
  useToast: () => () => {},
}));

import TerminosNuevos from "@/components/TerminosNuevos";

const fetchMock = vi.fn();
const json = (status: number, body: unknown = {}) =>
  new Response(status === 204 ? null : JSON.stringify(body), {
    status,
    headers: { "Content-Type": "application/json" },
  });
const freno = () => json(403, { detail: { code: TERMS_REQUIRED_CODE, message: "Aceptá" } });
const cartel = () => screen.queryByRole("dialog");
const sesionDe = (id: string, token: string, requerido: boolean) => ({
  user: { id, terms_acceptance_required: requerido },
  token,
  impersonating: null,
  logout: () => {},
});

beforeEach(() => {
  fetchMock.mockReset();
  reload.mockReset();
  vi.stubGlobal("fetch", fetchMock);
});
afterEach(() => {
  vi.unstubAllGlobals();
  setTermsRequiredHandler(null);
  bindSessionToken(null);
});

describe("TerminosNuevos: cartel por freno del servidor", () => {
  it("si el servidor frena después de haber aceptado (versión nueva con la app abierta), el cartel vuelve", async () => {
    const sesion = nuevaSesionEnCookie();
    bindSessionToken(sesion);
    setSessionAccount("u1");
    authState.current = sesionDe("u1", sesion, true);
    fetchMock.mockImplementation(async (url: string) =>
      url.endsWith("/auth/terms/accept") ? json(204) : json(200, [])
    );
    render(<TerminosNuevos />);
    expect(cartel()).not.toBeNull();
    await act(async () => {
      fireEvent.click(screen.getByText("Acepto"));
    });
    await waitFor(() => expect(cartel()).toBeNull());
    expect(reload).not.toHaveBeenCalled();

    fetchMock.mockImplementation(async () => freno());
    await act(async () => {
      await api.get("/shifts/mine", sesion).catch(() => {});
    });

    expect(sesionFrenadaPorTerminos()).toBe(true);
    expect(cartel()).not.toBeNull();
  });

  it("un 403 de Términos tardío de la sesión anterior no le muestra el cartel a la cuenta que entró después", async () => {
    const s1 = nuevaSesionEnCookie();
    bindSessionToken(s1);
    setSessionAccount("u-a");
    let soltar: () => void = () => {};
    fetchMock.mockImplementation(
      () =>
        new Promise<Response>((resolve) => {
          soltar = () => resolve(freno());
        })
    );
    const viejo = api.get("/shifts/mine", s1).catch(() => {});
    await waitFor(() => expect(fetchMock).toHaveBeenCalled());

    // Sale A y entra B (que sí aceptó) en la misma pestaña.
    const s2 = nuevaSesionEnCookie();
    bindSessionToken(s2);
    setSessionAccount("u-b");
    authState.current = sesionDe("u-b", s2, false);
    render(<TerminosNuevos />);
    expect(cartel()).toBeNull();

    await act(async () => {
      soltar();
      await viejo;
    });

    expect(cartel()).toBeNull();
    expect(sesionFrenadaPorTerminos()).toBe(false);
  });

  it("la misma persona que sale y vuelve a entrar (sesión nueva) no arrastra el cartel del freno anterior", async () => {
    const s1 = nuevaSesionEnCookie();
    bindSessionToken(s1);
    setSessionAccount("u1");
    authState.current = sesionDe("u1", s1, false);
    fetchMock.mockImplementation(async () => freno());
    const { rerender } = render(<TerminosNuevos />);
    await act(async () => {
      await api.get("/shifts/mine", s1).catch(() => {});
    });
    expect(cartel()).not.toBeNull();

    // Sale, acepta en otro lado y vuelve a entrar: mismo id de persona, sesión nueva.
    const s2 = nuevaSesionEnCookie();
    bindSessionToken(s2);
    authState.current = sesionDe("u1", s2, false);
    rerender(<TerminosNuevos />);

    expect(cartel()).toBeNull();
  });

  it("tras aceptar con recarga pendiente, «Acepto» y «Cerrar sesión» siguen bloqueados hasta que recarga", async () => {
    const sesion = nuevaSesionEnCookie();
    bindSessionToken(sesion);
    authState.current = sesionDe("u1", sesion, true);
    fetchMock.mockImplementation(async (url: string) =>
      url.endsWith("/auth/terms/accept") ? json(204) : freno()
    );
    render(<TerminosNuevos />);
    await act(async () => {
      await api.get("/shifts/mine", sesion).catch(() => {});
    });
    await act(async () => {
      fireEvent.click(screen.getByText("Acepto"));
    });
    await waitFor(() => expect(reload).toHaveBeenCalledTimes(1));

    expect(cartel()).not.toBeNull();
    expect((screen.getByText("Acepto") as HTMLButtonElement).disabled).toBe(true);
    expect((screen.getByText("Cerrar sesión") as HTMLButtonElement).disabled).toBe(true);
  });
});
