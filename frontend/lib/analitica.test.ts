import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { propiedadesPermitidas, sanearRuta, soloLoPermitido } from "./analitica";

/**
 * La medición de uso (ADR-0044) no puede sacar datos personales: estas pruebas
 * fijan el saneo de la ruta, la lista cerrada de propiedades, el flag por
 * ausencia de la clave, a quién no se mide y el tope por carga de página.
 */

describe("sanearRuta", () => {
  it("saca la consulta y el ancla", () => {
    expect(sanearRuta("/restablecer?token=abc123&email=ana@x.com")).toBe("/restablecer");
    expect(sanearRuta("/feed#turno-9")).toBe("/feed");
  });

  it("reemplaza los tramos variables por [id]", () => {
    expect(sanearRuta("/shifts/3f2a9c1e-7b1d-4c55-9a0e-1234567890ab/candidates")).toBe(
      "/shifts/[id]/candidates"
    );
    expect(sanearRuta("/workers/42")).toBe("/workers/[id]");
    expect(sanearRuta("/turno/eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9")).toBe("/turno/[id]");
    expect(sanearRuta("/companies/ana%40mail.com")).toBe("/companies/[id]");
    expect(sanearRuta("/x/" + "a".repeat(40))).toBe("/x/[id]");
  });

  it("deja los nombres de pantalla como están", () => {
    expect(sanearRuta("/")).toBe("/");
    expect(sanearRuta("/shifts/new-event")).toBe("/shifts/new-event");
    expect(sanearRuta("/puestos/ayudante-de-cocina/")).toBe("/puestos/ayudante-de-cocina");
  });

  it("de una dirección completa deja sólo el camino", () => {
    expect(sanearRuta("https://oido.com.ar/my-shifts?x=1")).toBe("/my-shifts");
  });
});

describe("propiedadesPermitidas", () => {
  it("descarta una propiedad que no está en la lista del evento", () => {
    expect(
      propiedadesPermitidas("alta_completada", {
        rol: "worker",
        via: "google",
        email: "ana@mail.com",
        user_id: "3f2a9c1e",
      })
    ).toEqual({ rol: "worker", via: "google" });
  });

  it("descarta un valor que no es de los enumerados", () => {
    expect(propiedadesPermitidas("perfil_completo", { rol: "admin" })).toEqual({});
    expect(propiedadesPermitidas("perfil_completo", { rol: 7 })).toEqual({});
    expect(propiedadesPermitidas("turno_publicado", { origen: "Bar de Ana" })).toEqual({});
  });

  it("un evento que no existe no sale", () => {
    expect(propiedadesPermitidas("$autocapture", {})).toBeNull();
    expect(propiedadesPermitidas("toString", {})).toBeNull();
  });
});

describe("soloLoPermitido (el filtro antes de mandar)", () => {
  it("saca todo lo que PostHog agrega por su cuenta y no está permitido", () => {
    const salida = soloLoPermitido({
      event: "$pageview",
      properties: {
        rol: "employer",
        ruta: "/shifts/[id]/candidates",
        $host: "oido.com.ar",
        $current_url: "https://oido.com.ar/shifts/3f2a9c1e-7b1d-4c55-9a0e-1234567890ab/candidates?tab=2",
        $pathname: "/shifts/3f2a9c1e-7b1d-4c55-9a0e-1234567890ab/candidates",
        $referrer: "https://mail.google.com/mail/u/0/?token=secreto",
        $referring_domain: "mail.google.com",
        title: "Postulantes de Bar de Ana",
        $raw_user_agent: "Mozilla/5.0",
        $screen_width: 390,
        $browser: "Chrome",
        distinct_id: "anon-1",
        nombre: "Ana",
      },
      $set: { email: "ana@mail.com" },
      $set_once: { $initial_referrer: "https://x" },
    });
    expect(salida?.properties).toEqual({
      rol: "employer",
      ruta: "/shifts/[id]/candidates",
      $pathname: "/shifts/[id]/candidates",
      $current_url: "https://oido.com.ar/shifts/[id]/candidates",
      $host: "oido.com.ar",
      $referring_domain: "mail.google.com",
      $browser: "Chrome",
      distinct_id: "anon-1",
    });
    expect(salida).not.toHaveProperty("$set");
    expect(salida).not.toHaveProperty("$set_once");
  });

  it("no deja salir eventos que no son de la lista", () => {
    expect(soloLoPermitido({ event: "$autocapture", properties: {} })).toBeNull();
    expect(soloLoPermitido({ event: "$pageleave", properties: {} })).toBeNull();
    expect(soloLoPermitido({ event: "$identify", properties: {} })).toBeNull();
    expect(soloLoPermitido(null)).toBeNull();
  });

  it("no deja salir nada del panel de admin", () => {
    expect(
      soloLoPermitido({ event: "$pageview", properties: { ruta: "/admin/personas/[id]" } })
    ).toBeNull();
  });
});

// El paquete de PostHog, reemplazado: acá se prueba qué le llega, no la red.
const posthog = vi.hoisted(() => ({ init: vi.fn(), capture: vi.fn() }));
vi.mock("posthog-js/dist/module.slim.no-external", () => ({ default: posthog }));

