import { describe, expect, it } from "vitest";
import type { Shift, ShiftStatus } from "@/lib/types";
import { autoFinishPhrase, autoFinishWorkerNote, firstNameOf, nextStepFor } from "./shift-next-step";

// Sólo se lee `shift.status` — el cast evita tener que armar un Shift
// completo por cada caso (intencional, no un atajo por descuido).
function withStatus(status: ShiftStatus): Shift {
  return { status } as Shift;
}

describe("nextStepFor", () => {
  it("borrador y publicado/buscando_personal apuntan a la acción del comercio", () => {
    expect(nextStepFor(withStatus("borrador")).action).toBe("publish");
    expect(nextStepFor(withStatus("publicado")).action).toBe("candidates");
    expect(nextStepFor(withStatus("buscando_personal")).action).toBe("candidates");
  });

  it("mientras la pelota está del lado del trabajador, el comercio no tiene acción", () => {
    for (const status of ["asignado", "confirmado", "en_camino", "check_in", "trabajando"] as const) {
      expect(nextStepFor(withStatus(status)).action).toBeNull();
      // Pero sí tiene que haber SIEMPRE una explicación de qué está pasando.
      expect(nextStepFor(withStatus(status)).hint).not.toBe("");
    }
  });

  it("publicado, buscando y cancelado no repiten en texto lo que ya dice el chip", () => {
    for (const status of ["publicado", "buscando_personal", "cancelado"] as const) {
      expect(nextStepFor(withStatus(status)).hint).toBe("");
    }
  });

  it("check_out pide cerrar el turno, finalizado pide marcar como pagado", () => {
    expect(nextStepFor(withStatus("check_out")).action).toBe("finish");
    expect(nextStepFor(withStatus("finalizado")).action).toBe("markPaid");
  });

  it("pagado, cancelado y no_cubierto son estados terminales sin acción pendiente", () => {
    expect(nextStepFor(withStatus("pagado")).action).toBeNull();
    expect(nextStepFor(withStatus("cancelado")).action).toBeNull();
    expect(nextStepFor(withStatus("no_cubierto")).action).toBeNull();
  });

  it("no_cubierto (ADR-0015) explica qué pasó sin sonar a que alguien lo canceló", () => {
    const hint = nextStepFor(withStatus("no_cubierto")).hint;
    expect(hint).not.toBe("");
    expect(hint.toLowerCase()).not.toContain("cancel");
  });

  it("todo estado con acción trae también su actionLabel (no queda un botón sin texto)", () => {
    const withAction: ShiftStatus[] = [
      "borrador",
      "publicado",
      "buscando_personal",
      "check_out",
      "finalizado",
    ];
    for (const status of withAction) {
      expect(nextStepFor(withStatus(status)).actionLabel).toBeTruthy();
    }
  });

  it("un status desconocido no rompe: cae al fallback sin acción", () => {
    expect(nextStepFor(withStatus("algo_que_no_existe" as ShiftStatus))).toEqual({
      hint: "",
      action: null,
    });
  });
});

describe("firstNameOf", () => {
  it("toma el primer nombre", () => {
    expect(firstNameOf("Ana María Pérez")).toBe("Ana");
    expect(firstNameOf("  Beto   Gómez ")).toBe("Beto");
  });

  it("sin nombre usable devuelve null", () => {
    for (const v of [null, undefined, "", "   ", "\n\t"]) {
      expect(firstNameOf(v)).toBeNull();
    }
  });

  it("corta con puntos suspensivos un nombre larguísimo", () => {
    const out = firstNameOf("Maximiliano".repeat(5))!;
    expect(Array.from(out).length).toBe(19);
    expect(out.endsWith("…")).toBe(true);
  });
});

