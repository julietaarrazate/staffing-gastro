import { describe, expect, it, vi } from "vitest";
import { render, screen } from "@testing-library/react";
import type { ReactNode } from "react";

vi.mock("next/navigation", () => ({ useSearchParams: () => new URLSearchParams("token=abc") }));
const sesion = vi.hoisted(() => ({ user: null as { role: string } | null }));
vi.mock("@/lib/auth-context", () => ({ useAuth: () => ({ user: sesion.user, refreshUser: vi.fn() }) }));
vi.mock("@/lib/api", async (real) => ({
  ...(await real<typeof import("@/lib/api")>()),
  api: { post: vi.fn().mockResolvedValue({}) },
}));
vi.mock("@/components/acceso/pase/PantallaAccesoPase", () => ({
  default: ({ children }: { children: ReactNode }) => <div>{children}</div>,
}));

import VerificarEmailPage from "./page";

describe("/verificar-email con el mail ya confirmado", () => {
  it.each([
    ["sin sesión", null, "/login"],
    ["con sesión", { role: "worker" }, "/feed"],
  ])("%s ofrece una sola salida", async (_caso, user, destino) => {
    sesion.user = user;
    render(<VerificarEmailPage />);
    await screen.findByText("Listo, tu email quedó confirmado.");
    const salidas = screen.getAllByRole("link");
    expect(salidas).toHaveLength(1);
    expect(salidas[0]).toHaveAttribute("href", destino);
  });
});
