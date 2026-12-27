import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import WorkerProfileForm from "./WorkerProfileForm";

const get = vi.fn();
const put = vi.fn();
let cuenta = { token: "tok-a", user: { id: "a" } };
vi.mock("@/lib/api", () => ({
  api: {
    get: (...a: unknown[]) => get(...a),
    getFresco: (...a: unknown[]) => get(...a),
    put: (...a: unknown[]) => put(...a),
    post: vi.fn(),
  },
}));
vi.mock("@/lib/auth-context", () => ({ useAuth: () => cuenta }));
vi.mock("@/components/LocationPicker", () => ({ default: () => null }));
vi.mock("@/components/CvUpload", () => ({
  default: () => null,
  NO_CV: { file: null, url: "", fileName: null },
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
};

describe("WorkerProfileForm: la fila de guardados es de cada cuenta", () => {
  it("quien entra con otra cuenta no espera el guardado colgado de la anterior", async () => {
    get.mockResolvedValue(PERFIL);
    put.mockReturnValue(new Promise(() => {}));
    const primera = render(<WorkerProfileForm />);
    fireEvent.click(await screen.findByRole("button", { name: /^Sobre mí/ }));
    fireEvent.change(screen.getByRole("textbox", { name: /Sobre mí/ }), { target: { value: "Otra bio" } });
    fireEvent.click(screen.getByRole("button", { name: "Guardar" }));
    await waitFor(() => expect(put).toHaveBeenCalledTimes(1));
    primera.unmount();

    cuenta = { token: "tok-b", user: { id: "b" } };
    render(<WorkerProfileForm />);
    // Menos que el plazo de espera de la fila: si la heredara, no llegaría.
    expect(await screen.findByRole("button", { name: /^Zona/ }, { timeout: 1000 })).toBeInTheDocument();
  });
});
