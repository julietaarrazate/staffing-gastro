import { afterEach, describe, expect, it, vi } from "vitest";
import {
  VIGENCIA_MS,
  borrarOrigen,
  capturarOrigen,
  origenDeUrl,
  origenGuardado,
  redDeReferrer,
} from "./origen-alta";

afterEach(() => {
  vi.restoreAllMocks();
  window.localStorage.clear();
});

const AHORA = 1_800_000_000_000;

describe("origenDeUrl", () => {
  it("toma ref, utm_source y utm_campaign y deja lo demás", () => {
    expect(
      origenDeUrl("?ref=grupo-palermo&utm_source=ig&utm_campaign=fundadores&utm_medium=social&x=1")
    ).toEqual({ ref: "grupo-palermo", utm_source: "ig", utm_campaign: "fundadores" });
  });

  it("sin parámetros de origen (o vacíos) no hay origen", () => {
    expect(origenDeUrl("")).toBeNull();
    expect(origenDeUrl("?rol=comercio&plan=basico")).toBeNull();
    expect(origenDeUrl("?ref=%20%20&utm_source=")).toBeNull();
  });

  it("recorta lo que es enorme", () => {
    expect(origenDeUrl(`?ref=${"a".repeat(5000)}`)?.ref).toHaveLength(200);
  });
});

describe("redDeReferrer", () => {
  it.each([
    ["https://t.co/AbC123", "x"],
    ["https://x.com/", "x"],
    ["android-app://com.twitter.android/", "x"],
    ["https://l.instagram.com/?u=https%3A%2F%2Fwww.oido.com.ar", "instagram"],
    ["https://lm.facebook.com/l.php", "facebook"],
    ["https://www.linkedin.com/feed/", "linkedin"],
    ["https://www.google.com/", "google"],
    ["https://www.google.com.ar/", "google"],
    ["android-app://com.google.android.googlequicksearchbox/", "google"],
    ["https://web.whatsapp.com/", "whatsapp"],
    ["android-app://com.instagram.barcelona/", "threads"],
  ])("%s es %s", (referrer, red) => {
    expect(redDeReferrer(referrer)).toBe(red);
  });

  it.each([
    "",
    "no es una dirección",
    "https://www.oido.com.ar/para-comercios",
    // La vuelta de «Continuar con Google» y un mail no son el buscador.
    "https://accounts.google.com/",
    "https://mail.google.com/",
    // Parecidos que no son.
    "https://nox.com/",
    "https://t.co.ejemplo.com/",
    "https://google.ejemplo.com/",
  ])("«%s» no es ninguna red", (referrer) => {
    expect(redDeReferrer(referrer)).toBeNull();
  });
});

describe("la red de entrada", () => {
  it("guarda sólo el nombre de la red, no la dirección", () => {
    capturarOrigen("", "https://l.instagram.com/?u=algo-privado", AHORA);
    expect(origenGuardado(AHORA + 1)).toEqual({ utm_source: "instagram" });
    expect(window.localStorage.getItem("oido_origen_alta")).not.toContain("privado");
  });

  it("no pisa un código ni la primera red; un código sí pisa a la red", () => {
    capturarOrigen("?ref=grupo-palermo", "https://www.facebook.com/", AHORA);
    capturarOrigen("", "https://t.co/a", AHORA + 1);
    expect(origenGuardado(AHORA + 2)).toEqual({ ref: "grupo-palermo" });

    window.localStorage.clear();
    capturarOrigen("", "https://t.co/a", AHORA);
    capturarOrigen("", "https://www.google.com/", AHORA + 1);
    expect(origenGuardado(AHORA + 2)).toEqual({ utm_source: "x" });
    capturarOrigen("?ref=volante", "", AHORA + 3);
    expect(origenGuardado(AHORA + 4)).toEqual({ ref: "volante" });
  });

  it("el código de «Compartir» se guarda con la red, sólo si es la de esa misma entrada", () => {
    capturarOrigen("?ref=compartir", "https://t.co/a", AHORA);
    expect(origenGuardado(AHORA + 1)).toEqual({ utm_source: "x", utm_campaign: "compartir" });

    // Por WhatsApp no se sabe; que otro día busque en Google no lo cambia.
    window.localStorage.clear();
    capturarOrigen("?ref=compartir", "", AHORA);
    capturarOrigen("", "https://www.google.com/", AHORA + 1);
    expect(origenGuardado(AHORA + 2)).toEqual({ ref: "compartir" });
  });

  it("con el origen anterior vencido, vale la red nueva", () => {
    capturarOrigen("?ref=volante", "", AHORA);
    capturarOrigen("", "https://t.co/a", AHORA + VIGENCIA_MS + 1);
    expect(origenGuardado(AHORA + VIGENCIA_MS + 2)).toEqual({ utm_source: "x" });
  });

  it("sin una red conocida no guarda nada", () => {
    capturarOrigen("", "", AHORA);
    capturarOrigen("", "https://ejemplo.com/", AHORA);
    expect(window.localStorage.length).toBe(0);
  });
});

