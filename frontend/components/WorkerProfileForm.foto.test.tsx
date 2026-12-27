import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import WorkerProfileForm from "./WorkerProfileForm";

const get = vi.fn();
const put = vi.fn();
vi.mock("@/lib/api", () => ({
  api: {
    get: (...a: unknown[]) => get(...a),
    getFresco: (...a: unknown[]) => get(...a),
    put: (...a: unknown[]) => put(...a),
    post: vi.fn(),
  },
}));
vi.mock("@/lib/auth-context", () => ({ useAuth: () => ({ token: "tok", user: { id: "u", full_name: "Vera Díaz" } }) }));
vi.mock("@/components/ImageUpload", () => ({
  default: ({ onChange }: { onChange: (url: string) => void }) => (
    <button type="button" onClick={() => onChange("https://fotos.test/vera.jpg")}>
      Subir foto de perfil
    </button>
  ),
}));

const PERFIL = {
  id: "p1",
  photo_url: null,
  birth_date: null,
  city: "Palermo, CABA",
  bio: "Bio",
  latitude: -34.58,
  longitude: -58.43,
  skills: ["mozo"],
  years_experience: 2,
  languages: [],
  certifications: [],
  cv_file: null,
  cv_url: null,
  cv_filename: null,
  is_available: true,
  rating: 0,
  events_completed: 0,
};

describe("WorkerProfileForm: la foto de la ficha", () => {
  beforeEach(() => {
    get.mockReset();
    put.mockReset();
    get.mockResolvedValue(PERFIL);
  });

  it("se guarda sola, con el resto del perfil como está en el servidor", async () => {
    put.mockImplementation(async (_p, body) => ({ ...PERFIL, ...(body as object) }));
    render(<WorkerProfileForm />);
    fireEvent.click(await screen.findByRole("button", { name: "Subir foto de perfil" }));
    await screen.findByText("Perfil guardado");
    expect(put.mock.calls[0][1]).toMatchObject({
      photo_url: "https://fotos.test/vera.jpg",
      bio: "Bio",
      city: "Palermo, CABA",
      skills: ["mozo"],
    });
  });

  it("si no se puede guardar, lo dice", async () => {
    put.mockRejectedValue(new Error("se cayó"));
    render(<WorkerProfileForm />);
    fireEvent.click(await screen.findByRole("button", { name: "Subir foto de perfil" }));
    await waitFor(() =>
      expect(screen.getByText("No pudimos guardar tu foto. Probá de nuevo.")).toBeInTheDocument()
    );
  });

  it("con dos fotos seguidas vale la última: no queda el error de la primera", async () => {
    const pedidos: { resolver: (p: unknown) => void; rechazar: (e: unknown) => void }[] = [];
    put.mockImplementation(
      () => new Promise((resolver, rechazar) => pedidos.push({ resolver, rechazar }))
    );
    render(<WorkerProfileForm />);
    const boton = await screen.findByRole("button", { name: "Subir foto de perfil" });
    fireEvent.click(boton);
    fireEvent.click(boton);
    await waitFor(() => expect(pedidos).toHaveLength(1));
    pedidos[0].rechazar(new Error("se cayó"));
    await waitFor(() => expect(pedidos).toHaveLength(2));
    expect(screen.getByText("Guardando tu foto…")).toBeInTheDocument();
    expect(screen.queryByText("No pudimos guardar tu foto. Probá de nuevo.")).not.toBeInTheDocument();
    pedidos[1].resolver(PERFIL);
    await screen.findByText("Perfil guardado");
    expect(screen.queryByText("Guardando tu foto…")).not.toBeInTheDocument();
    expect(screen.queryByText("No pudimos guardar tu foto. Probá de nuevo.")).not.toBeInTheDocument();
  });
});
