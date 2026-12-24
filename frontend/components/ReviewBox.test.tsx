import { beforeEach, describe, expect, it, vi } from "vitest";
import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";

const get = vi.fn();
const post = vi.fn();
vi.mock("@/lib/api", () => ({
  ApiError: class ApiError extends Error {},
  api: { get: (...a: unknown[]) => get(...a), post: (...a: unknown[]) => post(...a) },
}));
vi.mock("@/lib/auth-context", () => ({
  useAuth: () => ({ token: "tok", user: { id: "user-employer-1" } }),
}));

import ReviewBox from "./ReviewBox";

const resena = { id: "r1", reviewer_user_id: "user-employer-1", rating: 5, comment: null };

beforeEach(() => {
  get.mockReset();
  post.mockReset();
  get.mockResolvedValue([]);
  post.mockImplementation(async (path: string) =>
    path.endsWith("/arrival-at-close")
      ? { id: "shift-1", arrival_on_time_at_close: false, asks_arrival_at_close: false }
      : resena
  );
});

async function calificar() {
  await userEvent.click(await screen.findByRole("button", { name: /5 estrellas/i }));
}

describe("ReviewBox: «¿Llegó a horario?» al cerrar sin llegada marcada (ADR-0047)", () => {
  it("sin llegada marcada pregunta, y la respuesta va antes que la reseña", async () => {
    const respondida = vi.fn();
    render(<ReviewBox shiftId="shift-1" preguntarLlegada onLlegadaRespondida={respondida} />);
    expect(await screen.findByText("¿Llegó a horario?")).toBeInTheDocument();
    await calificar();
    await userEvent.click(screen.getByRole("button", { name: "No" }));
    expect(screen.getByRole("button", { name: "No" })).toHaveAttribute("aria-pressed", "true");
    await userEvent.click(screen.getByRole("button", { name: "Enviar calificación" }));

    await waitFor(() => expect(post).toHaveBeenCalledTimes(2));
    expect(post.mock.calls[0][0]).toBe("/shifts/shift-1/arrival-at-close");
    expect(post.mock.calls[0][1]).toEqual({ on_time: false });
    expect(post.mock.calls[1][0]).toBe("/reviews/shifts/shift-1");
    expect(respondida).toHaveBeenCalledWith(expect.objectContaining({ asks_arrival_at_close: false }));
  });

  it("con la llegada marcada tarde dice cuántos minutos y que sin respuesta queda tarde", async () => {
    render(<ReviewBox shiftId="shift-1" preguntarLlegada minutosTarde={20} />);
    expect(
      await screen.findByText("Marcó la llegada 20 min tarde. ¿Llegó a horario?")
    ).toBeInTheDocument();
    expect(screen.getByText("Si no respondés, queda como llegada tarde.")).toBeInTheDocument();
    await calificar();
    await userEvent.click(screen.getByRole("button", { name: "Sí" }));
    await userEvent.click(screen.getByRole("button", { name: "Enviar calificación" }));
    await waitFor(() => expect(post).toHaveBeenCalledTimes(2));
    expect(post.mock.calls[0][1]).toEqual({ on_time: true });
  });

  it("es opcional: sin responder, sólo se manda la reseña", async () => {
    render(<ReviewBox shiftId="shift-1" preguntarLlegada />);
    await calificar();
    await userEvent.click(screen.getByRole("button", { name: "Enviar calificación" }));
    await waitFor(() => expect(post).toHaveBeenCalledTimes(1));
    expect(post.mock.calls[0][0]).toBe("/reviews/shifts/shift-1");
  });

  it("con la llegada marcada no pregunta", async () => {
    render(<ReviewBox shiftId="shift-1" />);
    expect(await screen.findByText("Calificar este turno")).toBeInTheDocument();
    expect(screen.queryByText("¿Llegó a horario?")).toBeNull();
  });
});

describe("ReviewBox: con la calificación que ya trajo la lista", () => {
  it("la muestra sin pedir nada", async () => {
    const nota = vi.fn();
    render(<ReviewBox shiftId="shift-1" miResena={{ rating: 4, comment: "Vino antes" }} onMiNota={nota} />);
    expect(screen.getByText("Tu calificación")).toBeInTheDocument();
    expect(screen.getByText("Vino antes")).toBeInTheDocument();
    expect(nota).toHaveBeenLastCalledWith(4);
    expect(get).not.toHaveBeenCalled();
  });

  it("si falta, muestra el formulario sin pedir nada y avisa cuando se califica", async () => {
    const calificado = vi.fn();
    render(<ReviewBox shiftId="shift-1" miResena={null} onCalificado={calificado} />);
    await calificar();
    await userEvent.click(screen.getByRole("button", { name: "Enviar calificación" }));
    expect(await screen.findByText("Tu calificación")).toBeInTheDocument();
    expect(calificado).toHaveBeenCalledWith(expect.objectContaining({ rating: 5 }));
    expect(get).not.toHaveBeenCalled();
  });

  it("a quien lo escribió le dice que el comentario se ocultó y que la nota cuenta", () => {
    render(<ReviewBox shiftId="shift-1" miResena={{ rating: 1, comment: "Algo", comment_hidden: true }} />);
    expect(screen.getByTestId("comentario-oculto")).toHaveTextContent("La nota sigue contando");
  });
});
