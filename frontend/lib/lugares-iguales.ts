import type { Shift, ShiftApplication } from "@/lib/types";

/**
 * Lugares iguales de un evento (ADR-0064): «3 mozos» son tres turnos
 * idénticos, y postularse a uno es postularse a todos. La clave es la misma
 * que la del servidor (`shift/domain/lugares_iguales.py`): evento, puesto,
 * hora de inicio y de fin, y pago.
 */
type ConLugar = Pick<Shift, "id" | "event_id" | "position" | "start_at" | "end_at" | "pay_amount" | "currency">;

/** Un turno sin evento es su propio grupo: no tiene lugares iguales. */
export function claveDeLugar(s: ConLugar): string {
  if (!s.event_id) return s.id;
  return [
    s.event_id,
    s.position,
    new Date(s.start_at).getTime(),
    new Date(s.end_at).getTime(),
    Number(s.pay_amount),
    s.currency,
  ].join("|");
}

/** Claves de los grupos donde la persona ya tiene un lugar: los otros no se le ofrecen. */
export function clavesTomadas(postulaciones: readonly ShiftApplication[]): Set<string> {
  return new Set(
    postulaciones.flatMap((a) =>
      a.status === "aceptada" && a.shift?.event_id && a.shift.status !== "cancelado" ? [claveDeLugar(a.shift)] : []
    )
  );
}

/** La lista sin los lugares iguales a `turno`. Con `conEse`, `turno` se queda
 *  (para mostrar su «Postulado»). */
export function sinElGrupo<T extends ConLugar>(turnos: readonly T[], turno: ConLugar, conEse = false): T[] {
  const clave = claveDeLugar(turno);
  return turnos.filter((s) => claveDeLugar(s) !== clave || (conEse && s.id === turno.id));
}

/** El primero de cada grupo, en el orden en que llegaron. */
export function unoPorLugar<T>(items: readonly T[], turnoDe: (item: T) => ConLugar): T[] {
  const vistas = new Set<string>();
  return items.filter((item) => {
    const clave = claveDeLugar(turnoDe(item));
    if (vistas.has(clave)) return false;
    vistas.add(clave);
    return true;
  });
}

export interface PostulacionAgrupada {
  /** La que se muestra y la que se manda a retirar. */
  postulacion: ShiftApplication;
  turno: Shift;
  /** En cuántos lugares está pendiente (las del grupo). */
  lugares: number;
  /** Los turnos del grupo: un aviso puede abrir cualquiera. */
  turnoIds: string[];
}

const ABIERTOS = new Set(["publicado", "buscando_personal"]);

/**
 * Las postulaciones pendientes como las ve quien trabaja: una por grupo de
 * lugares iguales. Si la persona ya tiene uno de esos lugares (`mios`), las
 * de los otros no se muestran: ese turno está en «Asignados».
 */
export function postulacionesAgrupadas(
  pendientes: readonly ShiftApplication[],
  turnos: Readonly<Record<string, Shift>>,
  mios: readonly Shift[]
): PostulacionAgrupada[] {
  const tomados = new Set(mios.filter((s) => s.status !== "cancelado").map(claveDeLugar));
  const grupos = new Map<string, PostulacionAgrupada>();
  for (const postulacion of pendientes) {
    const turno = turnos[postulacion.shift_id];
    if (!turno) continue;
    const clave = claveDeLugar(turno);
    if (turno.event_id && tomados.has(clave)) continue;
    const grupo = grupos.get(clave);
    if (!grupo) {
      grupos.set(clave, { postulacion, turno, lugares: 1, turnoIds: [turno.id] });
      continue;
    }
    grupo.turnoIds.push(turno.id);
    if (!ABIERTOS.has(turno.status)) continue;
    if (ABIERTOS.has(grupo.turno.status)) {
      grupo.lugares += 1;
    } else {
      // Que la muestre un lugar que siga abierto.
      grupo.postulacion = postulacion;
      grupo.turno = turno;
    }
  }
  return [...grupos.values()];
}
