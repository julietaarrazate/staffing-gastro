import { formatShiftStartPhrase, formatShiftTime, isTodayInArgentina } from "@/lib/datetime";
import { limiteParaConfirmar } from "@/lib/plazos-turno";
import { SKILL_LABELS, type Shift, type ShiftApplication, type ShiftStatus } from "@/lib/types";

/**
 * Qué dice el título del Inicio de quien trabaja (`/feed`), según lo que
 * pasa. Una sola decisión, pura y probada: la pantalla sólo la dibuja.
 *
 * Orden de prioridad:
 *   cargando            → todavía no se sabe (esqueleto, sin título que mienta)
 *   turno de hoy        → la persona ya tiene un turno asignado hoy:
 *     `hoy-mas-tarde`     faltan más de 60 min  → «Hoy trabajás a las 20:00»
 *     `hoy-por-empezar`   faltan 60 min o menos → «Empezás en 28 min»
 *     `hoy-en-curso`      marcó la llegada, no terminó → «Estás en <local> hasta las 02:00»
 *     `hoy-empezo`        ya empezó y no marcó la llegada → «Tu turno en <local> empezó a las 20:00»
 *   `te-eligieron`      → la eligieron y corre el plazo para confirmar (ADR-0053),
 *                         sea para hoy o para otro día → «Te eligieron». Va antes que
 *                         `hoy-mas-tarde`, que puede esperar; un turno sin confirmar
 *                         nunca dice «Hoy trabajás».
 *   `con-error`         → el feed no cargó (el vacío de abajo es el cartel de error)
 *   `con-turnos`        → hay turnos para mostrar. El título dice lo que se
 *                         midió (`tituloConTurnos`): «Hay turno a la vuelta» sólo
 *                         si el más cercano está a menos de 3 km; más lejos,
 *                         «Hay turno a 12 km»; y si no hay desde dónde medir,
 *                         «Hay turnos abiertos».
 *   `tranquilo`         → no hay ninguno          → «Todo tranquilo por ahora»
 */

/** Estados del turno que cuentan para el título: los de un turno ya asignado
 * a la persona y todavía por trabajar o en marcha (lista de permitidos; los
 * nombres son los de `shift/domain/value_objects.py`). Cualquier otro
 * (`borrador`, `publicado`, `buscando_personal`, `check_out`, los terminales)
 * no cuenta. */
const TURNO_QUE_SE_TRABAJA: ReadonlySet<ShiftStatus> = new Set<ShiftStatus>([
  "asignado",
  "confirmado",
  "en_camino",
  "check_in",
  "trabajando",
]);

/** Con la llegada marcada: la persona está en el local. */
const LLEGADA_MARCADA: ReadonlySet<ShiftStatus> = new Set<ShiftStatus>(["check_in", "trabajando"]);

/** Hasta cuántos minutos antes el cielo pasa a «Empezás en N min». */
export const MINUTOS_PARA_EMPEZAR = 60;

export interface TurnoDeHoy {
  shiftId: string;
  /** «Mozo/a». */
  puesto: string;
  /** Nombre del local, si el turno lo trae. */
  local: string | null;
  /** Dirección y/o zona que ya trae el turno, si hay. */
  lugar: string | null;
  /** «20:00», hora de Argentina, 24 h. */
  horaInicio: string;
  horaFin: string;
}

export type InicioEstado =
  | { tipo: "cargando" }
  | { tipo: "hoy-mas-tarde"; turno: TurnoDeHoy }
  | { tipo: "hoy-por-empezar"; turno: TurnoDeHoy; minutos: number }
  /** Marcó la llegada (`check_in`/`trabajando`): «Estás en <local> hasta las». */
  | { tipo: "hoy-en-curso"; turno: TurnoDeHoy }
  /** Ya pasó la hora de inicio y todavía no marcó la llegada. */
  | { tipo: "hoy-empezo"; turno: TurnoDeHoy }
  /** La eligieron: `cuando` es «hoy a las 20:00» y `hasta`, «las 15:30». */
  | { tipo: "te-eligieron"; turno: TurnoDeHoy; cuando: string; hasta: string }
  | { tipo: "con-error" }
  /** `distanciaKm`: a cuánto está el turno más cercano de los que se muestran;
   *  `null` si no se pudo medir (sin zona ni ubicación, o turnos sin punto). */
  | { tipo: "con-turnos"; distanciaKm: number | null }
  | { tipo: "tranquilo" };

