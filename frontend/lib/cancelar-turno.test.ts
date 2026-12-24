import { describe, expect, it } from "vitest";
import {
  cancelConfirmCopy,
  cancelEventConfirmCopy,
  isCancellable,
  isLateCancellation,
  LATE_CANCELLATION_WARNING,
  porQueNoSeCancela,
  withFreshState,
} from "@/lib/cancelar-turno";
import type { Shift, ShiftStatus } from "@/lib/types";

const CON_TRABAJADOR = "wp-1";
const enMinutos = (min: number) => new Date(Date.now() + min * 60_000).toISOString();
/** Un horario que todavía no terminó. */
const SIN_TERMINAR = enMinutos(120);

describe("isLateCancellation", () => {
  it.each<ShiftStatus>(["confirmado", "en_camino", "check_in", "trabajando", "check_out"])(
    "%s con trabajador asignado es cancelación tardía",
    (status) => {
      expect(isLateCancellation({ status, worker_profile_id: CON_TRABAJADOR })).toBe(true);
    }
  );

  it.each<ShiftStatus>(["borrador", "publicado", "buscando_personal"])(
    "%s (sin nadie asignado) no es cancelación tardía",
    (status) => {
      expect(isLateCancellation({ status, worker_profile_id: null })).toBe(false);
    }
  );

  it("asignado sin confirmar no es cancelación tardía", () => {
    expect(isLateCancellation({ status: "asignado", worker_profile_id: CON_TRABAJADOR })).toBe(
      false
    );
  });

  it("un estado comprometido sin trabajador no suma nada (misma cuenta que el backend)", () => {
    expect(isLateCancellation({ status: "confirmado", worker_profile_id: null })).toBe(false);
  });
});

describe("cancelConfirmCopy", () => {
  it("con el trabajador confirmado avisa la cancelación tardía", () => {
    const copy = cancelConfirmCopy({ status: "confirmado", worker_profile_id: CON_TRABAJADOR });
    expect(copy.lateCancellation).toBe(LATE_CANCELLATION_WARNING);
    expect(copy.body).toBe(
      "El trabajador ya confirmó: se le avisa que el turno se cancela y no vas a poder deshacerlo."
    );
  });

  it.each<ShiftStatus>(["check_in", "trabajando"])(
    "%s: la persona ya está en el local; dice que coordine el pago de lo que trabajó (ADR-0053)",
    (status) => {
      const copy = cancelConfirmCopy({ status, worker_profile_id: CON_TRABAJADOR });
      expect(copy.lateCancellation).toBe(LATE_CANCELLATION_WARNING);
      expect(copy.body).toContain("La persona ya está en el local");
      expect(copy.body).toContain("Coordiná por el chat el pago de lo que trabajó.");
    }
  );

  it("asignado sin confirmar: se le avisa, pero no cuesta nada", () => {
    const copy = cancelConfirmCopy({ status: "asignado", worker_profile_id: CON_TRABAJADOR });
    expect(copy.lateCancellation).toBeNull();
    expect(copy.body).toContain("se le avisa que el turno se cancela");
  });

  it.each<ShiftStatus>(["publicado", "buscando_personal"])(
    "%s: dice que a quien se postuló se le avisa",
    (status) => {
      const copy = cancelConfirmCopy({ status, worker_profile_id: null });
      expect(copy.lateCancellation).toBeNull();
      expect(copy.body).toContain("Si alguien se postuló, se le avisa.");
    }
  );

  it("borrador: nadie lo vio, no promete avisos", () => {
    const copy = cancelConfirmCopy({ status: "borrador", worker_profile_id: null });
    expect(copy.lateCancellation).toBeNull();
    expect(copy.body).not.toContain("se le avisa");
  });

  it("sin turno (el diálogo cerrándose) no menciona la cancelación tardía", () => {
    expect(cancelConfirmCopy(undefined).lateCancellation).toBeNull();
  });
});

describe("isCancellable", () => {
  it.each<ShiftStatus>(["finalizado", "pagado", "cancelado", "no_cubierto"])(
    "%s es terminal: ya no se cancela",
    (status) => {
      expect(isCancellable({ status, end_at: SIN_TERMINAR })).toBe(false);
    }
  );

  it.each<ShiftStatus>(["check_out"])(
    "%s (salida marcada) ya se trabajó: se finaliza y se paga, no se cancela (U081)",
    (status) => {
      expect(isCancellable({ status, end_at: SIN_TERMINAR })).toBe(false);
    }
  );

  it.each<ShiftStatus>(["borrador", "publicado", "asignado", "confirmado", "check_in", "trabajando"])(
    "%s se puede cancelar",
    (status) => {
      expect(isCancellable({ status, end_at: SIN_TERMINAR })).toBe(true);
    }
  );

  it.each<ShiftStatus>(["check_in", "trabajando"])(
    "%s con el horario cumplido ya se trabajó, aunque nadie haya marcado la salida (ADR-0053)",
    (status) => {
      const fin = new Date("2026-11-20T15:00:00Z").getTime();
      const turno = { status, end_at: "2026-11-20T15:00:00Z" };
      expect(isCancellable(turno, fin - 1)).toBe(true);
      expect(isCancellable(turno, fin)).toBe(false);
    }
  );

  it("sin la llegada marcada, el horario cumplido no cambia nada", () => {
    for (const status of ["publicado", "asignado", "confirmado", "en_camino"] as const) {
      expect(isCancellable({ status, end_at: enMinutos(-60) })).toBe(true);
    }
  });
});

