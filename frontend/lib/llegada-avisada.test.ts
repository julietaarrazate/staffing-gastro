import { describe, expect, it } from "vitest";
import {
  ausenciaEnEspera,
  comercioDijoQueNo,
  lineaParaElComercio,
  lineaParaLaPersona,
  llegadaAvisada,
  llegadaEnRevision,
  rotuloDeEstado,
} from "./llegada-avisada";

// 18:42 en la Argentina.
const AVISO = "2026-12-28T21:42:00Z";

describe("llegada avisada sin ubicación (ADR-0061)", () => {
  it("sin aviso, el turno se ve como siempre", () => {
    const turno = { status: "confirmado" as const, arrival_reported_at: null };
    expect(llegadaAvisada(turno)).toBe(false);
    expect(rotuloDeEstado(turno, "persona")).toBe("Confirmado");
    expect(lineaParaLaPersona(turno, "Bar Palermo")).toBeNull();
    expect(lineaParaElComercio(turno, "Lucía")).toBeNull();
  });

  it("con el aviso sin contestar, cada parte lee lo que pasó y lo que falta", () => {
    const turno = { status: "confirmado" as const, arrival_reported_at: AVISO };
    expect(llegadaAvisada(turno)).toBe(true);
    expect(llegadaEnRevision(turno)).toBe(false);
    expect(rotuloDeEstado(turno, "persona")).toBe("Llegada avisada");
    expect(rotuloDeEstado(turno, "comercio")).toBe("Avisó que llegó");
    expect(lineaParaLaPersona(turno, "Bar Palermo")).toEqual({
      fuerte: "Avisaste que llegaste a las 18:42.",
      resto: "Falta que Bar Palermo lo confirme.",
    });
    expect(lineaParaElComercio(turno, "Lucía")).toBe(
      "Lucía avisó que llegó a las 18:42. Su teléfono no pudo ubicarse.",
    );
  });

  it("vale también si había avisado que iba en camino", () => {
    expect(llegadaAvisada({ status: "en_camino", arrival_reported_at: AVISO })).toBe(true);
  });

  it("una vez confirmada la llegada, el aviso deja de mostrarse", () => {
    const turno = { status: "check_in" as const, arrival_reported_at: AVISO };
    expect(llegadaAvisada(turno)).toBe(false);
    expect(rotuloDeEstado(turno, "comercio")).not.toBe("Avisó que llegó");
    expect(lineaParaLaPersona(turno, "Bar Palermo")).toBeNull();
  });

  it("en revisión, a la persona le dice que no es una ausencia y al comercio que todavía puede contestar", () => {
    const turno = { status: "confirmado" as const, arrival_reported_at: AVISO, arrival_in_review: true };
    expect(llegadaEnRevision(turno)).toBe(true);
    expect(lineaParaLaPersona(turno, null)?.resto).toBe(
      "El local no lo confirmó: lo está revisando el equipo de Oído. No te cuenta como ausencia.",
    );
    expect(lineaParaElComercio(turno, null)).toBe(
      "La persona avisó que llegó a las 18:42. Su teléfono no pudo ubicarse. Lo está revisando el equipo de Oído: todavía podés contestar.",
    );
    expect(comercioDijoQueNo(turno)).toBe(false);
  });

  it("si el comercio dijo «Todavía no llegó» sin tiempo por delante, cada parte lee que decide el equipo de Oído", () => {
    const turno = {
      status: "confirmado" as const,
      arrival_reported_at: AVISO,
      arrival_in_review: true,
      arrival_declined_at: "2026-12-28T23:45:00Z",
    };
    expect(comercioDijoQueNo(turno)).toBe(true);
    expect(lineaParaLaPersona(turno, "Bar Palermo")?.resto).toBe(
      "Bar Palermo dijo que todavía no te vio: lo está revisando el equipo de Oído. No te cuenta como ausencia.",
    );
    expect(lineaParaElComercio(turno, "Ana")).toBe(
      "Ana avisó que llegó a las 18:42. Su teléfono no pudo ubicarse. Dijiste que todavía no había llegado: lo está revisando el equipo de Oído. Si llegó, tocá «Sí, llegó».",
    );
    // Con la llegada ya confirmada, lo que dijo antes no cuenta.
    expect(comercioDijoQueNo({ ...turno, status: "check_in" as const })).toBe(false);
  });

  it("después de «Todavía no llegó», «No se presentó» espera el rato que se le dio a la persona", () => {
    const hasta = "2026-12-28T22:15:00Z";
    const antes = new Date("2026-12-28T22:14:59Z").getTime();
    const despues = new Date("2026-12-28T22:15:00Z").getTime();
    expect(ausenciaEnEspera({ no_show_blocked_until: hasta }, antes)).toBe(true);
    expect(ausenciaEnEspera({ no_show_blocked_until: hasta }, despues)).toBe(false);
    expect(ausenciaEnEspera({ no_show_blocked_until: null }, antes)).toBe(false);
    expect(ausenciaEnEspera({}, antes)).toBe(false);
  });
});
