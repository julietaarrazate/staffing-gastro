"use client";

// Lo que el teléfono (o la compu) deja hacer a Oído: dictar con el micrófono y
// mandar avisos. Es la ÚNICA fuente: ninguna pantalla mira `SpeechRecognition`,
// `Notification.permission`, `PushManager` ni el modo «instalada» por su cuenta.
// Cada pantalla pregunta por la capacidad, y si no va a andar muestra el
// componente `ComoHabilitarlo` con el texto de acá, en vez de un botón roto.
//
// La parte pura (`estadoDeCapacidad`, `textoDeCapacidad`) se prueba sin
// navegador; `leerEntorno` y `useCapacidad` son lo único que toca `window`.

import { useCallback, useEffect, useState } from "react";

export type Plataforma = "iphone" | "android" | "compu";
export type Capacidad = "microfono" | "avisos";

export type EstadoCapacidad =
  /** Anda y ya tiene permiso. */
  | "disponible"
  /** Anda; el navegador va a pedir permiso al primer uso. */
  | "pendiente"
  /** La persona lo bloqueó: sólo se arregla desde los ajustes. */
  | "denegado"
  /** Este navegador no lo tiene. */
  | "sin_soporte"
  /** Sólo avisos: iPhone/iPad sin la app en la pantalla de inicio. */
  | "instalar"
  /** Sin internet: ahora no puede funcionar. */
  | "sin_conexion";

/** El estado en que el botón anda (aunque pida permiso al primer toque). */
export function sePuedeUsar(estado: EstadoCapacidad): boolean {
  return estado === "disponible" || estado === "pendiente";
}

export function detectarPlataforma(ua: string, tactil: boolean): Plataforma {
  // iPadOS se presenta como Mac; lo delata la pantalla táctil.
  if (/iPhone|iPad|iPod/.test(ua) || (/Macintosh/.test(ua) && tactil)) return "iphone";
  if (/Android/.test(ua)) return "android";
  return "compu";
}

export function estaInstalada(): boolean {
  if (typeof window === "undefined") return false;
  return (
    window.matchMedia?.("(display-mode: standalone)").matches === true ||
    (navigator as Navigator & { standalone?: boolean }).standalone === true
  );
}

/** Reconocimiento de voz del navegador (Web Speech): Chrome, Edge, Safari.
 *  No existe en Firefox. */
export function soportaDictado(): boolean {
  if (typeof window === "undefined") return false;
  const w = window as unknown as Record<string, unknown>;
  return !!(w.SpeechRecognition || w.webkitSpeechRecognition);
}

/** Avisos en el teléfono (Web Push). En iPhone sólo aparecen con la app
 *  instalada en la pantalla de inicio (iOS 16.4 o más nuevo). */
export function soportaAvisos(): boolean {
  return (
    typeof window !== "undefined" &&
    "serviceWorker" in navigator &&
    "PushManager" in window &&
    "Notification" in window
  );
}

export interface Entorno {
  soportaDictado: boolean;
  soportaAvisos: boolean;
  /** Permiso del micrófono si el navegador lo informa (Safari no); si no, `null`. */
  permisoMicrofono: PermissionState | null;
  /** `Notification.permission`, o `null` si el navegador no lo tiene. */
  permisoAvisos: NotificationPermission | null;
  plataforma: Plataforma;
  instalada: boolean;
  enLinea: boolean;
}

/** Lo que se sabe antes de montar (el servidor no sabe en qué aparato está):
 *  no promete ni prohíbe nada, así que el primer render no cambia de forma. */
export const ENTORNO_INICIAL: Entorno = {
  soportaDictado: true,
  soportaAvisos: true,
  permisoMicrofono: null,
  permisoAvisos: null,
  plataforma: "compu",
  instalada: false,
  enLinea: true,
};

export function estadoDeCapacidad(capacidad: Capacidad, e: Entorno): EstadoCapacidad {
  if (capacidad === "microfono") {
    if (!e.soportaDictado) return "sin_soporte";
    if (e.permisoMicrofono === "denied") return "denegado";
    // El dictado del navegador manda el audio a un servicio: sin internet no anda.
    if (!e.enLinea) return "sin_conexion";
    return e.permisoMicrofono === "granted" ? "disponible" : "pendiente";
  }
  if (!e.soportaAvisos) {
    // Safari del iPhone no tiene avisos hasta instalar la app; ya instalada y
    // sin soporte, el iPhone es anterior a iOS 16.4.
    return e.plataforma === "iphone" && !e.instalada ? "instalar" : "sin_soporte";
  }
  if (e.permisoAvisos === "denied") return "denegado";
  if (!e.enLinea) return "sin_conexion";
  return e.permisoAvisos === "granted" ? "disponible" : "pendiente";
}

