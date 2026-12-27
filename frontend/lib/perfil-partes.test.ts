import { describe, expect, it } from "vitest";
import type { WorkerProfile } from "@/lib/types";
import {
  PARTES,
  abrirBorrador,
  cambiosDe,
  despuesDeGuardar,
  renglonDe,
  valoresDe,
  yaGuardado,
} from "./perfil-partes";

function perfil(extra: Partial<WorkerProfile> = {}): WorkerProfile {
  return {
    city: "Palermo, CABA",
    latitude: -34.58,
    longitude: -58.43,
    bio: "Seis años en salón y barra.",
    skills: ["mozo"],
    years_experience: 4,
    languages: ["Español", "Inglés"],
    certifications: ["Manipulación de alimentos"],
    cv_file: null,
    cv_url: null,
    cv_filename: null,
    is_available: true,
    ...extra,
  } as WorkerProfile;
}

describe("el renglón de cada parte", () => {
  it("dice lo que está cargado con palabras", () => {
    const p = perfil();
    expect(renglonDe("zona", p)).toEqual({ texto: "Palermo, CABA", falta: false });
    expect(renglonDe("oficio", p).texto).toBe("Mozo/a · 4 años");
    expect(renglonDe("sobre", p).texto).toBe("Seis años en salón y barra.");
    expect(renglonDe("idiomas", p).texto).toBe("Español, Inglés · Manipulación de alimentos");
  });

  it("el oficio nombra uno o dos puestos y cuenta las habilidades desde tres", () => {
    expect(renglonDe("oficio", perfil({ skills: ["mozo", "bartender"] })).texto).toBe(
      "Mozo/a y Bartender · 4 años"
    );
    const seis = perfil({ skills: ["mozo", "bartender", "cajero", "runner", "barista", "bachero"] });
    expect(renglonDe("oficio", seis).texto).toBe("Mozo/a · 4 años · 6 habilidades");
    expect(renglonDe("oficio", perfil({ years_experience: 1 })).texto).toBe("Mozo/a · 1 año");
    // Cero años es «sin cargar»: no se escribe.
    expect(renglonDe("oficio", perfil({ years_experience: 0 })).texto).toBe("Mozo/a");
  });

  it("el CV dice qué hay cargado", () => {
    expect(renglonDe("cv", perfil({ cv_url: "https://x.test/cv", cv_filename: "CV-Vera.pdf" })).texto).toBe(
      "Cargado: CV-Vera.pdf"
    );
    expect(renglonDe("cv", perfil({ cv_url: "https://linkedin.com/in/x" })).texto).toBe("Cargado como link");
  });

  it("sin perfil, todas las partes dicen que faltan", () => {
    for (const parte of PARTES) expect(renglonDe(parte, null).falta).toBe(true);
    expect(renglonDe("cv", null).texto).toBe("Falta tu CV");
    expect(renglonDe("zona", null).texto).toBe("Falta tu zona");
    expect(renglonDe("sobre", perfil({ bio: "   " })).falta).toBe(true);
  });
});

describe("lo escrito en una parte", () => {
  it("sin tocar nada no hay cambios", () => {
    const b = abrirBorrador("oficio", undefined, valoresDe(perfil()));
    expect(cambiosDe(b)).toEqual({});
  });

  it("sólo van los campos que se tocaron", () => {
    const b = abrirBorrador("oficio", undefined, valoresDe(perfil()));
    expect(cambiosDe({ ...b, valores: { ...b.valores, years: "7" } })).toEqual({ years_experience: 7 });
  });

  it("al volver a abrir conserva lo escrito y pone al día lo que no se tocó", () => {
    const b = abrirBorrador("oficio", undefined, valoresDe(perfil()));
    const escrito = { ...b, valores: { ...b.valores, years: "7" } };
    const otraVez = abrirBorrador("oficio", escrito, valoresDe(perfil({ skills: ["cajero"] })));
    expect(otraVez.valores).toEqual({ years: "7", skills: ["cajero"] });
    expect(cambiosDe(otraVez)).toEqual({ years_experience: 7 });
  });

  it("la zona se pone al día entera o nada", () => {
    const b = abrirBorrador("zona", undefined, valoresDe(perfil()));
    const conGps = { ...b, valores: { ...b.valores, latitude: -34.6 } };
    const nueva = valoresDe(perfil({ city: "Rosario, Santa Fe", latitude: -32.9, longitude: -60.6 }));
    expect(abrirBorrador("zona", conGps, nueva).valores).toEqual({
      city: "Palermo, CABA",
      latitude: -34.6,
      longitude: -58.43,
    });
  });
});

describe("después de guardar", () => {
  const enviado = () => {
    const b = abrirBorrador("oficio", undefined, valoresDe(perfil()));
    return { ...b, valores: { ...b.valores, years: "7" } };
  };

  it("un borrador con el mismo contenido (otro objeto) no deja nada", () => {
    expect(despuesDeGuardar(structuredClone(enviado()), enviado())).toBeUndefined();
  });

  it("lo que se siguió escribiendo queda, contado desde lo guardado", () => {
    const e = enviado();
    const seguido = { ...e, valores: { ...e.valores, years: "4" } };
    expect(cambiosDe(despuesDeGuardar(seguido, e))).toEqual({ years_experience: 4 });
  });

  it("reconoce lo que el servidor ya tiene", () => {
    expect(yaGuardado(enviado(), perfil({ years_experience: 7 }))).toBe(true);
    expect(yaGuardado(enviado(), perfil())).toBe(false);
  });
});
