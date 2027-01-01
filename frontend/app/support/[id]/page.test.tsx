import { beforeEach, describe, expect, it, vi } from "vitest";
import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import type { ReactNode } from "react";

const post = vi.fn();
const toast = vi.fn();
const ticket = {
  id: "t1",
  subject: "No puedo subir el CV",
  category: "otro",
  status: "abierto",
  opened_by: null,
  references: null,
  messages: [],
};
vi.mock("next/navigation", () => ({ useParams: () => ({ id: "t1" }) }));
vi.mock("@/lib/api", async (real) => ({
  ...(await real<typeof import("@/lib/api")>()),
  api: { get: vi.fn(async () => ticket), post: (...a: unknown[]) => post(...a) },
}));
vi.mock("@/lib/use-require-auth", () => {
  const sesion = { token: "tok", user: { id: "admin-1", role: "admin" } };
  return { useRequireAuth: () => sesion };
});
vi.mock("@/lib/use-es-compu", () => ({ useEsCompu: () => false }));
vi.mock("@/lib/live-refresh", () => ({ useLiveRefresh: () => {} }));
vi.mock("@/components/ui", async (real) => ({
  ...(await real<typeof import("@/components/ui")>()),
  useToast: () => toast,
}));
vi.mock("@/components/profile/ProfileParts", () => ({
  SubpaginaSuave: ({ children }: { children: ReactNode }) => <div>{children}</div>,
}));

import SupportTicketPage from "./page";

const sugerencia = (texto: string) => ({ summary: "Resumen", suggested_reply: texto, precedents_used: 0 });

beforeEach(() => {
  post.mockReset();
  toast.mockReset();
});

const campo = () => screen.findByRole("textbox", { name: "Tu respuesta" });

describe("Soporte: «Sugerir» no pisa lo escrito", () => {
  it("con el campo vacío, precarga la sugerencia; «Regenerar» la reemplaza", async () => {
    post.mockResolvedValueOnce(sugerencia("Probá con un PDF.")).mockResolvedValueOnce(sugerencia("Mandanos el archivo."));
    render(<SupportTicketPage />);
    await userEvent.click(await screen.findByRole("button", { name: "Sugerir" }));
    await waitFor(async () => expect(await campo()).toHaveValue("Probá con un PDF."));
    await userEvent.click(screen.getByRole("button", { name: "Regenerar" }));
    await waitFor(async () => expect(await campo()).toHaveValue("Mandanos el archivo."));
  });

  it("con algo escrito, la agrega debajo; y «Regenerar» cambia sólo la sugerencia", async () => {
    post.mockResolvedValueOnce(sugerencia("Probá con un PDF.")).mockResolvedValueOnce(sugerencia("Mandanos el archivo."));
    render(<SupportTicketPage />);
    await userEvent.type(await campo(), "Hola, Ana.");
    await userEvent.click(screen.getByRole("button", { name: "Sugerir" }));
    await waitFor(async () => expect(await campo()).toHaveValue("Hola, Ana.\n\nProbá con un PDF."));
    await userEvent.click(screen.getByRole("button", { name: "Regenerar" }));
    await waitFor(async () => expect(await campo()).toHaveValue("Hola, Ana.\n\nMandanos el archivo."));
  });

  it("si no entra debajo, no toca lo escrito y avisa", async () => {
    post.mockResolvedValueOnce(sugerencia("x".repeat(100)));
    render(<SupportTicketPage />);
    const escrito = "a".repeat(1950);
    await userEvent.click(await campo());
    await userEvent.paste(escrito);
    await userEvent.click(screen.getByRole("button", { name: "Sugerir" }));
    await waitFor(() => expect(toast).toHaveBeenCalledWith(expect.stringContaining("no entra"), "error"));
    expect(await campo()).toHaveValue(escrito);
  });
});