describe("nextStepFor con nombre y cantidad", () => {
  const shift = (extra: Partial<Shift>): Shift => ({ ...extra }) as Shift;

  it("con el turno confirmado dice si reconfirmó o si no contestó (ADR-0031)", () => {
    const base = { status: "confirmado" as const, worker_name: "Ana Pérez" };
    expect(nextStepFor(shift({ ...base, reconfirmed_at: "2026-11-27T12:00:00Z" })).hint).toBe(
      "Ana confirmó que sigue disponible.",
    );
    expect(nextStepFor(shift({ ...base, no_reconfirm_alert_sent_at: "2026-11-27T19:00:00Z" })).hint).toBe(
      "Ana todavía no respondió si sigue disponible.",
    );
    // Si contestó alguna vez, no se la marca como sin respuesta.
    expect(
      nextStepFor(
        shift({ ...base, reconfirmed_at: "2026-11-27T12:00:00Z", no_reconfirm_alert_sent_at: "2026-11-27T19:00:00Z" }),
      ).hint,
    ).toBe("Ana confirmó que sigue disponible.");
    // Una vez en camino manda el viaje, no la reconfirmación.
    expect(
      nextStepFor(shift({ ...base, reconfirmed_at: "2026-11-27T12:00:00Z", en_route_at: "2026-11-27T20:00:00Z" })).hint,
    ).toBe("Ana va en camino al local.");
  });

  it("con la llegada marcada dice cómo llegó: a horario, cuántos minutos tarde, o lo que dijo el comercio", () => {
    const base = { status: "check_in" as const, worker_name: "Ana Pérez", start_at: "2026-11-27T23:00:00Z" };
    expect(nextStepFor(shift({ ...base, check_in_at: "2026-11-27T22:50:00Z" })).hint).toBe("Ana llegó a horario.");
    expect(nextStepFor(shift({ ...base, check_in_at: "2026-11-27T23:05:00Z" })).hint).toBe("Ana llegó a horario.");
    expect(nextStepFor(shift({ ...base, check_in_at: "2026-11-27T23:08:00Z" })).hint).toBe("Ana llegó 8 min tarde.");
    expect(nextStepFor(shift({ ...base, check_in_at: "2026-11-28T00:20:00Z" })).hint).toBe("Ana llegó 1 h 20 min tarde.");
    // La marcó el comercio: vale lo que dijo, no la hora en que lo tocó.
    expect(
      nextStepFor(shift({ ...base, check_in_at: "2026-11-27T23:40:00Z", arrival_on_time: true })).hint,
    ).toBe("Ana llegó a horario.");
    expect(
      nextStepFor(shift({ ...base, check_in_at: "2026-11-27T23:01:00Z", arrival_on_time: false })).hint,
    ).toBe("Ana llegó tarde.");
    // El reemplazo de un turno ya empezado no tiene hora pactada.
    expect(
      nextStepFor(shift({ ...base, check_in_at: "2026-11-28T00:20:00Z", reoffered_at: "2026-11-27T23:30:00Z" })).hint,
    ).toBe("Ana llegó al local.");
    // La eligieron con el turno ya empezado (a las 23:30) y confirmó a las
    // 23:33: se la espera desde ahí, así que no «llegó 45 min tarde».
    expect(
      nextStepFor(
        shift({
          ...base,
          check_in_at: "2026-11-27T23:45:00Z",
          confirmed_at: "2026-11-27T23:33:00Z",
          expected_from: "2026-11-27T23:33:00Z",
        }),
      ).hint,
    ).toBe("Ana llegó al local.");
    // Ni aunque un registro viejo del comercio diga «tarde».
    expect(
      nextStepFor(
        shift({
          ...base,
          check_in_at: "2026-11-27T23:45:00Z",
          confirmed_at: "2026-11-27T23:33:00Z",
          expected_from: "2026-11-27T23:33:00Z",
          arrival_on_time: false,
        }),
      ).hint,
    ).toBe("Ana llegó al local.");
    // Elegida antes del inicio y confirmó tarde: se la mide contra el inicio.
    expect(
      nextStepFor(
        shift({
          ...base,
          check_in_at: "2026-11-27T23:45:00Z",
          confirmed_at: "2026-11-27T23:33:00Z",
          expected_from: "2026-11-27T23:00:00Z",
        }),
      ).hint,
    ).toBe("Ana llegó 45 min tarde.");
    // Avisó sin ubicación 20 minutos tarde y el comercio dijo «Sí, llegó»
    // (ADR-0061): esa hora la declaró ella y no entra en la puntualidad, así
    // que no se le dice al comercio «llegó 20 min tarde».
    expect(
      nextStepFor(
        shift({
          ...base,
          check_in_at: "2026-11-27T23:20:00Z",
          arrival_reported_at: "2026-11-27T23:20:00Z",
          arrival_marked_by_company_at: "2026-11-27T23:24:00Z",
        }),
      ).hint,
    ).toBe("Ana llegó al local.");
    // Si después de avisar marcó con ubicación, esa llegada sí se mide.
    expect(
      nextStepFor(
        shift({ ...base, check_in_at: "2026-11-27T23:08:00Z", arrival_reported_at: "2026-11-27T23:06:00Z" }),
      ).hint,
    ).toBe("Ana llegó 8 min tarde.");
    // Sin la hora de llegada, el texto de siempre.
    expect(nextStepFor(shift({ ...base })).hint).toBe("Ana llegó al local.");
  });

  it("dice con quién está el turno en cada paso", () => {
    const named = (status: ShiftStatus) =>
      nextStepFor(shift({ status, worker_name: "Ana Pérez" })).hint;
    expect(named("asignado")).toBe("Asignado a Ana. Esperando que confirme su asistencia.");
    expect(named("confirmado")).toBe("Ana confirmó. Te avisamos cuando salga para allá.");
    expect(named("en_camino")).toBe("Ana va en camino al local.");
    expect(named("check_in")).toBe("Ana llegó al local.");
    expect(named("trabajando")).toBe("Ana está trabajando ahora.");
    expect(named("check_out")).toBe("Ana terminó de trabajar.");
  });

  it("sin nombre (vacío o ausente) cae a la línea de siempre", () => {
    for (const worker_name of [undefined, null, "", "   "]) {
      expect(nextStepFor(shift({ status: "asignado", worker_name })).hint).toBe(
        "Esperando que confirme su asistencia."
      );
      expect(nextStepFor(shift({ status: "confirmado", worker_name })).hint).toBe(
        "Confirmó. Te avisamos cuando salga para allá."
      );
    }
  });

  it("no inventa nombre en estados sin trabajador", () => {
    expect(nextStepFor(shift({ status: "pagado", worker_name: "Ana" })).hint).toBe(
      "Listo: trabajado y pagado."
    );
    expect(nextStepFor(shift({ status: "publicado", worker_name: "Ana" })).hint).toBe("");
  });

  it("el botón de elegir lleva la cantidad de postulaciones", () => {
    for (const status of ["publicado", "buscando_personal"] as const) {
      expect(nextStepFor(shift({ status, pending_applicants_count: 2 })).actionLabel).toBe(
        "Elegir a alguien (2)"
      );
      expect(nextStepFor(shift({ status, pending_applicants_count: 1 })).actionLabel).toBe(
        "Elegir a alguien (1)"
      );
    }
  });

  it("con cero postulaciones o sin dato, el botón queda como estaba", () => {
    for (const pending_applicants_count of [0, null, undefined]) {
      expect(
        nextStepFor(shift({ status: "publicado", pending_applicants_count })).actionLabel
      ).toBe("Elegir a alguien");
    }
  });
});


