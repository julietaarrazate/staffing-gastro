import { PROVINCES } from "@/lib/locations";
import type { WorkerMapResult } from "@/lib/types";

/**
 * «Buscar personas» en dos grupos (ADR-0059).
 *
 * De una persona sólo se sabe dónde está si prendió «Disponible ahora»
 * (`is_live`): a esas se les dice la distancia y van en el mapa con su foto.
 * El resto eligió una zona al registrarse y no se sabe dónde está: se la
 * muestra por su zona («Zona: Palermo»), sin metros, y en el mapa va junta,
 * en un círculo con cuántas son por zona.
 */

export type Grupos = { ahora: WorkerMapResult[]; zona: WorkerMapResult[] };

/** Las dos listas, cada una en el orden en que llegó (el servidor ya manda
 *  primero a quien está disponible ahora). */
export function enDosGrupos(personas: WorkerMapResult[]): Grupos {
  return {
    ahora: personas.filter((p) => p.is_live),
    zona: personas.filter((p) => !p.is_live),
  };
}

/**
 * El título de la pantalla: «1 disponible ahora, 4 de la zona».
 *
 * `hayMas` es que la página vino llena y puede haber más gente: como quien
 * está disponible ahora viene primero, lo que puede faltar es gente de la zona
 * (o, si no entró nadie de la zona, más disponibles).
 */
export function tituloDeGrupos({ ahora, zona }: Grupos, hayMas = false): string {
  const disponibles = (n: number, mas: boolean) =>
    `${n}${mas ? " o más" : ""} ${n === 1 && !mas ? "disponible" : "disponibles"} ahora`;
  const cuantas = `${zona.length}${hayMas ? " o más" : ""}`;
  if (zona.length === 0) return disponibles(ahora.length, hayMas);
  if (ahora.length === 0) {
    return `${cuantas} ${zona.length === 1 && !hayMas ? "persona" : "personas"} de la zona`;
  }
  return `${disponibles(ahora.length, false)}, ${cuantas} de la zona`;
}

/** «Zona: Palermo», o `null` si no cargó ninguna. */
export function zonaDe(persona: { zone?: string | null }): string | null {
  const zona = persona.zone?.trim();
  return zona ? `Zona: ${zona}` : null;
}

const sinTildes = (texto: string) =>
  texto
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .trim()
    .toLowerCase();

const CENTROS = new Map(
  PROVINCES.flatMap((provincia) => provincia.localities).map((l) => [sinTildes(l.name), l] as const)
);

export type ZonaEnElMapa = {
  /** Clave estable para React y para los tests. */
  clave: string;
  /** El nombre como lo escribió la primera persona del grupo («Palermo»). */
  nombre: string;
  personas: number;
  latitude: number;
  longitude: number;
};

/**
 * La gente de la zona, junta por zona, para el mapa: un círculo con el número
 * en el centro del barrio. Si la zona no es de las que conocemos, va en el
 * medio de los puntos (ya desplazados) de esas personas. Quien no tiene zona
 * ni punto no va al mapa: sigue en la lista.
 */
export function zonasEnElMapa(zona: WorkerMapResult[]): ZonaEnElMapa[] {
  const grupos = new Map<string, WorkerMapResult[]>();
  for (const persona of zona) {
    const clave = sinTildes(persona.zone ?? "");
    grupos.set(clave, [...(grupos.get(clave) ?? []), persona]);
  }
  const zonas: ZonaEnElMapa[] = [];
  for (const [clave, personas] of grupos) {
    const centro = CENTROS.get(clave);
    const conPunto = personas.filter(
      (p): p is WorkerMapResult & { latitude: number; longitude: number } => p.latitude != null && p.longitude != null
    );
    if (!centro && conPunto.length === 0) continue;
    zonas.push({
      clave: clave || "sin-zona",
      nombre: personas[0].zone?.trim() || "",
      personas: personas.length,
      latitude: centro ? centro.lat : conPunto.reduce((suma, p) => suma + p.latitude, 0) / conPunto.length,
      longitude: centro ? centro.lng : conPunto.reduce((suma, p) => suma + p.longitude, 0) / conPunto.length,
    });
  }
  return zonas;
}

/** Lo que lee un lector de pantalla en el círculo: «4 personas de la zona Palermo». */
export function nombreDeZonaEnElMapa(zona: ZonaEnElMapa): string {
  const cuantas = zona.personas === 1 ? "1 persona" : `${zona.personas} personas`;
  return zona.nombre ? `${cuantas} de la zona ${zona.nombre}` : `${cuantas} sin zona cargada`;
}
