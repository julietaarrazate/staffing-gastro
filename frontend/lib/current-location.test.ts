import { describe, expect, it } from "vitest";
import type { Shift } from "@/lib/types";
import { availableNowOrigin, NEARBY_RADIUS_KM, nearbyOnly, originFor, sortByDistance } from "./current-location";

const ORIGIN: [number, number] = [-34.5875, -58.4257]; // Palermo

function shift(id: string, urgent: boolean, latitude: number | null, longitude: number | null): Shift {
  return { id, urgent, latitude, longitude } as Shift;
}

describe("sortByDistance", () => {
  it("un turno urgente lejos va antes que uno común y cercano (F1, no pierde la urgencia)", () => {
    const cercanoComun = shift("cerca", false, -34.588, -58.426); // a metros del origen
    const lejosUrgente = shift("lejos", true, -34.7, -58.5); // varios km

    const sorted = sortByDistance([cercanoComun, lejosUrgente], ORIGIN);
    expect(sorted.map((s) => s.id)).toEqual(["lejos", "cerca"]);
  });

  it("entre turnos de la misma urgencia, desempata por distancia", () => {
    const lejos = shift("lejos", true, -34.7, -58.5);
    const cerca = shift("cerca", true, -34.588, -58.426);

    const sorted = sortByDistance([lejos, cerca], ORIGIN);
    expect(sorted.map((s) => s.id)).toEqual(["cerca", "lejos"]);
  });

  it("sin origen, igual respeta la urgencia (no se puede ordenar por distancia)", () => {
    const comun = shift("comun", false, null, null);
    const urgente = shift("urgente", true, null, null);

    const sorted = sortByDistance([comun, urgente], null);
    expect(sorted.map((s) => s.id)).toEqual(["urgente", "comun"]);
  });

  it("sin coordenadas, un turno queda al final de su propio grupo de urgencia", () => {
    const sinUbicacion = shift("sin-ubicacion", false, null, null);
    const conUbicacion = shift("con-ubicacion", false, -34.6, -58.45);

    const sorted = sortByDistance([sinUbicacion, conUbicacion], ORIGIN);
    expect(sorted.map((s) => s.id)).toEqual(["con-ubicacion", "sin-ubicacion"]);
  });
});

describe("nearbyOnly", () => {
  const CORDOBA: [number, number] = [-31.4201, -64.1888]; // a ~650 km de Palermo
  // Un grado de latitud son ~111 km.
  const northOf = (km: number): [number, number] => [ORIGIN[0] + km / 111.19, ORIGIN[1]];

  it("«Cerca tuyo» no muestra un turno de otra provincia", () => {
    const cerca = shift("cerca", false, -34.588, -58.426);
    const otraProvincia = shift("cordoba", true, CORDOBA[0], CORDOBA[1]);

    expect(nearbyOnly([otraProvincia, cerca], ORIGIN).map((s) => s.id)).toEqual(["cerca"]);
  });

  it("el radio por defecto es el del feed: 40 km, con el borde adentro", () => {
    expect(NEARBY_RADIUS_KM).toBe(40);
    const adentro = shift("a-39", false, ...northOf(39));
    const afuera = shift("a-41", false, ...northOf(41));

    expect(nearbyOnly([adentro, afuera], ORIGIN).map((s) => s.id)).toEqual(["a-39"]);
  });

  it("con un radio pedido (búsqueda del asistente) corta en ese radio", () => {
    const a1 = shift("a-1", false, ...northOf(1));
    const a5 = shift("a-5", false, ...northOf(5));

    expect(nearbyOnly([a1, a5], ORIGIN, 2).map((s) => s.id)).toEqual(["a-1"]);
  });

  it("sin origen no hay con qué medir: no saca nada", () => {
    const lejos = shift("lejos", false, CORDOBA[0], CORDOBA[1]);
    expect(nearbyOnly([lejos], null)).toEqual([lejos]);
  });

  it("un turno sin coordenadas se queda, salvo que se pida lo contrario", () => {
    const sinUbicacion = shift("sin-ubicacion", false, null, null);

    expect(nearbyOnly([sinUbicacion], ORIGIN)).toEqual([sinUbicacion]);
    expect(nearbyOnly([sinUbicacion], ORIGIN, 2, { keepUnlocated: false })).toEqual([]);
  });

  it("no cambia el orden de lo que queda", () => {
    const b = shift("b", false, ...northOf(3));
    const a = shift("a", true, ...northOf(8));

    expect(nearbyOnly([b, a], ORIGIN).map((s) => s.id)).toEqual(["b", "a"]);
  });
});

describe("originFor (ADR-0043)", () => {
  const PERFIL = { latitude: -34.5875, longitude: -58.4257 }; // Palermo
  const CHACARITA: [number, number] = [-34.5885, -58.4545];
  const ACA = { latitude: -34.6, longitude: -58.38, takenAt: 0 };

  it("sin nada más, mide desde la zona del perfil", () => {
    expect(originFor(null, PERFIL)).toEqual([PERFIL.latitude, PERFIL.longitude]);
  });

  it("con «Disponible ahora» vigente mide desde esa posición, no desde el perfil", () => {
    expect(originFor(null, PERFIL, CHACARITA)).toEqual(CHACARITA);
  });

  it("«Estoy acá» manda sobre las otras dos", () => {
    expect(originFor(ACA, PERFIL, CHACARITA)).toEqual([ACA.latitude, ACA.longitude]);
  });

  it("sin ninguna de las tres no hay origen", () => {
    expect(originFor(null, { latitude: null, longitude: null })).toBeNull();
  });
});

describe("availableNowOrigin", () => {
  it("da la posición sólo mientras está prendido", () => {
    expect(availableNowOrigin({ active: true, latitude: -34.6, longitude: -58.45 })).toEqual([-34.6, -58.45]);
    expect(availableNowOrigin({ active: false, latitude: -34.6, longitude: -58.45 })).toBeNull();
  });

  it("sin posición (respuesta de un servidor anterior) no inventa un origen", () => {
    expect(availableNowOrigin({ active: true })).toBeNull();
    expect(availableNowOrigin(null)).toBeNull();
  });
});
