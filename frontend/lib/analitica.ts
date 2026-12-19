/**
 * Medición de uso con PostHog, sin datos personales (ADR-0044).
 *
 * Es el ÚNICO lugar que habla con PostHog: el resto de la app llama a
 * `medir` y a `medirPagina`. Reglas que este archivo hace cumplir:
 *
 * - Sin `NEXT_PUBLIC_POSTHOG_KEY` no se carga nada, ni el paquete.
 * - La lista de eventos y de propiedades es cerrada (`EVENTOS`). Una
 *   propiedad que no está en la lista, o con un valor que no es de los
 *   enumerados, se descarta. No viajan ids, mails, nombres, texto libre,
 *   coordenadas ni montos.
 * - La ruta va saneada (`sanearRuta`): sin `?…` ni `#…`, y los tramos
 *   variables como `[id]`.
 * - No se mide a la admin, ni nada bajo `/admin`, ni «Ver como», ni las
 *   cuentas invitadas (lo decide `components/Analitica.tsx` con `fijarAudiencia`).
 * - Tope propio (ADR-0030): `TOPE_EVENTOS` por carga de página; pasado el
 *   tope deja de mandar, sin avisar.
 * - Sin cookies ni `localStorage` (`persistence: "memory"`), sin perfiles de
 *   persona, sin grabación de pantalla, sin captura automática de clics.
 * - Antes de salir, `soloLoPermitido` vuelve a filtrar cada evento: aunque
 *   PostHog agregue datos por su cuenta (la dirección completa, el título de
 *   la pestaña, el `referrer`), sólo sale lo que está en la lista.
 */

/** Clave pública del proyecto (no es un secreto). Sin ella, todo apagado. */
const CLAVE = process.env.NEXT_PUBLIC_POSTHOG_KEY ?? "";
/** Servidores de PostHog en la Unión Europea, salvo que se indique otro. */
export const HOST_POR_DEFECTO = "https://eu.i.posthog.com";
const HOST = process.env.NEXT_PUBLIC_POSTHOG_HOST || HOST_POR_DEFECTO;

/** Máximo de eventos por carga de página: un bucle no quema el cupo. */
export const TOPE_EVENTOS = 200;

const ROL = ["worker", "employer"] as const;

/**
 * Los eventos que existen y, para cada uno, sus propiedades con los únicos
 * valores que pueden tomar. Para sumar un evento o un valor se toca acá (y
 * el ADR-0044 si cambia qué se mide).
 */
export const EVENTOS = {
  /** Una pantalla vista. La ruta saneada la agrega `medirPagina`. */
  $pageview: { rol: [...ROL, "sin_sesion"] },
  /** Empezó a crear la cuenta: tocó el formulario de alta o eligió seguir con Google. */
  alta_iniciada: { via: ["formulario", "google"] },
  /** El servidor creó la cuenta. */
  alta_completada: { rol: ROL, via: ["formulario", "google"] },
  /** Terminó `/bienvenida` cargando sus datos (no «Dejar para después»). */
  perfil_completo: { rol: ROL },
  /** Mandó su verificación: DNI y selfie (trabajador) o constancia (comercio). */
  identidad_enviada: { rol: ROL },
  /** Un turno quedó publicado: el formulario, un evento o un borrador del panel. */
  turno_publicado: { origen: ["turno", "evento", "borrador"] },
  /** El servidor aceptó una postulación. */
  postulacion_enviada: {},
  /** Quien trabaja confirmó el turno que le asignaron. */
  turno_confirmado: {},
} as const satisfies Record<string, Record<string, readonly string[]>>;

export type Evento = Exclude<keyof typeof EVENTOS, "$pageview">;
type Spec<E extends keyof typeof EVENTOS> = (typeof EVENTOS)[E];
export type PropiedadesDe<E extends keyof typeof EVENTOS> = {
  [K in keyof Spec<E>]: Spec<E>[K] extends readonly (infer V)[] ? V : never;
};

/** Eventos que valen una sola vez por carga de página. */
const UNA_VEZ: ReadonlySet<string> = new Set<Evento>(["alta_iniciada"]);

/**
 * Lo que PostHog agrega por su cuenta y sí puede salir: nada de esto dice
 * quién es la persona. Todo lo demás que agregue (dirección completa, título,
 * `referrer`, tamaño de pantalla, zona horaria…) se descarta.
 */
