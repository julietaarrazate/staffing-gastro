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
  await llenar();
}
/** Abre el alta y completa lo obligatorio. */
async function llenar() {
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

  it("otro vencimiento igual de nombre y fecha, después de cerrar, no pisa al primero", async () => {
    const primero = { ...cargado, nota: "oido.com.ar", importe: "10.00" };
    getFresco.mockResolvedValueOnce(datos([])).mockResolvedValue(datos([primero]));
    post.mockRejectedValueOnce(new NetworkError("Sin conexión")).mockResolvedValue({ ...primero, id: "v2" });
    put.mockResolvedValue(primero);
    await completar();
    await userEvent.type(screen.getByLabelText(/Nota/), "oido.com.ar");
    await userEvent.type(screen.getByLabelText(/Importe/), "10");
    await guardar();
    await waitFor(() => expect(screen.getByRole("button", { name: "Guardar" })).toBeEnabled());
    // La lista releída ya lo muestra: se cierra.
    await userEvent.click(screen.getByRole("button", { name: "Cancelar" }));

    await llenar();
    await userEvent.type(screen.getByLabelText(/Nota/), "oido.ar");
    await userEvent.type(screen.getByLabelText(/Importe/), "30");
    await guardar();
    await waitFor(() => expect(post).toHaveBeenCalledTimes(2));
    expect(put).not.toHaveBeenCalled();
  });

  it("con dos altas cortadas sin poder releer, la segunda no pisa a la primera", async () => {
    const sinRed = new NetworkError("Sin conexión");
    getFresco.mockResolvedValueOnce(datos([])).mockRejectedValue(sinRed);
    post.mockRejectedValueOnce(sinRed).mockRejectedValueOnce(sinRed).mockResolvedValue({ ...cargado, id: "v2" });
    const listo = () => waitFor(() => expect(screen.getByRole("button", { name: "Guardar" })).toBeEnabled());
    // La primera llegó, pero no hay cómo saberlo: se cancela.
    await completar();
    await userEvent.type(screen.getByLabelText(/Nota/), "oido.com.ar");
    await guardar();
    await listo();
    await userEvent.click(screen.getByRole("button", { name: "Cancelar" }));
    // La segunda, con el mismo nombre y fecha, no sale.
    await llenar();
    await userEvent.type(screen.getByLabelText(/Nota/), "oido.ar");
    await guardar();
    await listo();
    // Vuelve la señal y la lista muestra la primera.
    getFresco.mockResolvedValue(datos([{ ...cargado, nota: "oido.com.ar" }]));
    await guardar();
    await waitFor(() => expect(post).toHaveBeenCalledTimes(3));
    expect(put).not.toHaveBeenCalled();
  });
});
