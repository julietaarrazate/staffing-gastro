import { beforeEach, describe, expect, it, vi } from "vitest";
import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";

const get = vi.fn();
const post = vi.fn();
vi.mock("@/lib/api", async (real) => ({
  ...(await real<typeof import("@/lib/api")>()),
  api: { get: (...a: unknown[]) => get(...a), post: (...a: unknown[]) => post(...a) },
}));
vi.mock("@/lib/auth-context", () => ({
  useAuth: () => ({ token: "tok", user: { id: "user-employer-1" } }),
}));

import { ApiError } from "@/lib/api";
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
  it("sin llegada marcada pregunta, y la respuesta va después de la reseña", async () => {
    const respondida = vi.fn();
    render(<ReviewBox shiftId="shift-1" preguntarLlegada onLlegadaRespondida={respondida} />);
    expect(await screen.findByText("¿Llegó a horario?")).toBeInTheDocument();
    await calificar();
    await userEvent.click(screen.getByRole("button", { name: "No" }));
    expect(screen.getByRole("button", { name: "No" })).toHaveAttribute("aria-pressed", "true");
    await userEvent.click(screen.getByRole("button", { name: "Enviar calificación" }));

    await waitFor(() => expect(post).toHaveBeenCalledTimes(2));
    expect(post.mock.calls[0][0]).toBe("/reviews/shifts/shift-1");
    expect(post.mock.calls[1][0]).toBe("/shifts/shift-1/arrival-at-close");
    expect(post.mock.calls[1][1]).toEqual({ on_time: false });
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
    expect(post.mock.calls[1][1]).toEqual({ on_time: true });
  });

  it("si el comentario no se puede publicar, lo dice en el campo y la llegada no se guarda", async () => {
    post.mockRejectedValueOnce(new ApiError(422, "Sacá el teléfono y volvé a enviarlo.", "resena_contacto"));
    render(<ReviewBox shiftId="shift-1" preguntarLlegada />);
    await calificar();
    await userEvent.click(screen.getByRole("button", { name: "No" }));
    const campo = screen.getByPlaceholderText("Comentario (opcional)");
    await userEvent.type(campo, "Su cel: 1123456789");
    await userEvent.click(screen.getByRole("button", { name: "Enviar calificación" }));
    expect(await screen.findByRole("alert")).toHaveTextContent("Sacá el teléfono y volvé a enviarlo.");
    expect(campo).toHaveAccessibleDescription("Sacá el teléfono y volvé a enviarlo.");
    expect(campo).toBeInvalid();
    expect(post).toHaveBeenCalledTimes(1);
    // La pregunta sigue, con lo que había contestado.
    expect(screen.getByRole("button", { name: "No" })).toHaveAttribute("aria-pressed", "true");

    await userEvent.clear(campo);
    await userEvent.type(campo, "Llegó tarde");
    await userEvent.click(screen.getByRole("button", { name: "Enviar calificación" }));
    expect(await screen.findByText("Tu calificación")).toBeInTheDocument();
    expect(post.mock.calls.map((c) => c[0])).toEqual([
      "/reviews/shifts/shift-1",
      "/reviews/shifts/shift-1",
      "/shifts/shift-1/arrival-at-close",
    ]);
  });

  it("si la llegada no se pudo guardar, dice que la calificación sí y deja reintentar", async () => {
    const respondida = vi.fn();
    render(<ReviewBox shiftId="shift-1" miResena={null} preguntarLlegada onLlegadaRespondida={respondida} />);
    await calificar();
    await userEvent.click(screen.getByRole("button", { name: "Sí" }));
    post.mockResolvedValueOnce(resena).mockRejectedValueOnce(new TypeError("Failed to fetch"));
    await userEvent.click(screen.getByRole("button", { name: "Enviar calificación" }));
    expect(await screen.findByRole("alert")).toHaveTextContent("Tu calificación quedó guardada");
    expect(respondida).not.toHaveBeenCalled();
    await userEvent.click(screen.getByRole("button", { name: "Reintentar" }));
    await waitFor(() => expect(screen.queryByRole("alert")).toBeNull());
    expect(respondida).toHaveBeenCalledTimes(1);
    expect(post.mock.calls.filter((c) => c[0] === "/reviews/shifts/shift-1")).toHaveLength(1);
  });

  it("si al final se había guardado, el aviso se va solo", async () => {
    const caja = (falta: boolean) => <ReviewBox shiftId="shift-1" miResena={null} preguntarLlegada={falta} />;
    const { rerender } = render(caja(true));
    await calificar();
    await userEvent.click(screen.getByRole("button", { name: "Sí" }));
    post.mockResolvedValueOnce(resena).mockRejectedValueOnce(new TypeError("Failed to fetch"));
    await userEvent.click(screen.getByRole("button", { name: "Enviar calificación" }));
    expect(await screen.findByRole("alert")).toBeInTheDocument();
    // La lista se refrescó y el turno ya no la pide.
    rerender(caja(false));
    expect(screen.queryByRole("alert")).toBeNull();
    expect(screen.getByText("Tu calificación")).toBeInTheDocument();
  });

  it("si el servidor dice que ya no la pide, no insiste", async () => {
    render(<ReviewBox shiftId="shift-1" miResena={null} preguntarLlegada />);
    await calificar();
    await userEvent.click(screen.getByRole("button", { name: "Sí" }));
    post.mockResolvedValueOnce(resena).mockRejectedValueOnce(new ApiError(400, "Este turno no tiene una llegada para responder."));
    await userEvent.click(screen.getByRole("button", { name: "Enviar calificación" }));
    expect(await screen.findByText("Tu calificación")).toBeInTheDocument();
    expect(screen.queryByRole("alert")).toBeNull();
  });

  // Se cortó la conexión al contestar y después se recargó la pantalla: la
  // calificación ya está y el servidor sigue pidiendo la llegada.
  it("ya calificado y sin respuesta guardada, vuelve a preguntar", async () => {
    const respondida = vi.fn();
    render(
      <ReviewBox
        shiftId="shift-1"
        miResena={{ rating: 5, comment: null }}
        preguntarLlegada
        onLlegadaRespondida={respondida}
      />
    );
    expect(screen.getByText("Tu calificación")).toBeInTheDocument();
    expect(screen.getByText("¿Llegó a horario?")).toBeInTheDocument();
    await userEvent.click(screen.getByRole("button", { name: "Sí" }));
    await userEvent.click(screen.getByRole("button", { name: "Guardar respuesta" }));
    await waitFor(() => expect(screen.queryByTestId("pregunta-llegada")).toBeNull());
    expect(post.mock.calls.map((c) => c.slice(0, 2))).toEqual([
      ["/shifts/shift-1/arrival-at-close", { on_time: true }],
    ]);
    expect(respondida).toHaveBeenCalledTimes(1);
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

describe("ReviewBox: la reseña se publica cuando calificaron los dos o al cerrar el plazo", () => {
  const EN_UN_MES = new Date(Date.now() + 30 * 24 * 3600 * 1000).toISOString();
  const HACE_UN_MES = new Date(Date.now() - 30 * 24 * 3600 * 1000).toISOString();

  it("sin calificar y con el plazo cerrado lo dice, sin formulario", async () => {
    render(<ReviewBox shiftId="shift-1" cierraEl={HACE_UN_MES} miResena={null} />);
    expect(screen.queryByTestId("cuando-se-publica")).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Enviar calificación" })).not.toBeInTheDocument();
    expect(screen.getByTestId("plazo-para-calificar-cerrado")).toHaveTextContent(
      "Quedó sin calificar: el plazo cierra a los 14 días de terminado el turno."
    );
  });

  // La llegada no tiene plazo: cuenta para la puntualidad de la persona
  // aunque el turno ya no se pueda calificar (revisión del 2026-12-29).
  it("con el plazo cerrado y sin llegada marcada, «¿Llegó a horario?» se puede responder igual", async () => {
    const onLlegadaRespondida = vi.fn();
    render(
      <ReviewBox
        shiftId="shift-1"
        cierraEl={HACE_UN_MES}
        miResena={null}
        preguntarLlegada
        onLlegadaRespondida={onLlegadaRespondida}
      />
    );
    expect(screen.getByTestId("plazo-para-calificar-cerrado")).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Enviar calificación" })).not.toBeInTheDocument();
    const guardar = screen.getByRole("button", { name: "Guardar respuesta" });
    expect(guardar).toBeDisabled();

    await userEvent.click(screen.getByRole("button", { name: "No" }));
    await userEvent.click(guardar);

    await waitFor(() => expect(onLlegadaRespondida).toHaveBeenCalledTimes(1));
    expect(post).toHaveBeenCalledTimes(1);
    expect(post.mock.calls[0].slice(0, 2)).toEqual(["/shifts/shift-1/arrival-at-close", { on_time: false }]);
  });

  it("con el plazo cerrado, si ya estaba respondida por otro lado, la pregunta se va", async () => {
    post.mockRejectedValue(new ApiError(400, "El turno ya no pide la llegada"));
    render(<ReviewBox shiftId="shift-1" cierraEl={HACE_UN_MES} miResena={null} preguntarLlegada />);
    await userEvent.click(screen.getByRole("button", { name: "Sí" }));
    await userEvent.click(screen.getByRole("button", { name: "Guardar respuesta" }));
    await waitFor(() => expect(screen.queryByTestId("pregunta-llegada")).not.toBeInTheDocument());
    expect(screen.getByTestId("plazo-para-calificar-cerrado")).toBeInTheDocument();
    expect(screen.queryByRole("alert")).not.toBeInTheDocument();
  });

  it("con el plazo cerrado, si la llegada no se pudo guardar lo dice", async () => {
    post.mockRejectedValue(new Error("sin red"));
    render(<ReviewBox shiftId="shift-1" cierraEl={HACE_UN_MES} miResena={null} preguntarLlegada />);
    await userEvent.click(screen.getByRole("button", { name: "Sí" }));
    await userEvent.click(screen.getByRole("button", { name: "Guardar respuesta" }));
    expect(await screen.findByRole("alert")).toHaveTextContent("No pudimos guardar si llegó a horario");
  });

  it("con el plazo abierto muestra el formulario y cuándo se publica", async () => {
    render(<ReviewBox shiftId="shift-1" cierraEl={EN_UN_MES} miResena={null} />);
    expect(await screen.findByTestId("cuando-se-publica")).toHaveTextContent(
      /La otra parte la ve cuando también califique, o el \d\d?\/\d\d?, cuando cierra el plazo\. Una vez enviada, no se puede cambiar ni borrar\./
    );
    expect(screen.getByRole("button", { name: "Enviar calificación" })).toBeInTheDocument();
    expect(screen.queryByTestId("plazo-para-calificar-cerrado")).not.toBeInTheDocument();
  });

  it("una reseña enviada y sin publicar lo dice; una publicada, no", async () => {
    const sinPublicar = { rating: 4, comment: null, published_at: null, window_closes_at: EN_UN_MES };
    const { rerender } = render(<ReviewBox shiftId="shift-1" cierraEl={EN_UN_MES} miResena={sinPublicar} />);
    expect(screen.getByTestId("resena-sin-publicar")).toHaveTextContent(
      /Todavía no se publicó: la otra parte la ve cuando también califique, o el \d\d?\/\d\d?, cuando cierra el plazo\./
    );
    rerender(
      <ReviewBox
        shiftId="shift-1"
        cierraEl={EN_UN_MES}
        miResena={{ ...sinPublicar, published_at: new Date().toISOString() }}
      />
    );
    expect(screen.queryByTestId("resena-sin-publicar")).not.toBeInTheDocument();
    // Una respuesta de antes de la regla no trae el dato: no se afirma nada.
    rerender(<ReviewBox shiftId="shift-1" cierraEl={EN_UN_MES} miResena={{ rating: 4, comment: null }} />);
    expect(screen.queryByTestId("resena-sin-publicar")).not.toBeInTheDocument();
  });

  it("quien ya calificó sigue viendo su calificación con el plazo cerrado", async () => {
    render(
      <ReviewBox
        shiftId="shift-1"
        cierraEl={HACE_UN_MES}
        miResena={{ rating: 5, comment: "Todo bien", published_at: HACE_UN_MES }}
      />
    );
    expect(screen.getByText("Tu calificación")).toBeInTheDocument();
    expect(screen.queryByTestId("plazo-para-calificar-cerrado")).not.toBeInTheDocument();
  });

  it("si el plazo cerró mientras escribía, muestra lo que contesta el servidor", async () => {
    post.mockRejectedValueOnce(
      new ApiError(
        409,
        "El plazo para calificar este turno ya cerró: son 14 días desde que termina.",
        "plazo_para_calificar_cerrado"
      )
    );
    render(<ReviewBox shiftId="shift-1" cierraEl={EN_UN_MES} miResena={null} />);
    await calificar();
    await userEvent.click(screen.getByRole("button", { name: "Enviar calificación" }));
    expect(await screen.findByRole("alert")).toHaveTextContent(
      "El plazo para calificar este turno ya cerró: son 14 días desde que termina."
    );
  });
});
