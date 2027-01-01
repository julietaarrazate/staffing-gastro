// La lógica de «Nuevo turno» (`/shifts/new`) que no necesita React: lo que se
// trae de la última vez, los días que ya tienen un pedido, los puestos por
// sector y en qué local se puede pedir (ADR-0063).

import { argentinaDateOf } from "@/lib/datetime";
import type { Local } from "@/lib/locales";
import { sectorDelPuesto, type Sector } from "@/lib/sector-del-puesto";
import { WORKER_SKILLS, type Shift, type WorkerSkill } from "@/lib/types";

const publicados = (turnos: readonly Shift[]) => turnos.filter((s) => s.status !== "borrador");
const creado = (s: Shift) => (s.created_at ? Date.parse(s.created_at) : Date.parse(s.start_at));

/** El último turno que publicó el comercio (de ahí salen puesto, pago y horario). */
export function ultimoPedido(turnos: readonly Shift[]): Shift | null {
  return publicados(turnos).reduce<Shift | null>((mejor, s) => (!mejor || creado(s) > creado(mejor) ? s : mejor), null);
}

/** Lo que pagó la última vez por ese puesto; `null` si nunca lo pidió. */
export function ultimoPagoDe(turnos: readonly Shift[], puesto: WorkerSkill): number | null {
  const ultimo = ultimoPedido(turnos.filter((s) => s.position === puesto));
  const pago = Number(ultimo?.pay_amount ?? 0);
  return pago > 0 ? pago : null;
}

/** De hoy en adelante, qué sectores ya tienen un pedido cada día. */
export function diasPedidos(turnos: readonly Shift[], hoy: string): Record<string, Sector[]> {
  const dias: Record<string, Sector[]> = {};
  for (const s of publicados(turnos)) {
    if (s.status === "cancelado" || s.status === "no_cubierto") continue;
    const dia = argentinaDateOf(s.start_at);
    if (dia < hoy) continue;
    const sector = sectorDelPuesto(s.position);
    if (!sector) continue;
    const lista = (dias[dia] ??= []);
    if (!lista.includes(sector)) lista.push(sector);
  }
  return dias;
}

export const SECTORES: readonly Sector[] = ["salon", "cocina", "barra"];
export const NOMBRE_DEL_SECTOR: Record<Sector, string> = { salon: "Salón", cocina: "Cocina", barra: "Barra" };
export const puestosDelSector = (sector: Sector): WorkerSkill[] => WORKER_SKILLS.filter((p) => sectorDelPuesto(p) === sector);

/** Los que se ven sin tocar «Ver los N». */
export const PUESTOS_A_LA_VISTA: readonly WorkerSkill[] = ["mozo", "runner", "cajero", "cocinero", "bachero", "bartender", "barista"];

/**
 * El local que queda elegido solo: el que ya estaba (o el del último turno) si
 * se puede pedir ahí; si no, el principal; y con la regla prendida, uno
 * validado antes que uno que no lo está. `null` si no hay ninguno.
 */
export function localPorDefecto(
  locales: readonly Local[],
  preferido: string | null | undefined,
  obligatorio: boolean
): Local | null {
  const sirve = (l: Local) => !obligatorio || l.status === "validado";
  const elPreferido = locales.find((l) => l.id === preferido);
  if (elPreferido && sirve(elPreferido)) return elPreferido;
  const principal = locales.find((l) => l.is_main);
  if (principal && sirve(principal)) return principal;
  return locales.find(sirve) ?? elPreferido ?? principal ?? locales[0] ?? null;
}

/** Por qué no se puede pedir en ese local; `null` = se puede. */
export function motivoDelLocal(local: Local, obligatorio: boolean): string | null {
  if (!obligatorio || local.status === "validado") return null;
  return local.status === "rechazado"
    ? "No pudimos validar tu local. Corregilo en «Tus locales»."
    : "Estamos validando tu local. Te avisamos apenas esté.";
}

/** El rechazo del servidor que habla del lugar (ADR-0063): todos nombran el local. */
export const esRechazoDelLugar = (status: number, mensaje: string) => status === 400 && /\blocal(es)?\b/i.test(mensaje);
