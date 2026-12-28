import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { CompanyProfile } from "@/lib/types";
import CompanyProfileForm from "./CompanyProfileForm";

// El perfil se creó mientras este formulario estaba abierto (otra pestaña, la
// bienvenida, o un primer toque cuya respuesta se perdió): el alta contesta
// «ya existe» (409). La pantalla mostraba ese error y seguía intentando el
// alta en cada «Crear perfil», sin salida hasta recargar (lo encontró el
// revisor del arreglo de las dos altas a la vez, 2026-12-28).

const get = vi.fn();
const put = vi.fn();
const post = vi.fn();
vi.mock("@/lib/api", async () => {
  const real = await vi.importActual<typeof import("@/lib/api")>("@/lib/api");
  return {
    ...real,
    api: {
      get: (...a: unknown[]) => get(...a),
      getFresco: (...a: unknown[]) => get(...a),
      put: (...a: unknown[]) => put(...a),
      post: (...a: unknown[]) => post(...a),
    },
  };
});
vi.mock("@/lib/auth-context", () => ({ useAuth: () => ({ token: "tok" }) }));
vi.mock("next/dynamic", () => ({ default: () => () => null }));
vi.mock("@/components/ImageUpload", () => ({ default: () => null }));
vi.mock("@/components/CoverPhotoUpload", () => ({ default: () => null }));
vi.mock("@/components/LocationPicker", () => ({ default: () => null }));

const { ApiError } = await vi.importActual<typeof import("@/lib/api")>("@/lib/api");

const YA_GUARDADO: CompanyProfile = {
  id: "c1",
  user_id: "u1",
  name: "Bar Uno",
  logo_url: "https://cdn.example/logo.png",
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

describe("CompanyProfileForm: el alta contesta «ya existe»", () => {
  beforeEach(() => {
    get.mockReset();
    put.mockReset();
    post.mockReset();
  });

  it("sigue como una edición, sin pisar lo ya guardado con lo que quedó vacío", async () => {
    // Al abrir no había perfil; cuando se guarda, ya está el que creó otra pantalla.
    get.mockRejectedValueOnce(new ApiError(404, "No encontrado")).mockResolvedValue(YA_GUARDADO);
    post.mockRejectedValue(new ApiError(409, "El perfil de comercio ya existe"));
    put.mockImplementation(async (_p, body) => ({ ...YA_GUARDADO, ...(body as object) }));

    render(<CompanyProfileForm />);
    const name = await screen.findByLabelText(/Nombre del comercio/);
    fireEvent.change(name, { target: { value: "Bar Dos" } });
    fireEvent.click(screen.getByRole("button", { name: "Crear perfil" }));

    await screen.findByText("Perfil guardado");
    expect(post).toHaveBeenCalledTimes(1);
    expect(put).toHaveBeenCalledTimes(1);
    const body = put.mock.calls[0][1];
    // Lo que la persona escribió acá va; lo que dejó vacío no borra lo guardado.
    expect(body.name).toBe("Bar Dos");
    expect(body.logo_url).toBe("https://cdn.example/logo.png");
    expect(body.address).toBe("Thames 1234");
    expect(body.latitude).toBe(-34.58);
    expect(screen.queryByText("El perfil de comercio ya existe")).not.toBeInTheDocument();

    // Desde ahí es una edición: el botón lo dice y no se vuelve a intentar el alta.
    fireEvent.click(screen.getByRole("button", { name: "Guardar cambios" }));
    await waitFor(() => expect(put).toHaveBeenCalledTimes(2));
    expect(post).toHaveBeenCalledTimes(1);
  });

  it("otro error del alta se sigue mostrando", async () => {
    get.mockRejectedValueOnce(new ApiError(404, "No encontrado"));
    post.mockRejectedValue(new ApiError(422, "El nombre es muy corto"));

    render(<CompanyProfileForm />);
    const name = await screen.findByLabelText(/Nombre del comercio/);
    fireEvent.change(name, { target: { value: "B" } });
    fireEvent.click(screen.getByRole("button", { name: "Crear perfil" }));

    await screen.findByText("El nombre es muy corto");
    expect(put).not.toHaveBeenCalled();
    expect(screen.getByRole("button", { name: "Crear perfil" })).toBeInTheDocument();
  });
});
