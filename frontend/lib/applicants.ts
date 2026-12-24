import { plazoParaConfirmar } from "@/lib/plazos-turno";
import type { Applicant, UnassignedReason } from "@/lib/types";

/** ¿Tuvo este turno asignado y lo dejó (rechazó, canceló o no se presentó)? */
export function isUnassigned(applicant: Pick<Applicant, "status">): boolean {
  return applicant.status === "desasignada";
}

const UNASSIGNED_LABELS: Record<UnassignedReason, string> = {
  rechazo: "Rechazó este turno",
  cancelacion: "Canceló",
  ausencia: "No se presentó",
  // Los dos de quien no llegó a confirmar (ADR-0053): ninguno es una falta.
  sin_respuesta: "No contestó a tiempo",
  cambio: "No había confirmado",
};

/** La marca que ve el comercio en quien tuvo el turno y lo dejó, o `null`. */
export function unassignedLabel(applicant: Pick<Applicant, "status" | "motivo">): string | null {
  if (!isUnassigned(applicant)) return null;
  // Sin motivo conocido (no debería pasar) igual se marca, sin inventar cuál.
  return (applicant.motivo && UNASSIGNED_LABELS[applicant.motivo]) || "Ya tuvo este turno";
}

/** Postulantes en carrera: los que cuenta la pestaña (y el panel), sin
 *  quienes ya tuvieron el turno y lo dejaron. */
export function activeApplicantCount(applicants: Applicant[]): number {
  return applicants.filter((a) => !isUnassigned(a)).length;
}

/**
 * Por qué va primero quien encabeza la lista, o `null` si no hay un motivo
 * con respaldo. El orden lo decide el backend (ADR-0031: confianza del local,
 * sin faltas, experiencia en el puesto, cumplimiento, calificación); acá sólo
 * se nombra el motivo, con datos que llegan en la respuesta. Nunca para quien
 * ya tuvo este turno y lo dejó, ni para quien ya tiene otro a esa hora (van al
 * final, con su marca: si encabeza la lista es porque no hay nadie más).
 */
export function rotuloDelPrimero(applicants: Applicant[]): string | null {
  const first = applicants[0];
  if (!first || isUnassigned(first) || first.ocupado_a_esa_hora) return null;
  if (first.es_favorito) return "Entre tus favoritos";
  if (first.trabajo_aca) return "Ya trabajó en tu local";
  if (first.events_completed > 0) {
    // «Mejor calificación» sólo si de verdad nadie en carrera la supera.
    const mejor = applicants.every(
      (a) => isUnassigned(a) || a.events_completed === 0 || a.rating <= first.rating,
    );
    if (mejor) return "Mejor calificación";
  }
  if (first.turnos_en_el_puesto > 0) return "Con experiencia en el puesto";
  return null;
}

/**
 * Lo que explica el lugar de una persona en la lista, para decirlo en su
 * fila (ADR-0031): la confianza del local y su experiencia en este puesto.
 * Son datos del comercio o que ya ve en la ficha. Quien tuvo el turno y lo
 * dejó no lleva motivos: lleva su marca.
 */
export function motivosDe(
  applicant: Pick<Applicant, "status" | "es_favorito" | "trabajo_aca" | "turnos_en_el_puesto">,
): string[] {
  if (isUnassigned(applicant)) return [];
  const motivos: string[] = [];
  if (applicant.es_favorito) motivos.push("Entre tus favoritos");
  if (applicant.trabajo_aca) motivos.push("Ya trabajó en tu local");
  if (applicant.turnos_en_el_puesto > 0) {
    const n = applicant.turnos_en_el_puesto;
    motivos.push(`${n} ${n === 1 ? "turno" : "turnos"} en este puesto`);
  }
  return motivos;
}

/** Carril urgente (ADR-0034): la marca de quien se ofreció para ya. */
export const PUEDE_IR_YA = "Puede ir ya";

/** La marca de quien ya se comprometió con otro turno que se superpone
 *  (ADR-0053): el servidor no deja elegirla. */
