import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import AvisoMail from "./AvisoMail";

vi.mock("@/lib/auth-context", () => ({ useAuth: () => ({ token: "sesion" }) }));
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
const post = vi.fn();
let limitado = false;
vi.mock("@/lib/api", () => ({
  api: { post: (...a: unknown[]) => post(...a) },
  isRateLimited: () => limitado,
  RATE_LIMITED_MESSAGE: "Demasiados intentos",
}));

describe("AvisoMail", () => {
  beforeEach(() => {
    post.mockReset();
    limitado = false;
  });

  it("no afirma que el mail se mandó: dice a qué dirección y qué revisar", () => {
    render(<AvisoMail email="ana@correo.com" />);
    const aviso = screen.getByTestId("aviso-mail");
    expect(aviso).toHaveTextContent("ana@correo.com");
    expect(aviso).toHaveTextContent("revisá la carpeta de spam y que la dirección esté bien escrita");
    expect(aviso).not.toHaveTextContent(/te mandamos/i);
  });

  it("«Pedir el mail de nuevo» usa el reenvío existente con la dirección del alta", async () => {
    post.mockResolvedValue({});
    render(<AvisoMail email="ana@correo.com" />);
    fireEvent.click(screen.getByRole("button", { name: "Pedir el mail de nuevo" }));
    await waitFor(() => expect(screen.getByTestId("aviso-mail-pedido")).toBeInTheDocument());
    expect(post).toHaveBeenCalledWith("/auth/me/resend-verification", undefined, "sesion");
    // No afirma que salió: el pedido se hizo, el mail puede tardar o no salir.
    expect(screen.getByTestId("aviso-mail-pedido")).toHaveTextContent("Lo pedimos. Si la dirección es correcta");
    expect(screen.getByTestId("aviso-mail-pedido")).not.toHaveTextContent(/enviado/i);
  });

  it("si el pedido falla no dice «Lo pedimos»: avisa y deja volver a probar", async () => {
    post.mockRejectedValue(new Error("403"));
    render(<AvisoMail email="ana@correo.com" />);
    fireEvent.click(screen.getByRole("button", { name: "Pedir el mail de nuevo" }));
    await waitFor(() => expect(screen.getByRole("alert")).toHaveTextContent("No pudimos pedir el mail"));
    expect(screen.queryByTestId("aviso-mail-pedido")).toBeNull();
    expect(screen.getByRole("button", { name: "Pedir el mail de nuevo" })).toBeEnabled();
  });

  it("si ya salió uno hace poco no dice «Lo pedimos»: dice desde cuándo se puede pedir otro", async () => {
    post.mockResolvedValue({ outcome: "too_soon", retry_at: "2026-12-28T17:35:00Z" });
    render(<AvisoMail email="ana@correo.com" />);
    fireEvent.click(screen.getByRole("button", { name: "Pedir el mail de nuevo" }));
    await waitFor(() =>
      expect(screen.getByTestId("aviso-mail-aviso")).toHaveTextContent(
        "Ya pedimos uno hace unos minutos. Revisá tu correo y el spam; podés pedir otro a las 14:35."
      )
    );
    expect(screen.queryByTestId("aviso-mail-pedido")).toBeNull();
    expect(screen.getByRole("button", { name: "Pedir el mail de nuevo" })).toBeEnabled();
  });

  it("si el mail ya estaba confirmado, lo dice y no sigue ofreciendo mandarlo", async () => {
    post.mockResolvedValue({ outcome: "already_verified", retry_at: null });
    render(<AvisoMail email="ana@correo.com" />);
    fireEvent.click(screen.getByRole("button", { name: "Pedir el mail de nuevo" }));
    await waitFor(() =>
      expect(screen.getByTestId("aviso-mail-aviso")).toHaveTextContent("Tu email ya está confirmado.")
    );
    expect(screen.getByTestId("aviso-mail")).not.toHaveTextContent("Estamos mandando");
    expect(screen.queryByRole("button", { name: "Pedir el mail de nuevo" })).toBeNull();
  });

  it("si el límite de intentos corta, lo dice y deja volver a probar", async () => {
    post.mockRejectedValue(new Error("429"));
    limitado = true;
    render(<AvisoMail email="ana@correo.com" />);
    fireEvent.click(screen.getByRole("button", { name: "Pedir el mail de nuevo" }));
    await waitFor(() => expect(screen.getByRole("alert")).toHaveTextContent("Demasiados intentos"));
    expect(screen.queryByTestId("aviso-mail-pedido")).toBeNull();
    expect(screen.getByRole("button", { name: "Pedir el mail de nuevo" })).toBeEnabled();
  });

  it("«Corregir la dirección» abre la hoja con la dirección del alta", () => {
    render(<AvisoMail email="ana@correo.com" />);
    expect(screen.queryByRole("dialog")).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Corregir la dirección" }));
    expect(screen.getByRole("dialog", { name: "Corregí tu email" })).toHaveAttribute(
      "data-email",
      "ana@correo.com"
    );
    // Las dos salidas siguen a la vista: pedirlo de nuevo y corregir.
    expect(screen.getByRole("button", { name: "Pedir el mail de nuevo" })).toBeInTheDocument();
  });

  it("corregida la dirección, cierra la hoja y dice que el mail salió a la nueva", () => {
    render(<AvisoMail email="ana@correo.com" />);
    fireEvent.click(screen.getByRole("button", { name: "Corregir la dirección" }));
    fireEvent.click(screen.getByRole("button", { name: "hoja: salió" }));
    expect(screen.queryByRole("dialog")).toBeNull();
    expect(screen.getByTestId("aviso-mail-corregido")).toHaveTextContent("Listo. Salió a la dirección nueva.");
  });

  it("si el mail a la dirección nueva no pudo salir, no dice «salió»", () => {
    render(<AvisoMail email="ana@correo.com" />);
    fireEvent.click(screen.getByRole("button", { name: "Corregir la dirección" }));
    fireEvent.click(screen.getByRole("button", { name: "hoja: no salió" }));
    const aviso = screen.getByTestId("aviso-mail-corregido");
    expect(aviso).toHaveTextContent("el mail no pudo salir");
    expect(aviso).not.toHaveTextContent("Listo. Salió");
  });

  it("si antes pidió el mail, al corregir se borra «Lo pedimos» y vuelve «Pedir el mail de nuevo»", async () => {
    post.mockResolvedValue({});
    render(<AvisoMail email="ana@correo.com" />);
    fireEvent.click(screen.getByRole("button", { name: "Pedir el mail de nuevo" }));
    await waitFor(() => expect(screen.getByTestId("aviso-mail-pedido")).toBeInTheDocument());
    expect(screen.queryByRole("button", { name: "Pedir el mail de nuevo" })).toBeNull();

    fireEvent.click(screen.getByRole("button", { name: "Corregir la dirección" }));
    fireEvent.click(screen.getByRole("button", { name: "hoja: no salió" }));

    expect(screen.queryByTestId("aviso-mail-pedido")).toBeNull();
    expect(screen.getByTestId("aviso-mail-corregido")).toHaveTextContent("el mail no pudo salir");
    expect(screen.getByRole("button", { name: "Pedir el mail de nuevo" })).toBeEnabled();
  });

  it("corregida la dirección, el aviso nombra la nueva aunque la cuenta todavía no se haya releído", () => {
    render(<AvisoMail email="ana@correo.com" />);
    fireEvent.click(screen.getByRole("button", { name: "Corregir la dirección" }));
    fireEvent.click(screen.getByRole("button", { name: "hoja: salió" }));
    expect(screen.getByTestId("aviso-mail")).toHaveTextContent("ana@gmail.com");
    expect(screen.getByTestId("aviso-mail")).not.toHaveTextContent("ana@correo.com");
    // Y si vuelve a corregir, la hoja arranca de la dirección nueva.
    fireEvent.click(screen.getByRole("button", { name: "Corregir la dirección" }));
    expect(screen.getByRole("dialog", { name: "Corregí tu email" })).toHaveAttribute("data-email", "ana@gmail.com");
  });

  it("con el mail ya confirmado no ofrece corregir la dirección", async () => {
    post.mockResolvedValue({ outcome: "already_verified" });
    render(<AvisoMail email="ana@correo.com" />);
    fireEvent.click(screen.getByRole("button", { name: "Pedir el mail de nuevo" }));
    await waitFor(() => expect(screen.getByTestId("aviso-mail-aviso")).toBeInTheDocument());
    expect(screen.queryByRole("button", { name: "Corregir la dirección" })).toBeNull();
  });
});
