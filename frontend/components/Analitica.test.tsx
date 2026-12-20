import { render } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import Analitica from "./Analitica";

const fijarAudiencia = vi.fn();
vi.mock("@/lib/analitica", () => ({
  analiticaActiva: () => true,
  esDeAdmin: (ruta: string) => ruta.startsWith("/admin"),
  fijarAudiencia: (...args: unknown[]) => fijarAudiencia(...args),
}));
vi.mock("next/navigation", () => ({ usePathname: () => "/feed" }));

let sesion: Record<string, unknown> = {};
vi.mock("@/lib/auth-context", () => ({ useAuth: () => sesion }));

const base = { loading: false, reconnecting: false, impersonating: null };

beforeEach(() => {
  fijarAudiencia.mockReset();
});

describe("Analitica (ADR-0044) y las cuentas de prueba (ADR-0049)", () => {
  it("una cuenta real se mide, identificada por su id y su rol", () => {
    sesion = { ...base, user: { id: "u-1", role: "worker", email: "ana@mail.com" } };
    render(<Analitica />);
    expect(fijarAudiencia).toHaveBeenLastCalledWith("medible", { id: "u-1", rol: "worker" });
  });

  it("una cuenta de prueba no se mide ni se graba", () => {
    sesion = {
      ...base,
      user: { id: "u-2", role: "employer", email: "prueba@mail.com", is_test_account: true },
    };
    render(<Analitica />);
    expect(fijarAudiencia).toHaveBeenLastCalledWith("excluida");
    expect(fijarAudiencia).not.toHaveBeenCalledWith("medible", expect.anything());
  });
});
