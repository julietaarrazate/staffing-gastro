// Etiquetas de "Personas" en el panel de admin (lista y ficha).

import { argentinaDateOf, formatShiftDate } from "@/lib/datetime";
import type { AdminCloseAction, AdminShiftClosure, AdminUser, SuspensionPreview } from "@/lib/types";

export const ROLE_LABELS: Record<string, string> = {
  worker: "Trabajador",
  employer: "Comercio",
  admin: "Admin",
};

export const STATUS_LABELS: Record<string, string> = {
  active: "Activo",
  suspended: "Suspendido",
  deleted: "Eliminado",
};

/** El email de la cuenta, aparte de la identidad (que tiene su insignia
 * celeste): «Email confirmado» o «Email sin confirmar». Sólo para trabajador
 * y comercio: las cuentas admin no llevan la marca (`null`). */
export function emailBadge(
  role: string,
  isVerified: boolean
): { texto: string; tono: "neutral" | "warning" } | null {
  if (role !== "worker" && role !== "employer") return null;
  return isVerified
    ? { texto: "Email confirmado", tono: "neutral" }
    : { texto: "Email sin confirmar", tono: "warning" };
}

/** Los lapsos del filtro «Inactivos» de «Personas» (días). */
export const INACTIVE_DAYS = [14, 30] as const;
export type InactiveDays = (typeof INACTIVE_DAYS)[number];

/** Lo que dice la fila de una cuenta inactiva: desde cuándo no hace nada, o
 * que nunca lo hizo (el comercio, publicar; el trabajador, postularse). */
export function textoActividad(u: Pick<AdminUser, "role" | "last_activity_at">): string {
  if (u.last_activity_at) return `Sin actividad desde ${formatShiftDate(u.last_activity_at)}`;
  return u.role === "employer" ? "Nunca publicó" : "Nunca se postuló";
}

/** Los rubros del comercio (`CompanyCategory` del backend). */
export const CATEGORY_LABELS: Record<string, string> = {
  restaurante: "Restaurante",
  bar: "Bar",
  cafeteria: "Cafetería",
  salon_eventos: "Salón de eventos",
  catering: "Catering",
  empresa_gastronomica: "Empresa gastronómica",
};

/** La última actividad de una fila: «Hoy», «Ayer», «Hace 5 días»… por días de
 * calendario en Argentina. Una fecha futura (un turno asignado que todavía no
 * empezó) es «Hoy», nunca «en 3 días». Una fecha que no se entiende, nada. */
export function haceCuanto(iso: string, ahora: Date = new Date()): string {
  if (Number.isNaN(Date.parse(iso))) return "";
  const dia = (fecha: string) => Date.parse(`${fecha}T00:00:00Z`);
  const dias = Math.round((dia(argentinaDateOf(ahora.toISOString())) - dia(argentinaDateOf(iso))) / 86_400_000);
  if (dias <= 0) return "Hoy";
  if (dias === 1) return "Ayer";
  if (dias < 30) return `Hace ${dias} días`;
  if (dias >= 365) return "Hace más de un año";
  const meses = Math.floor(dias / 30);
  return meses === 1 ? "Hace 1 mes" : `Hace ${Math.min(meses, 11)} meses`;
}

export const TICKET_STATUS_LABELS: Record<string, string> = {
  abierto: "Abierto",
  cerrado: "Cerrado",
};

/** Qué les pasa a sus turnos si se confirma la suspensión (ADR-0024), en
 * frases para el diálogo de «Suspender». Sin turnos tocados, una sola frase
 * que lo dice: la admin sabe que se miró y dio cero. */
