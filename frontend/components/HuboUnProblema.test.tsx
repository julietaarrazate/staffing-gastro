import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { ApiError } from "@/lib/api";
import type { Shift } from "@/lib/types";
import HuboUnProblema, { EstadoDelProblema } from "./HuboUnProblema";
import ShiftActions from "./ShiftActions";

/**
 * «Hubo un problema» (ADR-0057). Acá se fija lo que ve cada parte: el botón
 * mientras se puede avisar, el diálogo con los motivos de quien avisa, la
 * pausa mientras Oído lo revisa y que el comercio no pueda cerrar ni cancelar
 * un turno en pausa. Las reglas son del servidor
 * (`backend/tests/test_hubo_un_problema.py`).
 */

const post = vi.fn();

vi.mock("@/lib/api", async (orig) => {
  const real = await orig<typeof import("@/lib/api")>();
  return { ...real, api: { ...real.api, post: (...a: unknown[]) => post(...a) } };
});
vi.mock("@/lib/auth-context", () => ({ useAuth: () => ({ token: "tok" }) }));
vi.mock("@/components/ShareShiftButton", () => ({ default: () => null }));

// Con llaves: si la función devolviera el mock, Vitest lo tomaría como la
// limpieza de la prueba y lo llamaría al terminar (y un mock que rechaza la
// haría fallar después de pasar).
beforeEach(() => {
  post.mockReset();
});

const turno = (extra: Partial<Shift> = {}) =>
  ({
    id: "s1",
    status: "check_in",
    worker_profile_id: "wp-1",
    worker_name: "Ana Gómez",
    start_at: new Date(Date.now() - 2 * 3_600_000).toISOString(),
    end_at: new Date(Date.now() + 3 * 3_600_000).toISOString(),
    can_report_problem: true,
    problem_open: false,
    ...extra,
  }) as Shift;

describe("HuboUnProblema, del lado de quien trabaja", () => {
  it("sin nada que avisar ni que contar no dibuja nada", () => {
    const { container } = render(
      <HuboUnProblema shift={turno({ can_report_problem: false })} soy="persona" onChanged={vi.fn()} />,
    );
    expect(container).toBeEmptyDOMElement();
  });

  it("ofrece los motivos de la persona y manda el motivo y lo que contó", async () => {
    post.mockResolvedValue({});
    const onChanged = vi.fn();
    render(<HuboUnProblema shift={turno()} soy="persona" onChanged={onChanged} />);

    await userEvent.click(screen.getByRole("button", { name: "Hubo un problema" }));
    expect(screen.getByRole("dialog", { name: "¿Qué pasó en este turno?" })).toBeInTheDocument();
    expect(screen.getAllByRole("radio").map((r) => (r as HTMLInputElement).value)).toEqual([
      "me_mandaron_antes",
      "no_era_lo_acordado",
      "maltrato",
      "otro",
    ]);
    // Dice qué pasa con el turno y qué le llega a la otra parte.
    expect(screen.getByText(/queda en pausa hasta que Oído lo revise/)).toBeInTheDocument();
    expect(screen.getByText(/Al comercio le avisamos que hay un aviso, sin lo que escribas acá/)).toBeInTheDocument();

    await userEvent.click(screen.getByRole("radio", { name: "Me mandaron a casa antes de terminar" }));
    await userEvent.type(screen.getByRole("textbox"), "  No había gente.  ");
    await userEvent.click(screen.getByRole("button", { name: "Avisar a Oído" }));

    await waitFor(() => expect(onChanged).toHaveBeenCalled());
    expect(post).toHaveBeenCalledOnce();
    expect(post.mock.calls[0][0]).toBe("/shifts/s1/problem");
    expect(post.mock.calls[0][1]).toEqual({ reason: "me_mandaron_antes", detail: "No había gente." });
    expect(post.mock.calls[0][4]).toEqual(expect.any(String)); // la key de idempotencia
    await waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument());
  });

  it("sin motivo elegido no manda nada y lo pide", async () => {
    render(<HuboUnProblema shift={turno()} soy="persona" onChanged={vi.fn()} />);
    await userEvent.click(screen.getByRole("button", { name: "Hubo un problema" }));
    await userEvent.click(screen.getByRole("button", { name: "Avisar a Oído" }));
    expect(await screen.findByRole("alert")).toHaveTextContent("Elegí qué pasó.");
    expect(post).not.toHaveBeenCalled();
  });

  it("si el servidor lo rechaza muestra su motivo y recarga el turno", async () => {
    post.mockRejectedValue(new ApiError(400, "Este turno ya tiene un aviso de problema abierto y Oído lo está mirando."));
    const onChanged = vi.fn();
    render(<HuboUnProblema shift={turno()} soy="persona" onChanged={onChanged} />);
    await userEvent.click(screen.getByRole("button", { name: "Hubo un problema" }));
    await userEvent.click(screen.getByRole("radio", { name: "Otro motivo" }));
    await userEvent.click(screen.getByRole("button", { name: "Avisar a Oído" }));
    expect(await screen.findByRole("alert")).toHaveTextContent("ya tiene un aviso de problema abierto");
    expect(onChanged).toHaveBeenCalled();
    // Un rechazo definitivo suelta la clave: el intento siguiente es otro.
    await userEvent.click(screen.getByRole("button", { name: "Avisar a Oído" }));
    await waitFor(() => expect(post).toHaveBeenCalledTimes(2));
    expect(post.mock.calls[1][4]).not.toBe(post.mock.calls[0][4]);
  });

  it("en pausa por su aviso: lo dice y no ofrece avisar de nuevo", () => {
    render(
      <HuboUnProblema
        shift={turno({ can_report_problem: false, problem_open: true, problem_reported_by: "persona" })}
        soy="persona"
        onChanged={vi.fn()}
      />,
    );
    const caja = screen.getByTestId("problema-en-pausa");
    expect(caja).toHaveTextContent("Avisaste que hubo un problema");
    expect(caja).toHaveTextContent("no se cierra ni cambia la reputación de nadie hasta que Oído lo revise");
    expect(screen.getByRole("link", { name: "Ver mi consulta en Soporte" })).toHaveAttribute("href", "/support");
    expect(screen.queryByRole("button", { name: "Hubo un problema" })).not.toBeInTheDocument();
  });

  it("en pausa por el aviso del comercio: la invita a contar su versión por Soporte", () => {
    render(
      <HuboUnProblema
        shift={turno({ can_report_problem: false, problem_open: true, problem_reported_by: "comercio" })}
        soy="persona"
        nombreDelOtro="Bar Palermo"
        onChanged={vi.fn()}
      />,
    );
    expect(screen.getByTestId("problema-en-pausa")).toHaveTextContent("Bar Palermo avisó que hubo un problema");
    expect(screen.getByRole("link", { name: "Contar mi versión en Soporte" })).toHaveAttribute(
      "href",
      "/support?categoria=turno&turno=s1",
    );
  });

  it("resuelto: dice cómo quedó para ella", () => {
    const resuelto = (problem_resolution: Shift["problem_resolution"]) =>
      turno({ status: "cancelado", can_report_problem: false, problem_open: false, problem_resolution });
    const { rerender } = render(<EstadoDelProblema shift={resuelto("persona_se_fue")} soy="persona" />);
    expect(screen.getByTestId("problema-resuelto")).toHaveTextContent("cuenta como una ausencia");
    rerender(<EstadoDelProblema shift={resuelto("comercio_no_dejo")} soy="persona" />);
    expect(screen.getByTestId("problema-resuelto")).toHaveTextContent("no cambia tu reputación");
    rerender(<EstadoDelProblema shift={resuelto("comercio_no_dejo")} soy="comercio" />);
    expect(screen.getByTestId("problema-resuelto")).toHaveTextContent("te cuenta como una cancelación tardía");
  });
});

