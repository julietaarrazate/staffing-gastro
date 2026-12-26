import { estaEnElLocal, faltaLaSalida } from "@/lib/plazos-turno";
import type { Shift, ShiftStatus } from "@/lib/types";

/**
 * Estados con el trabajador ya comprometido: confirmó o está en pleno turno.
 * Espeja `COMMITTED_STATUSES` del backend
 * (`backend/app/modules/shift/domain/value_objects.py`). Cancelar desde acá
 * es una cancelación tardía (ADR-0007): no hay plazo en horas, sólo el estado.
 */
const COMMITTED_STATUSES: readonly ShiftStatus[] = [
  "confirmado",
  "en_camino",
  "check_in",
  "trabajando",
  "check_out",
];

/** Estados en los que todavía puede haber gente postulada esperando respuesta. */
const OPEN_STATUSES: readonly ShiftStatus[] = ["publicado", "buscando_personal"];

/**
 * Estados desde los que el comercio ya no puede cancelar
 * (`NOT_CANCELLABLE_STATUSES` del backend): los terminales y el turno con la
 * salida marcada. Ese turno ya se trabajó: se finaliza y se paga, y un
 * problema va por soporte (U081, ADR-0007).
 */
const NOT_CANCELLABLE_STATUSES: readonly ShiftStatus[] = [
  "check_out",
  "finalizado",
  "pagado",
  "cancelado",
  "no_cubierto",
];

type CancellableShift = Pick<Shift, "status" | "worker_profile_id">;

/**
 * ¿El backend todavía acepta cancelar este turno? Espejo de
 * `Shift.can_be_cancelled`: no si está en un estado de los de arriba ni si ya
 * se trabajó, con la llegada marcada y el horario cumplido, aunque nadie haya
 * marcado la salida (ADR-0053). Por eso mira el turno y la hora, no sólo el
 * estado.
 */
export function isCancellable(
  shift: Pick<Shift, "status" | "end_at" | "problem_open">,
  now: number = Date.now(),
): boolean {
  // En pausa por un aviso de problema lo cierra Oído (ADR-0057).
  if (shift.problem_open === true) return false;
  return !NOT_CANCELLABLE_STATUSES.includes(shift.status) && !faltaLaSalida(shift, now);
}

/** Por qué no se cancela un turno que el panel mostraba como cancelable: se
 *  relee al abrir «¿Cancelar este turno?» y puede haber cambiado. */
export function porQueNoSeCancela(
  shift: Pick<Shift, "status" | "end_at" | "problem_open">,
  now: number = Date.now(),
): string {
  if (shift.problem_open === true) {
    return "Este turno tiene un aviso de problema abierto: queda en pausa hasta que Oído lo revise.";
  }
  if (shift.status === "check_out") {
    return "La salida ya está marcada: este turno se cierra y se paga, no se cancela.";
  }
  if (faltaLaSalida(shift, now)) {
    return "Este turno ya se trabajó: si la persona se fue, tocá «Ya se fue» y cerralo. No se cancela.";
  }
  return "Este turno ya no se puede cancelar.";
}

/**
 * La tarjeta del panel con el estado recién leído de `GET /shifts/{id}`.
 *
 * El panel arma su lista con `GET /shifts/me`, que no trae lo mismo que el
 * detalle: el detalle suma los datos del comercio (que en el panel propio no
 * se muestran) y no manda ni `worker_name` ni la calificación que dejó el
 * comercio. Se pisa todo con lo nuevo salvo esos campos; el nombre se conserva
 * sólo si el trabajador sigue siendo el mismo. Vale también para lo que
 * responden las acciones del panel (cerrar, marcar el pago…).
 */
export function withFreshState(current: Shift, fresh: Shift): Shift {
  return {
    ...current,
    ...fresh,
    company_name: current.company_name,
    company_logo_url: current.company_logo_url,
    company_cover_url: current.company_cover_url,
    company_verified: current.company_verified,
    my_review: current.my_review,
    worker_name:
      fresh.worker_profile_id && fresh.worker_profile_id === current.worker_profile_id
        ? current.worker_name
        : null,
  };
}