export function suspensionImpactLines(preview: SuspensionPreview): string[] {
  const { hidden, cancelled, reopened } = preview;
  const lines: string[] = [];
  if (hidden > 0) {
    lines.push(
      hidden === 1
        ? "Se oculta 1 turno abierto: nadie lo ve ni se postula. Si la reactivás, vuelve a verse."
        : `Se ocultan ${hidden} turnos abiertos: nadie los ve ni se postula. Si la reactivás, vuelven a verse.`
    );
  }
  if (cancelled > 0) {
    lines.push(
      cancelled === 1
        ? "Se cancela 1 turno con alguien asignado o confirmado. Le avisamos a esa persona, sin penalidad para nadie."
        : `Se cancelan ${cancelled} turnos con alguien asignado o confirmado. Le avisamos a cada persona, sin penalidad para nadie.`
    );
  }
  if (reopened > 0) {
    lines.push(
      reopened === 1
        ? "1 turno suyo vuelve a buscar personal. Le avisamos al comercio, sin sumarle una cancelación."
        : `${reopened} turnos suyos vuelven a buscar personal. Le avisamos a cada comercio, sin sumarle una cancelación.`
    );
  }
  if (lines.length === 0) lines.push("No tiene turnos por cubrir: no se toca ninguno.");
  return lines;
}

/** «Cerrar turno» (decisión 21): por qué aparece el botón en la fila. */
export function adminCloseHint(action: AdminCloseAction): string {
  if (action.check_out && action.finish) {
    return "Nadie puede entrar a marcar la salida ni a cerrarlo.";
  }
  if (action.check_out) return "No puede entrar a marcar la salida.";
  return "El comercio no puede entrar a cerrarlo.";
}

/** Qué va a pasar si la admin confirma «Cerrar turno», en frases para el
 * diálogo. `hora` es la de ahora («21:40»): la salida se marca con esa hora. */
export function adminCloseLines(action: AdminCloseAction, hora: string): string[] {
  const lines: string[] = [];
  if (action.check_out && action.finish) {
    lines.push(
      `Marcamos la salida de la persona a las ${hora} y cerramos el turno, en nombre de las dos cuentas.`
    );
  } else if (action.check_out) {
    lines.push(`Marcamos la salida de la persona a las ${hora}, en su nombre.`);
  } else {
    lines.push("Cerramos el turno en nombre del comercio.");
  }
  if (action.finish) {
    lines.push("Le suma el turno a la persona, con la puntualidad de su llegada.");
  }
  if (action.notifies === "company") {
    lines.push("Le avisamos al comercio para que cierre el turno, como siempre.");
  } else if (action.notifies === "worker") {
    lines.push("Le avisamos a la persona para que califique al comercio.");
  } else {
    lines.push("Nadie recibe avisos en el celular: las dos cuentas están suspendidas.");
  }
  lines.push("No se marca como pagado. Queda registrado que lo hiciste vos.");
  return lines;
}

/** Qué hizo «Cerrar turno», para mostrarlo al terminar. `hora` es la de la
 * salida marcada, si se marcó. */
export function adminCloseResult(result: AdminShiftClosure, hora: string | null): string {
  const done =
    result.check_out && result.finish
      ? `Marcamos la salida a las ${hora} y cerramos el turno.`
      : result.check_out
        ? `Marcamos la salida a las ${hora}.`
        : "Cerramos el turno.";
  const notice =
    result.notifies === "company"
      ? " Le avisamos al comercio para que lo cierre."
      : result.notifies === "worker"
        ? " Le avisamos a la persona para que califique."
        : "";
  return `${done}${notice}`;
}

/** Lo que se dice después de «Recordarle», según qué pasó con el mail. El
 *  aviso en la app queda siempre. */
export function resultadoDelRecordatorio(email: string | undefined): string {
  if (email === "sin_confirmar") return "No tiene el mail confirmado: le quedó el aviso en la app";
  if (email === "sin_cupo") return "Hoy no hay cupo de mails: le quedó el aviso en la app";
  if (email === "enviado") return "Le dejamos un aviso en la app y le mandamos un mail";
  // Los mails de recordatorio apagados: no hay nada que explicar.
  if (email === "apagado") return "Le dejamos un aviso en la app";
  return "No pudimos mandar el mail: le quedó el aviso en la app";
}