describe("Hubo un problema, en el panel del comercio", () => {
  const base = { busy: null, locked: false, onRun: vi.fn(), onMarkPaid: vi.fn(), onNoShow: vi.fn(), onCancel: vi.fn() };

  it("«Más» ofrece «Hubo un problema» con los motivos del comercio", async () => {
    post.mockResolvedValue({});
    const onChanged = vi.fn();
    render(<ShiftActions shift={turno({ status: "check_out" })} {...base} onChanged={onChanged} />);

    await userEvent.click(screen.getByRole("button", { name: "Más acciones" }));
    await userEvent.click(screen.getByRole("button", { name: "Hubo un problema" }));
    expect(screen.getAllByRole("radio").map((r) => (r as HTMLInputElement).value)).toEqual([
      "se_fue_antes",
      "no_hizo_el_trabajo",
      "maltrato",
      "otro",
    ]);
    expect(screen.getByText(/A la persona le avisamos que hay un aviso/)).toBeInTheDocument();
    await userEvent.click(screen.getByRole("radio", { name: "Se fue antes de terminar" }));
    await userEvent.click(screen.getByRole("button", { name: "Avisar a Oído" }));
    await waitFor(() => expect(onChanged).toHaveBeenCalled());
    expect(post.mock.calls[0][1]).toEqual({ reason: "se_fue_antes", detail: "" });
  });

  it("sin la llegada marcada no se ofrece", async () => {
    render(
      <ShiftActions
        shift={turno({ status: "confirmado", can_report_problem: false })}
        {...base}
        onChanged={vi.fn()}
      />,
    );
    await userEvent.click(screen.getByRole("button", { name: "Más acciones" }));
    expect(screen.queryByRole("button", { name: "Hubo un problema" })).not.toBeInTheDocument();
  });

  it("en pausa no se puede cerrar ni cancelar, y dice por qué", async () => {
    const enPausa = turno({
      status: "check_out",
      check_out_at: new Date().toISOString(),
      can_report_problem: false,
      problem_open: true,
      problem_reported_by: "persona",
    });
    render(<ShiftActions shift={enPausa} {...base} onChanged={vi.fn()} />);

    expect(screen.queryByRole("button", { name: "Cerrar turno" })).not.toBeInTheDocument();
    expect(screen.getByTestId("problema-en-pausa")).toHaveTextContent("Ana avisó que hubo un problema");
    expect(screen.queryByText(/se cierra solo/)).not.toBeInTheDocument();
    await userEvent.click(screen.getByRole("button", { name: "Más acciones" }));
    expect(screen.queryByRole("button", { name: "Cancelar turno" })).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Hubo un problema" })).not.toBeInTheDocument();
  });

  it("sin pausa, un turno con la salida marcada se sigue cerrando como siempre", () => {
    render(<ShiftActions shift={turno({ status: "check_out" })} {...base} onChanged={vi.fn()} />);
    expect(screen.getByRole("button", { name: "Cerrar turno" })).toBeInTheDocument();
    expect(screen.queryByTestId("problema-en-pausa")).not.toBeInTheDocument();
  });
});
