import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { CompanyProfile } from "@/lib/types";
import CompanyProfileForm from "./CompanyProfileForm";

// L6 de la auditoría previa a la beta (2026-12-28): «Perfil guardado» quedaba
// en pantalla aunque después cambiara algo, y se podía guardar mientras el
// logo o la portada todavía subían (se guardaba sin la imagen, con el cartel
// verde puesto).

const get = vi.fn();
const put = vi.fn();
vi.mock("@/lib/api", async () => {
  const real = await vi.importActual<typeof import("@/lib/api")>("@/lib/api");
  return {
    ...real,
    api: {
      get: (...a: unknown[]) => get(...a),
      getFresco: (...a: unknown[]) => get(...a),
      put: (...a: unknown[]) => put(...a),
      post: vi.fn(),
    },
  };
});
vi.mock("@/lib/auth-context", () => ({ useAuth: () => ({ token: "tok" }) }));
vi.mock("next/dynamic", () => ({ default: () => () => null }));
vi.mock("@/components/LocationPicker", () => ({ default: () => null }));
// Las dos piezas de subir imagen, reducidas a lo que le avisan al formulario.
type Subida = { onChange: (url: string) => void; onUploadingChange?: (subiendo: boolean) => void };
vi.mock("@/components/ImageUpload", () => ({
  default: ({ onChange, onUploadingChange }: Subida) => (
    <>
      <button type="button" onClick={() => onUploadingChange?.(true)}>
        empieza a subir el logo
      </button>
      <button
        type="button"
        onClick={() => {
          onChange("https://cdn.example/logo-subido.png");
          onUploadingChange?.(false);
        }}
      >
        termina de subir el logo
      </button>
    </>
  ),
}));
vi.mock("@/components/CoverPhotoUpload", () => ({
  default: ({ onUploadingChange }: Subida) => (
    <button type="button" onClick={() => onUploadingChange?.(true)}>
      empieza a subir la portada
    </button>
  ),
}));

const COMERCIO: CompanyProfile = {
  id: "c1",
  user_id: "u1",
  name: "Bar Uno",
  logo_url: null,
  cover_photo_url: null,
  category: null,
  description: null,
  address: "Thames 1234",
  city: "Palermo, CABA",
  latitude: -34.58,
  longitude: -58.43,
  capacity: null,
  opening_hours: null,
  rating: 0,
  events_published: 0,
  on_time_payment_rate: 0,
  late_cancellations: 0,
};

describe("CompanyProfileForm: «Perfil guardado» y las imágenes que suben", () => {
  beforeEach(() => {
    get.mockReset();
    put.mockReset();
    get.mockResolvedValue(COMERCIO);
    put.mockImplementation(async (_p, body) => ({ ...COMERCIO, ...(body as object) }));
  });

  it("«Perfil guardado» se va con el primer cambio y vuelve al guardar", async () => {
    render(<CompanyProfileForm />);
    const name = await screen.findByLabelText(/Nombre del comercio/);
    fireEvent.change(name, { target: { value: "Bar Dos" } });
    fireEvent.click(screen.getByRole("button", { name: "Guardar cambios" }));
    await screen.findByText("Perfil guardado");

    fireEvent.change(name, { target: { value: "Bar Tres" } });
    expect(screen.queryByText("Perfil guardado")).not.toBeInTheDocument();

    // Deshacer el cambio no hace falta guardarlo de nuevo: sigue guardado.
    fireEvent.change(name, { target: { value: "Bar Dos" } });
    expect(screen.getByText("Perfil guardado")).toBeInTheDocument();
  });

  it("mientras sube el logo no se puede guardar, y la pantalla dice por qué", async () => {
    render(<CompanyProfileForm />);
    const name = await screen.findByLabelText(/Nombre del comercio/);
    fireEvent.change(name, { target: { value: "Bar Dos" } });

    fireEvent.click(screen.getByRole("button", { name: "empieza a subir el logo" }));
    const guardar = screen.getByRole("button", { name: "Guardar cambios" });
    expect(guardar).toBeDisabled();
    expect(screen.getByText("Esperá a que termine de subir la imagen.")).toBeInTheDocument();
    // Enter en el nombre manda el formulario sin pasar por el botón: tampoco guarda.
    fireEvent.submit(name.closest("form")!);
    expect(put).not.toHaveBeenCalled();

    fireEvent.click(screen.getByRole("button", { name: "termina de subir el logo" }));
    expect(guardar).toBeEnabled();
    expect(screen.queryByText("Esperá a que termine de subir la imagen.")).not.toBeInTheDocument();
    fireEvent.click(guardar);
    await waitFor(() => expect(put).toHaveBeenCalledTimes(1));
    expect(put.mock.calls[0][1].logo_url).toBe("https://cdn.example/logo-subido.png");
  });

  it("también espera a la foto del local", async () => {
    render(<CompanyProfileForm />);
    await screen.findByLabelText(/Nombre del comercio/);
    fireEvent.click(screen.getByRole("button", { name: "empieza a subir la portada" }));
    expect(screen.getByRole("button", { name: "Guardar cambios" })).toBeDisabled();
  });
});
