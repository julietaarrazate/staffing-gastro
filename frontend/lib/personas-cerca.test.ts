import { describe, expect, it } from "vitest";
import { enDosGrupos, nombreDeZonaEnElMapa, tituloDeGrupos, zonaDe, zonasEnElMapa } from "./personas-cerca";
import type { WorkerMapResult } from "./types";

let n = 0;
function persona(datos: Partial<WorkerMapResult> = {}): WorkerMapResult {
  n += 1;
  return {
    profile_id: `p${n}`,
    user_id: `u${n}`,
    full_name: `Persona ${n}`,
    photo_url: null,
    rating: 0,
    skills: ["mozo"],
    latitude: -34.58,
    longitude: -58.43,
    distance_km: null,
    is_live: false,
    position_updated_at: null,
    zone: "Palermo",
    ...datos,
  };
}

const ahora = (datos: Partial<WorkerMapResult> = {}) => persona({ is_live: true, distance_km: 0.6, ...datos });

describe("los dos grupos de «Buscar personas» (ADR-0059)", () => {
  it("separa a quien está disponible ahora de la gente de la zona, sin cambiar el orden", () => {
    const a = ahora();
    const z1 = persona();
    const z2 = persona({ zone: "Chacarita" });
    expect(enDosGrupos([a, z1, z2])).toEqual({ ahora: [a], zona: [z1, z2] });
  });

  it.each([
    [1, 4, false, "1 disponible ahora, 4 de la zona"],
    [2, 1, false, "2 disponibles ahora, 1 de la zona"],
    [2, 0, false, "2 disponibles ahora"],
    [1, 0, false, "1 disponible ahora"],
    [0, 4, false, "4 personas de la zona"],
    [0, 1, false, "1 persona de la zona"],
    // La página vino llena: puede haber más gente de la zona.
    [3, 47, true, "3 disponibles ahora, 47 o más de la zona"],
    [0, 50, true, "50 o más personas de la zona"],
    [50, 0, true, "50 o más disponibles ahora"],
  ])("con %i ahora y %i de la zona el título dice lo que hay", (vivos, deLaZona, hayMas, titulo) => {
    const grupos = {
      ahora: Array.from({ length: vivos }, () => ahora()),
      zona: Array.from({ length: deLaZona }, () => persona()),
    };
    expect(tituloDeGrupos(grupos, hayMas)).toBe(titulo);
  });

  it("a la gente de la zona se la nombra por su zona, y sin zona no se inventa nada", () => {
    expect(zonaDe(persona({ zone: "Villa Crespo" }))).toBe("Zona: Villa Crespo");
    expect(zonaDe(persona({ zone: "  " }))).toBeNull();
    expect(zonaDe(persona({ zone: null }))).toBeNull();
    expect(zonaDe({})).toBeNull();
  });
});

describe("la gente de la zona en el mapa: un número por zona", () => {
  it("junta a las personas de una misma zona, aunque la hayan escrito distinto", () => {
    const zonas = zonasEnElMapa([
      persona({ zone: "Palermo" }),
      persona({ zone: "palermo " }),
      persona({ zone: "Chacarita" }),
    ]);
    expect(zonas.map((z) => [z.nombre, z.personas])).toEqual([
      ["Palermo", 2],
      ["Chacarita", 1],
    ]);
  });

  it("pone el círculo en el centro del barrio, no sobre el punto de nadie", () => {
    const [zona] = zonasEnElMapa([persona({ zone: "Agronomía", latitude: -34.7, longitude: -58.6 })]);
    expect([zona.latitude, zona.longitude]).toEqual([-34.5934, -58.4884]);
    // El nombre sin tilde es la misma zona.
    const [sinTilde] = zonasEnElMapa([persona({ zone: "Agronomia", latitude: -34.7, longitude: -58.6 })]);
    expect([sinTilde.latitude, sinTilde.longitude]).toEqual([-34.5934, -58.4884]);
  });

  it("una zona que no conocemos va en el medio de los puntos de su gente", () => {
    const [zona] = zonasEnElMapa([
      persona({ zone: "Barrio Inventado", latitude: -34.0, longitude: -58.0 }),
      persona({ zone: "Barrio Inventado", latitude: -34.2, longitude: -58.4 }),
    ]);
    expect(zona.latitude).toBeCloseTo(-34.1, 5);
    expect(zona.longitude).toBeCloseTo(-58.2, 5);
  });

  it("quien no tiene zona conocida ni punto no va al mapa", () => {
    expect(zonasEnElMapa([persona({ zone: "Barrio Inventado", latitude: null, longitude: null })])).toEqual([]);
    expect(zonasEnElMapa([persona({ zone: null, latitude: null, longitude: null })])).toEqual([]);
  });

  it("el círculo se lee: cuántas personas y de qué zona", () => {
    const [palermo, sinZona] = zonasEnElMapa([
      persona({ zone: "Palermo" }),
      persona({ zone: "Palermo" }),
      persona({ zone: null }),
    ]);
    expect(nombreDeZonaEnElMapa(palermo)).toBe("2 personas de la zona Palermo");
    expect(nombreDeZonaEnElMapa(sinZona)).toBe("1 persona sin zona cargada");
  });
});
