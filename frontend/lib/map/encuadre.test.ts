import { describe, expect, it } from "vitest";
import { turnosParaEncuadrar } from "./encuadre";

const persona: [number, number] = [-34.588, -58.43];

describe("turnosParaEncuadrar", () => {
  it("devuelve los tres más cercanos, del más cerca al más lejos", () => {
    const shifts = [
      { latitude: -34.62, longitude: -58.43 }, // ~3,6 km
      { latitude: -34.598, longitude: -58.43 }, // ~1,1 km
      { latitude: -34.64, longitude: -58.43 }, // ~5,8 km
      { latitude: -34.608, longitude: -58.43 }, // ~2,2 km
    ];
    expect(turnosParaEncuadrar(shifts, persona)).toEqual([
      [-34.598, -58.43],
      [-34.608, -58.43],
      [-34.62, -58.43],
    ]);
  });

  it("sin corte de distancia entran también los de más de 15 km", () => {
    const shifts = [
      { latitude: -34.598, longitude: -58.43 },
      { latitude: -34.8, longitude: -58.43 }, // ~23 km
      { latitude: null, longitude: null },
    ];
    expect(turnosParaEncuadrar(shifts, persona, { cuantos: Infinity, radioKm: Infinity })).toEqual([
      [-34.598, -58.43],
      [-34.8, -58.43],
    ]);
  });

  it("si se piden todos, entran todos los que están a 15 km o menos", () => {
    const shifts = [
      { latitude: -34.62, longitude: -58.43 },
      { latitude: -34.598, longitude: -58.43 },
      { latitude: -34.64, longitude: -58.43 },
      { latitude: -34.608, longitude: -58.43 },
      { latitude: -34.8, longitude: -58.43 }, // ~23 km: afuera igual
    ];
    expect(turnosParaEncuadrar(shifts, persona, { cuantos: Infinity })).toEqual([
      [-34.598, -58.43],
      [-34.608, -58.43],
      [-34.62, -58.43],
      [-34.64, -58.43],
    ]);
  });

  it("deja afuera los turnos sin ubicación y los de más de 15 km", () => {
    const shifts = [
      { latitude: null, longitude: null },
      { latitude: -34.8, longitude: -58.43 }, // ~23 km
    ];
    expect(turnosParaEncuadrar(shifts, persona)).toEqual([]);
  });
});
