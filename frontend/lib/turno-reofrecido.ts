import { formatShiftTime } from "@/lib/datetime";
import type { Shift } from "@/lib/types";

/**
 * Turno reofrecido (U080): un turno que se reabre con el horario ya empezado
 * se vuelve a ofrecer como urgente si le quedan más de 2 horas y 15 minutos
 * (2 horas, decisión 19, más 15 minutos a la vista); con menos,
 * pasa a «no cubierto». Ya reofrecido, sale de la oferta cuando le quedan
 * menos de 2 horas. La regla vive en el backend (`Shift._reopen`,
 * `offered_until`, `REOFFER_MIN_REMAINING`); esto es su espejo para los
 * textos del panel del comercio, que dicen qué va a pasar antes de tocar.
 */

/** Lo mínimo de horario que tiene que quedar para reofrecer, y para seguir
 *  ofreciéndolo (decisión 19: 2 horas). Espejo de `REOFFER_MIN_REMAINING`. */
export const REOFFER_MIN_REMAINING_MS = 2 * 60 * 60_000;

/** Lo mínimo que queda a la vista un turno que se reofrece: con menos, no
 *  se reofrece. Espejo de `REOFFER_MIN_OFFER_WINDOW`. */
export const REOFFER_MIN_OFFER_WINDOW_MS = 15 * 60_000;

/** «No se presentó» se habilita 10 minutos después de la hora en que se
 *  esperaba a la persona (puntualidad real, ADR-0008 act. 2026-11-26; antes
 *  15). Espejo de `NO_SHOW_EARLIEST_AFTER_START`. */
export const NO_SHOW_AFTER_MS = 10 * 60_000;

/** Hasta cuánto después del inicio un turno se ofrece y acepta
 *  postulaciones. Espejo de `TOLERANCIA_INICIO` (`shift/domain/schedule.py`). */
export const TOLERANCIA_INICIO_MS = 5 * 60_000;

type Reofrecible = Pick<Shift, "start_at" | "end_at">;

/**
 * ¿Este turno ya empezó y por eso no acepta postulaciones? Espejo de
 * `Shift.is_open_for_applications` en lo que toca a la hora: se puede hasta
 * cinco minutos después del inicio. El turno reofrecido (se reabrió ya
 * empezado) se ofrece hasta que le quedan menos de 2 horas.
 *
 * Es para no ofrecer un botón que el servidor va a rechazar con «Este turno
 * ya empezó»: un turno guardado, o un detalle abierto de antes, siguen en
 * pantalla después de la hora.
 */
export function yaEmpezo(
  shift: Pick<Shift, "start_at" | "end_at" | "reoffered_at">,
  now: number = Date.now(),
): boolean {
  if (now < new Date(shift.start_at).getTime() + TOLERANCIA_INICIO_MS) return false;
  if (!shift.reoffered_at) return true;
  return now >= new Date(shift.end_at).getTime() - REOFFER_MIN_REMAINING_MS;
}

/** ¿Se reofrecería si se reabre ahora? Sólo tiene sentido con el turno ya
 *  empezado: antes vuelve a buscar personal como siempre. */
export function seReofrece(shift: Reofrecible, now: number = Date.now()): boolean {
  return (
    new Date(shift.end_at).getTime() - now >
    REOFFER_MIN_REMAINING_MS + REOFFER_MIN_OFFER_WINDOW_MS
  );
}

/** «HH:MM» hasta la que se ofrece un turno reofrecido: cuando le quedan
 *  2 horas de horario (`Shift.offered_until` en el backend). */
function ofrecidoHasta(shift: Pick<Shift, "end_at">): string {
  const fin = new Date(shift.end_at).getTime();
  return formatShiftTime(new Date(fin - REOFFER_MIN_REMAINING_MS).toISOString());
}

/**
 * Desde cuándo se espera a la persona, en milisegundos: el inicio del turno
 * o, si lo tomó con el turno ya empezado (el reemplazo de un turno
 * reofrecido, o alguien a quien el comercio eligió tarde), el momento en que
 * confirmó. Lo decide el servidor y lo manda en `expected_from`
 * (`Shift.expected_from` / `taken_after_start` en el backend).
 *
 * Si no viene (un servidor anterior, unos minutos durante un despliegue) se
 * calcula con la regla de antes, que sólo conoce al reemplazo.
 */