describe("medir y medirPagina", () => {
  beforeEach(() => {
    vi.resetModules();
    vi.useFakeTimers();
    posthog.init.mockClear();
    posthog.capture.mockClear();
    window.history.replaceState(null, "", "/feed");
  });
  afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllEnvs();
    vi.unstubAllGlobals();
  });

  async function modulo(clave = "phc_prueba") {
    vi.stubEnv("NEXT_PUBLIC_POSTHOG_KEY", clave);
    return import("./analitica");
  }
  /** Deja pasar la espera de «página ociosa» y la carga del paquete. */
  async function cargarPaquete() {
    await vi.advanceTimersByTimeAsync(5000);
  }

  it("sin clave no carga el paquete ni manda nada", async () => {
    const a = await modulo("");
    expect(a.analiticaActiva()).toBe(false);
    a.fijarAudiencia("medible");
    a.medirPagina("/feed", "worker");
    a.medir("postulacion_enviada");
    await cargarPaquete();
    expect(posthog.init).not.toHaveBeenCalled();
    expect(posthog.capture).not.toHaveBeenCalled();
  });

  it("con clave carga el paquete recién con la página ociosa y manda lo pendiente", async () => {
    const a = await modulo();
    a.fijarAudiencia("medible");
    a.medirPagina("/shifts/3f2a9c1e-7b1d-4c55-9a0e-1234567890ab/candidates?tab=2", "employer");
    expect(posthog.init).not.toHaveBeenCalled();
    await cargarPaquete();
    expect(posthog.init).toHaveBeenCalledTimes(1);
    const [clave, config] = posthog.init.mock.calls[0];
    expect(clave).toBe("phc_prueba");
    expect(config).toMatchObject({
      api_host: "https://eu.i.posthog.com",
      person_profiles: "never",
      persistence: "memory",
      autocapture: false,
      capture_pageview: false,
      capture_pageleave: false,
      disable_session_recording: true,
      disable_surveys: true,
      advanced_disable_flags: true,
      respect_dnt: true,
      disable_external_dependency_loading: true,
    });
    expect(posthog.capture).toHaveBeenCalledWith("$pageview", {
      rol: "employer",
      ruta: "/shifts/[id]/candidates",
    });
  });

  it("una propiedad fuera de la lista no llega a PostHog", async () => {
    const a = await modulo();
    a.fijarAudiencia("medible");
    // A propósito fuera del tipo: es lo que pasaría con un `as any`.
    (a.medir as (e: string, p: Record<string, unknown>) => void)("alta_completada", {
      rol: "worker",
      via: "formulario",
      email: "ana@mail.com",
    });
    await cargarPaquete();
    expect(posthog.capture).toHaveBeenCalledWith("alta_completada", {
      rol: "worker",
      via: "formulario",
      ruta: "/feed",
    });
  });

  it("no mide a quien está excluida ni mientras no se sabe quién es", async () => {
    const a = await modulo();
    a.medir("postulacion_enviada");
    a.fijarAudiencia("excluida");
    a.medir("postulacion_enviada");
    a.medirPagina("/feed", "worker");
    await cargarPaquete();
    expect(posthog.init).not.toHaveBeenCalled();
    expect(posthog.capture).not.toHaveBeenCalled();
  });

  it("no mide nada bajo /admin", async () => {
    const a = await modulo();
    a.fijarAudiencia("medible");
    a.medirPagina("/admin/metricas", "sin_sesion");
    window.history.replaceState(null, "", "/admin/personas");
    a.medir("turno_confirmado");
    await cargarPaquete();
    expect(posthog.capture).not.toHaveBeenCalled();
  });

  it("respeta «Do Not Track»", async () => {
    vi.stubGlobal("navigator", { ...navigator, doNotTrack: "1" });
    const a = await modulo();
    a.fijarAudiencia("medible");
    a.medirPagina("/feed", "worker");
    await cargarPaquete();
    expect(posthog.init).not.toHaveBeenCalled();
  });

  it("pasado el tope deja de mandar", async () => {
    const a = await modulo();
    a.fijarAudiencia("medible");
    for (let i = 0; i < a.TOPE_EVENTOS + 50; i += 1) a.medir("turno_confirmado");
    await cargarPaquete();
    for (let i = 0; i < 20; i += 1) a.medir("turno_confirmado");
    expect(posthog.capture).toHaveBeenCalledTimes(a.TOPE_EVENTOS);
  });

  it("la misma pantalla dos veces seguidas cuenta una, y «alta_iniciada» una por carga", async () => {
    const a = await modulo();
    a.fijarAudiencia("medible");
    window.history.replaceState(null, "", "/register");
    a.medirPagina("/register", "sin_sesion");
    a.medirPagina("/register", "sin_sesion");
    a.medir("alta_iniciada", { via: "formulario" });
    a.medir("alta_iniciada", { via: "google" });
    await cargarPaquete();
    expect(posthog.capture.mock.calls).toEqual([
      ["$pageview", { rol: "sin_sesion", ruta: "/register" }],
      ["alta_iniciada", { via: "formulario", ruta: "/register" }],
    ]);
  });
});
