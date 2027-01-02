import { describe, expect, it } from "vitest";
import {
  barrioDe,
  cambioElLugar,
  cuantosEsperan,
  cuentaPorEstado,
  enlaceDeBusqueda,
  faltaParaGuardar,
  localesValidadosDe,
  lugarRevisado,
  motivoSirve,
  resumenDeLocales,
  cuantosEsperanLaConstancia,
  loQueFaltaDeLaConstancia,
} from "./locales";

const lugar = { address: "Thames 1810", city: "Palermo, CABA", latitude: -34.587, longitude: -58.43 };

describe("resumen de los locales", () => {
  it("con uno solo dice su estado", () => {
    expect(resumenDeLocales([{ status: "en_revision" }])).toBe("En revisión");
  });
  it("con varios cuenta por estado, sin los ceros", () => {
    expect(resumenDeLocales([{ status: "en_revision" }, { status: "validado" }, { status: "validado" }])).toBe(
      "2 validados · 1 en revisión"
    );
    expect(resumenDeLocales([{ status: "validado" }, { status: "rechazado" }])).toBe("1 validado · 1 rechazado");
    expect(cuentaPorEstado([{ status: "validado" }]).map((c) => c.estado)).toEqual(["validado"]);
  });
  it("sin ninguno lo dice", () => {
    expect(resumenDeLocales([])).toBe("Todavía no cargaste ninguno");
  });
});

describe("el lugar", () => {
  it("las mayúsculas y unos metros no son otro lugar", () => {
    expect(cambioElLugar(lugar, { ...lugar, address: " thames  1810 ", latitude: -34.5871 })).toBe(false);
  });
  it("otra dirección o un punto lejos sí", () => {
    expect(cambioElLugar(lugar, { ...lugar, address: "Thames 1820" })).toBe(true);
    expect(cambioElLugar(lugar, { ...lugar, latitude: -34.589 })).toBe(true);
  });
  it("dice qué falta para guardar", () => {
    expect(faltaParaGuardar("Palermo", {})).toBe("Buscá la dirección y elegila");
    expect(faltaParaGuardar("Palermo", { ...lugar, address: " " })).toBe("Falta la dirección");
    expect(faltaParaGuardar("Palermo", { ...lugar, city: "" })).toBe("Falta el barrio");
    expect(faltaParaGuardar("  ", lugar)).toBe("Ponele un nombre al local");
    expect(faltaParaGuardar("Palermo", lugar)).toBeNull();
    expect(barrioDe("Palermo, CABA")).toBe("Palermo");
  });
});

describe("la cola de administración", () => {
  it("manda sólo el lugar que se mostró", () => {
    expect(lugarRevisado({ ...lugar, name: "x" } as typeof lugar)).toEqual(lugar);
  });
  it("arma el enlace al mapa codificado", () => {
    expect(enlaceDeBusqueda({ company_name: "La Esquina & Co", address: "Conde 1002", city: "CABA" })).toBe(
      "https://www.google.com/maps/search/?api=1&query=La%20Esquina%20%26%20Co%2C%20Conde%201002%2C%20CABA"
    );
  });
  it("habla en singular y plural", () => {
    expect([0, 1, 3].map(localesValidadosDe)).toEqual([
      "Es su primer local",
      "Ya tiene 1 local validado",
      "Ya tiene 3 locales validados",
    ]);
    expect([cuantosEsperan(1), cuantosEsperan(2)]).toEqual(["1 local espera", "2 locales esperan"]);
    expect([motivoSirve(" no "), motivoSirve("mal")]).toEqual([false, true]);
  });
});

describe("lo que le falta al comercio", () => {
  it("dice qué pasa con la constancia, y nada si ya está verificada", () => {
    expect(loQueFaltaDeLaConstancia("verificada")).toBeNull();
    expect(loQueFaltaDeLaConstancia("pendiente")).toBe("Estamos revisando tu constancia");
    for (const estado of [undefined, "no_presentada", "rechazada", "expirada"]) {
      expect(loQueFaltaDeLaConstancia(estado)).toBe("Falta subir tu constancia");
    }
  });

  it("cuenta los que esperan en singular y plural", () => {
    expect(cuantosEsperanLaConstancia(1)).toBe("1 espera la constancia");
    expect(cuantosEsperanLaConstancia(2)).toBe("2 esperan la constancia");
  });
});
