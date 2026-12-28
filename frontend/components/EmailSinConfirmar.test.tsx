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
// La hoja se prueba aparte (`CorregirEmail.test.tsx`): acá alcanza con saber
// que se abre con la dirección de la cuenta y qué pasa cuando avisa.
vi.mock("@/components/CorregirEmail", () => ({
  default: ({
    open,
    emailActual,
    alCorregir,
  }: {
    open: boolean;
    emailActual: string;
    alCorregir: (c: { email: string; mailSalio: boolean }) => void;
  }) =>
    open ? (
      <div role="dialog" aria-label="Corregí tu email" data-email={emailActual}>
        <button type="button" onClick={() => alCorregir({ email: "ana@gmail.com", mailSalio: true })}>
          hoja: salió
        </button>
        <button type="button" onClick={() => alCorregir({ email: "ana@gmail.com", mailSalio: false })}>
          hoja: no salió
        </button>
      </div>
    ) : null,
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

  // Con la sesión el servidor dice qué pasó con el pedido (X13): «Lo pedimos»
  // sale sólo si de verdad hay un mail saliendo.
  it("si ya salió uno hace poco no dice «Lo pedimos»: dice desde cuándo se puede pedir otro", async () => {
    conCuenta();
    post.mockResolvedValue({ outcome: "too_soon", retry_at: "2026-12-28T17:34:54.120Z" });
    render(<EmailSinConfirmar />);
    fireEvent.click(screen.getByRole("button", { name: "Reenviar mail" }));
    await waitFor(() =>
      expect(screen.getByTestId("banda-email-aviso")).toHaveTextContent(
        "Ya pedimos uno hace unos minutos. Revisá tu correo y el spam; podés pedir otro a las 14:35."
      )
    );
    expect(screen.queryByTestId("banda-email-pedido")).toBeNull();
    expect(screen.getByRole("button", { name: "Reenviar mail" })).toBeEnabled();
  });

  it("con el tope del día lo dice, con el día y la hora en que se libera", async () => {
    conCuenta();
    vi.useFakeTimers({ toFake: ["Date"], now: new Date("2026-12-28T15:00:00Z") });
    post.mockResolvedValue({ outcome: "daily_cap", retry_at: "2026-12-29T13:19:10Z" });
    render(<EmailSinConfirmar />);
    fireEvent.click(screen.getByRole("button", { name: "Reenviar mail" }));
    await waitFor(() =>
      expect(screen.getByTestId("banda-email-aviso")).toHaveTextContent(
        "Ya pediste varios mails hoy. Revisá tu correo y el spam. Podés pedir otro mañana a las 10:20."
      )
    );
    expect(screen.queryByTestId("banda-email-pedido")).toBeNull();
    vi.useRealTimers();
  });

  it("si el email ya estaba confirmado lo dice y relee la cuenta", async () => {
    const refreshUser = vi.fn(() => Promise.resolve());
    conCuenta();
    authState.current.refreshUser = refreshUser;
    post.mockResolvedValue({ outcome: "already_verified", retry_at: null });
    render(<EmailSinConfirmar />);
    fireEvent.click(screen.getByRole("button", { name: "Reenviar mail" }));
    await waitFor(() =>
      expect(screen.getByTestId("banda-email-aviso")).toHaveTextContent("Tu email ya está confirmado.")
    );
    expect(refreshUser).toHaveBeenCalled();
    expect(screen.queryByTestId("banda-email-pedido")).toBeNull();
  });

  it("si el servidor no tiene a quién mandarle, no dice «Lo pedimos»", async () => {
    conCuenta();
    post.mockResolvedValue({ outcome: "unavailable", retry_at: null });
    render(<EmailSinConfirmar />);
    fireEvent.click(screen.getByRole("button", { name: "Reenviar mail" }));
    await waitFor(() => expect(screen.getByRole("alert")).toHaveTextContent("No pudimos pedir el mail"));
    expect(screen.queryByTestId("banda-email-pedido")).toBeNull();
  });

  it("con el mail saliendo dice «Lo pedimos», igual que con un servidor que todavía no avisa", async () => {
    conCuenta();
    post.mockResolvedValue({ outcome: "sending", retry_at: null });
    render(<EmailSinConfirmar />);
    fireEvent.click(screen.getByRole("button", { name: "Reenviar mail" }));
    await waitFor(() => expect(screen.getByTestId("banda-email-pedido")).toHaveTextContent("Lo pedimos."));
    expect(screen.queryByTestId("banda-email-aviso")).toBeNull();
  });

  it("el cartel que frena dice lo mismo si ya salió uno hace poco", async () => {
    conCuenta();
    post.mockResolvedValue({ outcome: "too_soon", retry_at: "2026-12-28T17:35:00Z" });
    render(<EmailSinConfirmar />);
    act(() => freno.handler?.());
    const botones = screen.getAllByRole("button", { name: "Reenviar mail" });
    fireEvent.click(botones[botones.length - 1]);
    await waitFor(() =>
      expect(screen.getByTestId("aviso-email-aviso")).toHaveTextContent("podés pedir otro a las 14:35")
    );
    expect(screen.queryByTestId("aviso-email-pedido")).toBeNull();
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

  it("la dirección de la banda se toca para corregirla y abre la hoja con esa dirección", () => {
    conCuenta();
    render(<EmailSinConfirmar />);
    expect(screen.queryByRole("dialog")).toBeNull();
    const direccion = screen.getByRole("button", { name: "Corregir la dirección ana@correo.com" });
    // Va adentro de la frase: la banda no suma un botón ni un renglón.
    expect(screen.getByTestId("banda-email-sin-confirmar")).toContainElement(direccion);
    expect(direccion).toHaveTextContent("ana@correo.com");
    fireEvent.click(direccion);
    expect(screen.getByRole("dialog", { name: "Corregí tu email" })).toHaveAttribute(
      "data-email",
      "ana@correo.com"
    );
  });

  it("corregida la dirección, la hoja se cierra y la banda dice que el mail salió a la nueva", () => {
    conCuenta();
    render(<EmailSinConfirmar />);
    fireEvent.click(screen.getByRole("button", { name: "Corregir la dirección ana@correo.com" }));
    fireEvent.click(screen.getByRole("button", { name: "hoja: salió" }));
    expect(screen.queryByRole("dialog")).toBeNull();
    expect(screen.getByTestId("banda-email-corregido")).toHaveTextContent("Listo. Salió a la dirección nueva.");
  });

  it("si el mail a la dirección nueva no pudo salir, la banda no dice «salió»", () => {
    conCuenta();
    render(<EmailSinConfirmar />);
    fireEvent.click(screen.getByRole("button", { name: "Corregir la dirección ana@correo.com" }));
    fireEvent.click(screen.getByRole("button", { name: "hoja: no salió" }));
    const aviso = screen.getByTestId("banda-email-corregido");
    expect(aviso).toHaveTextContent("el mail no pudo salir. Pedilo de nuevo en un rato.");
    expect(aviso).not.toHaveTextContent("Listo. Salió");
  });

  it("si antes pidió el mail, al corregir se borra «Lo pedimos» y vuelve «Reenviar mail»", async () => {
    // El camino natural (lo encontró la revisión): no llega el mail, toca
    // «Reenviar», ve que la dirección está mal y la corrige. «Lo pedimos»
    // hablaba de la dirección vieja y tapaba el resultado de la corrección.
    conCuenta();
    render(<EmailSinConfirmar />);
    fireEvent.click(screen.getByRole("button", { name: "Reenviar mail" }));
    await waitFor(() => expect(screen.getByTestId("banda-email-pedido")).toBeInTheDocument());
    expect(screen.queryByRole("button", { name: "Reenviar mail" })).toBeNull();

    fireEvent.click(screen.getByRole("button", { name: "Corregir la dirección ana@correo.com" }));
    fireEvent.click(screen.getByRole("button", { name: "hoja: no salió" }));

    expect(screen.queryByTestId("banda-email-pedido")).toBeNull();
    expect(screen.getByTestId("banda-email-corregido")).toHaveTextContent(
      "el mail no pudo salir. Pedilo de nuevo en un rato."
    );
    // «Pedilo de nuevo» tiene con qué: el botón volvió.
    expect(screen.getByRole("button", { name: "Reenviar mail" })).toBeEnabled();
  });

  it("el cartel que frena también ofrece corregir la dirección: se va el cartel y sube la hoja", () => {
    conCuenta();
    render(<EmailSinConfirmar />);
    act(() => freno.handler?.());
    expect(screen.getByRole("dialog", { name: "Confirmá tu email" })).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Corregir la dirección" }));
    expect(screen.queryByRole("dialog", { name: "Confirmá tu email" })).toBeNull();
    expect(screen.getByRole("dialog", { name: "Corregí tu email" })).toBeInTheDocument();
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