export function leerEntorno(permisoMicrofono: PermissionState | null = null): Entorno {
  return {
    soportaDictado: soportaDictado(),
    soportaAvisos: soportaAvisos(),
    permisoMicrofono,
    permisoAvisos: typeof Notification === "undefined" ? null : Notification.permission,
    plataforma: detectarPlataforma(navigator.userAgent, navigator.maxTouchPoints > 1),
    instalada: estaInstalada(),
    enLinea: navigator.onLine !== false,
  };
}

/** Lectura puntual, para código que no es un componente (ej. decidir si se
 *  ofrece activar avisos). El micrófono acá no sabe de su permiso. */
export function leerCapacidad(capacidad: Capacidad): EstadoCapacidad {
  return estadoDeCapacidad(capacidad, leerEntorno());
}

// ---------------------------------------------------------------- textos

export interface TextoCapacidad {
  /** Frase en negrita al principio, si hace falta. */
  titulo?: string;
  cuerpo: string;
}

/** Cómo desbloquear los avisos, según dónde esté abierta la app. */
export function comoDesbloquearAvisos(plataforma: Plataforma, instalada: boolean): string {
  if (plataforma === "iphone") {
    return "Abrí Ajustes del iPhone, entrá a Notificaciones, tocá Oído y permitilas.";
  }
  if (plataforma === "android" && instalada) {
    return "Mantené apretado el ícono de Oído, tocá Información de la app, entrá a Notificaciones y permitilas.";
  }
  return "Tocá el candado al lado de la dirección, entrá a Configuración del sitio y poné Notificaciones en «Permitir».";
}

function comoDesbloquearMicrofono(plataforma: Plataforma, instalada: boolean): string {
  if (plataforma === "iphone") {
    return instalada
      ? "Abrí Ajustes del iPhone, buscá Oído, tocá Micrófono y permitilo."
      : "Abrí Ajustes del iPhone, entrá a Safari, tocá Micrófono y elegí «Preguntar» o «Permitir».";
  }
  if (plataforma === "android" && instalada) {
    return "Mantené apretado el ícono de Oído, tocá Información de la app, entrá a Permisos, tocá Micrófono y permitilo.";
  }
  return "Tocá el candado al lado de la dirección, entrá a Configuración del sitio y poné Micrófono en «Permitir».";
}

/** Lo que se le dice a la persona. `null` cuando la capacidad anda (nada que
 *  explicar). `alternativa` completa la frase del micrófono: «escribilo»,
 *  «escribí el pedido»… */
export function textoDeCapacidad(
  capacidad: Capacidad,
  estado: EstadoCapacidad,
  plataforma: Plataforma,
  instalada: boolean,
  alternativa = "escribilo",
): TextoCapacidad | null {
  if (sePuedeUsar(estado)) return null;
  if (capacidad === "microfono") {
    switch (estado) {
      case "denegado":
        return {
          cuerpo: `No tenemos permiso para usar el micrófono. ${comoDesbloquearMicrofono(plataforma, instalada)} Después volvé acá, o ${alternativa}.`,
        };
      case "sin_conexion":
        return {
          cuerpo: `Sin internet no se puede dictar. ${alternativa[0].toUpperCase()}${alternativa.slice(1)} o probá de nuevo cuando vuelva la conexión.`,
        };
      default:
        return {
          cuerpo: `Tu navegador no permite dictar; ${alternativa} o probá con ${plataforma === "iphone" ? "Safari" : "Chrome"}.`,
        };
    }
  }
  switch (estado) {
    case "denegado":
      return {
        cuerpo: `Bloqueaste las notificaciones de Oído en este navegador. ${comoDesbloquearAvisos(plataforma, instalada)} Después volvé acá.`,
      };
    case "instalar":
      return {
        titulo: "Instalá la app para recibir avisos.",
        cuerpo:
          "Abrí Oído en Safari (otros navegadores del iPhone no pueden instalarla), tocá Compartir y después «Agregar a inicio»; abrila desde el ícono y activá las notificaciones acá.",
      };
    case "sin_conexion":
      return {
        cuerpo: "Sin internet no se pueden activar los avisos. Probá de nuevo cuando vuelva la conexión.",
      };
    default:
      return {
        cuerpo:
          plataforma === "iphone"
            ? "Este iPhone no puede recibir avisos de Oído. Hace falta iOS 16.4 o más nuevo: actualizalo y volvé a probar."
            : "Este navegador no puede mandar avisos al teléfono. Probá con Chrome o con Safari actualizado.",
      };
  }
}

