import { beforeEach, describe, expect, it, vi } from "vitest";
import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";

const getFresco = vi.fn();
const post = vi.fn();
const put = vi.fn();
vi.mock("@/lib/api", async (real) => ({
  ...(await real<typeof import("@/lib/api")>()),
  api: {
    getFresco: (...a: unknown[]) => getFresco(...a),
    post: (...a: unknown[]) => post(...a),
    put: (...a: unknown[]) => put(...a),
  },
}));
vi.mock("@/lib/auth-context", () => ({ useAuth: () => ({ token: "tok" }) }));
vi.mock("@/lib/use-es-compu", () => ({ useEsCompu: () => false, useEsCelular: () => false }));
vi.mock("@/components/ui", async (real) => ({
  ...(await real<typeof import("@/components/ui")>()),
  useToast: () => vi.fn(),
}));
vi.mock("@/components/admin/AdminStats", () => ({ AdminHeading: () => null }));
vi.mock("@/components/admin/AlmanaqueVencimientos", () => ({
  default: () => null,
  ProximosVencimientos: ({ alCargar }: { alCargar: () => void }) => (
    <button type="button" onClick={alCargar}>
      Cargar uno
    </button>
  ),
}));

import { NetworkError } from "@/lib/api";
import AdminServiciosPage from "./page";

const cargado = {
  id: "v1",
  servicio: "Render",
  concepto: "Plan anual",
  vence: "2027-03-01",
  nota: null,
  importe: null,
  moneda: "USD",
  repite: "no",
};
const datos = (vencimientos: unknown[]) => ({
  hoy: "2026-12-29",
  aviso_porcentaje: 80,
  critico_porcentaje: 95,
  almanaque_desde: "2026-12-01",
  almanaque_hasta: "2027-12-01",
  servicios: [],
  vencimientos,
});

beforeEach(() => {
  getFresco.mockReset();
  post.mockReset();
  put.mockReset();
});

async function completar() {
  render(<AdminServiciosPage />);
  await userEvent.click(await screen.findByRole("button", { name: "Cargar uno" }));
  await userEvent.selectOptions(screen.getByRole("combobox", { name: "Servicio" }), "__otro");
  await userEvent.type(screen.getByLabelText(/¿Cuál\?/), "Render");
  await userEvent.type(screen.getByLabelText(/Qué vence/), "Plan anual");
  await userEvent.type(screen.getByLabelText(/Fecha de vencimiento/), "2027-03-01");
}
const guardar = () => userEvent.click(screen.getByRole("button", { name: "Guardar" }));

describe("Cargar un vencimiento cuando se corta la conexión", () => {
  it("si había llegado, el reintento no lo carga otra vez", async () => {
    getFresco.mockResolvedValueOnce(datos([])).mockRejectedValueOnce(new NetworkError("Sin conexión"));
    post.mockRejectedValueOnce(new NetworkError("Sin conexión"));
    await completar();
    await guardar();
    await waitFor(() => expect(screen.getByRole("button", { name: "Guardar" })).toBeEnabled());

    getFresco.mockResolvedValue(datos([cargado]));
    put.mockResolvedValue(cargado);
    await guardar();
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    expect(post).toHaveBeenCalledTimes(1);
    expect(put.mock.calls[0][0]).toBe("/admin/servicios/vencimientos/v1");
  });

  it("si no había llegado, el reintento lo carga", async () => {
    getFresco.mockResolvedValue(datos([]));
    post.mockRejectedValueOnce(new NetworkError("Sin conexión")).mockResolvedValue(cargado);
    await completar();
    await guardar();
    await waitFor(() => expect(screen.getByRole("button", { name: "Guardar" })).toBeEnabled());
    await guardar();
    await waitFor(() => expect(post).toHaveBeenCalledTimes(2));
    expect(put).not.toHaveBeenCalled();
  });
});
