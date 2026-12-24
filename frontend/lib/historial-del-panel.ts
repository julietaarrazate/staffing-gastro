import { claveDiaArgentina } from "@/lib/semana";
import type { Shift, ShiftStatus } from "@/lib/types";

/**
 * Los turnos que tiene cargados el panel del comercio.
 *
 * `GET /shifts/me` trae todos los activos y los `HISTORIAL_POR_PAGINA` cerrados
 * más nuevos. Lo anterior se pide de a páginas, recién al ir a una semana que
 * todavía no llegó: así ningún turno activo queda afuera por más que haya
 * muchos, y el historial entero no viaja en cada recarga.
 */
export const HISTORIAL_POR_PAGINA = 50;

/** Espejo de `HISTORY_STATUSES` del backend. */
const CERRADOS: ReadonlySet<ShiftStatus> = new Set(["pagado", "cancelado", "no_cubierto"]);
const esHistorial = (s: Shift) => CERRADOS.has(s.status);

export interface TurnosDelPanel {
  shifts: Shift[];
  /** Cuántos del historial ya se pidieron: el `offset` de la página que sigue. */
  pedidos: number;
  /** Desde qué día no falta ninguno («YYYY-MM-DD»). `null`: no queda nada por traer. */
  desde: string | null;
}

export const SIN_TURNOS: TurnosDelPanel = { shifts: [], pedidos: 0, desde: null };

/** El historial va al final y del más nuevo al más viejo: el último dice hasta dónde se llegó. */
function hastaDonde(pagina: Shift[]): string | null {
  return pagina.filter(esHistorial).length < HISTORIAL_POR_PAGINA
    ? null
    : claveDiaArgentina(pagina[pagina.length - 1].start_at);
}

/** Lo que trajo `GET /shifts/me`, la primera vez o al refrescar. De lo que ya
 *  estaba se conserva sólo el historial: un activo que no volvió dejó de serlo. */
export function conCarga(antes: TurnosDelPanel, data: Shift[]): TurnosDelPanel {
  const llegaron = new Set(data.map((s) => s.id));
  const shifts = [...data, ...antes.shifts.filter((s) => esHistorial(s) && !llegaron.has(s.id))];
  if (antes.pedidos > 0) return { ...antes, shifts };
  return { shifts, pedidos: HISTORIAL_POR_PAGINA, desde: hastaDonde(data) };
}

/** La página que sigue del historial. */
export function conPagina(antes: TurnosDelPanel, pagina: Shift[]): TurnosDelPanel {
  const llegaron = new Set(pagina.map((s) => s.id));
  return {
    shifts: [...antes.shifts.filter((s) => !llegaron.has(s.id)), ...pagina],
    pedidos: antes.pedidos + HISTORIAL_POR_PAGINA,
    desde: hastaDonde(pagina),
  };
}

/** ¿Falta traer turnos de la semana que empieza ese día? */
export function faltaHistorial(turnos: TurnosDelPanel, inicioDeSemana: string): boolean {
  return turnos.desde !== null && turnos.desde >= inicioDeSemana;
}
