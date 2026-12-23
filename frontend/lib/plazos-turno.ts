import { formatShiftStartPhrase } from "@/lib/datetime";
import { PLAZO_TURNO_DEL_DIA_MS, PLAZO_TURNO_INMINENTE_MS, plazoPorUrgencia } from "@/lib/invitaciones";
import type { Shift } from "@/lib/types";

/**
 * Los plazos que hacen que un turno no quede trabado (ADR-0053): cuánto tiene
 * para confirmar la persona elegida y qué pasa cuando nadie marca la salida.
 *
 * Las reglas viven en el backend (`shift/domain/plazo_de_respuesta.py`,
 * `shift/domain/salida.py` y `Shift`); esto es su espejo, para saber qué
 * ofrecer y qué decir. Decide siempre el servidor.
 */

/** Cuándo marca Oído la salida que nadie marcó, desde el fin del turno.
 *  Espejo de `SALIDA_SOLA`. */
export const SALIDA_SOLA_MS = 12 * 3_600_000;

/** Con la llegada marcada y sin la salida. */
const EN_EL_LOCAL: readonly Shift["status"][] = ["check_in", "trabajando"];

/** ¿La persona ya marcó la llegada y todavía no la salida? */
export function estaEnElLocal(shift: Pick<Shift, "status">): boolean {
  return EN_EL_LOCAL.includes(shift.status);
}

/**
 * ¿Terminó el horario de un turno con la llegada marcada y nadie marcó la
 * salida? Desde ahí la persona la marca desde donde esté, el comercio puede
 * decir «Ya se fue» y el turno ya no se cancela: se cierra y se paga. Espejo
 * de `Shift.awaits_check_out`.
 */
export function faltaLaSalida(shift: Pick<Shift, "status" | "end_at">, now: number = Date.now()): boolean {
  return estaEnElLocal(shift) && now >= new Date(shift.end_at).getTime();
}

/** ¿El comercio lo canceló con la persona ya en el local? Trabajó al menos una
 *  parte: se le pregunta si cobró y el chat sigue abierto. Espejo de
 *  `Shift.cancelled_after_arrival`. */
export function canceladoTrasLaLlegada(shift: { status?: string; check_in_at?: string | null }): boolean {
  return shift.status === "cancelado" && Boolean(shift.check_in_at);
}

/** Cuánto se espera que arreglen ese pago si nadie dice nada: lo que el chat
 *  sigue abierto después del turno. Espejo de `CHAT_ABIERTO_TRAS_EL_TURNO`. */
export const PAGO_POR_HABLAR_MS = 30 * 24 * 3_600_000;

/**
 * ¿Falta resolver el pago de lo que la persona trabajó antes de que el comercio
 * cancelara? Hasta que uno de los dos diga que está pago. Si la persona avisó
 * que no cobró, no vence: el reclamo sigue abierto y frena la baja del comercio.
 * Si nadie dijo nada, a los 30 días se da por hablado, porque puede que no
 * hubiera nada que pagar.
 */
export function faltaPagarLoTrabajado(
  shift: {
    status?: string;
    check_in_at?: string | null;
    end_at?: string | null;
    paid_at?: string | null;
    worker_confirmed_paid_at?: string | null;
    worker_reported_unpaid_at?: string | null;
  },
  now: number = Date.now(),
): boolean {
  if (!canceladoTrasLaLlegada(shift) || shift.paid_at || shift.worker_confirmed_paid_at) return false;
  if (shift.worker_reported_unpaid_at) return true;
  return Boolean(shift.end_at) && now < new Date(shift.end_at as string).getTime() + PAGO_POR_HABLAR_MS;
}

/** Una hora límite, para completar «hasta …»: «las 15:30», «mañana a las
 *  00:15» o «el viernes 26/12 a las 10:00». */
export function hastaCuando(iso: string, now: Date = new Date()): string {
  return formatShiftStartPhrase(iso, now).replace(/^hoy a /, "");
}

/**
 * Hasta cuándo puede confirmar la persona elegida, para completar «hasta …».
 * `null` si el turno no la está esperando, si no tiene plazo (la eligieron
 * antes de que existiera) o si ya se cumplió: el turno está por volver a buscar
 * personal y decir una hora pasada confundiría.
 */
export function limiteParaConfirmar(
  shift: Pick<Shift, "status" | "confirm_by">,
  now: Date = new Date(),
): string | null {
  if (shift.status !== "asignado" || !shift.confirm_by) return null;
  const limite = new Date(shift.confirm_by).getTime();
  if (!Number.isFinite(limite) || limite <= now.getTime()) return null;
  return hastaCuando(shift.confirm_by, now);
}

/** Cuánto va a tener para confirmar quien se elija ahora: «15 minutos», «1
 *  hora» o «4 horas», según cuánto falte. En palabras y no con la hora: hasta
 *  que el servidor la elige, la hora límite no existe. */
export function plazoParaConfirmar(startAt: string, now: Date = new Date()): string {
  const plazo = plazoPorUrgencia(startAt, now);
  if (plazo === PLAZO_TURNO_INMINENTE_MS) return "15 minutos";
  return plazo === PLAZO_TURNO_DEL_DIA_MS ? "1 hora" : "4 horas";
}

/** Cuándo marca Oído la salida si nadie la marca («hoy a las 11:00»). `null`
 *  si ya pasó (está por marcarse). */
export function salidaSolaPhrase(endAt: string, now: Date = new Date()): string | null {
  const at = new Date(new Date(endAt).getTime() + SALIDA_SOLA_MS);
  if (Number.isNaN(at.getTime()) || at.getTime() <= now.getTime()) return null;
  return formatShiftStartPhrase(at.toISOString(), now);
}