export const OCUPADA_A_ESA_HORA = "Ya tiene un turno a esa hora";

/** Lo que impide elegir a alguien por ahora. */
type ParaElegir = { falta_verificar: boolean; ocupado_a_esa_hora?: boolean };

/**
 * Si no se puede elegir a nadie de la lista, por qué: a todos les falta
 * verificar la identidad, todos tienen otro turno a esa hora, o un poco de cada
 * cosa. `null` si hay al menos una persona para elegir (o la lista está vacía).
 */
export function porQueNoHayAQuienElegir(lista: readonly ParaElegir[]): string | null {
  if (lista.length === 0) return null;
  const ocupadas = lista.filter((x) => x.ocupado_a_esa_hora).length;
  const sinVerificar = lista.filter((x) => !x.ocupado_a_esa_hora && x.falta_verificar).length;
  if (ocupadas + sinVerificar < lista.length) return null;
  if (ocupadas === 0) {
    return "Nadie de esta lista verificó su identidad todavía, así que por ahora no podés elegir. En la app ya les avisamos que les falta: cuando alguien la verifique, vas a poder elegirlo acá.";
  }
  if (sinVerificar === 0) {
    // Sólo pasa con quienes se postularon: Recomendados no trae a nadie ocupado.
    const quienes =
      lista.length === 1
        ? "La única persona de esta lista ya tiene otro turno a esa hora"
        : "Todas las personas de esta lista ya tienen otro turno a esa hora";
    return `${quienes}. Fijate en Recomendados: ahí podés elegir o invitar a otras.`;
  }
  return "Por ahora no podés elegir a nadie de esta lista: a unas personas les falta verificar su identidad y otras ya tienen un turno a esa hora.";
}

/**
 * «¿Elegís a Ana?» (ADR-0053): lo que va a pasar, antes de que pase. Elegir le
 * manda un aviso a la persona y saca a los demás de la espera, y hasta el
 * 2026-12-23 salía con un solo toque, también con uno sin querer.
 *
 * Con `puedeIrYa` (carril urgente) el turno queda confirmado en el momento:
 * desde ahí, soltarla ya es cancelar. `null` es que no se sabe (los postulantes
 * no cargaron): se dicen las dos cosas, sin prometer un plazo que quizás no corra.
 */
export function confirmarEleccion(
  opts: { nombre: string; puedeIrYa: boolean | null; startAt: string },
  now: Date = new Date(),
): { titulo: string; cuerpo: string; si: string } {
  const { nombre, puedeIrYa, startAt } = opts;
  if (puedeIrYa) {
    return {
      titulo: `¿Aceptás a ${nombre}?`,
      cuerpo: `${nombre} ya dijo que puede ir: el turno queda confirmado en el momento y le avisamos.`,
      si: `Sí, aceptar a ${nombre}`,
    };
  }
  const plazo = plazoParaConfirmar(startAt, now);
  return {
    titulo: `¿Elegís a ${nombre}?`,
    cuerpo:
      puedeIrYa === null
        ? `Le avisamos ahora. Si ya dijo que puede ir, el turno queda confirmado en el momento. Si no, tiene ${plazo} para confirmar; si no contesta a tiempo, vuelve a buscar personal y te avisamos.`
        : `Le avisamos ahora y tiene ${plazo} para confirmar. Mientras tanto, el turno queda reservado. Si no contesta a tiempo, vuelve a buscar personal y te avisamos.`,
    si: `Sí, elegir a ${nombre}`,
  };
}

/** El botón que elige a alguien: «Aceptar» si ya se ofreció para ya
 *  (el turno queda confirmado en el momento), «Elegir» si no. Con `nombre`,
 *  «Aceptar a <nombre>» / «Elegir a <nombre>». */
export function textoElegir(puedeIrYa: boolean | undefined, nombre?: string): string {
  const verbo = puedeIrYa ? "Aceptar" : "Elegir";
  return nombre ? `${verbo} a ${nombre}` : verbo;
}
