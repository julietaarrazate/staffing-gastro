import { describe, expect, it } from "vitest";
import {
  CENTRO_CABA,
  ZOOM_AMPLIO,
  ZOOM_REFERENCIA,
  centroDelMapa,
  fuenteDe,
  origenDeLaVista,
  puntosDelEncuadre,
} from "./centro-del-mapa";

const gps: [number, number] = [-34.59, -58.41];
const disponible: [number, number] = [-34.6, -58.44];
const perfil: [number, number] = [-34.5775, -58.4256];
const local: [number, number] = [-34.62, -58.37];

describe("centroDelMapa: trabajador", () => {
  it("la ubicación actual gana sobre todo lo demás", () => {
    const v = centroDelMapa("worker", { ubicacion: gps, disponible, perfil });
    expect(v).toMatchObject({ estado: "referencia", desde: "ubicacion", centro: gps, conPunto: true, zoom: ZOOM_REFERENCIA });
  });

  it("sin ubicación, «Disponible ahora» vigente", () => {
    expect(centroDelMapa("worker", { ubicacion: null, disponible, perfil })).toMatchObject({ desde: "disponible", centro: disponible });
  });

  it("sin ubicación ni «Disponible ahora», la zona del perfil", () => {
    expect(centroDelMapa("worker", { ubicacion: null, disponible: null, perfil })).toMatchObject({ desde: "perfil", centro: perfil, conPunto: true });
  });

  it("sin nada, vista amplia de CABA sin punto", () => {
    const v = centroDelMapa("worker", { ubicacion: null, disponible: null, perfil: null });
    expect(v).toEqual({ estado: "amplia", desde: null, centro: CENTRO_CABA, zoom: ZOOM_AMPLIO, conPunto: false });
  });

  it("espera mientras el GPS no respondió, aunque ya esté el perfil", () => {
    expect(centroDelMapa("worker", { ubicacion: undefined, disponible: null, perfil }).estado).toBe("esperando");
  });

  it("espera al perfil si lo de antes no está", () => {
    expect(centroDelMapa("worker", { ubicacion: null, disponible: null, perfil: undefined }).estado).toBe("esperando");
  });

  it("con la ubicación ya resuelta no espera al perfil", () => {
    expect(centroDelMapa("worker", { ubicacion: gps }).estado).toBe("referencia");
  });

  it("ignora el local aunque venga (no es del trabajador)", () => {
    expect(centroDelMapa("worker", { ubicacion: null, disponible: null, perfil: null, local }).estado).toBe("amplia");
  });
});

describe("centroDelMapa: comercio", () => {
  it("el local gana aunque comparta ubicación", () => {
    expect(centroDelMapa("employer", { local, ubicacion: gps })).toMatchObject({ desde: "local", centro: local });
  });

  it("con el local cargado no espera al GPS", () => {
    expect(centroDelMapa("employer", { local, ubicacion: undefined }).estado).toBe("referencia");
  });

  it("sin local, su ubicación actual", () => {
    expect(centroDelMapa("employer", { local: null, ubicacion: gps })).toMatchObject({ desde: "ubicacion", centro: gps });
  });

  it("sin local ni ubicación, vista amplia de CABA sin punto", () => {
    expect(centroDelMapa("employer", { local: null, ubicacion: null })).toMatchObject({ estado: "amplia", conPunto: false, centro: CENTRO_CABA });
  });

  it("espera mientras no se sabe si tiene local", () => {
    expect(centroDelMapa("employer", { local: undefined, ubicacion: gps }).estado).toBe("esperando");
  });

  it("sin local, espera al GPS", () => {
    expect(centroDelMapa("employer", { local: null, ubicacion: undefined }).estado).toBe("esperando");
  });

  it("ignora la zona de perfil y «Disponible ahora»", () => {
    expect(centroDelMapa("employer", { local: null, ubicacion: null, perfil, disponible }).estado).toBe("amplia");
  });
});

describe("centroDelMapa: admin", () => {
  it("su ubicación actual", () => {
    expect(centroDelMapa("admin", { ubicacion: gps })).toMatchObject({ desde: "ubicacion" });
  });
  it("sin ubicación, vista amplia", () => {
    expect(centroDelMapa("admin", { ubicacion: null }).estado).toBe("amplia");
  });
  it("espera al GPS", () => {
    expect(centroDelMapa("admin", {}).estado).toBe("esperando");
  });
});

