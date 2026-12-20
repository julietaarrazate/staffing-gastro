import { describe, expect, it } from "vitest";
import {
  ENTORNO_INICIAL,
  detectarPlataforma,
  estadoDeCapacidad,
  sePuedeUsar,
  textoDeCapacidad,
  type Entorno,
} from "./capacidades";

const compu: Entorno = { ...ENTORNO_INICIAL };
const iphoneSafari: Entorno = { ...compu, plataforma: "iphone", soportaAvisos: false };
const entorno = (parcial: Partial<Entorno>): Entorno => ({ ...compu, ...parcial });

describe("detectarPlataforma", () => {
  it.each([
    ["Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X)", false, "iphone"],
    ["Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7)", true, "iphone"], // iPadOS
    ["Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7)", false, "compu"],
    ["Mozilla/5.0 (Linux; Android 14; Pixel 8) Chrome/120", true, "android"],
    ["Mozilla/5.0 (X11; Linux x86_64) Firefox/121", false, "compu"],
  ] as const)("%s -> %s", (ua, tactil, esperado) => {
    expect(detectarPlataforma(ua, tactil)).toBe(esperado);
  });
});

describe("micrófono", () => {
  it("Chrome sin permiso decidido: pendiente (el botón anda y pide permiso)", () => {
    expect(estadoDeCapacidad("microfono", entorno({ permisoMicrofono: "prompt" }))).toBe("pendiente");
    expect(estadoDeCapacidad("microfono", entorno({ permisoMicrofono: null }))).toBe("pendiente");
  });
  it("con permiso: disponible", () => {
    expect(estadoDeCapacidad("microfono", entorno({ permisoMicrofono: "granted" }))).toBe("disponible");
  });
  it("bloqueado: denegado", () => {
    expect(estadoDeCapacidad("microfono", entorno({ permisoMicrofono: "denied" }))).toBe("denegado");
  });
  it("Firefox: el navegador no lo soporta", () => {
    expect(estadoDeCapacidad("microfono", entorno({ soportaDictado: false }))).toBe("sin_soporte");
  });
  it("sin internet: sin conexión", () => {
    expect(estadoDeCapacidad("microfono", entorno({ enLinea: false }))).toBe("sin_conexion");
  });
  it("sin soporte gana sobre sin conexión (no se arregla volviendo a conectar)", () => {
    expect(estadoDeCapacidad("microfono", entorno({ soportaDictado: false, enLinea: false }))).toBe("sin_soporte");
  });
});

describe("avisos", () => {
  it("permiso por decidir: pendiente; dado: disponible; bloqueado: denegado", () => {
    expect(estadoDeCapacidad("avisos", entorno({ permisoAvisos: "default" }))).toBe("pendiente");
    expect(estadoDeCapacidad("avisos", entorno({ permisoAvisos: "granted" }))).toBe("disponible");
    expect(estadoDeCapacidad("avisos", entorno({ permisoAvisos: "denied" }))).toBe("denegado");
  });
  it("iPhone en Safari sin la app instalada: hay que instalarla", () => {
    expect(estadoDeCapacidad("avisos", iphoneSafari)).toBe("instalar");
  });
  it("iPad (se presenta como Mac táctil) cuenta como iPhone", () => {
    const plataforma = detectarPlataforma("Mozilla/5.0 (Macintosh; Intel Mac OS X)", true);
    expect(estadoDeCapacidad("avisos", entorno({ plataforma, soportaAvisos: false }))).toBe("instalar");
  });
  it("iPhone con la app instalada pero sin push: iOS viejo, no soportado", () => {
    expect(estadoDeCapacidad("avisos", { ...iphoneSafari, instalada: true })).toBe("sin_soporte");
  });
  it("iPhone con la app instalada y push: se puede activar", () => {
    expect(
      estadoDeCapacidad("avisos", { ...iphoneSafari, instalada: true, soportaAvisos: true, permisoAvisos: "default" }),
    ).toBe("pendiente");
  });
  it("compu sin push: no soportado", () => {
    expect(estadoDeCapacidad("avisos", entorno({ soportaAvisos: false }))).toBe("sin_soporte");
  });
  it("sin internet: sin conexión", () => {
    expect(estadoDeCapacidad("avisos", entorno({ enLinea: false }))).toBe("sin_conexion");
  });
});

