/**
 * La regla del horario de un turno nuevo, en el formulario (G14: U055, U056,
 * U060). Es la misma que aplica el servidor en `shift/domain/schedule.py`: el
 * inicio no puede haber pasado (tolerancia de 5 minutos) y la duración va de 1
 * a 16 horas (decisión 15 de la beta). Si cambia una, cambia la otra.
 *
 * Trabaja con el valor crudo de los `<input type="datetime-local">` (hora de
 * pared de Argentina, "2026-11-20T21:00"), que es lo que guardan los
 * formularios.
 *
 * Fin anterior al inicio con la misma fecha («de 21:00 a 02:00»): se toma como
 * el día siguiente, que es lo que quiso decir quien trabaja de noche. Si la
 * fecha del fin es anterior a la del inicio no se adivina nada: es un error.
 */
import { argentinaISOToLocalInput, localInputToArgentinaISO } from "@/lib/datetime";

export const TURNO_DURACION_MIN_MINUTOS = 60;
export const TURNO_DURACION_MAX_MINUTOS = 16 * 60;
export const TURNO_TOLERANCIA_INICIO_MINUTOS = 5;

const DIA_MS = 24 * 60 * 60_000;

export interface HorarioTurno {
  /** Fin ya resuelto (con el día siguiente si hacía falta); "" si no hay fin. */
  fin: string;
  /** El fin que se escribió quedó un día después del inicio. */
  alDiaSiguiente: boolean;
  /** Duración en minutos; null si falta un extremo o el rango no cierra. */
  minutos: number | null;
  /** Qué falla en el inicio / en el fin, ya en castellano; null si está bien. */
  errorInicio: string | null;
  errorFin: string | null;
  /** Hay inicio y fin y la regla se cumple: se puede seguir y publicar. */
  valido: boolean;
}

function sumarUnDia(valor: string): string {
  const ms = Date.parse(localInputToArgentinaISO(valor)) + DIA_MS;
  return argentinaISOToLocalInput(new Date(ms).toISOString());
}

export function resolverHorario(inicio: string, fin: string, ahora: Date = new Date()): HorarioTurno {
  let errorInicio: string | null = null;
  let errorFin: string | null = null;
  let finResuelto = fin;
  let alDiaSiguiente = false;
  let minutos: number | null = null;

  const inicioMs = inicio ? Date.parse(localInputToArgentinaISO(inicio)) : NaN;
  if (!Number.isNaN(inicioMs) && inicioMs < ahora.getTime() - TURNO_TOLERANCIA_INICIO_MINUTOS * 60_000) {
    errorInicio = "Ese inicio ya pasó. Elegí un horario desde ahora en adelante.";
  }

  if (!Number.isNaN(inicioMs) && fin) {
    if (fin.slice(0, 10) === inicio.slice(0, 10) && fin < inicio) {
      finResuelto = sumarUnDia(fin);
      alDiaSiguiente = true;
    }
    const finMs = Date.parse(localInputToArgentinaISO(finResuelto));
    if (!Number.isNaN(finMs)) {
      if (finMs === inicioMs) {
        errorFin = "El fin tiene que ser distinto del inicio.";
      } else if (finMs < inicioMs) {
        errorFin = "El fin tiene que ser después del inicio.";
      } else {
        minutos = Math.round((finMs - inicioMs) / 60_000);
        if (minutos < TURNO_DURACION_MIN_MINUTOS) {
          errorFin = "Un turno dura al menos 1 hora.";
        } else if (minutos > TURNO_DURACION_MAX_MINUTOS) {
          // Si el fin pasó solo al día siguiente y aun así no entra, lo más
          // probable es que se escribió una hora de fin anterior por error.
          errorFin = alDiaSiguiente
            ? "El fin quedó antes del inicio. Elegí una hora de fin posterior al inicio."
            : "Un turno dura hasta 16 horas. Para cubrir más tiempo, publicá dos turnos.";
        }
      }
    }
  }

  return {
    fin: finResuelto,
    alDiaSiguiente,
    minutos: errorFin ? null : minutos,
    errorInicio,
    errorFin,
    valido: inicio !== "" && fin !== "" && minutos != null && !errorInicio && !errorFin,
  };
}

