/**
 * A qué sector del local va cada oficio. Vive sólo acá: lo usan la barra y los
 * cuadraditos de Administración → Personas (colores `--sector-*` en
 * `globals.css`). Un oficio que la web todavía no conoce no tiene sector y va
 * al tramo gris.
 */
import type { WorkerSkill } from "@/lib/types";

export type Sector = "salon" | "cocina" | "barra";

export const SECTOR_LABELS: Record<Sector, string> = { salon: "salón", cocina: "cocina", barra: "barra" };

// `Record` completo a propósito: un oficio nuevo no compila hasta que se le pone sector.
const SECTOR_DEL_PUESTO: Record<WorkerSkill, Sector> = {
  mozo: "salon",
  runner: "salon",
  cajero: "salon",
  recepcionista: "salon",
  personal_eventos: "salon",
  personal_salon: "salon",
  encargado_salon: "salon",
  maestranza: "salon",
  cocinero: "cocina",
  ayudante_cocina: "cocina",
  bachero: "cocina",
  parrillero: "cocina",
  pizzero: "cocina",
  pastelero: "cocina",
  panadero: "cocina",
  sushiman: "cocina",
  bartender: "barra",
  barista: "barra",
  ayudante_barra: "barra",
  sommelier: "barra",
};

export function sectorDelPuesto(puesto: string | null | undefined): Sector | null {
  if (!puesto || !Object.hasOwn(SECTOR_DEL_PUESTO, puesto)) return null;
  return SECTOR_DEL_PUESTO[puesto as WorkerSkill];
}

export interface TrabajanPorSector {
  salon: number;
  cocina: number;
  barra: number;
  /** Sin oficio cargado, o con uno que no está en la tabla. */
  gris: number;
  /** De `gris`, los que tienen un oficio que la web no conoce. */
  desconocidos: number;
}

export function trabajanPorSector(porOficio: Record<string, number>, sinOficio = 0): TrabajanPorSector {
  const total: TrabajanPorSector = { salon: 0, cocina: 0, barra: 0, gris: sinOficio, desconocidos: 0 };
  for (const [oficio, cuantos] of Object.entries(porOficio)) {
    const sector = sectorDelPuesto(oficio);
    if (sector) total[sector] += cuantos;
    else {
      total.gris += cuantos;
      total.desconocidos += cuantos;
    }
  }
  return total;
}
