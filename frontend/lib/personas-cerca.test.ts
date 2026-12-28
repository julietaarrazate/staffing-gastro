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
    // Como lo manda el servidor: de quien no está ahora no viene ningún punto.
    latitude: null,
    longitude: null,
    distance_km: null,
    is_live: false,
    position_updated_at: null,
    zone: "Palermo",
    ...datos,
  };
}

const ahora = (datos: Partial<WorkerMapResult> = {}) =>
  persona({ is_live: true, distance_km: 0.6, latitude: -34.58, longitude: -58.43, ...datos });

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

  it("reconoce la zona como la guarda la app, con su provincia («Palermo, CABA»)", () => {
    // Lo encontró el revisor: el selector guarda «Barrio, Provincia» y el mapa
    // buscaba el centro por el nombre a secas, así que no lo encontraba nunca.
    const [zona] = zonasEnElMapa([persona({ zone: "Palermo, CABA", latitude: -34.7, longitude: -58.5 })]);
    expect([zona.latitude, zona.longitude]).toEqual([-34.5775, -58.4256]);
    expect(zona.nombre).toBe("Palermo");
    // Fuera de CABA, y con el nombre largo de la provincia.
    const [tandil] = zonasEnElMapa([persona({ zone: "Tandil, Buenos Aires", latitude: 0, longitude: 0 })]);
    expect([tandil.latitude, tandil.longitude]).toEqual([-37.3217, -59.1332]);
    const [largo] = zonasEnElMapa([
      persona({ zone: "Recoleta, Ciudad Autónoma de Buenos Aires", latitude: 0, longitude: 0 }),
    ]);
    expect(largo.nombre).toBe("Recoleta");
  });

  it("«Palermo» y «Palermo, CABA» son la misma zona: un solo círculo", () => {
    const zonas = zonasEnElMapa([
      persona({ zone: "Palermo, CABA" }),
      persona({ zone: "Palermo" }),
      persona({ zone: "palermo, caba" }),
      persona({ zone: "Chacarita, CABA" }),
    ]);
    expect(zonas.map((z) => [z.nombre, z.personas])).toEqual([
      ["Palermo", 3],
      ["Chacarita", 1],
    ]);
    expect(nombreDeZonaEnElMapa(zonas[0])).toBe("3 personas de la zona Palermo");
  });

  it("un barrio con una provincia que no es la suya no se adivina", () => {
    // «Palermo, Córdoba» no es el Palermo de CABA: no se la pone en ningún lado.
    expect(zonasEnElMapa([persona({ zone: "Palermo, Córdoba" })])).toEqual([]);
  });

  it("quien no tiene una zona del selector no va al mapa (sigue en la lista)", () => {
    expect(zonasEnElMapa([persona({ zone: "Barrio Inventado" })])).toEqual([]);
    expect(zonasEnElMapa([persona({ zone: null })])).toEqual([]);
    expect(zonasEnElMapa([persona({ zone: "  " })])).toEqual([]);
    // Aunque llegara un punto, no se dibuja: de esa persona no se sabe dónde está.
    expect(zonasEnElMapa([persona({ zone: "Barrio Inventado", latitude: -34.0, longitude: -58.0 })])).toEqual([]);
  });

  it("el círculo se lee: cuántas personas y de qué zona", () => {
    const [palermo, chacarita] = zonasEnElMapa([
      persona({ zone: "Palermo" }),
      persona({ zone: "Palermo" }),
      persona({ zone: "Chacarita, CABA" }),
    ]);
    expect(nombreDeZonaEnElMapa(palermo)).toBe("2 personas de la zona Palermo");
    expect(nombreDeZonaEnElMapa(chacarita)).toBe("1 persona de la zona Chacarita");
  });
});
