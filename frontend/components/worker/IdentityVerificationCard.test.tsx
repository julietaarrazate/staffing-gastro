import { beforeEach, describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";

const get = vi.fn();
const post = vi.fn();
const subir = vi.fn();
vi.mock("@/lib/api", () => ({
  ApiError: class ApiError extends Error {
    status: number;
    code?: string;
    constructor(status: number, message: string, code?: string) {
      super(message);
      this.status = status;
      this.code = code;
    }
  },
  NetworkError: class NetworkError extends Error {},
  NO_CONNECTION_MESSAGE: "Sin conexión",
  api: { get: (...a: unknown[]) => get(...a), post: (...a: unknown[]) => post(...a) },
}));
vi.mock("@/lib/auth-context", () => ({ useAuth: () => ({ token: "tok" }) }));
vi.mock("@/lib/cloudinary", () => ({ uploadIdentityImage: (...a: unknown[]) => subir(...a) }));
vi.mock("@/lib/analitica", () => ({ medir: vi.fn() }));

import { ApiError } from "@/lib/api";

import IdentityVerificationCard from "./IdentityVerificationCard";

/** El resumen de `/identity/me` con la evidencia de documento en `status`. */
function resumen(status: "no_presentada" | "pendiente" | null) {
  return {
    user_id: "u1",
    assurance_level: "ninguno",
    identidad_verificada: false,
    claims:
      status && status !== "no_presentada"
        ? [{ claim_type: "documento_verificado", status, confidence: null, decided_at: null, rejection_reason: null }]
        : [],
  };
}

// Auditoría 2026-12-16 (P3): con la verificación obligatoria, la tarjeta dice
// que sin ella un comercio no puede elegirte; sin la regla, no lo dice.
describe("IdentityVerificationCard", () => {
  beforeEach(() => {
    get.mockReset();
    post.mockReset();
    subir.mockReset();
  });

  it("con la verificación obligatoria dice que hace falta para que te elijan", async () => {
    get.mockResolvedValue(resumen(null));
    render(<IdentityVerificationCard requerida />);
    expect(await screen.findByText(/Es obligatoria/)).toBeInTheDocument();
    expect(screen.getByText(/un comercio sólo puede elegirte cuando tu identidad está verificada/)).toBeInTheDocument();
  });

  it("sin la regla no la presenta como obligatoria", async () => {
    get.mockResolvedValue(resumen(null));
    render(<IdentityVerificationCard />);
    expect(await screen.findByText(/para que un comercio pueda confiar/)).toBeInTheDocument();
    expect(screen.queryByText(/Es obligatoria/)).not.toBeInTheDocument();
  });

  it("en revisión dice quién la revisa y que avisa por mail", async () => {
    get.mockResolvedValue(resumen("pendiente"));
    render(<IdentityVerificationCard requerida />);
    expect(await screen.findByText(/Lo mira una persona del equipo/)).toBeInTheDocument();
    expect(screen.getByText(/Cuando esté aprobado, un comercio va a poder elegirte/)).toBeInTheDocument();
    expect(screen.getByText(/avisamos por mail/)).toBeInTheDocument();
  });

  // Decisión del 2026-12-19: el plazo se dice al enviar y mientras se revisa.
  it("antes de enviar dice que la revisión tarda hasta 48 horas hábiles", async () => {
    get.mockResolvedValue({ ...resumen(null), review_business_hours: 48 });
    render(<IdentityVerificationCard requerida />);
    expect(await screen.findByTestId("plazo-revision")).toHaveTextContent(
      "La revisión tarda hasta 48 horas hábiles (de lunes a viernes)."
    );
  });

  it("en revisión muestra el mismo plazo, con el número que manda la API", async () => {
    get.mockResolvedValue({ ...resumen("pendiente"), review_business_hours: 72 });
    render(<IdentityVerificationCard />);
    expect(await screen.findByText(/La revisión tarda hasta 72 horas hábiles \(de lunes a viernes\)\./)).toBeInTheDocument();
    expect(screen.queryByTestId("plazo-revision")).not.toBeInTheDocument();
  });

  it("si la API no manda el plazo, dice 48", async () => {
    get.mockResolvedValue(resumen("pendiente"));
    render(<IdentityVerificationCard />);
    expect(await screen.findByText(/hasta 48 horas hábiles/)).toBeInTheDocument();
  });

  // Auditoría antes de la beta (A6): lo que se sube y no se envía se borra
  // solo al día. Si la persona envía después, el servidor lo frena y la
  // tarjeta vacía los casilleros para que suba de nuevo.
  it("si las fotos ya vencieron, lo dice y vuelve a pedirlas", async () => {
    get.mockResolvedValue(resumen(null));
    subir.mockResolvedValue({ public_id: "oido/identidad/abc", resource_type: "image", format: "jpg", type: "authenticated" });
    URL.createObjectURL = vi.fn(() => "blob:foto");
    post.mockRejectedValue(
      new (ApiError as unknown as new (s: number, m: string, c?: string) => Error)(
        409,
        "Las fotos que subiste ya vencieron: se borran solas si pasa un día sin enviarlas. Subilas de nuevo.",
        "subida_vencida"
      )
    );
    const { container } = render(<IdentityVerificationCard requerida />);
    await screen.findByRole("button", { name: "Subir DNI (frente)" });

    const foto = new File(["x"], "dni.jpg", { type: "image/jpeg" });
    for (const input of Array.from(container.querySelectorAll('input[type="file"]'))) {
      fireEvent.change(input, { target: { files: [foto] } });
    }
    await screen.findByRole("button", { name: "Cambiar DNI (frente)" });
    await screen.findByRole("button", { name: "Cambiar Selfie" });

    fireEvent.click(screen.getByRole("button", { name: /Enviar/ }));

    expect(await screen.findByRole("alert")).toHaveTextContent("ya vencieron");
    await waitFor(() => {
      expect(screen.getByRole("button", { name: "Subir DNI (frente)" })).toBeInTheDocument();
      expect(screen.getByRole("button", { name: "Subir Selfie" })).toBeInTheDocument();
    });
  });

  it("con otro error al enviar, las fotos subidas quedan", async () => {
    get.mockResolvedValue(resumen(null));
    subir.mockResolvedValue({ public_id: "oido/identidad/abc", resource_type: "image", format: "jpg", type: "authenticated" });
    URL.createObjectURL = vi.fn(() => "blob:foto");
    post.mockRejectedValue(
      new (ApiError as unknown as new (s: number, m: string, c?: string) => Error)(
        409,
        "No pudimos guardar tu envío porque cambió mientras tanto. Probá de nuevo."
      )
    );
    const { container } = render(<IdentityVerificationCard requerida />);
    await screen.findByRole("button", { name: "Subir DNI (frente)" });
    const foto = new File(["x"], "dni.jpg", { type: "image/jpeg" });
    for (const input of Array.from(container.querySelectorAll('input[type="file"]'))) {
      fireEvent.change(input, { target: { files: [foto] } });
    }
    await screen.findByRole("button", { name: "Cambiar Selfie" });
    fireEvent.click(screen.getByRole("button", { name: /Enviar/ }));

    expect(await screen.findByRole("alert")).toHaveTextContent("Probá de nuevo");
    expect(screen.getByRole("button", { name: "Cambiar DNI (frente)" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Cambiar Selfie" })).toBeInTheDocument();
  });

  it("dice que lo que no se envía se borra solo", async () => {
    get.mockResolvedValue(resumen(null));
    render(<IdentityVerificationCard requerida />);
    expect(await screen.findByText(/Si las subís y no\s+las enviás, se borran solas al día/)).toBeInTheDocument();
  });
});
