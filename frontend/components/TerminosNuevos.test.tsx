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
const ruta = vi.hoisted(() => ({ actual: "/my-shifts" }));
vi.mock("next/navigation", () => ({ usePathname: () => ruta.actual }));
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
  ruta.actual = "/my-shifts";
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

  it("si el rechazo llegó antes de que el cartel empezara a escuchar, igual aparece", async () => {
    // La pantalla pide sus datos apenas hay sesión: su 403 puede ganarle al
    // montaje del cartel. `api.ts` lo deja anotado y el cartel lo levanta.
    const sesion = nuevaSesionEnCookie();
    bindSessionToken(sesion);
    setSessionAccount("u1");
    authState.current = sesionDe("u1", sesion, false);
    fetchMock.mockImplementation(async () => freno());
    await api.get("/shifts/mine", sesion).catch(() => {});
    expect(sesionFrenadaPorTerminos()).toBe(true);

    render(<TerminosNuevos />);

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

describe("TerminosNuevos: lo que se puede hacer sin aceptar", () => {
  const conRol = (role: string) => {
    const sesion = nuevaSesionEnCookie();
    bindSessionToken(sesion);
    setSessionAccount("u1");
    authState.current = {
      user: { id: "u1", role, terms_acceptance_required: true },
      token: sesion,
      impersonating: null,
      logout: () => {},
    };
  };
  const enlaces = () =>
    Array.from(cartel()?.querySelectorAll("a") ?? []).map((a) => a.getAttribute("href"));

  it("a un trabajador le ofrece escribir a soporte, y no el plan (no tiene)", () => {
    conRol("worker");
    render(<TerminosNuevos />);
    expect(enlaces()).toContain("/support");
    expect(enlaces()).not.toContain("/subscription");
    expect(cartel()?.textContent).not.toContain("plan");
  });

  it("a un comercio le ofrece además su plan, para darlo de baja o arrepentirse", () => {
    conRol("employer");
    render(<TerminosNuevos />);
    expect(enlaces()).toContain("/support");
    expect(enlaces()).toContain("/subscription");
    expect(cartel()?.textContent).toContain("darlo de baja o arrepentirte");
  });

  it.each(["/support", "/support/7f3c", "/subscription", "/terminos", "/privacidad"])(
    "no tapa %s",
    (pathname) => {
      conRol("employer");
      ruta.actual = pathname;
      render(<TerminosNuevos />);
      expect(cartel()).toBeNull();
    }
  );

  // Sólo esas pantallas: un nombre parecido o una pantalla de adentro de otra
  // sección no quedan libres.
  it.each(["/supporters", "/subscriptions", "/shifts/new", "/profile/settings", "/chats/abc"])(
    "sigue tapando %s",
    (pathname) => {
      conRol("employer");
      ruta.actual = pathname;
      render(<TerminosNuevos />);
      expect(cartel()).not.toBeNull();
    }
  );

  // La excepción es para quien reclama por lo suyo. La admin atiende los
  // tickets de los demás: el servidor la frena igual, y el cartel también.
  it.each(["/support", "/support/7f3c", "/subscription"])(
    "a la admin sí le tapa %s, y no le ofrece soporte",
    (pathname) => {
      conRol("admin");
      ruta.actual = pathname;
      render(<TerminosNuevos />);
      expect(cartel()).not.toBeNull();
      expect(enlaces()).not.toContain("/support");
      expect(enlaces()).not.toContain("/subscription");
    }
  );

  it("la admin igual puede leer los textos legales sin el cartel", () => {
    conRol("admin");
    ruta.actual = "/terminos";
    render(<TerminosNuevos />);
    expect(cartel()).toBeNull();
  });

  it("al volver de soporte a otra pantalla, el cartel vuelve", () => {
    conRol("worker");
    ruta.actual = "/support";
    const { rerender } = render(<TerminosNuevos />);
    expect(cartel()).toBeNull();
    ruta.actual = "/feed";
    rerender(<TerminosNuevos />);
    expect(cartel()).not.toBeNull();
  });
});
