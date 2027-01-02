import type { CampoTurno, ConflictoTurno } from "./borrador-turno";

/** De qué datos habla cada «supuse» del servidor (frases fijas de
 *  `gemini_horarios.py`, `gemini.py` y `repetir.py`). Vacío: de ninguno. */
export function camposDelSupuesto(texto: string): CampoTurno[] {
  if (/^Copié/i.test(texto)) return [];
  if (/urgente/i.test(texto)) return ["urgent"];
  if (/^(Calculé el fin|Termina)/i.test(texto)) return ["endAt"];
  if (/^Mantuve el horario/i.test(texto)) return ["startAt", "endAt"];
  if (/^(Entendí que arranca|Entendí \d|Si es a las|Cambié el inicio)/i.test(texto)) return ["startAt"];
  if (/^(Ese horario ya pasó|Esa fecha ya pasó)/i.test(texto)) return ["dia", "startAt"];
  if (/(lunes|martes|miércoles|jueves|viernes|sábado|domingo|\bhoy\b|mañana|\bdía\b)/i.test(texto)) return ["dia"];
  return [];
}

/** El texto no nombró el día: lo puso el servidor. */
export const elDiaEsSupuesto = (supuestos: string[]) =>
  supuestos.some((s) => /^(No dijiste el día|Ese horario ya había pasado)/i.test(s));

type Valores = Partial<Record<ConflictoTurno["campo"], string>>;

/** Lo que la persona ya había puesto y el texto trae distinto. */
export function conflictosDelTexto(
  actual: Valores,
  texto: Valores,
  tocados: ReadonlySet<CampoTurno>,
  supuestos: string[]
): ConflictoTurno[] {
  const campos: ConflictoTurno["campo"][] = ["position", "dia", "startAt", "endAt", "payAmount"];
  return campos.flatMap((campo) => {
    const nuevo = texto[campo];
    if (!tocados.has(campo) || !actual[campo] || !nuevo || nuevo === actual[campo]) return [];
    if (campo === "dia" && elDiaEsSupuesto(supuestos)) return [];
    return [{ campo, nuevo, notas: supuestos.filter((s) => camposDelSupuesto(s).includes(campo)) }];
  });
}
