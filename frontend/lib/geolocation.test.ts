import { afterEach, describe, expect, it, vi } from "vitest";
import { getCurrentPosition } from "./geolocation";

// Repaso de geolocalización, 2026-12-28 (GEO2): cualquier falla del GPS decía
// «Activá los permisos», también con el permiso dado y el teléfono sin señal
// bajo techo, y no se probaba una segunda vez.

type Exito = (p: { coords: { latitude: number; longitude: number; accuracy: number } }) => void;
type Falla = (e: { code: number }) => void;
type Intento = { ok?: [number, number]; errorM?: number; falla?: number };

function ponerGps(intentos: Intento[]) {
  const pedidos: PositionOptions[] = [];
  const getCurrentPositionFalso = (exito: Exito, falla: Falla, opciones: PositionOptions) => {
    const intento = intentos[pedidos.length];
    pedidos.push(opciones);
    if (intento?.ok) {
      exito({
        coords: { latitude: intento.ok[0], longitude: intento.ok[1], accuracy: intento.errorM ?? 15 },
      });
    }
    else falla({ code: intento?.falla ?? 2 });
  };
  vi.stubGlobal("navigator", { geolocation: { getCurrentPosition: getCurrentPositionFalso } });
  return pedidos;
}

afterEach(() => vi.unstubAllGlobals());

describe("getCurrentPosition", () => {
  it("con el GPS andando entrega la posición al primer intento, con precisión alta", async () => {
    const pedidos = ponerGps([{ ok: [-34.58, -58.43] }]);
    await expect(getCurrentPosition()).resolves.toEqual({ latitude: -34.58, longitude: -58.43, accuracy: 15 });
    expect(pedidos).toHaveLength(1);
    expect(pedidos[0].enableHighAccuracy).toBe(true);
  });

  it("con el permiso negado lo dice y no insiste", async () => {
    const pedidos = ponerGps([{ falla: 1 }]);
    await expect(getCurrentPosition()).rejects.toThrow("Activá los permisos de ubicación");
    expect(pedidos).toHaveLength(1);
  });

  it("sin señal prueba una segunda vez, sin exigir precisión alta y aceptando una posición de hace un minuto", async () => {
    const pedidos = ponerGps([{ falla: 2 }, { ok: [-34.58, -58.43] }]);
    await expect(getCurrentPosition()).resolves.toEqual({ latitude: -34.58, longitude: -58.43, accuracy: 15 });
    expect(pedidos).toHaveLength(2);
    expect(pedidos[1].enableHighAccuracy).toBe(false);
    expect(pedidos[1].maximumAge).toBe(60_000);
  });

  it("si se agota el tiempo también prueba una segunda vez", async () => {
    const pedidos = ponerGps([{ falla: 3 }, { ok: [-34.58, -58.43] }]);
    await expect(getCurrentPosition()).resolves.toEqual({ latitude: -34.58, longitude: -58.43, accuracy: 15 });
    expect(pedidos).toHaveLength(2);
  });

  it("si tampoco la segunda vez, no le echa la culpa a los permisos", async () => {
    ponerGps([{ falla: 3 }, { falla: 2 }]);
    const error = await getCurrentPosition().catch((e: Error) => e);
    expect(error).toBeInstanceOf(Error);
    expect((error as Error).message).toBe(
      "No encontramos tu ubicación. Probá de nuevo cerca de una ventana o al aire libre."
    );
  });

  it("la segunda vez no acepta una posición con más de 200 metros de error (la de una antena sola)", async () => {
    ponerGps([{ falla: 2 }, { ok: [-34.58, -58.43], errorM: 900 }]);
    await expect(getCurrentPosition()).rejects.toThrow("No encontramos tu ubicación");
  });

  it("la segunda vez acepta la posición por wifi, con 60 metros de error", async () => {
    ponerGps([{ falla: 2 }, { ok: [-34.58, -58.43], errorM: 60 }]);
    await expect(getCurrentPosition()).resolves.toEqual({ latitude: -34.58, longitude: -58.43, accuracy: 60 });
  });

  it("entrega el error que informa el teléfono, en metros enteros (se suma al radio de la llegada)", async () => {
    ponerGps([{ ok: [-34.58, -58.43], errorM: 47.6 }]);
    await expect(getCurrentPosition()).resolves.toEqual({ latitude: -34.58, longitude: -58.43, accuracy: 48 });
  });

  it("si el teléfono no informa el error, la posición va sin él", async () => {
    ponerGps([{ ok: [-34.58, -58.43], errorM: Number.NaN }]);
    await expect(getCurrentPosition()).resolves.toEqual({ latitude: -34.58, longitude: -58.43 });
  });

  it("la primera vez la posición vale con el error que traiga, como hasta ahora (una compu no tiene GPS)", async () => {
    const pedidos = ponerGps([{ ok: [-34.58, -58.43], errorM: 1500 }]);
    await expect(getCurrentPosition()).resolves.toEqual({ latitude: -34.58, longitude: -58.43, accuracy: 1500 });
    expect(pedidos).toHaveLength(1);
  });

  it("si el permiso se niega en la segunda vez, dice lo de los permisos", async () => {
    ponerGps([{ falla: 2 }, { falla: 1 }]);
    await expect(getCurrentPosition()).rejects.toThrow("Activá los permisos de ubicación");
  });

  it("sin geolocalización en el navegador lo dice", async () => {
    vi.stubGlobal("navigator", {});
    await expect(getCurrentPosition()).rejects.toThrow("Tu navegador no soporta geolocalización");
  });
});