describe("textoDeCapacidad", () => {
  it("no dice nada si anda", () => {
    expect(textoDeCapacidad("microfono", "pendiente", "compu", false)).toBeNull();
    expect(textoDeCapacidad("avisos", "disponible", "android", false)).toBeNull();
  });
  it("micrófono sin soporte propone escribir o Chrome (Safari en iPhone)", () => {
    expect(textoDeCapacidad("microfono", "sin_soporte", "compu", false)?.cuerpo).toBe(
      "Tu navegador no permite dictar; escribilo o probá con Chrome.",
    );
    expect(textoDeCapacidad("microfono", "sin_soporte", "iphone", false)?.cuerpo).toMatch(/probá con Safari/);
  });
  it.each([
    ["compu", false, /candado.*Micrófono/],
    ["android", true, /Información de la app.*Permisos.*Micrófono/],
    ["iphone", false, /Ajustes del iPhone.*Safari.*Micrófono/],
    ["iphone", true, /Ajustes del iPhone.*Oído.*Micrófono/],
  ] as const)("micrófono denegado en %s (instalada: %s) dice cómo habilitarlo", (plataforma, instalada, re) => {
    const t = textoDeCapacidad("microfono", "denegado", plataforma, instalada, "escribí el pedido")?.cuerpo ?? "";
    expect(t).toMatch(/No tenemos permiso para usar el micrófono/);
    expect(t).toMatch(re);
    expect(t).toMatch(/escribí el pedido/);
  });
  it("micrófono sin conexión", () => {
    expect(textoDeCapacidad("microfono", "sin_conexion", "compu", false)?.cuerpo).toMatch(/Sin internet.*Escribilo/);
  });
  it("avisos: iPhone sin instalar explica Compartir → Agregar a inicio", () => {
    const t = textoDeCapacidad("avisos", "instalar", "iphone", false);
    expect(t?.titulo).toBe("Instalá la app para recibir avisos.");
    expect(t?.cuerpo).toMatch(/Safari.*Compartir.*Agregar a inicio/);
  });
  it("avisos bloqueados: dice cómo desbloquear según dónde esté", () => {
    expect(textoDeCapacidad("avisos", "denegado", "iphone", true)?.cuerpo).toMatch(/Ajustes del iPhone.*Notificaciones/);
    expect(textoDeCapacidad("avisos", "denegado", "android", true)?.cuerpo).toMatch(/Información de la app/);
    expect(textoDeCapacidad("avisos", "denegado", "compu", false)?.cuerpo).toMatch(/candado/);
  });
  it("avisos sin soporte: iOS viejo o navegador sin avisos", () => {
    expect(textoDeCapacidad("avisos", "sin_soporte", "iphone", true)?.cuerpo).toMatch(/iOS 16\.4/);
    expect(textoDeCapacidad("avisos", "sin_soporte", "compu", false)?.cuerpo).toMatch(/Chrome/);
  });
  it("ningún texto usa jerga", () => {
    for (const cap of ["microfono", "avisos"] as const)
      for (const est of ["denegado", "sin_soporte", "instalar", "sin_conexion"] as const) {
        const t = textoDeCapacidad(cap, est, "iphone", false);
        expect(`${t?.titulo ?? ""} ${t?.cuerpo ?? ""}`).not.toMatch(/\bpush\b|PWA|permiso denegado/i);
      }
  });
});

describe("sePuedeUsar", () => {
  it("sólo disponible y pendiente", () => {
    expect(["disponible", "pendiente"].every((e) => sePuedeUsar(e as never))).toBe(true);
    expect(["denegado", "sin_soporte", "instalar", "sin_conexion"].some((e) => sePuedeUsar(e as never))).toBe(false);
  });
});