/**
 * El valor que tiene que guardar el campo «Fin»: si la hora de fin cae antes
 * del inicio («de 21:00 a 02:00»), el campo pasa a la fecha del día siguiente,
 * para que lo que se ve sea lo que se publica. Se usa al cambiar el inicio o
 * el fin.
 *
 * Es una normalización, no un empujón: cuando el fin está en la fecha del
 * inicio o en la siguiente, se recalcula desde cero con su hora (mismo día si
 * es después del inicio; si no, el siguiente). Así un valor intermedio al
 * tipear la hora en la compu («2» de «23», que da 02:00 y pasa al día
 * siguiente) no deja el fin corrido: con el «3» vuelve al mismo día. Y si se
 * cambia el inicio, el fin vuelve al día que le corresponde (`finAnterior`
 * se pasa sólo al editar el fin: ahí un fin del día siguiente posterior al
 * inicio se respeta, salvo que venga de una hora que cruzaba la medianoche).
 * Un fin en otra
 * fecha (lo eligió a propósito) o igual al inicio queda como está, y lo
 * marca `resolverHorario`.
 */
export function finConDiaResuelto(inicio: string, fin: string, finAnterior?: string): string {
  if (!inicio || !fin || inicio.length < 16 || fin.length < 16) return fin;
  const diaInicio = inicio.slice(0, 10);
  const diaFin = fin.slice(0, 10);
  const diaSiguiente = diaDespues(diaInicio);
  if (!diaSiguiente || (diaFin !== diaInicio && diaFin !== diaSiguiente)) return fin;
  const horaInicio = inicio.slice(11, 16);
  const horaFin = fin.slice(11);
  const cruzaLaMedianoche = horaFin.slice(0, 5) < horaInicio;
  if (cruzaLaMedianoche) return `${diaSiguiente}T${horaFin}`;
  if (diaFin === diaInicio || finAnterior === undefined) return `${diaInicio}T${horaFin}`;
  // Se editó el fin y quedó en el día siguiente con una hora posterior al
  // inicio: vuelve al mismo día sólo si lo que cambió fue la hora de un fin
  // que cruzaba la medianoche (el «2» y después el «3» de «23»). Si eligió a
  // propósito otra fecha (un turno de 24 h), se respeta y lo marca el error.
  const veniaCruzando =
    finAnterior.length >= 16 && finAnterior.slice(0, 10) === diaFin && finAnterior.slice(11, 16) < horaInicio;
  return veniaCruzando ? `${diaInicio}T${horaFin}` : fin;
}

/** ¿El fin cae en la fecha siguiente a la del inicio? Para decirlo con
 * todas las letras («Termina el domingo 20 de diciembre a las 03:00») también cuando el campo
 * ya quedó en el día siguiente (`finConDiaResuelto`). */
export function terminaAlDiaSiguiente(inicio: string, fin: string): boolean {
  if (!inicio || !fin || inicio.length < 10 || fin.length < 10) return false;
  return fin.slice(0, 10) === diaDespues(inicio.slice(0, 10));
}

/** «2026-12-31» → «2027-01-01»; `null` si la fecha no es válida. */
function diaDespues(dia: string): string | null {
  const d = new Date(`${dia}T12:00:00Z`);
  if (Number.isNaN(d.getTime())) return null;
  d.setUTCDate(d.getUTCDate() + 1);
  return d.toISOString().slice(0, 10);
}

/**
 * Duplicar: el mismo horario una semana después, y si el turno original es
 * viejo, la próxima semana que todavía no pasó (si no, el duplicado nacería
 * con un inicio que el servidor rechaza). Devuelve cuántos días mover.
 */
export function diasParaDuplicar(inicioIso: string, ahora: Date = new Date()): number {
  let dias = 7;
  while (Date.parse(inicioIso) + dias * DIA_MS < ahora.getTime()) dias += 7;
  return dias;
}