describe("capturar y leer", () => {
  it("guarda el enlace de entrada y lo devuelve mientras está vigente", () => {
    capturarOrigen("?utm_source=ig&utm_campaign=bio", "", AHORA);
    expect(origenGuardado(AHORA + 1000)).toEqual({ utm_source: "ig", utm_campaign: "bio" });
    expect(origenGuardado(AHORA + VIGENCIA_MS)).toEqual({ utm_source: "ig", utm_campaign: "bio" });
  });

  it("gana el último enlace con origen; uno sin origen no borra el anterior", () => {
    capturarOrigen("?ref=volante", "", AHORA);
    capturarOrigen("?ref=grupo-palermo", "", AHORA + 10);
    capturarOrigen("/register?rol=comercio", "", AHORA + 20);
    capturarOrigen("", "", AHORA + 30);
    expect(origenGuardado(AHORA + 40)).toEqual({ ref: "grupo-palermo" });
  });

  it("a los 30 días vence y se borra", () => {
    capturarOrigen("?ref=volante", "", AHORA);
    expect(origenGuardado(AHORA + VIGENCIA_MS + 1)).toBeNull();
    expect(window.localStorage.length).toBe(0);
  });

  it("un valor roto o del futuro se descarta", () => {
    window.localStorage.setItem("oido_origen_alta", "{no es json");
    expect(origenGuardado(AHORA)).toBeNull();
    window.localStorage.setItem("oido_origen_alta", JSON.stringify({ ref: "x", guardado: AHORA + 99 }));
    expect(origenGuardado(AHORA)).toBeNull();
    window.localStorage.setItem("oido_origen_alta", JSON.stringify({ ref: 42, guardado: AHORA }));
    expect(origenGuardado(AHORA)).toBeNull();
  });

  it("borrarOrigen lo saca", () => {
    capturarOrigen("?ref=volante", "", AHORA);
    borrarOrigen();
    expect(origenGuardado(AHORA)).toBeNull();
  });

  it("sin almacenamiento no rompe nada", () => {
    vi.spyOn(Storage.prototype, "setItem").mockImplementation(() => {
      throw new Error("bloqueado");
    });
    vi.spyOn(Storage.prototype, "getItem").mockImplementation(() => {
      throw new Error("bloqueado");
    });
    vi.spyOn(Storage.prototype, "removeItem").mockImplementation(() => {
      throw new Error("bloqueado");
    });
    expect(() => capturarOrigen("?ref=volante", "", AHORA)).not.toThrow();
    expect(() => capturarOrigen("", "https://t.co/a", AHORA)).not.toThrow();
    expect(origenGuardado(AHORA)).toBeNull();
    expect(() => borrarOrigen()).not.toThrow();
  });
});