describe("porQueNoSeCancela", () => {
  it("dice qué hacer en vez de cancelar", () => {
    expect(porQueNoSeCancela({ status: "check_out", end_at: enMinutos(-60) })).toBe(
      "La salida ya está marcada: este turno se cierra y se paga, no se cancela."
    );
    expect(porQueNoSeCancela({ status: "check_in", end_at: enMinutos(-60) })).toContain("tocá «Ya se fue»");
    expect(porQueNoSeCancela({ status: "pagado", end_at: enMinutos(-60) })).toBe(
      "Este turno ya no se puede cancelar."
    );
  });
});

describe("withFreshState", () => {
  // Lo que el panel tiene (GET /shifts/me) y lo que trae el detalle (GET /shifts/{id}).
  const listed = {
    id: "s1",
    status: "asignado",
    worker_profile_id: "wp-1",
    worker_name: "Juan Pérez",
    company_name: null,
    company_logo_url: null,
  } as Shift;
  const detail = {
    id: "s1",
    status: "confirmado",
    worker_profile_id: "wp-1",
    company_name: "Bar Palermo",
    company_logo_url: "https://img/logo.png",
  } as Shift;

  it("toma el estado nuevo y con él cambia el texto de la confirmación", () => {
    const merged = withFreshState(listed, detail);
    expect(merged.status).toBe("confirmado");
    expect(cancelConfirmCopy(listed).lateCancellation).toBeNull();
    expect(cancelConfirmCopy(merged).lateCancellation).toBe(LATE_CANCELLATION_WARNING);
  });

  it("no le suma a la tarjeta propia el sello «Comercio verificado» que trae el detalle", () => {
    const verified = { ...detail, company_verified: true } as Shift;
    expect(withFreshState(listed, verified).company_verified).toBeUndefined();
    const listedUnverified = { ...listed, company_verified: false } as Shift;
    expect(withFreshState(listedUnverified, verified).company_verified).toBe(false);
  });

  it("conserva el nombre del trabajador y no suma los datos del comercio a la tarjeta", () => {
    const merged = withFreshState(listed, detail);
    expect(merged.worker_name).toBe("Juan Pérez");
    expect(merged.company_name).toBeNull();
    expect(merged.company_logo_url).toBeNull();
  });

  it("si el trabajador se bajó, no queda su nombre ni la cancelación tardía", () => {
    const confirmed = { ...listed, status: "confirmado" } as Shift;
    const reopened = { ...detail, status: "buscando_personal", worker_profile_id: null } as Shift;
    const merged = withFreshState(confirmed, reopened);
    expect(merged.worker_name).toBeNull();
    expect(cancelConfirmCopy(confirmed).lateCancellation).toBe(LATE_CANCELLATION_WARNING);
    expect(cancelConfirmCopy(merged).lateCancellation).toBeNull();
  });

  it("conserva la calificación que ya dejó el comercio, que sólo viaja con el panel", () => {
    const my_review = { rating: 5, comment: "Vino antes" };
    const calificado = { ...listed, my_review } as Shift;
    expect(withFreshState(calificado, { ...detail, my_review: null } as Shift).my_review).toEqual(my_review);
  });

  it("si ahora es otro trabajador, no se le pone el nombre del anterior", () => {
    const other = { ...detail, worker_profile_id: "wp-2" } as Shift;
    expect(withFreshState(listed, other).worker_name).toBeNull();
  });
});

describe("cancelEventConfirmCopy (U084)", () => {
  const puesto = (status: ShiftStatus, worker: string | null = null, end_at = SIN_TERMINAR) => ({
    status,
    worker_profile_id: worker,
    end_at,
  });

  it("cuenta sólo lo que se puede cancelar y suma una tardía por confirmado", () => {
    const copy = cancelEventConfirmCopy([
      puesto("confirmado", "w1"),
      puesto("en_camino", "w2"),
      puesto("buscando_personal"),
      puesto("cancelado"),
      puesto("finalizado", "w3"),
    ]);
    expect(copy.count).toBe(3);
    expect(copy.body).toBe(
      "Se cancelan los 3 puestos que quedan del evento. A quien esté asignado o se haya postulado se le avisa. No vas a poder deshacerlo."
    );
    expect(copy.lateCancellation).toBe(
      "2 personas ya confirmaron: te suma 2 cancelaciones tardías. Las ves en tu perfil."
    );
  });

  it("un solo puesto, sin nadie: sin aviso ni tardía", () => {
    const copy = cancelEventConfirmCopy([puesto("borrador"), puesto("cancelado")]);
    expect(copy.count).toBe(1);
    expect(copy.body).toBe("Se cancela el puesto que queda del evento. No vas a poder deshacerlo.");
    expect(copy.lateCancellation).toBeNull();
  });

  it("nada para cancelar", () => {
    expect(cancelEventConfirmCopy([puesto("pagado", "w1")]).count).toBe(0);
  });

  it("un puesto ya trabajado y sin la salida marcada no se cuenta (ADR-0053)", () => {
    const trabajado = puesto("check_in", "w1", enMinutos(-30));
    expect(cancelEventConfirmCopy([trabajado]).count).toBe(0);
    const copy = cancelEventConfirmCopy([trabajado, puesto("confirmado", "w2")]);
    expect(copy.count).toBe(1);
    expect(copy.lateCancellation).toBe("Una persona ya confirmó: te suma una cancelación tardía. La ves en tu perfil.");
  });
});
