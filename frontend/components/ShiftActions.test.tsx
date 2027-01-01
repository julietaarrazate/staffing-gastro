import { fireEvent, render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import type { Shift, ShiftStatus } from "@/lib/types";
import ShiftActions from "./ShiftActions";

/**
 * El botón principal de la tarjeta cambia de acción con el estado del turno,
 * siempre en el mismo lugar. Acá se fija a dónde va cada toque: «Marcar como
 * pagado» nunca dispara la acción directa (pide confirmación) y, con la guarda
 * activa, ningún botón de acción acepta toques. El recorrido completo, con
 * los tiempos de un doble toque real, está en
 * `e2e/shifts-panel-doble-toque.spec.ts`.
 */

vi.mock("@/components/ShareShiftButton", () => ({ default: () => null }));

const MIN = 60_000;

/** Por defecto el turno empezó hace 20 minutos (ya se puede marcar la ausencia). */
function shift(status: ShiftStatus, startedMinutesAgo: number): Shift {
  const start_at = new Date(Date.now() - startedMinutesAgo * MIN).toISOString();
  return { id: "turno-1", status, worker_profile_id: "wp-1", start_at } as Shift;
}

function setup(
  status: ShiftStatus,
  { locked = false, startedMinutesAgo = 20 }: { locked?: boolean; startedMinutesAgo?: number } = {},
) {
  const handlers = {
    onRun: vi.fn(),
    onMarkPaid: vi.fn(),
    onNoShow: vi.fn(),
    onCancel: vi.fn(),
  };
  const { unmount } = render(
    <ShiftActions shift={shift(status, startedMinutesAgo)} busy={null} locked={locked} {...handlers} />,
  );
  return { ...handlers, unmount };
}

describe("ShiftActions", () => {
  it("la acción es clara y el color va en su ícono: verde para cobrar, tomate para elegir", () => {
    const base = { busy: null, locked: false, onRun: vi.fn(), onMarkPaid: vi.fn(), onNoShow: vi.fn(), onCancel: vi.fn() };
    const { rerender } = render(<ShiftActions shift={shift("finalizado", 20)} {...base} />);
    const pagar = screen.getByRole("button", { name: "Marcar como pagado" });
    expect(pagar).toHaveClass("boton-hondo");
    expect(pagar.querySelector("svg.tono-verde")).not.toBeNull();
    rerender(<ShiftActions shift={shift("publicado", -600)} {...base} />);
    expect(screen.getByRole("link", { name: /^Elegir a alguien/ }).querySelector("svg.tono-tomate")).not.toBeNull();
  });

  it("dice lo que está haciendo y lo que se hizo, sin ofrecer todavía lo que sigue", () => {
    const base = { onRun: vi.fn(), onMarkPaid: vi.fn(), onNoShow: vi.fn(), onCancel: vi.fn() };
    const { rerender } = render(<ShiftActions shift={shift("check_out", 20)} {...base} busy="turno-1:finish" locked />);
    expect(screen.getByRole("button", { name: "Cerrando…" })).toBeDisabled();
    rerender(<ShiftActions shift={shift("finalizado", 20)} {...base} busy={null} locked hecho="Turno cerrado" />);
    expect(screen.getByRole("button", { name: "Turno cerrado" })).toBeDisabled();
    expect(screen.queryByRole("button", { name: "Marcar como pagado" })).toBeNull();
    rerender(<ShiftActions shift={shift("finalizado", 20)} {...base} busy={null} locked={false} />);
    expect(screen.getByRole("button", { name: "Marcar como pagado" })).toBeEnabled();
  });

  it("«Cerrar turno» dispara el cierre del turno", () => {
    const { onRun, onMarkPaid } = setup("check_out");

    fireEvent.click(screen.getByRole("button", { name: "Cerrar turno" }));

    expect(onRun).toHaveBeenCalledExactlyOnceWith("turno-1", "finish");
    expect(onMarkPaid).not.toHaveBeenCalled();
  });

  it("«Marcar como pagado» pide confirmación en vez de registrar el pago", () => {
    const { onRun, onMarkPaid } = setup("finalizado");

    fireEvent.click(screen.getByRole("button", { name: "Marcar como pagado" }));

    expect(onMarkPaid).toHaveBeenCalledTimes(1);
    expect(onRun).not.toHaveBeenCalled();
  });

  it("con la guarda activa, el botón principal no acepta toques", () => {
    const { onRun, onMarkPaid } = setup("finalizado", { locked: true });

    const button = screen.getByRole("button", { name: "Marcar como pagado" });
    expect(button).toBeDisabled();
    fireEvent.click(button);

    expect(onMarkPaid).not.toHaveBeenCalled();
    expect(onRun).not.toHaveBeenCalled();
  });

  it("con la guarda activa, tampoco se abren las confirmaciones del menú «Más»", () => {
    const { onNoShow, onCancel } = setup("confirmado", { locked: true });

    fireEvent.click(screen.getByRole("button", { name: "Más acciones" }));
    const noShow = screen.getByRole("button", { name: /No se presentó/ });
    const cancel = screen.getByRole("button", { name: "Cancelar turno" });
    expect(noShow).toBeDisabled();
    expect(cancel).toBeDisabled();
    fireEvent.click(noShow);
    fireEvent.click(cancel);

    expect(onNoShow).not.toHaveBeenCalled();
    expect(onCancel).not.toHaveBeenCalled();
  });

  it("«No se presentó» no se ofrece en un turno que todavía no empezó ni antes de los 10 minutos", () => {
    for (const startedMinutesAgo of [-24 * 60, -5, 0, 9]) {
      const { unmount } = setup("confirmado", { startedMinutesAgo });
      fireEvent.click(screen.getByRole("button", { name: "Más acciones" }));
      expect(screen.queryByRole("button", { name: /No se presentó/ })).toBeNull();
      expect(screen.getByRole("button", { name: "Cancelar turno" })).toBeInTheDocument();
      unmount();
    }
  });

  it("«No se presentó» aparece a los 10 minutos del inicio, también con el trabajador en camino", () => {
    for (const status of ["confirmado", "en_camino"] as const) {
      const { unmount } = setup(status, { startedMinutesAgo: 10 });
      fireEvent.click(screen.getByRole("button", { name: "Más acciones" }));
      expect(screen.getByRole("button", { name: /No se presentó/ })).toBeInTheDocument();
      unmount();
    }
  });

  it("«Ya llegó» aparece a la hora de inicio y pregunta si fue a horario (puntualidad real)", () => {
    const onYaLlego = vi.fn();
    const dibujar = (startedMinutesAgo: number) =>
      render(
        <ShiftActions
          shift={shift("confirmado", startedMinutesAgo)}
          busy={null}
          locked={false}
          onRun={vi.fn()}
          onMarkPaid={vi.fn()}
          onNoShow={vi.fn()}
          onCancel={vi.fn()}
          onYaLlego={onYaLlego}
        />,
      );
    // Antes de la hora todavía la puede marcar la persona.
    const antes = dibujar(-5);
    expect(screen.queryByRole("button", { name: "Ya llegó" })).toBeNull();
    antes.unmount();

    dibujar(1);
    fireEvent.click(screen.getByRole("button", { name: "Ya llegó" }));
    expect(onYaLlego).not.toHaveBeenCalled(); // primero pregunta
    fireEvent.click(screen.getByRole("button", { name: "Llegó tarde" }));
    expect(onYaLlego).toHaveBeenCalledExactlyOnceWith(false);
  });

  it("a quien se eligió con el turno ya empezado, «Ya llegó» sólo confirma: no pregunta «a horario o tarde»", () => {
    const onYaLlego = vi.fn();
    // Empezó hace 40 minutos; la eligieron después y confirmó hace 5.
    const confirmo = new Date(Date.now() - 5 * MIN).toISOString();
    const elegidaTarde = { ...shift("confirmado", 40), confirmed_at: confirmo, expected_from: confirmo } as Shift;
    render(
      <ShiftActions
        shift={elegidaTarde}
        busy={null}
        locked={false}
        onRun={vi.fn()}
        onMarkPaid={vi.fn()}
        onNoShow={vi.fn()}
        onCancel={vi.fn()}
        onYaLlego={onYaLlego}
      />,
    );

    fireEvent.click(screen.getByRole("button", { name: "Ya llegó" }));
    expect(onYaLlego).not.toHaveBeenCalled(); // igual confirma antes de anotar
    expect(screen.getByRole("dialog", { name: "¿Ya llegó?" })).toBeInTheDocument();
    expect(screen.getByText(/no cuenta para su puntualidad/)).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Llegó tarde" })).toBeNull();
    expect(screen.queryByRole("button", { name: "Sí, llegó a horario" })).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Sí, ya llegó" }));
    expect(onYaLlego).toHaveBeenCalledExactlyOnceWith(true);
  });

  it("avisó que llegó sin ubicación: «Sí, llegó» con un toque y «Todavía no llegó» en «Más» (ADR-0061)", () => {
    const onLlegadaAvisada = vi.fn();
    const onYaLlego = vi.fn();
    const avisado = {
      ...shift("confirmado", 5),
      arrival_reported_at: new Date(Date.now() - 2 * MIN).toISOString(),
    } as Shift;
    const base = {
      busy: null,
      locked: false,
      onRun: vi.fn(),
      onMarkPaid: vi.fn(),
      onNoShow: vi.fn(),
      onCancel: vi.fn(),
      onYaLlego,
      onLlegadaAvisada,
    };
    const { rerender } = render(<ShiftActions shift={avisado} {...base} />);
    // Gana sobre «Ya llegó»: la hora ya la dio el aviso, no hay nada que preguntar.
    expect(screen.queryByRole("button", { name: "Ya llegó" })).toBeNull();
    expect(screen.queryByText(/todavía no marcó la llegada/i)).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Sí, llegó" }));
    expect(onLlegadaAvisada).toHaveBeenCalledExactlyOnceWith(true);
    expect(onYaLlego).not.toHaveBeenCalled();

    fireEvent.click(screen.getByRole("button", { name: "Más acciones" }));
    fireEvent.click(screen.getByRole("button", { name: /Todavía no llegó/ }));
    expect(onLlegadaAvisada).toHaveBeenLastCalledWith(false);

    // Mientras se anota, lo dice y no acepta otro toque.
    rerender(<ShiftActions shift={avisado} {...base} busy="turno-1:siLlego" locked />);
    expect(screen.getByRole("button", { name: "Anotando…" })).toBeDisabled();
  });

  it("con un aviso de llegada sin contestar no se ofrece «No se presentó»: primero se contesta el aviso", () => {
    const base = {
      busy: null,
      locked: false,
      onRun: vi.fn(),
      onMarkPaid: vi.fn(),
      onNoShow: vi.fn(),
      onCancel: vi.fn(),
      onYaLlego: vi.fn(),
      onLlegadaAvisada: vi.fn(),
    };
    // Empezó hace 20 minutos: sin aviso, «No se presentó» ya estaría.
    const sinAviso = shift("confirmado", 20);
    const { rerender } = render(<ShiftActions shift={sinAviso} {...base} />);
    fireEvent.click(screen.getByRole("button", { name: "Más acciones" }));
    expect(screen.getByRole("button", { name: /No se presentó/ })).toBeInTheDocument();

    const avisado = { ...sinAviso, arrival_reported_at: new Date(Date.now() - 2 * MIN).toISOString() } as Shift;
    rerender(<ShiftActions shift={avisado} {...base} />);
    expect(screen.queryByRole("button", { name: /No se presentó/ })).toBeNull();
    expect(screen.getByRole("button", { name: "Sí, llegó" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: /Todavía no llegó/ })).toBeInTheDocument();

    // Ya dijo «Todavía no llegó» y decide el equipo de Oído: no se le ofrece
    // decirlo otra vez, pero sí confirmar si al final llegó.
    const dijoQueNo = {
      ...avisado,
      arrival_in_review: true,
      arrival_declined_at: new Date().toISOString(),
    } as Shift;
    rerender(<ShiftActions shift={dijoQueNo} {...base} />);
    expect(screen.queryByRole("button", { name: /Todavía no llegó/ })).toBeNull();
    expect(screen.queryByRole("button", { name: /No se presentó/ })).toBeNull();
    expect(screen.getByRole("button", { name: "Sí, llegó" })).toBeInTheDocument();

    // Dijo «Todavía no llegó» con tiempo: el aviso se borró y a la persona se
    // le dieron 30 minutos. En ese rato tampoco se ofrece «No se presentó»
    // (antes, dos toques seguidos la dejaban ausente).
    const reciénDijoQueNo = {
      ...sinAviso,
      arrival_declined_at: new Date().toISOString(),
      no_show_blocked_until: new Date(Date.now() + 29 * MIN).toISOString(),
    } as Shift;
    rerender(<ShiftActions shift={reciénDijoQueNo} {...base} />);
    expect(screen.queryByRole("button", { name: /No se presentó/ })).toBeNull();
    // Pasado el rato, vuelve.
    const pasoElRato = { ...reciénDijoQueNo, no_show_blocked_until: new Date(Date.now() - MIN).toISOString() } as Shift;
    rerender(<ShiftActions shift={pasoElRato} {...base} />);
    expect(screen.getByRole("button", { name: /No se presentó/ })).toBeInTheDocument();
  });

  it("sin aviso de llegada no hay «Sí, llegó», y sin `onLlegadaAvisada` tampoco", () => {
    const base = { busy: null, locked: false, onRun: vi.fn(), onMarkPaid: vi.fn(), onNoShow: vi.fn(), onCancel: vi.fn() };
    const { rerender } = render(<ShiftActions shift={shift("confirmado", 5)} {...base} onLlegadaAvisada={vi.fn()} />);
    expect(screen.queryByRole("button", { name: "Sí, llegó" })).toBeNull();
    const avisado = { ...shift("confirmado", 5), arrival_reported_at: new Date().toISOString() } as Shift;
    rerender(<ShiftActions shift={avisado} {...base} />);
    expect(screen.queryByRole("button", { name: "Sí, llegó" })).toBeNull();
  });

  it("sin `onYaLlego` (otras pantallas) la opción no se ofrece", () => {
    setup("confirmado", { startedMinutesAgo: 30 });
    expect(screen.queryByRole("button", { name: "Ya llegó" })).toBeNull();
  });

  it("con la salida marcada dice cuándo se cierra solo (decisión 24)", () => {
    const check_out_at = new Date(Date.now() - 60 * MIN).toISOString();
    render(
      <ShiftActions
        shift={{ ...shift("check_out", 400), check_out_at }}
        busy={null}
        locked={false}
        onRun={vi.fn()}
        onMarkPaid={vi.fn()}
        onNoShow={vi.fn()}
        onCancel={vi.fn()}
      />,
    );
    expect(screen.getByText(/Si no lo cerrás, se cierra solo .+ a las \d{2}:\d{2}\./)).toBeInTheDocument();
  });

  it("en otros estados no habla del cierre automático", () => {
    const { unmount } = setup("finalizado");
    expect(screen.queryByText(/se cierra solo/)).not.toBeInTheDocument();
    unmount();
  });

  it("terminó el horario y nadie marcó la salida: «Ya se fue» la marca (ADR-0053)", () => {
    const onRun = vi.fn();
    const dibujar = (finHaceMin: number) =>
      render(
        <ShiftActions
          shift={{ ...shift("check_in", 400), end_at: new Date(Date.now() - finHaceMin * MIN).toISOString() }}
          busy={null}
          locked={false}
          onRun={onRun}
          onMarkPaid={vi.fn()}
          onNoShow={vi.fn()}
          onCancel={vi.fn()}
        />,
      );
    // Con el horario en curso, la salida la marca la persona.
    const antes = dibujar(-1);
    expect(screen.queryByRole("button", { name: "Ya se fue" })).toBeNull();
    antes.unmount();

    dibujar(1);
    expect(screen.getByText(/todavía no marcó la salida/i)).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Ya se fue" }));
    expect(onRun).toHaveBeenCalledExactlyOnceWith("turno-1", "checkOut");
  });

  it("esperando que confirme: dice hasta cuándo y deja «Elegir a otra persona» (ADR-0053)", () => {
    const onOtraPersona = vi.fn();
    const base = { busy: null, locked: false, onRun: vi.fn(), onMarkPaid: vi.fn(), onNoShow: vi.fn(), onCancel: vi.fn() };
    const asignado = { ...shift("asignado", -300), confirm_by: new Date(Date.now() + 60 * MIN).toISOString() };
    const { rerender } = render(<ShiftActions shift={asignado} {...base} onOtraPersona={onOtraPersona} />);
    expect(screen.getByText(/^Tiene hasta .+ para confirmar\.$/)).toBeInTheDocument();
    const boton = screen.getByRole("button", { name: "Elegir a otra persona" });
    // Quieto: lo normal es esperar. Nunca es la acción fuerte de la tarjeta.
    expect(boton).toHaveClass("boton-quieto");
    fireEvent.click(boton);
    expect(onOtraPersona).toHaveBeenCalledTimes(1);

    // Ya confirmó: no se la cambia por otra, eso es cancelar.
    rerender(<ShiftActions shift={{ ...asignado, status: "confirmado" }} {...base} onOtraPersona={onOtraPersona} />);
    expect(screen.queryByRole("button", { name: "Elegir a otra persona" })).toBeNull();
    // Sin el manejador (otras pantallas), tampoco se ofrece.
    rerender(<ShiftActions shift={asignado} {...base} />);
    expect(screen.queryByRole("button", { name: "Elegir a otra persona" })).toBeNull();
  });

  it("cancelado: el chat sigue sólo si la persona ya había llegado (ADR-0053)", () => {
    const base = { busy: null, locked: false, onRun: vi.fn(), onMarkPaid: vi.fn(), onNoShow: vi.fn(), onCancel: vi.fn() };
    const { rerender } = render(<ShiftActions shift={shift("cancelado", 60)} {...base} />);
    expect(screen.queryByRole("link", { name: "Abrir chat con el trabajador" })).toBeNull();
    const check_in_at = new Date(Date.now() - 50 * MIN).toISOString();
    const end_at = new Date(Date.now() + 240 * MIN).toISOString();
    rerender(<ShiftActions shift={{ ...shift("cancelado", 60), check_in_at, end_at }} {...base} />);
    expect(screen.getByRole("link", { name: "Abrir chat con el trabajador" })).toHaveAttribute("href", "/chats/turno-1");
    expect(screen.getByText(/Coordiná por el chat el pago de lo que trabajó\./)).toBeInTheDocument();
  });
});
