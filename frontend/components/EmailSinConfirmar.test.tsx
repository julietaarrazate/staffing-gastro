import { act, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { ReactNode } from "react";

const authState = vi.hoisted(() => ({
  current: {
    token: "sesion" as string | null,
    user: null as unknown,
    impersonating: null as unknown,
    refreshUser: (() => Promise.resolve()) as () => Promise<void>,
  },
}));
vi.mock("@/lib/auth-context", () => ({ useAuth: () => authState.current }));
const ruta = vi.hoisted(() => ({ actual: "/feed" }));
vi.mock("next/navigation", () => ({ usePathname: () => ruta.actual }));

const post = vi.fn();
const freno = vi.hoisted(() => ({ handler: null as (() => void) | null, limitado: false }));
vi.mock("@/lib/api", () => ({
  api: { post: (...a: unknown[]) => post(...a) },
  isRateLimited: () => freno.limitado,
  RATE_LIMITED_MESSAGE: "Demasiados intentos",
  setEmailNotConfirmedHandler: (h: (() => void) | null) => {
    freno.handler = h;
  },
}));
vi.mock("@/components/ui", () => ({
  Modal: ({ open, children, title }: { open: boolean; children: ReactNode; title: string }) =>
    open ? (
      <div role="dialog" aria-label={title}>
        {children}
      </div>
    ) : null,
  Button: ({
    children,
    onClick,
    disabled,
    variant,
  }: {
    children: ReactNode;
    onClick?: () => void;
    disabled?: boolean;
    variant?: string;
  }) => (
    <button type="button" onClick={onClick} disabled={disabled} data-variant={variant}>
      {children}
    </button>
  ),
}));

import EmailSinConfirmar from "./EmailSinConfirmar";

const ANA = {
  id: "u1",
  email: "ana@correo.com",
  full_name: "Ana",
  role: "worker",
  status: "active",
  is_verified: false,
  email_confirmation_required: true,
};

function conCuenta(cambios: Record<string, unknown> = {}, impersonating: unknown = null) {
  authState.current = { ...authState.current, user: { ...ANA, ...cambios }, impersonating };
}

describe("EmailSinConfirmar", () => {
  beforeEach(() => {
    post.mockReset();
    post.mockResolvedValue({});
    freno.handler = null;
    freno.limitado = false;
    ruta.actual = "/feed";
    authState.current = { token: "sesion", user: null, impersonating: null, refreshUser: () => Promise.resolve() };
  });
  afterEach(() => vi.restoreAllMocks());

  it("sin sesión, con el email confirmado o siendo admin no muestra nada", () => {
    const { rerender, container } = render(<EmailSinConfirmar />);
    expect(container).toBeEmptyDOMElement();
    conCuenta({ is_verified: true, email_confirmation_required: false });
    rerender(<EmailSinConfirmar />);
    expect(container).toBeEmptyDOMElement();
    conCuenta({ role: "admin" });
    rerender(<EmailSinConfirmar />);
    expect(container).toBeEmptyDOMElement();
  });

  it("al trabajador le dice que confirme para postularse y a qué dirección salió el mail", () => {
    conCuenta();
    render(<EmailSinConfirmar />);
    const banda = screen.getByTestId("banda-email-sin-confirmar");
    expect(banda).toHaveTextContent("Confirmá tu email para postularte.");
    expect(banda).toHaveTextContent("Te mandamos un mail a ana@correo.com");
  });

  it("al comercio le dice que confirme para publicar turnos", () => {
    conCuenta({ role: "employer" });
    ruta.actual = "/shifts";
    render(<EmailSinConfirmar />);
    expect(screen.getByTestId("banda-email-sin-confirmar")).toHaveTextContent(
      "Confirmá tu email para publicar turnos."
    );
  });

  it("si el mail todavía no le salió, no afirma que se mandó", () => {
    conCuenta({ email_confirmation_required: false });
    render(<EmailSinConfirmar />);
    const banda = screen.getByTestId("banda-email-sin-confirmar");
    expect(banda).toHaveTextContent("Falta confirmar tu email.");
    expect(banda).not.toHaveTextContent(/te mandamos/i);
  });

  it("«Reenviar mail» es un botón secundario y pide el mail con la sesión", async () => {
    conCuenta();
    render(<EmailSinConfirmar />);
    const boton = screen.getByRole("button", { name: "Reenviar mail" });
    expect(boton).toHaveAttribute("data-variant", "surface");
    fireEvent.click(boton);
    await waitFor(() => expect(screen.getByTestId("banda-email-pedido")).toHaveTextContent("Lo pedimos."));
    // Con la sesión y sin dirección: el servidor lo manda a la de la cuenta.
    expect(post).toHaveBeenCalledWith("/auth/me/resend-verification", undefined, "sesion");
  });

  it("si el pedido falla no dice «Lo pedimos»: avisa y deja volver a pedirlo", async () => {
    conCuenta();
    post.mockRejectedValue(new Error("403"));
    render(<EmailSinConfirmar />);
    fireEvent.click(screen.getByRole("button", { name: "Reenviar mail" }));
    await waitFor(() => expect(screen.getByRole("alert")).toHaveTextContent("No pudimos pedir el mail"));
    expect(screen.queryByTestId("banda-email-pedido")).toBeNull();
    expect(screen.getByRole("button", { name: "Reenviar mail" })).toBeEnabled();
  });

  it("con el límite de intentos lo dice y deja volver a pedirlo", async () => {
    conCuenta();
    freno.limitado = true;
    post.mockRejectedValue(new Error("429"));
    render(<EmailSinConfirmar />);
    fireEvent.click(screen.getByRole("button", { name: "Reenviar mail" }));
    await waitFor(() => expect(screen.getByRole("alert")).toHaveTextContent("Demasiados intentos"));
    expect(screen.getByRole("button", { name: "Reenviar mail" })).toBeEnabled();
  });

  it("no va en la portada, el acceso, la bienvenida ni las páginas públicas", () => {
    conCuenta();
    for (const fuera of ["/", "/login", "/bienvenida", "/verificar-email", "/terminos", "/turno/abc"]) {
      ruta.actual = fuera;
      const { unmount } = render(<EmailSinConfirmar />);
      expect(screen.queryByTestId("banda-email-sin-confirmar")).toBeNull();
      unmount();
    }
  });

  it("mientras la admin mira la cuenta («Ver como») no aparece", () => {
    conCuenta({}, { adminUser: { full_name: "Admin" }, readOnly: true });
    const { container } = render(<EmailSinConfirmar />);
    expect(container).toBeEmptyDOMElement();
  });

  it("cuando el servidor frena publicar o postularse abre el aviso con «Reenviar mail»", async () => {
    conCuenta();
    render(<EmailSinConfirmar />);
    expect(screen.queryByRole("dialog")).toBeNull();
    act(() => freno.handler?.());
    const aviso = screen.getByRole("dialog", { name: "Confirmá tu email" });
    expect(aviso).toHaveTextContent("Para postularte primero tenés que confirmar tu email.");
    const botones = screen.getAllByRole("button", { name: "Reenviar mail" });
    fireEvent.click(botones[botones.length - 1]);
    await waitFor(() => expect(screen.getByTestId("aviso-email-pedido")).toBeInTheDocument());
    fireEvent.click(screen.getByRole("button", { name: "Cerrar" }));
    expect(screen.queryByRole("dialog")).toBeNull();
  });

  it("al volver a la pestaña relee la cuenta (por si confirmó desde el mail)", () => {
    const refreshUser = vi.fn(() => Promise.resolve());
    conCuenta();
    authState.current.refreshUser = refreshUser;
    render(<EmailSinConfirmar />);
    act(() => {
      document.dispatchEvent(new Event("visibilitychange"));
    });
    expect(refreshUser).toHaveBeenCalled();
  });
});
