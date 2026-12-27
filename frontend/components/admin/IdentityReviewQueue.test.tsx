import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import IdentityReviewQueue from "./IdentityReviewQueue";

const apiGet = vi.fn();
vi.mock("@/lib/api", () => ({
  api: {
    get: (...args: unknown[]) => apiGet(...args),
    post: vi.fn(),
  },
}));
vi.mock("@/lib/auth-context", () => ({ useAuth: () => ({ token: "tok" }) }));

const SIGNED =
  "https://api.cloudinary.com/v1_1/oido/image/download?public_id=oido%2Fidentidad%2Fa&expires_at=1";

const CLAIM = {
  claim_id: "c-1",
  user_id: "u-1",
  claim_type: "documento_verificado",
  full_name: "Ana Pérez",
  company_name: null,
  submitted_at: "2026-10-23T12:00:00Z",
  evidences: [
    { evidence_id: "ev-dni", evidence_type: "dni_frente", available: true },
    { evidence_id: "ev-selfie", evidence_type: "selfie", available: false },
  ],
};

beforeEach(() => {
  apiGet.mockReset();
  apiGet.mockImplementation((path: string) => {
    if (path === "/identity/claims/pending") return Promise.resolve([CLAIM]);
    if (path === "/identity/evidences/ev-dni/link")
      return Promise.resolve({
        url: SIGNED,
        expires_at: new Date(Date.now() + 5 * 60_000).toISOString(),
      });
    return Promise.reject(new Error(`inesperado: ${path}`));
  });
});

describe("IdentityReviewQueue (ADR-0021)", () => {
  it("muestra cada evidencia con un link que vence, pedido por evidencia", async () => {
    render(<IdentityReviewQueue />);

    const img = await screen.findByRole("img", { name: "DNI (frente)" });
    expect(img).toHaveAttribute("src", SIGNED);
    expect(apiGet).toHaveBeenCalledWith("/identity/evidences/ev-dni/link", "tok");
  });

  it("una evidencia sin archivo no pide link y lo dice", async () => {
    render(<IdentityReviewQueue />);

    expect(await screen.findByText("Sin archivo")).toBeInTheDocument();
    await waitFor(() =>
      expect(apiGet).not.toHaveBeenCalledWith("/identity/evidences/ev-selfie/link", "tok")
    );
  });

  it("si el link no llega, ofrece reintentar", async () => {
    apiGet.mockImplementation((path: string) =>
      path === "/identity/claims/pending"
        ? Promise.resolve([CLAIM])
        : Promise.reject(new Error("503"))
    );
    render(<IdentityReviewQueue />);

    expect(await screen.findByText("No se pudo abrir")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Reintentar" })).toBeInTheDocument();
  });
});

describe("IdentityReviewQueue: la cola aguanta un pico de altas", () => {
  const claim = (i: number, extra: Record<string, unknown> = {}) => ({
    ...CLAIM,
    claim_id: `c-${i}`,
    user_id: `u-${i}`,
    full_name: `Persona ${i}`,
    evidences: [],
    ...extra,
  });

  function mockCola(pages: Record<string, unknown[]>, summary?: unknown) {
    apiGet.mockImplementation((path: string) => {
      if (path in pages) return Promise.resolve(pages[path]);
      if (path.startsWith("/identity/claims/pending/summary") && summary)
        return Promise.resolve(summary);
      return Promise.reject(new Error(`inesperado: ${path}`));
    });
  }

  it("marca a quien ya se postuló a un turno y dice cuántas esperan", async () => {
    mockCola(
      { "/identity/claims/pending": [claim(1, { waiting_application: true }), claim(2)] },
      { total: 2, waiting_application: 1, oldest_submitted_at: null }
    );
    render(<IdentityReviewQueue />);

    expect(await screen.findByText("Ya se postuló")).toBeInTheDocument();
    expect(screen.getAllByText("Ya se postuló")).toHaveLength(1);
    const bloque = screen.getByTestId("bloque-admin");
    expect(within(bloque).getByText("Esperando").parentElement).toHaveTextContent(/^(2\s*Esperando|Esperando\s*2)$/);
    expect(within(bloque).getByText("Con postulación").parentElement).toHaveTextContent(
      /^(1\s*Con postulación|Con postulación\s*1)$/
    );
  });

  it("marca la que pasó el plazo de revisión y dice cuántas son", async () => {
    mockCola(
      { "/identity/claims/pending": [claim(1, { overdue: true }), claim(2, { overdue: false }), claim(3)] },
      { total: 3, waiting_application: 0, oldest_submitted_at: null, overdue: 1 }
    );
    render(<IdentityReviewQueue />);

    expect(await screen.findByText("Vencida")).toBeInTheDocument();
    expect(screen.getAllByText("Vencida")).toHaveLength(1);
    expect(await screen.findByTestId("cola-resumen")).toHaveTextContent(/1 vencida\.$/);
    expect(within(screen.getByTestId("bloque-admin")).getByText("Esperando").parentElement).toHaveTextContent(
      /^(3\s*Esperando|Esperando\s*3)$/
    );
  });

  it("con una página llena ofrece «Ver más» y pide la siguiente sin repetir", async () => {
    const primera = Array.from({ length: 50 }, (_, i) => claim(i));
    mockCola({
      "/identity/claims/pending": primera,
      // La cola se movió: el primero de la página nueva ya estaba en pantalla.
      "/identity/claims/pending?offset=50": [claim(49), claim(50)],
    });
    render(<IdentityReviewQueue />);

    fireEvent.click(await screen.findByRole("button", { name: "Ver más" }));

    expect(await screen.findByText("Persona 50")).toBeInTheDocument();
    expect(screen.getAllByText("Persona 49")).toHaveLength(1);
    // La segunda página vino corta: no hay más.
    await waitFor(() =>
      expect(screen.queryByRole("button", { name: "Ver más" })).not.toBeInTheDocument()
    );
  });

  it("con pocas no muestra «Ver más»", async () => {
    mockCola({ "/identity/claims/pending": [claim(1)] });
    render(<IdentityReviewQueue />);

    expect(await screen.findByText("Persona 1")).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Ver más" })).not.toBeInTheDocument();
  });

  it("el filtro pide sólo comercios", async () => {
    mockCola({
      "/identity/claims/pending": [claim(1)],
      "/identity/claims/pending?kind=comercios": [],
    });
    render(<IdentityReviewQueue />);
    await screen.findByText("Persona 1");

    fireEvent.click(screen.getByRole("button", { name: "Comercios" }));

    expect(await screen.findByText("No hay identidades por revisar")).toBeInTheDocument();
    expect(apiGet).toHaveBeenCalledWith("/identity/claims/pending?kind=comercios", "tok");
    // Con el filtro puesto y la cola vacía, el filtro sigue a la vista.
    expect(screen.getByRole("button", { name: "Personas" })).toBeInTheDocument();
  });
});
