import { fireEvent, render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { isCancellable } from "@/lib/cancelar-turno";
import type { Shift, ShiftStatus } from "@/lib/types";
import ShiftActions from "./ShiftActions";

/**
 * «Cancelar turno» sólo se ofrece cuando el dominio deja cancelar
 * (`Shift.can_be_cancelled`: cualquier estado que no sea terminal, salvo un
 * turno que ya se trabajó). Un turno «No cubierto» lo ofrecía y al confirmar
 * salía el error crudo del servidor.
 */

vi.mock("@/components/ShareShiftButton", () => ({ default: () => null }));

const CANCELLABLE: ShiftStatus[] = [
  "borrador",
  "publicado",
  "buscando_personal",
  "asignado",
  "confirmado",
  "en_camino",
  "check_in",
  "trabajando",
];
// `NOT_CANCELLABLE_STATUSES` del dominio: los terminales y el turno con la
// salida marcada, que ya se trabajó y se finaliza y se paga (U081).
const NOT_CANCELLABLE: ShiftStatus[] = [
  "check_out",
  "finalizado",
  "pagado",
  "cancelado",
  "no_cubierto",
];

const enMinutos = (min: number) => new Date(Date.now() + min * 60_000).toISOString();

function openMenu(status: ShiftStatus, end_at = enMinutos(120)) {
  render(
    <ShiftActions
      shift={{ id: "turno-1", status, worker_profile_id: null, end_at } as Shift}
      busy={null}
      locked={false}
      onRun={vi.fn()}
      onMarkPaid={vi.fn()}
      onNoShow={vi.fn()}
      onCancel={vi.fn()}
    />
  );
  fireEvent.click(screen.getByRole("button", { name: "Más acciones" }));
}

describe("ShiftActions · «Cancelar turno»", () => {
  it.each(CANCELLABLE)("%s: se ofrece", (status) => {
    openMenu(status);
    expect(screen.getByRole("button", { name: "Cancelar turno" })).toBeInTheDocument();
  });

  it.each(NOT_CANCELLABLE)("%s: no se ofrece", (status) => {
    openMenu(status);
    expect(screen.queryByRole("button", { name: "Cancelar turno" })).toBeNull();
  });

  it.each<ShiftStatus>(["check_in", "trabajando"])(
    "%s con el horario cumplido: ya se trabajó, no se ofrece (ADR-0053)",
    (status) => {
      openMenu(status, enMinutos(-1));
      expect(screen.queryByRole("button", { name: "Cancelar turno" })).toBeNull();
    }
  );

  it("la lista del menú y la del diálogo (`isCancellable`) dicen lo mismo", () => {
    const end_at = enMinutos(120);
    for (const status of CANCELLABLE) expect(isCancellable({ status, end_at })).toBe(true);
    for (const status of NOT_CANCELLABLE) expect(isCancellable({ status, end_at })).toBe(false);
  });
});