describe("nextStepFor con viaje compartido (en_route_at)", () => {
  const shift = (extra: Partial<Shift>): Shift => ({ ...extra }) as Shift;

  it("confirmado con en_route_at dice que va en camino, con y sin coordenadas", () => {
    for (const coords of [{}, { en_route_latitude: -34.6, en_route_longitude: -58.4 }]) {
      const base = { status: "confirmado" as const, en_route_at: "2026-11-18T20:00:00Z", ...coords };
      expect(nextStepFor(shift({ ...base, worker_name: "Ana Pérez" })).hint).toBe(
        "Ana va en camino al local."
      );
      expect(nextStepFor(shift({ ...base, worker_name: null })).hint).toBe("Va en camino al local.");
    }
  });

  it("al apagarse el viaje (en_route_at null) vuelve a Confirmó", () => {
    expect(
      nextStepFor(shift({ status: "confirmado", en_route_at: null, worker_name: "Ana" })).hint
    ).toBe("Ana confirmó. Te avisamos cuando salga para allá.");
  });

  it("no cambia otros estados", () => {
    expect(nextStepFor(shift({ status: "asignado", en_route_at: "2026-11-18T20:00:00Z" })).hint).toBe(
      "Esperando que confirme su asistencia."
    );
  });
});

describe("cierre automático (decisión 24)", () => {
  // Salida el martes 17/11 a las 15:00 en Argentina (18:00 UTC).
  const salida = "2026-11-17T18:00:00Z";

  it("se cierra solo a las 72 horas de la salida, en hora argentina", () => {
    const now = new Date("2026-11-18T18:00:00Z");
    expect(autoFinishPhrase(salida, now)).toBe("el viernes 20/11 a las 15:00");
  });

  it("el día antes dice «mañana»", () => {
    const now = new Date("2026-11-19T18:00:00Z");
    expect(autoFinishPhrase(salida, now)).toBe("mañana a las 15:00");
  });

  it("sin salida registrada o con la hora ya pasada no inventa una fecha", () => {
    expect(autoFinishPhrase(null)).toBeNull();
    expect(autoFinishPhrase(salida, new Date("2026-11-20T18:00:01Z"))).toBeNull();
  });

  it("la línea del trabajador dice el plazo, con la fecha cuando se sabe", () => {
    expect(autoFinishWorkerNote(salida, new Date("2026-11-18T18:00:00Z"))).toBe(
      "Esperando que el comercio lo cierre. Si no, Oído lo cierra el viernes 20/11 a las 15:00 (72 horas después de tu salida).",
    );
    expect(autoFinishWorkerNote(null)).toBe(
      "Esperando que el comercio lo cierre. Si no, Oído lo cierra 72 horas después de tu salida.",
    );
  });

  it("si la salida la marcó otro, primero lo dice (ADR-0053)", () => {
    const now = new Date("2026-11-18T18:00:00Z");
    expect(autoFinishWorkerNote(salida, now, "comercio")).toBe(
      "El comercio marcó tu salida. Falta que el comercio cierre el turno; si no, Oído lo cierra el viernes 20/11 a las 15:00.",
    );
    expect(autoFinishWorkerNote(salida, now, "oido")).toBe(
      "Marcamos tu salida, porque nadie la había marcado. Falta que el comercio cierre el turno; si no, Oído lo cierra el viernes 20/11 a las 15:00.",
    );
    expect(autoFinishWorkerNote(null, now, "oido")).toContain("Oído lo cierra a las 72 horas.");
  });
});

