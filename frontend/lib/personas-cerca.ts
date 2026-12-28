import { PROVINCES, shortProvince } from "@/lib/locations";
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

const LOCALIDADES = PROVINCES.flatMap((provincia) =>
  provincia.localities.map((l) => ({
    ...l,
    nombre: sinTildes(l.name),
    provincias: [sinTildes(shortProvince(provincia.name)), sinTildes(provincia.name)],
  }))
);

/**
 * El barrio o la ciudad del selector que corresponde a una zona guardada. La
 * app la guarda con su provincia («Palermo, CABA», `LocationPicker`); también
 * vale el nombre a secas («Palermo»), por las cuentas de antes.
 */
function localidadDe(zona: string) {
  const texto = sinTildes(zona);
  if (!texto) return null;
  const corte = texto.lastIndexOf(", ");
  if (corte > 0) {
    const nombre = texto.slice(0, corte).trim();
    const provincia = texto.slice(corte + 2).trim();
    const conProvincia = LOCALIDADES.find((l) => l.nombre === nombre && l.provincias.includes(provincia));
    if (conProvincia) return conProvincia;
  }
  return LOCALIDADES.find((l) => l.nombre === texto) ?? null;
}

export type ZonaEnElMapa = {
  /** Clave estable para React y para los tests. */
  clave: string;
  /** El barrio o la ciudad del selector («Palermo»). */
  nombre: string;
  personas: number;
  latitude: number;
  longitude: number;
};

/**
 * La gente de la zona, junta por zona, para el mapa: un círculo con el número
 * en el centro del barrio. De ella el servidor no manda ningún punto (no se
 * sabe dónde está): se la ubica por el nombre de su zona. Quien no tiene zona,
 * o la tiene escrita de una forma que el selector no conoce, no va al mapa:
 * sigue en la lista.
 */
export function zonasEnElMapa(zona: WorkerMapResult[]): ZonaEnElMapa[] {
  // «Palermo» y «Palermo, CABA» son la misma zona: se juntan por el barrio
  // del selector.
  const grupos = new Map<string, { centro: ReturnType<typeof localidadDe>; personas: WorkerMapResult[] }>();
  for (const persona of zona) {
    const centro = localidadDe(persona.zone ?? "");
    const clave = centro ? `${centro.nombre}|${centro.provincias[0]}` : sinTildes(persona.zone ?? "");
    const grupo = grupos.get(clave) ?? { centro, personas: [] };
    grupo.personas.push(persona);
    grupos.set(clave, grupo);
  }
  const zonas: ZonaEnElMapa[] = [];
  for (const [clave, { centro, personas }] of grupos) {
    if (!centro) continue;
    zonas.push({
      clave,
      nombre: centro.name,
      personas: personas.length,
      latitude: centro.lat,
      longitude: centro.lng,
    });
  }
  return zonas;
}

/** Lo que lee un lector de pantalla en el círculo: «4 personas de la zona Palermo». */
export function nombreDeZonaEnElMapa(zona: ZonaEnElMapa): string {
  const cuantas = zona.personas === 1 ? "1 persona" : `${zona.personas} personas`;
  return `${cuantas} de la zona ${zona.nombre}`;
}