// ------------------------------------------------------------------ hook

export interface CapacidadLeida {
  /** `false` hasta montar: antes no se sabe en qué aparato está la persona. */
  listo: boolean;
  estado: EstadoCapacidad;
  plataforma: Plataforma;
  instalada: boolean;
  /** El navegador contestó que la persona lo bloqueó (un error al usarlo, por
   *  ejemplo): se pasa a «denegado» sin esperar a que lo informe el permiso. */
  marcarDenegado: (denegado?: boolean) => void;
  /** Se le puede ofrecer el botón: anda, o falló recién por permiso y vale
   *  reintentar (el navegador a veces vuelve a preguntar). Si el permiso
   *  figura bloqueado de verdad, no hay botón: sólo la explicación. */
  puedeIntentar: boolean;
  /** Vuelve a leer el entorno (por ejemplo tras un intento). */
  releer: () => void;
}

/** Estado de una capacidad, siempre al día: se vuelve a leer al volver a la
 *  pestaña (la persona fue a los ajustes a desbloquear) y cuando cambia la
 *  conexión o el permiso. */
export function useCapacidad(capacidad: Capacidad): CapacidadLeida {
  const [entorno, setEntorno] = useState<Entorno>(ENTORNO_INICIAL);
  const [denegadoPorUso, setDenegadoPorUso] = useState(false);
  const [listo, setListo] = useState(false);

  const releer = useCallback(() => {
    // Sólo se pisa el estado si algo cambió: evita renders de más.
    setEntorno((previo) => {
      const nuevo = leerEntorno(previo.permisoMicrofono);
      return JSON.stringify(nuevo) === JSON.stringify(previo) ? previo : nuevo;
    });
  }, []);

  useEffect(() => {
    setEntorno((previo) => leerEntorno(previo.permisoMicrofono));
    setListo(true);
    let estatus: PermissionStatus | null = null;
    let vivo = true;
    let aplicar: (() => void) | null = null;
    if (capacidad === "microfono" && navigator.permissions?.query) {
      aplicar = () => {
        if (!estatus) return;
        const permiso = estatus.state;
        // Si lo habilitó, se borra la marca de «lo bloqueó» del último intento.
        if (permiso !== "denied") setDenegadoPorUso(false);
        setEntorno((previo) => ({ ...previo, permisoMicrofono: permiso }));
      };
      navigator.permissions
        .query({ name: "microphone" as PermissionName })
        .then((s) => {
          if (!vivo) return;
          estatus = s;
          if (aplicar) {
            s.addEventListener?.("change", aplicar);
            aplicar();
          }
        })
        .catch(() => {
          // Safari y otros no informan el permiso del micrófono: queda «pendiente».
        });
    }
    const alVolver = () => {
      if (document.visibilityState !== "visible") return;
      // Volvió de los ajustes: se le deja probar de nuevo.
      setDenegadoPorUso(false);
      releer();
    };
    document.addEventListener("visibilitychange", alVolver);
    window.addEventListener("online", releer);
    window.addEventListener("offline", releer);
    return () => {
      vivo = false;
      if (aplicar) estatus?.removeEventListener?.("change", aplicar);
      document.removeEventListener("visibilitychange", alVolver);
      window.removeEventListener("online", releer);
      window.removeEventListener("offline", releer);
    };
  }, [capacidad, releer]);

  const base = estadoDeCapacidad(capacidad, entorno);
  const estado: EstadoCapacidad =
    denegadoPorUso && (base === "pendiente" || base === "disponible") ? "denegado" : base;
  return {
    listo,
    estado,
    plataforma: entorno.plataforma,
    instalada: entorno.instalada,
    marcarDenegado: (denegado = true) => setDenegadoPorUso(denegado),
    puedeIntentar:
      sePuedeUsar(estado) || (estado === "denegado" && denegadoPorUso && sePuedeUsar(base)),
    releer,
  };
}
