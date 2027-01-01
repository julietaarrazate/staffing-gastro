/** Reseñas: el plazo para calificar y cuándo se publican.
 *
 *  Un turno se califica hasta 14 días después de que termina, y una reseña se
 *  le muestra a la otra parte cuando las dos calificaron o cuando cierra ese
 *  plazo (la regla está en el servidor, `review/domain/plazo.py`; acá sólo se
 *  lee la fecha que manda). */
import { formatDayMonth } from "@/lib/datetime";

/** Ya no se puede calificar. Sin fecha (el turno no la trae) no se sabe:
 *  se deja intentar y el servidor decide. */
export function plazoCerrado(cierraEl: string | null | undefined, ahora: Date = new Date()): boolean {
  return cierraEl != null && ahora.getTime() > new Date(cierraEl).getTime();
}

/** Cuándo va a ver la otra parte una reseña que todavía no se publicó. */
export function cuandoLaVe(cierraEl: string | null | undefined): string {
  return cierraEl
    ? `cuando también califique, o el ${formatDayMonth(cierraEl)}, cuando cierra el plazo`
    : "cuando también califique o cuando cierre el plazo";
}
