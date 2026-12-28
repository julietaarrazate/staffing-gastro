import { formatShiftTime } from "@/lib/datetime";
import { STATUS_LABELS, type Shift } from "@/lib/types";

/**
 * Llegada avisada sin ubicación (ADR-0061).
 *
 * La llegada se marca con la ubicación del teléfono. Cuando el teléfono no
 * logra ubicarse, la persona avisa que llegó y el comercio lo confirma («Sí,
 * llegó») o dice «Todavía no llegó». El aviso solo no es una llegada: el turno
 * sigue confirmado hasta que alguien conteste.
 */

type ConAviso = Pick<Shift, "status" | "arrival_reported_at" | "arrival_in_review">;

/** ¿La persona avisó que llegó y falta que el comercio diga si es así? Espeja
 *  `Shift.arrival_report_pending` del servidor. */
export function llegadaAvisada(shift: ConAviso): boolean {
  return Boolean(shift.arrival_reported_at) && (shift.status === "confirmado" || shift.status === "en_camino");
}

/** El comercio no contestó a tiempo y lo está mirando el equipo de Oído. */
export function llegadaEnRevision(shift: ConAviso): boolean {
  return llegadaAvisada(shift) && shift.arrival_in_review === true;
}

/** El cartelito de estado del turno: el de siempre, salvo con un aviso de
 *  llegada sin contestar, que es lo que está pasando. */
export function rotuloDeEstado(shift: ConAviso, soy: "persona" | "comercio"): string {
  if (llegadaAvisada(shift)) return soy === "comercio" ? "Avisó que llegó" : "Llegada avisada";
  return STATUS_LABELS[shift.status];
}

/** A quien trabaja: qué pasó con su aviso y qué falta. */
export function lineaParaLaPersona(shift: ConAviso, local: string | null): { fuerte: string; resto: string } | null {
  if (!llegadaAvisada(shift) || !shift.arrival_reported_at) return null;
  const fuerte = `Avisaste que llegaste a las ${formatShiftTime(shift.arrival_reported_at)}.`;
  if (llegadaEnRevision(shift)) {
    return {
      fuerte,
      resto: `${local ?? "El local"} no lo confirmó: lo está revisando el equipo de Oído. No te cuenta como ausencia.`,
    };
  }
  return { fuerte, resto: `Falta que ${local ?? "el local"} lo confirme.` };
}

/** Al comercio: quién avisó, a qué hora y qué puede hacer. */
export function lineaParaElComercio(shift: ConAviso, nombre: string | null): string | null {
  if (!llegadaAvisada(shift) || !shift.arrival_reported_at) return null;
  const base = `${nombre ?? "La persona"} avisó que llegó a las ${formatShiftTime(shift.arrival_reported_at)}. Su teléfono no pudo ubicarse.`;
  return llegadaEnRevision(shift) ? `${base} Lo está revisando el equipo de Oído: todavía podés contestar.` : base;
}
