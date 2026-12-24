import { CERRADOS } from "@/lib/evento-cobertura";
import { claveDiaArgentina } from "@/lib/semana";
import type { Shift } from "@/lib/types";

/**
 * Los turnos que tiene cargados el panel del comercio.
 *
 * `GET /shifts/me` trae todos los activos y los `HISTORIAL_POR_PAGINA` cerrados
 * más nuevos. Lo anterior se pide de a páginas, recién al ir a una semana que
 * todavía no llegó: así ningún turno activo queda afuera por más que haya
 * muchos, y el historial entero no viaja en cada recarga.
 */
export const HISTORIAL_POR_PAGINA = 50;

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
 *  estaba se conserva sólo el historial: un activo que no volvió dejó de serlo.
 *  Si además la página del historial vino llena, puede haberse cerrado y estar
 *  más atrás (cancelar un evento de 60 puestos): se vuelve a contar desde esa
 *  página, y lo que falte se pide de nuevo. */
export function conCarga(antes: TurnosDelPanel, data: Shift[]): TurnosDelPanel {
  const llegaron = new Set(data.map((s) => s.id));
  const noVolvieron = antes.shifts.filter((s) => !llegaron.has(s.id));
  const shifts = [...data, ...noVolvieron.filter(esHistorial)];
  const desde = hastaDonde(data);
  const seCerroAlguno = desde !== null && !noVolvieron.every(esHistorial);
  if (antes.pedidos > 0 && !seCerroAlguno) return { ...antes, shifts };
  return { shifts, pedidos: HISTORIAL_POR_PAGINA, desde };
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