/** Los cuatro del turno de hoy: los únicos con «Tu turno de hoy» en la compu. */
export type InicioDeHoy = Extract<InicioEstado, { tipo: `hoy-${string}` }>;

export function esDeHoy(estado: InicioEstado): estado is InicioDeHoy {
  return estado.tipo.startsWith("hoy-");
}

export interface InicioEntrada {
  /** `GET /applications/mine`; vacío si falló o no hay. */
  postulaciones: readonly Pick<ShiftApplication, "status" | "shift">[];
  /** Cuántos turnos del feed se van a mostrar. */
  turnosParaMostrar: number;
  /** A cuántos km está el más cercano de esos turnos, medido desde donde se
   *  miden las tarjetas; `null` si no se puede medir. */
  distanciaKm?: number | null;
  ahora: Date;
  cargando: boolean;
  /** El feed no cargó. */
  conError?: boolean;
}

/** Hasta cuánto antes un turno cuenta aunque su día en Argentina sea mañana. */
const VENTANA_MS = MINUTOS_PARA_EMPEZAR * 60_000;

/** El turno asignado que cuenta ahora: el que está en curso o, si no, el que
 * empieza primero. Cuenta si ya empezó (aunque haya empezado ayer y termine de
 * madrugada), si empieza hoy (día de Argentina) o si empieza dentro de la
 * próxima hora aunque ya sea mañana (23:50 y empieza 00:20). */
function turnoAsignadoDeHoy(
  postulaciones: InicioEntrada["postulaciones"],
  ahora: Date
): Shift | null {
  const t = ahora.getTime();
  const candidatos: { shift: Shift; inicio: number; fin: number }[] = [];
  for (const p of postulaciones) {
    const shift = p.shift;
    if (p.status !== "aceptada" || !shift) continue;
    if (!TURNO_QUE_SE_TRABAJA.has(shift.status)) continue;
    // Todavía no confirmó y le corre el plazo: es de `te-eligieron`.
    if (limiteParaConfirmar(shift, ahora)) continue;
    const inicio = new Date(shift.start_at).getTime();
    const fin = new Date(shift.end_at).getTime();
    if (Number.isNaN(inicio) || Number.isNaN(fin) || fin <= t) continue;
    const enCurso = inicio <= t;
    if (!enCurso && inicio - t > VENTANA_MS && !isTodayInArgentina(shift.start_at, ahora)) continue;
    candidatos.push({ shift, inicio, fin });
  }
  if (candidatos.length === 0) return null;
  const enCurso = candidatos.filter((c) => c.inicio <= t);
  const lista = enCurso.length > 0 ? enCurso : candidatos;
  lista.sort((a, b) => a.inicio - b.inicio || a.fin - b.fin);
  return lista[0].shift;
}

/** El turno para el que la eligieron y todavía no confirmó: el del plazo que
 * vence antes. */
function turnoPorConfirmar(postulaciones: InicioEntrada["postulaciones"], ahora: Date): Shift | null {
  const porConfirmar = postulaciones.flatMap((p) =>
    p.status === "aceptada" && p.shift && limiteParaConfirmar(p.shift, ahora) ? [p.shift] : []
  );
  porConfirmar.sort((a, b) => new Date(a.confirm_by as string).getTime() - new Date(b.confirm_by as string).getTime());
  return porConfirmar[0] ?? null;
}

/** ¿Hace falta el reloj? Sólo si hay un turno aceptado, en un estado que se
 * trabaja, que está en curso o empieza dentro de las próximas 24 h, o uno al
 * que le corre el plazo para confirmar. */
