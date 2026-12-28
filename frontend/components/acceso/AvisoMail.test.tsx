import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import AvisoMail from "./AvisoMail";

vi.mock("@/lib/auth-context", () => ({ useAuth: () => ({ token: "sesion" }) }));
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
});
