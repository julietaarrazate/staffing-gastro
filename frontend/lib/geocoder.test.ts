import { afterEach, describe, expect, it, vi } from "vitest";
import {
  MAX_RESULTADOS,
  GeocoderError,
  barrioDeCaba,
  calleYAltura,
  esDeCaba,
  resultadosDeCaba,
  searchAddress,
} from "./geocoder";

const CABA = { state: "Ciudad Autónoma de Buenos Aires", "ISO3166-2-lvl4": "AR-C" };

function dato(over: Record<string, unknown> = {}, address: Record<string, unknown> = {}) {
  return {
    display_name: "1810, Thames, Palermo, Comuna 14, Buenos Aires, Argentina",
    lat: "-34.5871",
    lon: "-58.4279",
    address: { road: "Thames", house_number: "1810", suburb: "Palermo", ...CABA, ...address },
    ...over,
  };
}

describe("calleYAltura", () => {
  it("arma «Calle 1234» con los campos estructurados, sin el barrio", () => {
    expect(
      calleYAltura("1234, Av. Corrientes, San Nicolás, Comuna 1, Buenos Aires, Argentina", {
        road: "Avenida Corrientes",
        house_number: "1234",
        suburb: "San Nicolás",
      })
    ).toBe("Avenida Corrientes 1234");
  });

  it("sin altura devuelve sólo la calle", () => {
    expect(calleYAltura("x", { road: "Defensa" })).toBe("Defensa");
  });

  it("sin calle estructurada cae al primer tramo de display_name", () => {
    expect(calleYAltura("Plaza Serrano, Palermo, Buenos Aires", {})).toBe("Plaza Serrano");
    expect(calleYAltura(undefined)).toBe("");
  });
});

describe("esDeCaba", () => {
  it("manda el código de la jurisdicción", () => {
    expect(esDeCaba({ "ISO3166-2-lvl4": "AR-C" })).toBe(true);
    // Avellaneda entra en el rectángulo del pedido, pero es provincia.
    expect(esDeCaba({ "ISO3166-2-lvl4": "AR-B", state: "Buenos Aires" })).toBe(false);
  });

  it("sin código, mira el nombre; sin datos, no es", () => {
    expect(esDeCaba({ state: "Ciudad Autónoma de Buenos Aires" })).toBe(true);
    expect(esDeCaba({ state: "Buenos Aires" })).toBe(false);
    expect(esDeCaba(undefined)).toBe(false);
  });
});

describe("barrioDeCaba", () => {
  it("usa el barrio que nombra el servicio, como lo guarda la app", () => {
    expect(barrioDeCaba({ suburb: "Palermo" }, -34.5871, -58.4279)).toBe("Palermo, CABA");
    // Con otra tilde o mayúsculas sigue siendo el mismo barrio de la lista.
    expect(barrioDeCaba({ suburb: "nuñez" }, -34.545, -58.46)).toBe("Núñez, CABA");
  });

  it("un sub-barrio que no está en la lista no gana: sigue buscando", () => {
    expect(
      barrioDeCaba({ neighbourhood: "Palermo Soho", suburb: "Palermo" }, -34.5871, -58.4279)
    ).toBe("Palermo, CABA");
  });

  it("si no reconoce el barrio, la comuna", () => {
    expect(
      barrioDeCaba({ suburb: "Barrio Parque", city_district: "Comuna 14" }, -34.58, -58.41)
    ).toBe("Comuna 14, CABA");
  });

  it("sin barrio ni comuna, el barrio cuyo centro queda más cerca", () => {
    expect(barrioDeCaba({}, -34.6106, -58.4214)).toBe("Almagro, CABA");
  });
});

describe("resultadosDeCaba", () => {
  it("la calle con su altura arriba y el barrio abajo", () => {
    expect(resultadosDeCaba([dato()])).toEqual([
      { address: "Thames 1810", city: "Palermo, CABA", latitude: -34.5871, longitude: -58.4279 },
    ]);
  });

  it("descarta lo que no es de Capital", () => {
    const afuera = dato({}, { suburb: "Olivos", state: "Buenos Aires", "ISO3166-2-lvl4": "AR-B" });
    expect(resultadosDeCaba([afuera, dato()])).toHaveLength(1);
  });

  it("la misma calle partida en tramos sale una sola vez por barrio", () => {
    const tramo = (lat: string, suburb: string) =>
      dato({ lat }, { house_number: undefined, suburb });
    const encontrados = resultadosDeCaba([
      tramo("-34.58", "Palermo"),
      tramo("-34.59", "Palermo"),
      tramo("-34.60", "Villa Crespo"),
    ]);
    expect(encontrados.map((r) => `${r.address} · ${r.city}`)).toEqual([
      "Thames · Palermo, CABA",
      "Thames · Villa Crespo, CABA",
    ]);
  });

  it(`ofrece como mucho ${MAX_RESULTADOS}`, () => {
    const muchas = Array.from({ length: 8 }, (_, i) => dato({}, { house_number: String(100 + i) }));
    expect(resultadosDeCaba(muchas)).toHaveLength(MAX_RESULTADOS);
  });

  it("una respuesta que no es una lista, o sin coordenadas, no rompe", () => {
    expect(resultadosDeCaba({ error: "x" })).toEqual([]);
    expect(resultadosDeCaba([dato({ lat: undefined })])).toEqual([]);
  });
});

describe("searchAddress", () => {
  afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllGlobals();
  });

  it("con menos de tres letras no sale ningún pedido", async () => {
    const fetchMock = vi.fn();
    vi.stubGlobal("fetch", fetchMock);
    expect(await searchAddress("Th")).toEqual([]);
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("busca sólo dentro de Capital", async () => {
    vi.useFakeTimers();
    const fetchMock = vi.fn().mockResolvedValue({ ok: true, json: async () => [dato()] });
    vi.stubGlobal("fetch", fetchMock);

    const pedido = searchAddress("Thames 1810");
    await vi.advanceTimersByTimeAsync(1200);
    const encontrados = await pedido;

    expect(encontrados).toHaveLength(1);
    const url = new URL(fetchMock.mock.calls[0][0] as string);
    expect(url.searchParams.get("q")).toBe("Thames 1810");
    expect(url.searchParams.get("bounded")).toBe("1");
    expect(url.searchParams.get("viewbox")).toBe("-58.5400,-34.5200,-58.3300,-34.7100");
    expect(url.searchParams.get("countrycodes")).toBe("ar");
  });

  it("si el servicio no contesta a tiempo, corta y avisa", async () => {
    vi.useFakeTimers();
    const fetchMock = vi.fn(
      (_url: string, init: { signal: AbortSignal }) =>
        new Promise((_resolve, reject) => {
          init.signal.addEventListener("abort", () =>
            reject(new DOMException("Aborted", "AbortError"))
          );
        })
    );
    vi.stubGlobal("fetch", fetchMock);

    const pedido = searchAddress("Thames 1810");
    const espera = expect(pedido).rejects.toBeInstanceOf(GeocoderError);
    await vi.advanceTimersByTimeAsync(10_000);
    await espera;
  });
});