/**
 * ¿Cancelar este turno le suma una cancelación tardía al comercio? Misma
 * cuenta que `ShiftService.cancel_shift`: estado comprometido y alguien
 * asignado.
 */
export function isLateCancellation(shift: CancellableShift): boolean {
  return COMMITTED_STATUSES.includes(shift.status) && Boolean(shift.worker_profile_id);
}

export const LATE_CANCELLATION_WARNING =
  "Te suma una cancelación tardía. La ves en tu perfil.";

export interface CancelConfirmCopy {
  /** A quién se le avisa y que no se puede deshacer. */
  body: string;
  /** El costo para el comercio. `null` cuando cancelar no le cuesta nada. */
  lateCancellation: string | null;
}

/**
 * Texto de «¿Cancelar este turno?» según el estado: dice a quién se le avisa
 * (lo mismo que hace el backend) y, sólo si aplica, que suma una cancelación
 * tardía. Antes de confirmar, no después.
 */
export function cancelConfirmCopy(shift: CancellableShift | undefined): CancelConfirmCopy {
  // Ya está en el local (ADR-0053): trabajó una parte. Después de cancelar, el
  // chat sigue abierto y ella puede decir si cobró.
  if (shift?.worker_profile_id && estaEnElLocal(shift)) {
    return {
      body: "La persona ya está en el local: le avisamos que el turno se cancela y no vas a poder deshacerlo. Coordiná por el chat el pago de lo que trabajó.",
      lateCancellation: LATE_CANCELLATION_WARNING,
    };
  }
  if (shift && isLateCancellation(shift)) {
    return {
      body: "El trabajador ya confirmó: se le avisa que el turno se cancela y no vas a poder deshacerlo.",
      lateCancellation: LATE_CANCELLATION_WARNING,
    };
  }
  if (shift?.worker_profile_id) {
    return {
      body: "Ya tenés un trabajador asignado: se le avisa que el turno se cancela y no vas a poder deshacerlo.",
      lateCancellation: null,
    };
  }
  if (shift && OPEN_STATUSES.includes(shift.status)) {
    return {
      body: "El turno deja de estar disponible para postularse. Si alguien se postuló, se le avisa. No vas a poder deshacerlo.",
      lateCancellation: null,
    };
  }
  return {
    body: "El turno deja de estar disponible para postularse. No vas a poder deshacerlo.",
    lateCancellation: null,
  };
}

/**
 * Texto de «¿Cancelar el evento entero?» (U084). Mismas reglas que cancelar
 * cada puesto (`ShiftService.cancel_event` lo hace puesto por puesto): se
 * cancelan los que todavía se pueden cancelar, a cada asignado o postulado se
 * le avisa, y cada puesto con alguien ya confirmado suma su cancelación tardía.
 */
export function cancelEventConfirmCopy(
  puestos: readonly (CancellableShift & Pick<Shift, "end_at">)[]
): CancelConfirmCopy & {
  /** Cuántos puestos se cancelan; 0 = no queda nada para cancelar. */
  count: number;
} {
  const pendientes = puestos.filter((p) => isCancellable(p));
  const count = pendientes.length;
  const tardias = pendientes.filter(isLateCancellation).length;
  const conAlguien = pendientes.some(
    (p) => Boolean(p.worker_profile_id) || OPEN_STATUSES.includes(p.status)
  );
  const cuales =
    count === 1 ? "Se cancela el puesto que queda" : `Se cancelan los ${count} puestos que quedan`;
  const aviso = conAlguien ? " A quien esté asignado o se haya postulado se le avisa." : "";
  return {
    count,
    body: `${cuales} del evento.${aviso} No vas a poder deshacerlo.`,
    lateCancellation:
      tardias === 0
        ? null
        : tardias === 1
          ? "Una persona ya confirmó: te suma una cancelación tardía. La ves en tu perfil."
          : `${tardias} personas ya confirmaron: te suma ${tardias} cancelaciones tardías. Las ves en tu perfil.`,
  };
}
