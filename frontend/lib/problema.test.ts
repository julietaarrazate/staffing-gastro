import { describe, expect, it } from "vitest";
import { isCancellable, porQueNoSeCancela } from "@/lib/cancelar-turno";
import { notificationHref } from "@/lib/notification-link";
import {
  MAX_DETALLE,
  MOTIVOS,
  RESULTADOS,
  enPausa,
  lineaDeLaPausa,
  textoDeLaPausa,
  textoDeLaResolucion,
  tieneProblema,
} from "@/lib/problema";
import { nextStepFor } from "@/lib/shift-next-step";
import type { Notification, Shift } from "@/lib/types";
import { pistaDelTurno } from "@/components/ShiftActions";

/** «Hubo un problema» (ADR-0057): lo que la web decide sin preguntarle al servidor. */

const turno = (extra: Partial<Shift> = {}) =>
  ({
    id: "s1",
    status: "check_out",
    worker_name: "Ana Gómez",
    start_at: "2026-12-26T18:00:00Z",
    end_at: "2026-12-26T23:00:00Z",
    check_out_at: "2026-12-26T23:05:00Z",
    ...extra,
  }) as Shift;
const AHORA = new Date("2026-12-27T01:00:00Z").getTime();

describe("lib/problema", () => {
  it("los motivos espejan los del servidor: cada parte tiene los suyos y comparten dos", () => {
    expect(MOTIVOS.persona.map((m) => m.valor)).toEqual(["me_mandaron_antes", "no_era_lo_acordado", "maltrato", "otro"]);
    expect(MOTIVOS.comercio.map((m) => m.valor)).toEqual(["se_fue_antes", "no_hizo_el_trabajo", "maltrato", "otro"]);
    expect(RESULTADOS.map((r) => r.valor)).toEqual(["trabajado", "parcial", "persona_se_fue", "comercio_no_dejo"]);
    expect(MAX_DETALLE).toBe(600);
  });

  it("un turno viejo, sin los campos nuevos, no muestra nada", () => {
    expect(enPausa(turno())).toBe(false);
    expect(tieneProblema(turno())).toBe(false);
    expect(tieneProblema(turno({ can_report_problem: true }))).toBe(true);
    expect(tieneProblema(turno({ problem_open: true }))).toBe(true);
    expect(tieneProblema(turno({ problem_resolution: "parcial" }))).toBe(true);
  });

  it("la pausa se le cuenta distinto a quien avisó y a la otra parte", () => {
    const mio = textoDeLaPausa({ problem_reported_by: "comercio" }, "comercio");
    expect(mio.titulo).toBe("Avisaste que hubo un problema");
    expect(mio.detalle).toContain("Te avisamos cuando se resuelva");
    const ajeno = textoDeLaPausa({ problem_reported_by: "comercio" }, "persona", "Bar Palermo");
    expect(ajeno.titulo).toBe("Bar Palermo avisó que hubo un problema");
    expect(ajeno.detalle).toContain("escribinos desde Soporte");
    expect(textoDeLaPausa({ problem_reported_by: "persona" }, "comercio").titulo).toBe(
      "La persona avisó que hubo un problema",
    );
    expect(lineaDeLaPausa({ problem_reported_by: "persona" }, "comercio", "Ana")).toBe(
      "En pausa: Ana avisó que hubo un problema y Oído lo está revisando.",
    );
    expect(lineaDeLaPausa({ problem_reported_by: "comercio" }, "comercio")).toBe(
      "En pausa: avisaste que hubo un problema y Oído lo está revisando.",
    );
  });

  it("sin resolución no hay nada que decir de cómo quedó", () => {
    expect(textoDeLaResolucion(null, "persona")).toBeNull();
    expect(textoDeLaResolucion(undefined, "comercio")).toBeNull();
    for (const { valor } of RESULTADOS) {
      expect(textoDeLaResolucion(valor, "persona")).toMatch(/^Oído revisó el aviso de problema/);
      expect(textoDeLaResolucion(valor, "comercio")).toMatch(/^Oído revisó el aviso de problema/);
    }
  });
});

describe("un turno en pausa, en el panel del comercio", () => {
  const enPausaPorElla = turno({ problem_open: true, problem_reported_by: "persona" });

  it("no ofrece «Cerrar turno»: el servidor lo rechazaría", () => {
    expect(nextStepFor(turno(), AHORA).action).toBe("finish");
    expect(nextStepFor(enPausaPorElla, AHORA)).toEqual({ hint: "", action: null });
  });

  it("la línea del turno dice la pausa y no promete que se cierra solo", () => {
    expect(pistaDelTurno(turno(), AHORA, true)).toContain("se cierra solo");
    expect(pistaDelTurno(enPausaPorElla, AHORA, true)).toBe(
      "En pausa: Ana avisó que hubo un problema y Oído lo está revisando.",
    );
  });

  it("tampoco se cancela, y se explica", () => {
    const enMarcha = turno({ status: "check_in", end_at: "2026-12-27T05:00:00Z" });
    expect(isCancellable(enMarcha, AHORA)).toBe(true);
    const pausado = { ...enMarcha, problem_open: true };
    expect(isCancellable(pausado, AHORA)).toBe(false);
    expect(porQueNoSeCancela(pausado, AHORA)).toContain("queda en pausa hasta que Oído lo revise");
  });

  it("cerrado por Oído con la persona ya ahí: no dice que «se canceló»", () => {
    const resuelto = turno({
      status: "cancelado",
      check_in_at: "2026-12-26T17:55:00Z",
      problem_resolution: "comercio_no_dejo",
    });
    const paso = nextStepFor(resuelto, AHORA);
    expect(paso.hint).toContain("te cuenta como una cancelación tardía");
    expect(paso.hint).not.toContain("Se canceló");
    expect(paso.action).toBe("markPaid"); // lo trabajado se paga igual
    const cancelado = turno({ status: "cancelado", check_in_at: "2026-12-26T17:55:00Z" });
    expect(nextStepFor(cancelado, AHORA).hint).toContain("Se canceló con Ana ya en el local.");
  });
});

describe("los avisos de «hubo un problema» abren su turno", () => {
  const aviso = (extra: Partial<Notification>) => ({ id: "n1", read: false, ...extra }) as Notification;

  it("con link propio van al turno; sin link, a la lista de cada parte", () => {
    expect(notificationHref(aviso({ type: "problem_reported", link: "/my-shifts?turno=s1" }))).toBe(
      "/my-shifts?turno=s1",
    );
    expect(notificationHref(aviso({ type: "problem_reported" }))).toBe("/my-shifts");
    expect(notificationHref(aviso({ type: "problem_resolved" }))).toBe("/my-shifts");
    expect(notificationHref(aviso({ type: "worker_reported_problem" }))).toBe("/shifts");
    expect(notificationHref(aviso({ type: "shift_problem_resolved" }))).toBe("/shifts");
  });
});
