import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { render, waitFor } from "@testing-library/react";

const ruta = vi.hoisted(() => ({ actual: "/assistant" }));
vi.mock("next/navigation", () => ({ usePathname: () => ruta.actual }));

const marcar = vi.fn<(v: string) => boolean>(() => false); // `false`: no llega a recargar jsdom
const remota = vi.fn();
vi.mock("@/lib/version-app", () => ({
  VERSION_LOCAL: "vieja",
  debeRecargar: () => true,
  leerRecargadoPor: () => null,
  marcarRecargadoPor: (v: string) => marcar(v),
  pedirVersionRemota: () => remota(),
}));

import ActualizadorVersion from "./ActualizadorVersion";

/** Como la app: la dirección cambia y después cambia `usePathname`. */
function ir(rerender: (ui: React.ReactElement) => void, direccion: string) {
  window.history.pushState(null, "", direccion);
  ruta.actual = window.location.pathname;
  rerender(<ActualizadorVersion />);
}

beforeEach(() => {
  marcar.mockClear();
  remota.mockReset();
  ruta.actual = "/assistant";
  window.history.replaceState(null, "", "/assistant");
});
afterEach(() => window.history.replaceState(null, "", "/"));

/** Monta con la versión nueva ya detectada y en espera (hubo algo escrito). */
async function conVersionPendiente() {
  let contestar!: (v: string) => void;
  remota.mockReturnValueOnce(new Promise<string>((r) => (contestar = r)));
  const app = render(<ActualizadorVersion />);
  document.dispatchEvent(new Event("input"));
  contestar("nueva");
  await new Promise((r) => setTimeout(r, 0));
  expect(marcar).not.toHaveBeenCalled();
  return app;
}

describe("Versión nueva y el pedido al asistente", () => {
  it("no recarga al abrir la pantalla que recibe el pedido; sí en la siguiente", async () => {
    const { rerender } = await conVersionPendiente();
    ir(rerender, "/shifts/new?ai=1");
    expect(marcar).not.toHaveBeenCalled();
    ir(rerender, "/shifts");
    expect(marcar).toHaveBeenCalledWith("nueva");
  });

  it("si la versión se sabe recién en esa pantalla, tampoco", async () => {
    let contestar!: (v: string) => void;
    remota.mockReturnValueOnce(new Promise<string>((r) => (contestar = r)));
    const { rerender } = render(<ActualizadorVersion />);
    ir(rerender, "/shifts/new-event?ai=1");
    contestar("nueva");
    await new Promise((r) => setTimeout(r, 0));
    expect(marcar).not.toHaveBeenCalled();
    ir(rerender, "/shifts");
    await waitFor(() => expect(marcar).toHaveBeenCalledWith("nueva"));
  });
});
