import { beforeEach, describe, expect, it, vi } from "vitest";
import { render, screen } from "@testing-library/react";

const get = vi.fn();
vi.mock("@/lib/api", () => ({
  ApiError: class ApiError extends Error {},
  api: { get: (...a: unknown[]) => get(...a), post: vi.fn() },
}));
vi.mock("@/lib/auth-context", () => ({ useAuth: () => ({ token: "tok" }) }));
vi.mock("@/lib/cloudinary", () => ({ uploadIdentityImage: vi.fn() }));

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
  beforeEach(() => get.mockReset());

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
});
