import { ApiError } from "@/lib/api";
import { localInputToArgentinaISO } from "@/lib/datetime";
import { resolverHorario } from "@/lib/turno-horario";
import type { Shift } from "@/lib/types";

/**
 * Lo acordado no cambia por atrás (Julieta, 2026-12-24): lo publicado sólo
 * puede mejorar y un sí vale para lo que la persona tenía en pantalla. Las
 * reglas son del backend (`shift/domain/lo_acordado.py`); acá, lo que viaja y
 * lo que se dice.
 */
export type TurnoVisto = Pick<Shift, "start_at" | "end_at" | "pay_amount">;

/** Lo que viaja con «Voy», «Confirmar» y «Puedo ir ya». */
export function loQueVio({ start_at, end_at, pay_amount }: TurnoVisto): TurnoVisto {
  return { start_at, end_at, pay_amount };
}

/** El mismo sí a otros datos es otro intento: van en la key de idempotencia
 *  (con la misma key y otro cuerpo, el servidor lo rechaza). */
export function claveDeLoVisto(accion: string, t: TurnoVisto): string {
  return [accion, t.start_at, t.end_at, t.pay_amount].join("|");
}

/** El sí llegó a un turno que el comercio cambió en el medio: no se hizo nada,
 *  hay que mostrar cómo quedó y que decida de nuevo. */
export function esTurnoCambio(err: unknown): boolean {
  return err instanceof ApiError && err.status === 409 && err.code === "turno_cambio";
}

/** La regla, dicha antes de que haga falta: al publicar y al editar. */
export const EL_PAGO_SOLO_SUBE = "Una vez publicado, el pago sólo puede subir.";

/** Lo que hace falta para revisar el turno nuevo y publicarlo. */
const MARGEN_PARA_PUBLICAR_MIN = 10;

/**
 * «Rehacer» cancela el turno antes de publicar el otro: si con ese horario el
 * otro no se va a poder publicar, el comercio se queda sin ninguno. Dice qué
 * lo traba, o `null`. Recibe el valor crudo de los campos de fecha.
 */
export function trabaParaRehacer(inicio: string, fin: string, ahora: Date = new Date()): string | null {
  const horario = resolverHorario(inicio, fin, ahora);
  if (!horario.valido) return horario.errorInicio ?? horario.errorFin ?? "Completá el inicio y el fin.";
  const falta = Date.parse(localInputToArgentinaISO(inicio)) - ahora.getTime();
  return falta < MARGEN_PARA_PUBLICAR_MIN * 60_000 ? "Empieza en minutos y no llegás a publicar otro." : null;
}