describe("centroDelMapa: datos rotos", () => {
  it("una coordenada no numérica cuenta como que no hay", () => {
    expect(centroDelMapa("worker", { ubicacion: [NaN, -58.4], disponible: null, perfil }).desde).toBe("perfil");
  });
  it("nunca devuelve el centro de CABA como referencia", () => {
    for (const rol of ["worker", "employer", "admin"] as const) {
      const v = centroDelMapa(rol, { ubicacion: null, disponible: null, perfil: null, local: null });
      expect(v.conPunto).toBe(false);
      expect(origenDeLaVista(v)).toBeNull();
    }
  });
});

describe("fuenteDe", () => {
  it("undefined es «todavía no se sabe»", () => expect(fuenteDe(undefined)).toBeUndefined());
  it("null o sin coordenadas es «no hay»", () => {
    expect(fuenteDe(null)).toBeNull();
    expect(fuenteDe({ latitude: null, longitude: -58 })).toBeNull();
  });
  it("con coordenadas, el par", () => expect(fuenteDe({ latitude: -34.6, longitude: -58.4 })).toEqual([-34.6, -58.4]));
});

describe("origenDeLaVista", () => {
  it("sólo una referencia real mide distancias", () => {
    expect(origenDeLaVista(centroDelMapa("worker", { ubicacion: gps }))).toEqual(gps);
    expect(origenDeLaVista(centroDelMapa("worker", {}))).toBeNull();
  });
});

describe("puntosDelEncuadre", () => {
  const resultados = [
    { latitude: -34.598, longitude: -58.41 }, // ~0,9 km del GPS
    { latitude: -34.61, longitude: -58.41 }, // ~2,2 km
    { latitude: -31.42, longitude: -64.18 }, // Córdoba: fuera del encuadre
    { latitude: null, longitude: null },
  ];

  it("con referencia: la referencia y los más cercanos", () => {
    const v = centroDelMapa("worker", { ubicacion: gps });
    expect(puntosDelEncuadre(v, resultados)).toEqual([gps, [-34.598, -58.41], [-34.61, -58.41]]);
  });

  it("«Buscar personas» pide todos: entran los cuatro y el de 25 km, no sólo los tres más cercanos", () => {
    // Lo segundo lo encontró el revisor: la búsqueda admite hasta 100 km de
    // radio, y con el corte de 15 km un círculo a 25 km quedaba fuera.
    const v = centroDelMapa("worker", { ubicacion: gps });
    const cinco = [
      { latitude: -34.598, longitude: -58.41 },
      { latitude: -34.61, longitude: -58.41 },
      { latitude: -34.62, longitude: -58.41 },
      { latitude: -34.63, longitude: -58.41 },
      { latitude: -34.815, longitude: -58.41 }, // ~25 km
    ];
    expect(puntosDelEncuadre(v, cinco)).toHaveLength(4); // la referencia y tres
    expect(puntosDelEncuadre(v, cinco, { todos: true })).toEqual([
      gps,
      [-34.598, -58.41],
      [-34.61, -58.41],
      [-34.62, -58.41],
      [-34.63, -58.41],
      [-34.815, -58.41],
    ]);
  });

  it("en la vista amplia, pedir todos no encuadra el país: sigue el corte de 15 km", () => {
    const v = centroDelMapa("admin", { ubicacion: null });
    const puntos = puntosDelEncuadre(v, resultados, { todos: true });
    expect(puntos).toHaveLength(2);
    expect(puntos).not.toContainEqual([-31.42, -64.18]);
  });

  it("en la vista amplia: los más cercanos al centro de CABA, sin punto propio", () => {
    const v = centroDelMapa("admin", { ubicacion: null });
    const puntos = puntosDelEncuadre(v, resultados);
    expect(puntos).not.toContainEqual(CENTRO_CABA);
    expect(puntos).toHaveLength(2);
  });

  it("esperando no encuadra nada", () => {
    expect(puntosDelEncuadre(centroDelMapa("worker", {}), resultados)).toEqual([]);
  });

  it("sin resultados cerca no encuadra", () => {
    const v = centroDelMapa("worker", { ubicacion: gps });
    expect(puntosDelEncuadre(v, [{ latitude: -31.42, longitude: -64.18 }])).toEqual([]);
  });
});