type Esperable = Pick<Shift, "start_at" | "confirmed_at" | "reoffered_at" | "expected_from">;

export function esperadoDesde(shift: Esperable): number {
  const delServidor = shift.expected_from ? new Date(shift.expected_from).getTime() : NaN;
  if (Number.isFinite(delServidor)) return delServidor;
  const inicio = new Date(shift.start_at).getTime();
  if (!shift.reoffered_at) return inicio;
  const confirmo = shift.confirmed_at ? new Date(shift.confirmed_at).getTime() : NaN;
  return Number.isFinite(confirmo) && confirmo > inicio ? confirmo : inicio;
}

/**
 * ¿La persona tomó el turno con el horario ya empezado? Entonces no tiene una
 * hora pactada: no se le dice «llegó tarde» ni se le mueve la puntualidad
 * (espejo de `Shift.taken_after_start`).
 */
export function tomoElTurnoEmpezado(shift: Esperable): boolean {
  return esperadoDesde(shift) > new Date(shift.start_at).getTime();
}

/** ¿Ya se puede marcar «No se presentó»? El servidor aplica la misma regla. */
export function puedeMarcarAusencia(shift: Esperable, now: number = Date.now()): boolean {
  return now >= esperadoDesde(shift) + NO_SHOW_AFTER_MS;
}

/** ¿Ya es la hora en que se esperaba a la persona? Desde ahí el comercio
 *  puede decir «Ya llegó» si ella no marcó la llegada (puntualidad real). El
 *  servidor aplica la misma regla (`Shift.company_check_in`). */
export function puedeMarcarLlegada(shift: Esperable, now: number = Date.now()): boolean {
  return now >= esperadoDesde(shift);
}

/** Cerca del umbral de 2 horas, el reloj del dispositivo no alcanza para
 *  decir qué va a pasar: lo decide el servidor con su hora, al marcarlo, y
 *  entre abrir el diálogo y tocar pueden pasar minutos. */
export const REOFFER_UNCERTAIN_MARGIN_MS = 15 * 60_000;

/** El cuerpo de «¿Marcar que no se presentó?»: qué pasa con el turno. A menos
 *  de 15 minutos del umbral (en cualquiera de los dos sentidos) dice las dos
 *  posibilidades en vez de prometer una. */
export function noShowConfirmCopy(shift: Reofrecible, now: number = Date.now()): string {
  const hasta = ofrecidoHasta(shift);
  const resta = new Date(shift.end_at).getTime() - now;
  const queda =
    Math.abs(resta - (REOFFER_MIN_REMAINING_MS + REOFFER_MIN_OFFER_WINDOW_MS)) <
    REOFFER_UNCERTAIN_MARGIN_MS
      ? `Como el turno ya empezó, si al marcarlo le quedan más de 2 horas y 15 minutos de horario lo reofrecemos como urgente hasta las ${hasta}, dos horas antes del final (quien lo tome cobra lo que reste desde que llegue); si no, pasa a «no cubierto» y podés publicarlo de nuevo.`
      : seReofrece(shift, now)
        ? `Como el turno ya empezó, lo reofrecemos como urgente hasta las ${hasta}, dos horas antes del final: quien lo tome cobra lo que reste desde que llegue.`
        : "Queda poco horario (menos de 2 horas y 15 minutos), así que no se reofrece: el turno pasa a «no cubierto» y podés publicarlo de nuevo.";
  return `${queda} Al trabajador le va a impactar la reputación. Esta acción queda registrada.`;
}

/** La línea del panel para un turno reofrecido que todavía busca reemplazo:
 *  hasta cuándo se ofrece (cuando le quedan 2 horas de horario). */
export function reofferedHint(shift: Pick<Shift, "end_at">): string {
  return `Reofrecido como urgente hasta las ${ofrecidoHasta(shift)} (dos horas antes del final).`;
}
