import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  fraccionGrabada,
  propiedadesPermitidas,
  sanearDireccion,
  sanearPedidoDeRed,
  sanearRuta,
} from "./analitica";

/**
 * La medición de uso (ADR-0044) graba la sesión y junta clics, pero no puede
 * sacar ids ni tokens de las direcciones, ni medir a la admin, ni identificar
 * a nadie con algo más que su id interno y su rol. Estas pruebas lo fijan.
 */

const ID = "3f2a9c1e-7b1d-4c55-9a0e-1234567890ab";

describe("sanearRuta", () => {
  it("saca la consulta y el ancla", () => {
    expect(sanearRuta("/restablecer?token=abc123&email=ana@x.com")).toBe("/restablecer");
    expect(sanearRuta("/feed#turno-9")).toBe("/feed");
  });

  it("reemplaza los tramos variables por [id]", () => {
    expect(sanearRuta(`/shifts/${ID}/candidates`)).toBe("/shifts/[id]/candidates");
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

describe("sanearDireccion", () => {
  it("conserva el dominio y sanea el camino", () => {
    expect(sanearDireccion(`https://oido.com.ar/workers/${ID}?ref=x#y`)).toBe(
      "https://oido.com.ar/workers/[id]"
    );
    expect(sanearDireccion("https://www.google.com/")).toBe("https://www.google.com");
    expect(sanearDireccion("https://oido.com.ar/restablecer?token=secreto")).toBe(
      "https://oido.com.ar/restablecer"
    );
  });

  it("sin dominio es una ruta; «$direct» queda como está", () => {
    expect(sanearDireccion("/verificar-email?token=secreto")).toBe("/verificar-email");
    expect(sanearDireccion("$direct")).toBe("$direct");
  });
});

describe("fraccionGrabada", () => {
  it("sin variable, o con algo que no es un número, se graban todas", () => {
    expect(fraccionGrabada(undefined)).toBe(1);
    expect(fraccionGrabada("")).toBe(1);
    expect(fraccionGrabada("mucho")).toBe(1);
  });

  it("queda entre 0 y 1", () => {
    expect(fraccionGrabada("0.25")).toBe(0.25);
    expect(fraccionGrabada("0")).toBe(0);
    expect(fraccionGrabada("7")).toBe(1);
    expect(fraccionGrabada("-1")).toBe(0);
  });
});

describe("propiedadesPermitidas (los eventos del embudo)", () => {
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
    expect(propiedadesPermitidas("turno_publicado", { origen: "Bar de Ana" })).toEqual({});
  });

  it("un evento que no es del embudo no pasa por `medir`", () => {
    expect(propiedadesPermitidas("$autocapture", {})).toBeNull();
    expect(propiedadesPermitidas("toString", {})).toBeNull();
  });
});

describe("antesDeEnviar (el filtro de todo lo que sale)", () => {
  // jsdom corre en `localhost`, que no es producción: se suma para probar.
  // El módulo de arriba se importó sin la variable, así que se vuelve a pedir.
  let antesDeEnviar: typeof import("./analitica").antesDeEnviar;
  beforeEach(async () => {
    vi.resetModules();
    vi.stubEnv("NEXT_PUBLIC_POSTHOG_HOSTS", "localhost");
    ({ antesDeEnviar } = await import("./analitica"));
    window.sessionStorage.clear();
    window.history.replaceState(null, "", "/feed");
  });

  it("sanea toda dirección de un evento y saca el título", () => {
    const salida = antesDeEnviar({
      event: "$pageview",
      properties: {
        $current_url: `https://oido.com.ar/restablecer?token=secreto&email=ana@mail.com`,
        $pathname: `/shifts/${ID}/candidates`,
        $referrer: `https://oido.com.ar/workers/${ID}?x=1`,
        $initial_referrer: "$direct",
        $prev_pageview_pathname: `/chats/${ID}`,
        $session_entry_url: `https://oido.com.ar/verificar-email?token=secreto`,
        title: "Ana Pérez · Oído",
        rol: "worker",
        $browser: "Chrome",
      },
      $set: { $current_url: `https://oido.com.ar/workers/${ID}` },
      $set_once: { $initial_current_url: `https://oido.com.ar/r/${ID}?token=secreto` },
    });
    expect(salida?.properties).toEqual({
      $current_url: "https://oido.com.ar/restablecer",
      $pathname: "/shifts/[id]/candidates",
      $referrer: "https://oido.com.ar/workers/[id]",
      $initial_referrer: "$direct",
      $prev_pageview_pathname: "/chats/[id]",
      $session_entry_url: "https://oido.com.ar/verificar-email",
      rol: "worker",
      $browser: "Chrome",
    });
    expect(JSON.stringify(salida)).not.toMatch(/secreto|ana@mail|Ana Pérez|3f2a9c1e/);
  });

  it("sanea el destino de los links de un clic y las direcciones del mapa de calor", () => {
    const salida = antesDeEnviar({
      event: "$autocapture",
      properties: {
        $current_url: "https://oido.com.ar/feed",
        $elements: [{ tag_name: "a", attr__href: `/workers/${ID}?desde=feed`, $el_text: "Ver" }],
        $elements_chain: `a.fila:attr__href="/workers/${ID}?desde=feed"href="/workers/${ID}?desde=feed"nth-child="1"`,
        $heatmap_data: {
          [`https://oido.com.ar/shifts/${ID}?tab=1`]: [{ x: 1, y: 2 }],
          [`https://oido.com.ar/shifts/otro-11`]: [{ x: 3, y: 4 }],
          "https://oido.com.ar/admin/users": [{ x: 5, y: 6 }],
        },
      },
    });
    expect(salida?.properties?.$elements[0].attr__href).toBe("/workers/[id]");
    expect(salida?.properties?.$elements_chain).toBe(
      'a.fila:attr__href="/workers/[id]"href="/workers/[id]"nth-child="1"'
    );
    expect(salida?.properties?.$heatmap_data).toEqual({
      "https://oido.com.ar/shifts/[id]": [
        { x: 1, y: 2 },
        { x: 3, y: 4 },
      ],
    });
  });

  it("sanea las direcciones que viajan dentro de la grabación", () => {
    const salida = antesDeEnviar({
      event: "$snapshot",
      properties: {
        $snapshot_data: [
          { type: 4, data: { href: "https://oido.com.ar/restablecer?token=secreto", width: 1 } },
          { type: 5, data: { tag: "$pageview", payload: { href: `https://oido.com.ar/chats/${ID}` } } },
          { type: 3, data: { source: 1 } },
        ],
      },
    });
    expect(salida?.properties?.$snapshot_data).toEqual([
      { type: 4, data: { href: "https://oido.com.ar/restablecer", width: 1 } },
      { type: 5, data: { tag: "$pageview", payload: { href: "https://oido.com.ar/chats/[id]" } } },
      { type: 3, data: { source: 1 } },
    ]);
  });

  it("no deja salir nada del panel de admin: ni eventos ni grabación", () => {
    for (const event of ["$pageview", "$autocapture", "$snapshot", "$$heatmap"]) {
      expect(
        antesDeEnviar({ event, properties: { $current_url: "https://oido.com.ar/admin/users/7" } })
      ).toBeNull();
    }
    // Aunque el evento no diga de dónde es: manda la pantalla en la que se está.
    window.history.replaceState(null, "", "/admin/verificacion");
    expect(antesDeEnviar({ event: "$snapshot", properties: {} })).toBeNull();
    expect(antesDeEnviar({ event: "postulacion_enviada", properties: {} })).toBeNull();
  });

  it("fuera de los dominios permitidos no sale nada", async () => {
    vi.resetModules();
    vi.stubEnv("NEXT_PUBLIC_POSTHOG_HOSTS", "");
    const a = await import("./analitica");
    expect(a.antesDeEnviar({ event: "$pageview", properties: {} })).toBeNull();
    expect(a.antesDeEnviar({ event: "$snapshot", properties: {} })).toBeNull();
    vi.unstubAllEnvs();
  });

  it("de un pedido de red deja la dirección saneada", () => {
    expect(
      sanearPedidoDeRed({ name: `https://api.oido.com.ar/api/v1/users/${ID}?email=ana@mail.com` })
    ).toEqual({ name: "https://api.oido.com.ar/api/[id]/users/[id]" });
  });
});

const posthog = {
  init: vi.fn(),
  capture: vi.fn(),
  identify: vi.fn(),
  register: vi.fn(),
  reset: vi.fn(),
  startSessionRecording: vi.fn(),
  stopSessionRecording: vi.fn(),
};
const grabadorCargado = vi.fn();
vi.mock("posthog-js/dist/module.no-external", () => ({ default: posthog }));
vi.mock("posthog-js/dist/posthog-recorder", () => {
  grabadorCargado();
  return {};
});

describe("a quién se mide, con qué se la identifica y los topes", () => {
  beforeEach(() => {
    vi.resetModules();
    vi.useFakeTimers();
    for (const f of Object.values(posthog)) f.mockClear();
    // La fábrica de un `vi.mock` corre una sola vez por archivo: se la vuelve a
    // declarar acá para que cada prueba vea si SU carga bajó el grabador.
    vi.doMock("posthog-js/dist/posthog-recorder", () => {
      grabadorCargado();
      return {};
    });
    grabadorCargado.mockClear();
    window.sessionStorage.clear();
    window.history.replaceState(null, "", "/feed");
  });
  afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllEnvs();
    vi.unstubAllGlobals();
  });

  async function modulo(clave = "phc_prueba", fraccion?: string, hosts = "localhost") {
    vi.stubEnv("NEXT_PUBLIC_POSTHOG_KEY", clave);
    vi.stubEnv("NEXT_PUBLIC_POSTHOG_HOSTS", hosts);
    if (fraccion !== undefined) vi.stubEnv("NEXT_PUBLIC_POSTHOG_RECORDING_SAMPLE", fraccion);
    return import("./analitica");
  }
  /** Deja pasar la espera de «página ociosa» y la carga del paquete. */
  async function cargarPaquete() {
    await vi.advanceTimersByTimeAsync(5000);
  }

  it("sin clave no carga el paquete ni manda nada", async () => {
    const a = await modulo("");
    expect(a.analiticaActiva()).toBe(false);
    a.fijarAudiencia("medible", { id: ID, rol: "worker" });
    a.medir("postulacion_enviada");
    await cargarPaquete();
    expect(posthog.init).not.toHaveBeenCalled();
    expect(posthog.capture).not.toHaveBeenCalled();
    expect(grabadorCargado).not.toHaveBeenCalled();
  });

  it("con clave carga el paquete recién con la página ociosa, con la medición completa", async () => {
    const a = await modulo();
    a.fijarAudiencia("medible");
    a.medir("postulacion_enviada");
    expect(posthog.init).not.toHaveBeenCalled();
    await cargarPaquete();
    expect(posthog.init).toHaveBeenCalledTimes(1);
    const [clave, config] = posthog.init.mock.calls[0];
    expect(clave).toBe("phc_prueba");
    expect(config).toMatchObject({
      api_host: "https://eu.i.posthog.com",
      person_profiles: "identified_only",
      persistence: "localStorage",
      autocapture: true,
      mask_all_text: true,
      mask_all_element_attributes: true,
      capture_pageview: "history_change",
      capture_heatmaps: true,
      capture_exceptions: false,
      capture_performance: { web_vitals: false },
      session_recording: { maskAllInputs: true, recordHeaders: false, recordBody: false },
      disable_surveys: true,
      advanced_disable_feature_flags: true,
      respect_dnt: true,
      disable_external_dependency_loading: true,
      before_send: a.antesDeEnviar,
    });
    // Con `advanced_disable_flags` no se pide la configuración del proyecto
    // y el grabador no arranca nunca.
    expect(config).not.toHaveProperty("advanced_disable_flags");
    expect(posthog.register).toHaveBeenCalledWith({ rol: "sin_sesion" });
    expect(posthog.identify).not.toHaveBeenCalled();
    expect(posthog.capture).toHaveBeenCalledWith("postulacion_enviada", {});
  });

  it("a quien navega sin sesión se le cuentan las visitas, pero no se la graba ni baja el grabador", async () => {
    const a = await modulo();
    a.fijarAudiencia("medible", null);
    await cargarPaquete();
    expect(posthog.init).toHaveBeenCalledTimes(1);
    expect(posthog.register).toHaveBeenCalledWith({ rol: "sin_sesion" });
    expect(grabadorCargado).not.toHaveBeenCalled();
    expect(posthog.startSessionRecording).not.toHaveBeenCalled();
    // Por más que pase el tiempo.
    await vi.advanceTimersByTimeAsync(60_000);
    expect(posthog.startSessionRecording).not.toHaveBeenCalled();
  });

  it("a quien tiene sesión se la graba, con el grabador bajado junto con PostHog", async () => {
    const a = await modulo();
    a.fijarAudiencia("medible", { id: ID, rol: "worker" });
    await cargarPaquete();
    expect(grabadorCargado).toHaveBeenCalledTimes(1);
    expect(posthog.startSessionRecording).toHaveBeenCalledTimes(1);
  });

  it("si inicia sesión después de cargar, recién ahí baja el grabador y empieza a grabar", async () => {
    const a = await modulo();
    a.fijarAudiencia("medible", null);
    await cargarPaquete();
    expect(grabadorCargado).not.toHaveBeenCalled();
    a.fijarAudiencia("medible", { id: ID, rol: "employer" });
    await vi.advanceTimersByTimeAsync(0);
    expect(grabadorCargado).toHaveBeenCalledTimes(1);
    expect(posthog.startSessionRecording).toHaveBeenCalledTimes(1);
  });

  it("al cerrar sesión deja de grabar, y sigue contando las visitas", async () => {
    const a = await modulo();
    a.fijarAudiencia("medible", { id: ID, rol: "worker" });
    await cargarPaquete();
    expect(posthog.startSessionRecording).toHaveBeenCalledTimes(1);
    a.fijarAudiencia("medible", null);
    expect(posthog.stopSessionRecording).toHaveBeenCalledTimes(1);
    expect(a.antesDeEnviar({ event: "$pageview", properties: {} })).not.toBeNull();
    // Entra otra cuenta: se graba de nuevo, sin volver a bajar el grabador.
    a.fijarAudiencia("medible", { id: "otra-cuenta", rol: "employer" });
    expect(posthog.startSessionRecording).toHaveBeenCalledTimes(2);
    expect(grabadorCargado).toHaveBeenCalledTimes(1);
  });

  it("identifica sólo con el id interno y el rol", async () => {
    const a = await modulo();
    a.fijarAudiencia("medible", { id: ID, rol: "employer" });
    await cargarPaquete();
    expect(posthog.identify).toHaveBeenCalledTimes(1);
    expect(posthog.identify).toHaveBeenCalledWith(ID, { rol: "employer" });
    expect(posthog.register).toHaveBeenCalledWith({ rol: "employer" });
    // La misma persona otra vez no se vuelve a identificar.
    a.fijarAudiencia("medible", { id: ID, rol: "employer" });
    expect(posthog.identify).toHaveBeenCalledTimes(1);
    expect(posthog.reset).not.toHaveBeenCalled();
  });

  it("al cerrar sesión o cambiar de cuenta corta el hilo con la persona anterior", async () => {
    const a = await modulo();
    a.fijarAudiencia("medible", { id: ID, rol: "worker" });
    await cargarPaquete();
    a.fijarAudiencia("medible", null);
    expect(posthog.reset).toHaveBeenCalledTimes(1);
    expect(posthog.register).toHaveBeenLastCalledWith({ rol: "sin_sesion" });
    a.fijarAudiencia("medible", { id: "otra-cuenta", rol: "employer" });
    expect(posthog.identify).toHaveBeenLastCalledWith("otra-cuenta", { rol: "employer" });
  });

  it("con clave pero fuera de producción (una vista previa) no carga ni manda nada", async () => {
    // `localhost` hace de `oido-frontend-pr-123.algo.workers.dev`: no está en la lista.
    const a = await modulo("phc_prueba", undefined, "");
    expect(a.hostPermitido()).toBe(false);
    expect(a.analiticaActiva()).toBe(false);
    a.fijarAudiencia("medible", { id: ID, rol: "worker" });
    a.medir("postulacion_enviada");
    await cargarPaquete();
    expect(posthog.init).not.toHaveBeenCalled();
    expect(grabadorCargado).not.toHaveBeenCalled();
    expect(posthog.capture).not.toHaveBeenCalled();
  });

  it("los dominios permitidos son los de producción más los de la variable", async () => {
    const a = await modulo();
    expect(a.hostsPermitidos(undefined)).toEqual(["oido.com.ar", "www.oido.com.ar"]);
    expect(a.hostsPermitidos(" Localhost , 127.0.0.1,")).toEqual([
      "oido.com.ar",
      "www.oido.com.ar",
      "localhost",
      "127.0.0.1",
    ]);
  });

  it("a la admin no se le carga nada", async () => {
    const a = await modulo();
    a.fijarAudiencia("excluida");
    a.medir("postulacion_enviada");
    await cargarPaquete();
    a.fijarAudiencia("desconocida");
    a.medir("postulacion_enviada");
    await cargarPaquete();
    expect(posthog.init).not.toHaveBeenCalled();
    expect(grabadorCargado).not.toHaveBeenCalled();
  });

  it("si la sesión pasa a excluida corta la grabación, olvida a la persona y no sale nada más", async () => {
    const a = await modulo();
    a.fijarAudiencia("medible", { id: ID, rol: "worker" });
    await cargarPaquete();
    expect(posthog.startSessionRecording).toHaveBeenCalledTimes(1);
    a.fijarAudiencia("excluida");
    expect(posthog.stopSessionRecording).toHaveBeenCalledTimes(1);
    expect(posthog.reset).toHaveBeenCalledTimes(1);
    posthog.capture.mockClear();
    a.medir("postulacion_enviada");
    expect(posthog.capture).not.toHaveBeenCalled();
    // Y lo que PostHog junte solo (clics, grabación) tampoco sale.
    expect(a.antesDeEnviar({ event: "$autocapture", properties: {} })).toBeNull();
    expect(a.antesDeEnviar({ event: "$snapshot", properties: {} })).toBeNull();
    // De vuelta medible sin sesión (cerró sesión la admin): no se graba.
    a.fijarAudiencia("medible", null);
    expect(posthog.startSessionRecording).toHaveBeenCalledTimes(1);
    // Entra una persona con su cuenta: graba otra vez.
    a.fijarAudiencia("medible", { id: ID, rol: "worker" });
    expect(posthog.startSessionRecording).toHaveBeenCalledTimes(2);
  });

  it("no carga nada bajo /admin", async () => {
    window.history.replaceState(null, "", "/admin/users");
    const a = await modulo();
    a.fijarAudiencia("medible", { id: ID, rol: "worker" });
    a.medir("postulacion_enviada");
    await cargarPaquete();
    expect(posthog.init).not.toHaveBeenCalled();
  });

  it("respeta «Do Not Track»", async () => {
    vi.stubGlobal("navigator", { ...navigator, doNotTrack: "1" });
    const a = await modulo();
    a.fijarAudiencia("medible");
    a.medir("postulacion_enviada");
    await cargarPaquete();
    expect(posthog.init).not.toHaveBeenCalled();
  });

  it("con la fracción en 0 no graba ni carga el grabador, pero mide", async () => {
    const a = await modulo("phc_prueba", "0");
    a.fijarAudiencia("medible", { id: ID, rol: "worker" });
    await cargarPaquete();
    expect(posthog.init).toHaveBeenCalledTimes(1);
    expect(grabadorCargado).not.toHaveBeenCalled();
    expect(posthog.startSessionRecording).not.toHaveBeenCalled();
  });

  it("la fracción se sortea una vez por sesión de navegador", async () => {
    vi.spyOn(Math, "random").mockReturnValue(0.9);
    const a = await modulo("phc_prueba", "0.5");
    a.fijarAudiencia("medible", { id: ID, rol: "worker" });
    await cargarPaquete();
    expect(posthog.startSessionRecording).not.toHaveBeenCalled();
    expect(window.sessionStorage.getItem("oido_medicion_graba")).toBe("0");
    // Otra carga de página en la misma pestaña: vale lo sorteado.
    vi.spyOn(Math, "random").mockReturnValue(0.1);
    vi.resetModules();
    const b = await modulo("phc_prueba", "0.5");
    b.fijarAudiencia("medible", { id: ID, rol: "worker" });
    await cargarPaquete();
    expect(posthog.startSessionRecording).not.toHaveBeenCalled();
  });

  it("pasado el tope de la sesión de navegador no sale ningún evento más", async () => {
    const a = await modulo();
    a.fijarAudiencia("medible");
    let salieron = 0;
    for (let i = 0; i < a.TOPE_EVENTOS + 50; i += 1) {
      if (a.antesDeEnviar({ event: "$autocapture", properties: {} })) salieron += 1;
    }
    expect(salieron).toBe(a.TOPE_EVENTOS);
    // El tope sigue aunque la página recargue (misma pestaña).
    vi.resetModules();
    const b = await modulo();
    b.fijarAudiencia("medible");
    expect(b.antesDeEnviar({ event: "$pageview", properties: {} })).toBeNull();
  });

  it("«alta_iniciada» cuenta una vez por carga de página", async () => {
    const a = await modulo();
    a.fijarAudiencia("medible");
    await cargarPaquete();
    a.medir("alta_iniciada", { via: "formulario" });
    a.medir("alta_iniciada", { via: "google" });
    expect(posthog.capture.mock.calls.filter(([e]) => e === "alta_iniciada")).toHaveLength(1);
  });

  it("una propiedad fuera de la lista no llega a PostHog", async () => {
    const a = await modulo();
    a.fijarAudiencia("medible");
    await cargarPaquete();
    // A propósito fuera del tipo: es lo que pasaría con un `as any`.
    (a.medir as (e: string, p: Record<string, unknown>) => void)("alta_completada", {
      rol: "worker",
      via: "google",
      email: "ana@mail.com",
    });
    expect(posthog.capture).toHaveBeenCalledWith("alta_completada", { rol: "worker", via: "google" });
  });
});