const TECNICAS: readonly string[] = [
  "token",
  "distinct_id",
  "$session_id",
  "$window_id",
  "$insert_id",
  "$time",
  "$lib",
  "$lib_version",
  "$device_type",
  "$browser",
  "$os",
  "$host",
  "$process_person_profile",
];

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** ¿Este tramo de la ruta es un dato y no el nombre de una pantalla? */
function esTramoVariable(tramo: string): boolean {
  // Ninguna pantalla de la app tiene números en su nombre: un tramo con
  // dígitos es un id, un número o un código. Uno larguísimo o con caracteres
  // raros (un mail, algo codificado), también.
  return (
    UUID.test(tramo) || /\d/.test(tramo) || tramo.length > 32 || !/^[a-z-]+$/i.test(tramo)
  );
}

/**
 * La ruta como se manda: sin `?…` ni `#…`, sin dominio, y con los tramos
 * variables (uuid, números, tokens largos) como `[id]`.
 * `/shifts/3f2a…/candidates?tab=1` → `/shifts/[id]/candidates`.
 */
export function sanearRuta(ruta: string): string {
  let camino = ruta;
  // Una dirección completa: se queda sólo con el camino.
  const conDominio = /^[a-z][a-z0-9+.-]*:\/\/[^/?#]*(.*)$/i.exec(camino);
  if (conDominio) camino = conDominio[1];
  camino = camino.split(/[?#]/, 1)[0];
  const tramos = camino
    .split("/")
    .filter(Boolean)
    .map((t) => (esTramoVariable(t) ? "[id]" : t.toLowerCase()));
  return `/${tramos.join("/")}`;
}

/** ¿La ruta (ya saneada o no) es del panel de admin? Ahí no se mide. */
function esDeAdmin(ruta: string): boolean {
  const limpia = sanearRuta(ruta);
  return limpia === "/admin" || limpia.startsWith("/admin/");
}

/**
 * Deja sólo las propiedades de la lista del evento, con valores enumerados.
 * Devuelve `null` si el evento no existe.
 */
export function propiedadesPermitidas(
  evento: string,
  props: Record<string, unknown> | undefined
): Record<string, string> | null {
  if (!Object.prototype.hasOwnProperty.call(EVENTOS, evento)) return null;
  const spec = EVENTOS[evento as keyof typeof EVENTOS] as Record<string, readonly string[]>;
  const limpias: Record<string, string> = {};
  for (const clave of Object.keys(spec)) {
    const valor = props?.[clave];
    if (typeof valor === "string" && spec[clave].includes(valor)) limpias[clave] = valor;
  }
  return limpias;
}

type Captura = {
  event: string;
  // eslint-disable-next-line @typescript-eslint/no-explicit-any -- el tipo de PostHog (`Properties`)
  properties?: Record<string, any>;
  $set?: unknown;
  $set_once?: unknown;
};

/**
 * Último filtro, sobre lo que PostHog está por mandar (`before_send`): un
 * evento que no es de la lista no sale, y de los que salen se manda sólo lo
 * permitido, con la dirección reemplazada por la ruta saneada.
 */
export function soloLoPermitido<T extends Captura>(captura: T | null): T | null {
  if (!captura) return null;
  const props = captura.properties ?? {};
  const propias = propiedadesPermitidas(captura.event, props);
  if (!propias) return null;
  const ruta = sanearRuta(typeof props.ruta === "string" ? props.ruta : "/");
  if (esDeAdmin(ruta)) return null;
  const limpias: Record<string, unknown> = {};
  for (const clave of TECNICAS) {
    if (props[clave] !== undefined) limpias[clave] = props[clave];
  }
  const host = typeof props.$host === "string" ? props.$host : "";
  Object.assign(limpias, propias, {
    ruta,
    $pathname: ruta,
    ...(host ? { $current_url: `https://${host}${ruta}` } : {}),
  });
  captura.properties = limpias;
  // Nada que escriba datos en un perfil de persona.
  delete captura.$set;
  delete captura.$set_once;
  return captura;
}

/** A quién se está midiendo. Mientras no se sabe, no se manda nada. */
export type Audiencia = "desconocida" | "medible" | "excluida";

type Cliente = { capture: (evento: string, props?: Record<string, unknown>) => unknown };
type Pendiente = { evento: string; props: Record<string, string> };

let audiencia: Audiencia = "desconocida";
let enviados = 0;
let cliente: Cliente | null = null;
let cargando = false;
let apagada = false;
let pendientes: Pendiente[] = [];
let ultimaPagina: string | null = null;
const yaMedidos = new Set<string>();

/** ¿Hay clave? Sin clave la medición no existe. */
export function analiticaActiva(): boolean {
  return CLAVE !== "";
}

/** El navegador pidió que no lo sigan («Do Not Track»). */
function pidioNoSeguir(): boolean {
  if (typeof navigator === "undefined") return false;
  const dnt = (navigator as Navigator & { msDoNotTrack?: string }).doNotTrack;
  return dnt === "1" || dnt === "yes";
}

/** Lo decide `components/Analitica.tsx` con la sesión a la vista. */
export function fijarAudiencia(nueva: Audiencia): void {
  audiencia = nueva;
}

function cuandoEsteOciosa(tarea: () => void): void {
  const w = window as Window & {
    requestIdleCallback?: (cb: () => void, opts?: { timeout: number }) => number;
  };
  if (typeof w.requestIdleCallback === "function") {
    w.requestIdleCallback(tarea, { timeout: 4000 });
  } else {
    setTimeout(tarea, 1500);
  }
}

async function cargar(): Promise<void> {
  try {
    // La variante «slim.no-external» no trae la grabación de pantalla ni las
    // encuestas, y no sabe bajar código de los servidores de PostHog: por eso
    // la CSP no necesita ningún `script-src` nuevo.
    const { default: posthog } = await import("posthog-js/dist/module.slim.no-external");
    posthog.init(CLAVE, {
      api_host: HOST,
      // Sin perfiles de persona y sin `identify`: los eventos son anónimos.
      person_profiles: "never",
      // Nada en el dispositivo: ni cookies ni localStorage. El identificador
      // anónimo dura lo que dura la pestaña abierta.
      persistence: "memory",
      disable_persistence: true,
      respect_dnt: true,
      // Sólo sale lo que manda este archivo.
      autocapture: false,
      capture_pageview: false,
      capture_pageleave: false,
      rageclick: false,
      capture_dead_clicks: false,
      capture_heatmaps: false,
      enable_heatmaps: false,
      capture_performance: false,
      capture_exceptions: false,
      disable_session_recording: true,
      disable_surveys: true,
      disable_surveys_automatic_display: true,
      disable_product_tours: true,
      disable_conversations: true,
      disable_web_experiments: true,
      disable_scroll_properties: true,
      // Sin feature flags ni configuración remota: no hay pedidos de ida y
      // vuelta, sólo el envío de eventos.
      advanced_disable_flags: true,
      disable_external_dependency_loading: true,
      // Ni campañas ni `referrer` guardados.
      save_referrer: false,
      save_campaign_params: false,
      mask_personal_data_properties: true,
      before_send: soloLoPermitido,
    });
    cliente = posthog;
    const cola = pendientes;
    pendientes = [];
    for (const p of cola) posthog.capture(p.evento, p.props);
  } catch {
    // Si el paquete no carga, la app sigue igual y no se mide.
    apagada = true;
    pendientes = [];
  }
}

/** `true` si el evento salió o quedó en la cola para salir. */
function mandar(evento: string, props: Record<string, string>): boolean {
  if (!analiticaActiva() || apagada || typeof window === "undefined") return false;
  if (audiencia !== "medible") return false;
  if (pidioNoSeguir()) return false;
  if (esDeAdmin(props.ruta)) return false;
  if (enviados >= TOPE_EVENTOS) return false;
  enviados += 1;
  if (cliente) {
    cliente.capture(evento, props);
    return true;
  }
  pendientes.push({ evento, props });
  if (!cargando) {
    cargando = true;
    cuandoEsteOciosa(() => void cargar());
  }
  return true;
}

/**
 * Registra un evento del embudo. Llamar DESPUÉS de que la acción salió bien.
 * Nunca tira: una falla de la medición no puede romper la pantalla.
 */
export function medir<E extends Evento>(
  evento: E,
  ...[props]: keyof PropiedadesDe<E> extends never ? [] : [PropiedadesDe<E>]
): void {
  try {
    const limpias = propiedadesPermitidas(evento, props as Record<string, unknown> | undefined);
    if (!limpias || (evento as string) === "$pageview") return;
    if (UNA_VEZ.has(evento) && yaMedidos.has(evento)) return;
    const salio = mandar(evento, { ...limpias, ruta: sanearRuta(window.location.pathname) });
    // Se marca recién cuando salió: si todavía no se sabía a quién se mide,
    // el próximo intento vale.
    if (salio && UNA_VEZ.has(evento)) yaMedidos.add(evento);
  } catch {
    // Sin medición, sin ruido.
  }
}

/** Registra una pantalla vista. La misma ruta dos veces seguidas cuenta una. */
export function medirPagina(pathname: string, rol: PropiedadesDe<"$pageview">["rol"]): void {
  try {
    if (!analiticaActiva() || audiencia !== "medible") return;
    if (pathname === ultimaPagina) return;
    ultimaPagina = pathname;
    const limpias = propiedadesPermitidas("$pageview", { rol }) ?? {};
    mandar("$pageview", { ...limpias, ruta: sanearRuta(pathname) });
  } catch {
    // Sin medición, sin ruido.
  }
}
