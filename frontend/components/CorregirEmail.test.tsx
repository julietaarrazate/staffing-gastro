import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { ReactNode } from "react";

const refreshUser = vi.fn(() => Promise.resolve());
vi.mock("@/lib/auth-context", () => ({ useAuth: () => ({ token: "sesion", refreshUser }) }));
const post = vi.fn();
vi.mock("@/lib/api", async (original) => ({
  ...(await original<typeof import("@/lib/api")>()),
  api: { post: (...a: unknown[]) => post(...a) },
}));
// La hoja de verdad se dibuja en un portal y con animación: acá alcanza con
// saber si está abierta. Los campos y el botón son los del sistema de diseño.
vi.mock("@/components/ui", async (original) => ({
  ...(await original<typeof import("@/components/ui")>()),
  Sheet: ({ open, children, title }: { open: boolean; children: ReactNode; title: string }) =>
    open ? (
      <div role="dialog" aria-label={title}>
        {children}
      </div>
    ) : null,
}));

import { ApiError } from "@/lib/api";
import CorregirEmail from "./CorregirEmail";

const MAL = "ana.mozo@gmial.com";
const BIEN = "ana.mozo@gmail.com";

function abrir(alCorregir = vi.fn()) {
  render(<CorregirEmail open onClose={() => {}} emailActual={MAL} alCorregir={alCorregir} />);
  return alCorregir;
}

function escribir(email: string | null, clave: string | null) {
  if (email !== null) fireEvent.change(screen.getByLabelText("Email"), { target: { value: email } });
  if (clave !== null) fireEvent.change(screen.getByLabelText("Tu contraseña"), { target: { value: clave } });
  fireEvent.click(screen.getByRole("button", { name: "Guardar y mandar el mail" }));
}

describe("CorregirEmail", () => {
  beforeEach(() => {
    post.mockReset();
    refreshUser.mockClear();
  });

  it("cerrada no dibuja nada", () => {
    render(<CorregirEmail open={false} onClose={() => {}} emailActual={MAL} alCorregir={() => {}} />);
    expect(screen.queryByRole("dialog")).toBeNull();
  });

  it("abre con la dirección de ahora ya escrita y dice para qué pide la contraseña", () => {
    abrir();
    const hoja = screen.getByRole("dialog", { name: "Corregí tu email" });
    expect(hoja).toHaveTextContent("Te mandamos el mail para confirmar a la dirección nueva.");
    expect(screen.getByLabelText("Email")).toHaveValue(MAL);
    expect(screen.getByLabelText("Tu contraseña")).toHaveValue("");
    expect(hoja).toHaveTextContent("Así sabemos que sos vos.");
  });

  it("con la misma dirección no pide nada al servidor: dice que escriba la correcta", () => {
    const alCorregir = abrir();
    escribir(null, "clave-segura-1");
    expect(screen.getByRole("alert")).toHaveTextContent("Es la dirección que ya tenías. Escribí la correcta.");
    expect(post).not.toHaveBeenCalled();
    expect(alCorregir).not.toHaveBeenCalled();
  });

  it("sin la contraseña no pide nada al servidor", () => {
    abrir();
    escribir(BIEN, null);
    expect(screen.getByRole("alert")).toHaveTextContent("Escribí tu contraseña.");
    expect(post).not.toHaveBeenCalled();
  });

  it("guarda con la sesión, relee la cuenta y avisa que el mail salió", async () => {
    post.mockResolvedValue({ email: BIEN, mail_sent: true });
    const alCorregir = abrir();
    escribir(`  ${BIEN} `, "clave-segura-1");
    await waitFor(() => expect(alCorregir).toHaveBeenCalledWith({ email: BIEN, mailSalio: true }));
    expect(post).toHaveBeenCalledWith("/auth/me/email", { email: BIEN, password: "clave-segura-1" }, "sesion");
    expect(refreshUser).toHaveBeenCalled();
  });

  it("si el mail no pudo salir lo avisa: la dirección igual quedó cambiada", async () => {
    post.mockResolvedValue({ email: BIEN, mail_sent: false });
    const alCorregir = abrir();
    escribir(BIEN, "clave-segura-1");
    await waitFor(() => expect(alCorregir).toHaveBeenCalledWith({ email: BIEN, mailSalio: false }));
  });

  it("si la dirección ya tiene una cuenta lo dice y la hoja queda abierta", async () => {
    post.mockRejectedValue(new ApiError(409, "Esa dirección ya tiene una cuenta."));
    const alCorregir = abrir();
    escribir(BIEN, "clave-segura-1");
    await waitFor(() =>
      expect(screen.getByTestId("corregir-email-error")).toHaveTextContent("Esa dirección ya tiene una cuenta.")
    );
    expect(alCorregir).not.toHaveBeenCalled();
    expect(refreshUser).not.toHaveBeenCalled();
    expect(screen.getByLabelText("Email")).toHaveValue(BIEN);
  });

  it("con la contraseña mal lo dice, y el error se va al corregirla", async () => {
    post.mockRejectedValue(new ApiError(400, "La contraseña no es correcta."));
    abrir();
    escribir(BIEN, "otra-clave");
    await waitFor(() =>
      expect(screen.getByTestId("corregir-email-error")).toHaveTextContent("La contraseña no es correcta.")
    );
    fireEvent.change(screen.getByLabelText("Tu contraseña"), { target: { value: "clave-segura-1" } });
    expect(screen.queryByTestId("corregir-email-error")).toBeNull();
  });

  it("si el pedido no llega al servidor dice que no se pudo, sin cerrar", async () => {
    post.mockRejectedValue(new Error("boom"));
    const alCorregir = abrir();
    escribir(BIEN, "clave-segura-1");
    await waitFor(() => expect(screen.getByTestId("corregir-email-error")).toBeInTheDocument());
    expect(alCorregir).not.toHaveBeenCalled();
  });
});