export function relojNecesario(postulaciones: InicioEntrada["postulaciones"], ahora: Date): boolean {
  const t = ahora.getTime();
  return postulaciones.some((p) => {
    const shift = p.shift;
    if (p.status !== "aceptada" || !shift || !TURNO_QUE_SE_TRABAJA.has(shift.status)) return false;
    if (limiteParaConfirmar(shift, ahora)) return true;
    const inicio = new Date(shift.start_at).getTime();
    const fin = new Date(shift.end_at).getTime();
    if (Number.isNaN(inicio) || Number.isNaN(fin)) return false;
    return fin > t && inicio - t <= 24 * 3_600_000;
  });
}

function datosDelTurno(shift: Shift): TurnoDeHoy {
  return {
    shiftId: shift.id,
    puesto: SKILL_LABELS[shift.position] ?? shift.position,
    local: shift.company_name?.trim() || null,
    lugar: [shift.address, shift.city].filter((x): x is string => !!x?.trim()).join(" · ") || null,
    horaInicio: formatShiftTime(shift.start_at),
    horaFin: formatShiftTime(shift.end_at),
  };
}

export function decidirInicio(entrada: InicioEntrada): InicioEstado {
  if (entrada.cargando) return { tipo: "cargando" };
  const shift = turnoAsignadoDeHoy(entrada.postulaciones, entrada.ahora);
  const falta = shift ? new Date(shift.start_at).getTime() - entrada.ahora.getTime() : Infinity;
  if (shift && falta <= MINUTOS_PARA_EMPEZAR * 60_000) {
    const turno = datosDelTurno(shift);
    if (falta <= 0) {
      return LLEGADA_MARCADA.has(shift.status) ? { tipo: "hoy-en-curso", turno } : { tipo: "hoy-empezo", turno };
    }
    return { tipo: "hoy-por-empezar", turno, minutos: Math.max(1, Math.ceil(falta / 60_000)) };
  }
  const porConfirmar = turnoPorConfirmar(entrada.postulaciones, entrada.ahora);
  const hasta = porConfirmar && limiteParaConfirmar(porConfirmar, entrada.ahora);
  if (porConfirmar && hasta) {
    return {
      tipo: "te-eligieron",
      turno: datosDelTurno(porConfirmar),
      cuando: formatShiftStartPhrase(porConfirmar.start_at, entrada.ahora),
      hasta,
    };
  }
  if (shift) return { tipo: "hoy-mas-tarde", turno: datosDelTurno(shift) };
  if (entrada.conError) return { tipo: "con-error" };
  return entrada.turnosParaMostrar > 0
    ? { tipo: "con-turnos", distanciaKm: entrada.distanciaKm ?? null }
    : { tipo: "tranquilo" };
}

/** Hasta cuántos km un turno está «a la vuelta». Más lejos se dice a cuánto:
 *  el Inicio muestra turnos hasta 40 km y «a la vuelta» no es verdad a 30
 *  (repaso de geolocalización, 2026-12-28). */
export const A_LA_VUELTA_KM = 3;

/** Cómo se llama la lista de los demás turnos del Inicio: «Cerca tuyo» sólo
 *  si todos los de la lista lo están (`distanciasKm`: la de cada uno, `null`
 *  si no se pudo medir). Con uno a 30 km adentro, o debajo de «Hay turno a 12
 *  km», decir «Cerca tuyo» es prometer lo que no es: va «Más turnos». */
export function tituloDeLosDemas(distanciasKm: (number | null)[]): string {
  const todosCerca =
    distanciasKm.length > 0 &&
    distanciasKm.every((km) => km != null && Number.isFinite(km) && km < A_LA_VUELTA_KM);
  return todosCerca ? "Cerca tuyo" : "Más turnos";
}

/** Los dos renglones del título cuando hay turnos para mostrar. */
export function tituloConTurnos(distanciaKm: number | null): [string, string] {
  if (distanciaKm == null || !Number.isFinite(distanciaKm)) return ["Hay turnos", "abiertos"];
  if (distanciaKm < A_LA_VUELTA_KM) return ["Hay turno", "a la vuelta"];
  return ["Hay turno", `a ${Math.round(distanciaKm)} km`];
}
