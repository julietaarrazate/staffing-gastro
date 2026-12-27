import { render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import type { WorkerProfile } from "@/lib/types";
import { BloquePerfil } from "./FichaPropia";

vi.mock("@/components/ImageUpload", () => ({ default: () => null }));

const perfil = (extra: Partial<WorkerProfile>) =>
  ({ city: null, photo_url: null, rating: 5, events_completed: 1, years_experience: 1, ...extra }) as WorkerProfile;

describe("BloquePerfil", () => {
  it("con uno solo dice «Turno» y «Año», en singular", () => {
    render(<BloquePerfil perfil={perfil({})} nombre="Vera Díaz" onFoto={() => {}} />);
    expect(screen.getByText("Turno")).toBeInTheDocument();
    expect(screen.getByText("Año")).toBeInTheDocument();
    expect(screen.queryByText(/^(Turnos|Años)$/)).not.toBeInTheDocument();
  });
});