describe("lo que cambia por la hora (ADR-0053)", () => {
  // Viernes 20 de noviembre de 2026, 12:00 en Buenos Aires.
  const AHORA = new Date("2026-11-20T15:00:00Z").getTime();
  const en = (min: number) => new Date(AHORA + min * 60_000).toISOString();
  const shift = (extra: Partial<Shift>): Shift => ({ worker_name: "Ana Pérez", ...extra }) as Shift;

  it("asignado: hasta cuándo puede confirmar; sin plazo o vencido, la línea de siempre", () => {
    expect(nextStepFor(shift({ status: "asignado", confirm_by: en(60) }), AHORA)).toEqual({
      hint: "Asignado a Ana. Tiene hasta hoy a las 13:00 para confirmar.",
      action: null,
    });
    expect(nextStepFor(shift({ status: "asignado", confirm_by: en(60), worker_name: null }), AHORA).hint).toBe(
      "Tiene hasta hoy a las 13:00 para confirmar.",
    );
    for (const confirm_by of [null, undefined, en(0)]) {
      expect(nextStepFor(shift({ status: "asignado", confirm_by }), AHORA).hint).toBe(
        "Asignado a Ana. Esperando que confirme su asistencia.",
      );
    }
  });

  it("terminó el horario sin la salida marcada: «Ya se fue», y cuándo la marca Oído", () => {
    for (const status of ["check_in", "trabajando"] as const) {
      expect(nextStepFor(shift({ status, end_at: en(-60) }), AHORA)).toEqual({
        hint: "Ana todavía no marcó la salida. Si nadie la marca, lo hace Oído hoy a las 23:00.",
        action: "checkOut",
        actionLabel: "Ya se fue",
      });
      // Hasta el fin, la pelota es de la persona.
      expect(nextStepFor(shift({ status, end_at: en(1) }), AHORA).action).toBeNull();
    }
    // A las 12 horas la marca Oído en cualquier momento: no se dice una hora pasada.
    expect(nextStepFor(shift({ status: "trabajando", end_at: en(-13 * 60) }), AHORA).hint).toBe(
      "Ana todavía no marcó la salida.",
    );
  });

  it("si la salida la marcó Oído, el comercio lo sabe y lo que sigue es cerrar", () => {
    const paso = nextStepFor(shift({ status: "check_out", check_out_by: "oido", end_at: en(-800) }), AHORA);
    expect(paso.hint).toBe("Marcamos la salida de Ana, porque nadie la había marcado.");
    expect(paso.action).toBe("finish");
    expect(paso.actionLabel).toBe("Cerrar turno");
    // Si la marcó el propio comercio (o la persona), no hace falta contárselo.
    for (const check_out_by of ["comercio", null] as const) {
      expect(nextStepFor(shift({ status: "check_out", check_out_by }), AHORA).hint).toBe("Ana terminó de trabajar.");
    }
  });

  it("cancelado con la persona ya en el local: queda por hablar el pago, y se puede registrar", () => {
    expect(nextStepFor(shift({ status: "cancelado", check_in_at: en(-90), end_at: en(60) }), AHORA)).toEqual({
      hint: "Se canceló con Ana ya en el local. Coordiná por el chat el pago de lo que trabajó.",
      action: "markPaid",
      actionLabel: "Marcar como pagado",
    });
    expect(nextStepFor(shift({ status: "cancelado", check_in_at: null }), AHORA)).toEqual({ hint: "", action: null });
  });

  it("cancelado hace más de 30 días: el chat ya cerró, así que no manda a hablarlo por ahí", () => {
    const hace = (dias: number) => en(-dias * 24 * 60);
    expect(nextStepFor(shift({ status: "cancelado", check_in_at: hace(31), end_at: hace(31) }), AHORA)).toEqual({
      hint: "Se canceló con Ana ya en el local.",
      action: "markPaid",
      actionLabel: "Marcar como pagado",
    });
  });

  it("si ya dijo que cobró, o que no, el panel lo muestra debajo y acá no se repite", () => {
    const cancelado = { status: "cancelado" as const, check_in_at: en(-90) };
    const noCobro = nextStepFor(shift({ ...cancelado, worker_reported_unpaid_at: en(-10) }), AHORA);
    expect(noCobro.hint).toBe("Se canceló con Ana ya en el local.");
    expect(noCobro.action).toBe("markPaid");
    // Dijo que cobró: no queda nada por hacer.
    expect(nextStepFor(shift({ ...cancelado, worker_confirmed_paid_at: en(-10) }), AHORA)).toEqual({
      hint: "Se canceló con Ana ya en el local.",
      action: null,
    });
  });

  it("cancelado y con el pago ya registrado: lo dice y no ofrece marcarlo otra vez", () => {
    for (const dicho of [{}, { worker_reported_unpaid_at: en(-10) }]) {
      expect(nextStepFor(shift({ status: "cancelado", check_in_at: en(-90), paid_at: en(-5), ...dicho }), AHORA)).toEqual({
        hint: "Se canceló con Ana ya en el local. Ya marcaste que le pagaste.",
        action: null,
      });
    }
  });
});
