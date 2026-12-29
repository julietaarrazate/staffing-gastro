/**
 * Medición de uso con PostHog: eventos, clics, mapas de calor y grabación de
 * la sesión (ADR-0044).
 *
 * Es el ÚNICO lugar que habla con PostHog: el resto de la app llama a
 * `medir`, y `components/Analitica.tsx` le dice a quién se está midiendo.
 * Reglas que este archivo hace cumplir:
 *
 * - Sin `NEXT_PUBLIC_POSTHOG_KEY` no se carga nada, ni el paquete.
 * - Sólo en producción (`oido.com.ar` y `www.oido.com.ar`): las vistas previas
 *   de cada PR se compilan con la misma clave, y en cualquier otro dominio no
 *   se carga ni se manda nada (`hostPermitido`).
 * - PostHog y su grabador van empaquetados con la app, en un pedazo aparte
 *   que se baja con la página ociosa: no se carga código desde los servidores
 *   de PostHog.
 * - A la persona se la identifica sólo con el id interno de la cuenta y su
 *   rol. Nunca nombre, mail ni teléfono.
 * - No se mide ni se graba a la admin, ni «Ver como», ni nada bajo `/admin`:
 *   ahí se ven documentos y mails de otras personas.
 * - Sólo se graba a quien entró con su cuenta (2026-12-29). A quien navega sin
 *   sesión se le cuentan las visitas y los clics, sin grabación, y su
 *   navegador no baja el grabador.
 * - Los campos de texto se graban tapados (`maskAllInputs`). Lo que lleva la
 *   clase `ph-no-capture` (`NO_CAPTURAR`) no se graba ni se mide: el chat, la
 *   verificación de identidad y de comercio, el CV.
 * - Antes de salir, `antesDeEnviar` sanea toda dirección (`sanearRuta`): sin
 *   `?…` ni `#…`, y los tramos variables (ids, tokens) como `[id]`.
 * - Guarda su estado en `localStorage`, sin cookies.
 * - Topes propios (ADR-0030): `TOPE_EVENTOS` por sesión de navegador y
 *   `NEXT_PUBLIC_POSTHOG_RECORDING_SAMPLE`, la fracción de sesiones grabadas.
 * - Apagado lo que no se usa: encuestas, feature flags, captura de errores
 *   (eso va a Sentry), web vitals, «tours», experimentos.
 */

/** Clave pública del proyecto (no es un secreto). Sin ella, todo apagado. */
const CLAVE = process.env.NEXT_PUBLIC_POSTHOG_KEY ?? "";
/** Servidores de PostHog en la Unión Europea, salvo que se indique otro. */
export const HOST_POR_DEFECTO = "https://eu.i.posthog.com";
const HOST = process.env.NEXT_PUBLIC_POSTHOG_HOST || HOST_POR_DEFECTO;

/** Los dominios de producción: los únicos donde se mide y se graba. */
export const HOSTS_DE_PRODUCCION: readonly string[] = ["oido.com.ar", "www.oido.com.ar"];

/**
 * Los dominios donde se mide: los de producción más los de
 * `NEXT_PUBLIC_POSTHOG_HOSTS` (lista separada por comas, sin puerto; la usan
 * las pruebas para permitir `localhost`). En cualquier otro —las vistas
 * previas de `*.workers.dev`, que se compilan con la misma clave— nada.
 */
export function hostsPermitidos(extra: string | undefined): string[] {
  const sumados = (extra ?? "")
    .split(",")
    .map((h) => h.trim().toLowerCase())
    .filter(Boolean);
  return [...HOSTS_DE_PRODUCCION, ...sumados];
}
const HOSTS = hostsPermitidos(process.env.NEXT_PUBLIC_POSTHOG_HOSTS);

/** ¿Esta página está en un dominio donde se mide? */
export function hostPermitido(): boolean {
  return typeof window !== "undefined" && HOSTS.includes(window.location.hostname.toLowerCase());
}

/**
 * Máximo de eventos por sesión de navegador (la pestaña, aunque recargue): un
 * bucle no quema el cupo. Los pedazos de la grabación no cuentan acá: su tope
 * es `fraccionGrabada`.
 */
export const TOPE_EVENTOS = 1000;

/** La clase que PostHog respeta: lo que la lleva no se graba ni se mide. */
export const NO_CAPTURAR = "ph-no-capture";

/** La grabación de una sesión que duró menos que esto no se guarda. */
export const DURACION_MINIMA_MS = 2000;

/**
 * Qué fracción de las sesiones se graba, de 0 a 1 (`0.25` = una de cada
 * cuatro). Sin la variable, o con un valor que no es un número, todas.
 */
export function fraccionGrabada(crudo: string | undefined): number {
  if (crudo === undefined || crudo.trim() === "") return 1;
  const n = Number(crudo);
  if (!Number.isFinite(n)) return 1;
  return Math.min(1, Math.max(0, n));
}
const FRACCION = fraccionGrabada(process.env.NEXT_PUBLIC_POSTHOG_RECORDING_SAMPLE);

const ROL = ["worker", "employer"] as const;
export type RolMedible = (typeof ROL)[number];

/**
 * Los eventos del embudo y, para cada uno, sus propiedades con los únicos
 * valores que pueden tomar: así ningún llamado manda un nombre o un id por
 * descuido. Los demás eventos (clics, páginas, mapas de calor) los junta
 * PostHog solo.
 */
/** Tramos de minutos desde una invitación hasta la respuesta (ADR-0046). */
export const MINUTOS_DESDE_LA_INVITACION = ["0-5", "5-15", "15-60", "60-240", "240+"] as const;

export const EVENTOS = {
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
  /** El comercio invitó a una persona a un turno (ADR-0046): cuántas esperan
   *  respuesta en ese turno después de ésta. */
  invitacion_enviada: { esperando: ["1", "2", "3", "4", "5", "6", "7", "8", "9", "10"] },
  /** Quien recibió la invitación dijo «Voy» o «No puedo»: minutos desde que
   *  la recibió, en tramos. */
  invitacion_aceptada: { minutos: MINUTOS_DESDE_LA_INVITACION },
  invitacion_rechazada: { minutos: MINUTOS_DESDE_LA_INVITACION },
  /** La persona vio vencida una invitación que no contestó (una vez por invitación). */
  invitacion_vencida: {},
  /** El comercio ve cubierto un turno: si lo cubrió una invitación o una postulación. */
  turno_cubierto: { via: ["invitacion", "postulacion"] },
} as const satisfies Record<string, Record<string, readonly string[]>>;

export type Evento = keyof typeof EVENTOS;
type Spec<E extends Evento> = (typeof EVENTOS)[E];
export type PropiedadesDe<E extends Evento> = {
  [K in keyof Spec<E>]: Spec<E>[K] extends readonly (infer V)[] ? V : never;
};

/** Eventos que valen una sola vez por carga de página. */
const UNA_VEZ: ReadonlySet<string> = new Set<Evento>(["alta_iniciada"]);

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

/**
 * Una dirección como se manda: si trae dominio lo conserva (sirve para saber
 * de dónde llegó la visita), y el camino va saneado. `$direct` es la marca de
 * PostHog para «no vino de ningún lado».
 */
export function sanearDireccion(valor: string): string {
  if (valor === "$direct" || valor === "") return valor;
  const conDominio = /^([a-z][a-z0-9+.-]*:\/\/[^/?#]*)/i.exec(valor);
  if (!conDominio) return sanearRuta(valor);
  const ruta = sanearRuta(valor);
  return `${conDominio[1].toLowerCase()}${ruta === "/" ? "" : ruta}`;
}

/** ¿La ruta (ya saneada o no) es del panel de admin? Ahí no se mide. */
export function esDeAdmin(ruta: string): boolean {
  const limpia = sanearRuta(ruta);
  return limpia === "/admin" || limpia.startsWith("/admin/");
}

/**
 * Deja sólo las propiedades de la lista del evento, con valores enumerados.
 * Devuelve `null` si el evento no es del embudo.
 */
export function propiedadesPermitidas(
  evento: string,
  props: Record<string, unknown> | undefined
): Record<string, string> | null {
  if (!Object.prototype.hasOwnProperty.call(EVENTOS, evento)) return null;
  const spec = EVENTOS[evento as Evento] as Record<string, readonly string[]>;
  const limpias: Record<string, string> = {};
  for (const clave of Object.keys(spec)) {
    const valor = props?.[clave];
    if (typeof valor === "string" && spec[clave].includes(valor)) limpias[clave] = valor;
  }
  return limpias;
}

/** A quién se está midiendo. Mientras no se sabe, no se carga nada. */
export type Audiencia = "desconocida" | "medible" | "excluida";
/** Lo único que se sabe de la persona: el id interno de su cuenta y su rol. */
export type Persona = { id: string; rol: RolMedible };

// eslint-disable-next-line @typescript-eslint/no-explicit-any -- el tipo de PostHog (`Properties`)
type Propiedades = Record<string, any>;
type Captura = {
  event: string;
  properties?: Propiedades;
  $set?: Propiedades;
  $set_once?: Propiedades;
};

/** Lo que se usa de PostHog (y lo que las pruebas reemplazan). */
type Cliente = {
  capture: (evento: string, props?: Record<string, unknown>) => unknown;
  identify: (id: string, props?: Record<string, unknown>) => unknown;
  register: (props: Record<string, unknown>) => unknown;
  reset: () => unknown;
  startSessionRecording: () => unknown;
  stopSessionRecording: () => unknown;
};
type Pendiente = { evento: string; props: Record<string, string> };

let audiencia: Audiencia = "desconocida";
let persona: Persona | null = null;
/** El id con el que PostHog quedó identificado en esta carga de página. */
let identificada: string | null = null;
let rolRegistrado: string | null = null;
let cliente: Cliente | null = null;
let cargando = false;
let apagada = false;
let grabando = false;
let esperandoMinimo = false;
/** El grabador viaja en su propio pedazo: se baja sólo cuando hay a quién grabar. */
let grabadorListo = false;
let cargandoGrabador = false;
let pendientes: Pendiente[] = [];
const yaMedidos = new Set<string>();

/** ¿Hay clave y el dominio es de los permitidos? Si no, la medición no existe. */
export function analiticaActiva(): boolean {
  return CLAVE !== "" && hostPermitido();
}

/** El navegador pidió que no lo sigan («Do Not Track»). */
function pidioNoSeguir(): boolean {
  if (typeof navigator === "undefined") return false;
  const dnt = (navigator as Navigator & { msDoNotTrack?: string }).doNotTrack;
  return dnt === "1" || dnt === "yes";
}

const CLAVE_CUENTA = "oido_medicion_eventos";
const CLAVE_GRABA = "oido_medicion_graba";
let cuentaEnMemoria = 0;

function leerDeLaSesion(clave: string): string | null {
  try {
    return window.sessionStorage.getItem(clave);
  } catch {
    return null;
  }
}

function guardarEnLaSesion(clave: string, valor: string): void {
  try {
    window.sessionStorage.setItem(clave, valor);
  } catch {
    // Sin `sessionStorage` (modo privado estricto) el tope vale por carga de página.
  }
}

/** Cuenta un evento más; `false` si esta sesión de navegador ya llegó al tope. */
function hayCupo(): boolean {
  const guardados = Number(leerDeLaSesion(CLAVE_CUENTA));
  const hasta = Math.max(cuentaEnMemoria, Number.isFinite(guardados) ? guardados : 0);
  if (hasta >= TOPE_EVENTOS) return false;
  cuentaEnMemoria = hasta + 1;
  guardarEnLaSesion(CLAVE_CUENTA, String(cuentaEnMemoria));
  return true;
}

/**
 * ¿Esta sesión de navegador se graba? Se sortea una vez y se recuerda, para
 * que una recarga no cambie la respuesta.
 */
function estaSesionSeGraba(): boolean {
  if (FRACCION >= 1) return true;
  if (FRACCION <= 0) return false;
  const guardado = leerDeLaSesion(CLAVE_GRABA);
  if (guardado === "1" || guardado === "0") return guardado === "1";
  const graba = Math.random() < FRACCION;
  guardarEnLaSesion(CLAVE_GRABA, graba ? "1" : "0");
  return graba;
}

/** Claves que llevan una dirección: `$current_url`, `$pathname`, `$referrer`, `attr__href`… */
const ES_DIRECCION = /(url|pathname|referrer|href)$/i;

function sanearDirecciones(props: Propiedades | undefined): void {
  if (!props) return;
  for (const clave of Object.keys(props)) {
    if (ES_DIRECCION.test(clave) && typeof props[clave] === "string") {
      props[clave] = sanearDireccion(props[clave]);
    }
  }
}

/**
 * Un pedazo de la grabación: la dirección de cada pantalla viaja adentro (el
 * evento «meta» de rrweb, tipo 4, y los propios de PostHog, tipo 5).
 */
function sanearGrabacion(props: Propiedades): void {
  const datos: unknown = props.$snapshot_data;
  const eventos = Array.isArray(datos) ? datos : datos ? [datos] : [];
  for (const e of eventos) {
    if (!e || typeof e !== "object") continue;
    const { type, data } = e as { type?: number; data?: Propiedades };
    if (!data || typeof data !== "object") continue;
    if (type === 4 && typeof data.href === "string") data.href = sanearDireccion(data.href);
    if (type === 5 && data.payload && typeof data.payload === "object") {
      sanearDirecciones(data.payload as Propiedades);
    }
  }
}

function rutaActual(): string {
  return typeof window === "undefined" ? "/" : window.location.pathname;
}

/**
 * Último filtro, sobre TODO lo que PostHog está por mandar (`before_send`),
 * también los pedazos de la grabación: nada sale si la sesión está excluida o
 * la pantalla es del panel de admin, y las direcciones salen saneadas.
 */
export function antesDeEnviar<T extends Captura>(captura: T | null): T | null {
  if (!captura) return null;
  if (audiencia === "excluida" || !hostPermitido()) return null;
  const props = captura.properties ?? {};
  const url = typeof props.$current_url === "string" ? props.$current_url : rutaActual();
  if (esDeAdmin(url) || esDeAdmin(rutaActual())) return null;

  if (captura.event === "$snapshot") {
    sanearGrabacion(props);
    return captura;
  }
  if (!hayCupo()) return null;

  sanearDirecciones(props);
  sanearDirecciones(captura.$set);
  sanearDirecciones(captura.$set_once);
  // El título de la pestaña puede llevar el nombre de una persona o un comercio.
  delete props.title;
  // Clics: el destino de cada link de la cadena de elementos.
  if (Array.isArray(props.$elements)) {
    for (const el of props.$elements as Propiedades[]) sanearDirecciones(el);
  }
  if (typeof props.$elements_chain === "string") {
    props.$elements_chain = props.$elements_chain.replace(
      /((?:attr__)?href=")([^"]*)(")/g,
      (_todo: string, a: string, href: string, c: string) => `${a}${sanearDireccion(href)}${c}`
    );
  }
  // Mapas de calor: `{ dirección: [puntos] }`.
  const calor: unknown = props.$heatmap_data;
  if (calor && typeof calor === "object") {
    const limpio: Propiedades = {};
    for (const [direccion, puntos] of Object.entries(calor as Propiedades)) {
      if (esDeAdmin(direccion)) continue;
      const clave = sanearDireccion(direccion);
      limpio[clave] = [...(limpio[clave] ?? []), ...(Array.isArray(puntos) ? puntos : [])];
    }
    props.$heatmap_data = limpio;
  }
  return captura;
}

/** Un pedido de red visto por el grabador: sólo queda su dirección saneada. */
export function sanearPedidoDeRed<T extends { name?: string }>(pedido: T): T {
  if (typeof pedido.name === "string") pedido.name = sanearDireccion(pedido.name);
  return pedido;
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

/** Pone a PostHog al día con la audiencia y la persona de este momento. */
function alDia(): void {
  if (!cliente) return;
  if (audiencia === "excluida") {
    if (grabando) {
      cliente.stopSessionRecording();
      grabando = false;
    }
    // La próxima sesión medible no hereda a quien estaba identificada.
    if (identificada !== null) {
      cliente.reset();
      identificada = null;
      rolRegistrado = null;
    }
    return;
  }
  if (audiencia !== "medible") return;

  const id = persona?.id ?? null;
  // Cerró sesión o cambió de cuenta: se corta el hilo con la persona anterior.
  if (identificada !== null && identificada !== id) {
    cliente.reset();
    identificada = null;
    rolRegistrado = null;
  }
  const rol = persona?.rol ?? "sin_sesion";
  if (rolRegistrado !== rol) {
    cliente.register({ rol });
    rolRegistrado = rol;
  }
  if (persona && identificada !== persona.id) {
    cliente.identify(persona.id, { rol: persona.rol });
    identificada = persona.id;
  }
  // Sólo se graba a quien entró con su cuenta: sin sesión (o al cerrarla) se
  // siguen contando las visitas, sin grabación.
  if (!persona) {
    if (grabando) {
      cliente.stopSessionRecording();
      grabando = false;
    }
    return;
  }
  if (!grabando && estaSesionSeGraba()) {
    // Entró sin sesión y recién ahora hay a quién grabar: falta el grabador.
    if (!grabadorListo) {
      cargarGrabador();
      return;
    }
    // Una visita que dura menos que el mínimo no llega a grabarse. (El panel
    // de PostHog tiene además su propio mínimo, que no pierde el arranque.)
    const falta = DURACION_MINIMA_MS - performance.now();
    if (falta > 0) {
      if (!esperandoMinimo) {
        esperandoMinimo = true;
        setTimeout(() => {
          esperandoMinimo = false;
          alDia();
        }, falta);
      }
      return;
    }
    cliente.startSessionRecording();
    grabando = true;
  }
}

/**
 * Baja el grabador cuando la persona inició sesión después de que cargó
 * PostHog. Si no baja, esa sesión no se graba y se sigue midiendo.
 */
function cargarGrabador(): void {
  if (grabadorListo || cargandoGrabador) return;
  cargandoGrabador = true;
  import("posthog-js/dist/posthog-recorder").then(
    () => {
      grabadorListo = true;
      cargandoGrabador = false;
      alDia();
    },
    () => {
      cargandoGrabador = false;
    }
  );
}

async function cargar(): Promise<void> {
  try {
    // Sin sesión no se graba: el grabador no se baja.
    const graba = estaSesionSeGraba() && persona !== null;
    // La variante «no-external» no sabe bajar código de los servidores de
    // PostHog: el grabador se importa acá y viaja en este mismo pedazo de la
    // app. Por eso la CSP no necesita ningún `script-src` nuevo.
    const [{ default: posthog }, grabador] = await Promise.all([
      import("posthog-js/dist/module.no-external"),
      graba ? import("posthog-js/dist/posthog-recorder") : Promise.resolve(null),
    ]);
    if (grabador) grabadorListo = true;
    posthog.init(CLAVE, {
      api_host: HOST,
      // Perfil de persona sólo para quien tiene sesión (`identify` con su id
      // interno); las visitas sin sesión quedan anónimas.
      person_profiles: "identified_only",
      // Sin cookies. El hilo de la sesión vive en `localStorage`, para que no
      // se corte en cada navegación ni al recargar.
      persistence: "localStorage",
      respect_dnt: true,
      // Clics, páginas (con el router de Next: cada cambio de dirección) y
      // mapas de calor.
      autocapture: true,
      // Los clics se cuentan sin el texto ni los atributos del elemento: el
      // nombre de otra persona está en el texto de una fila del chat y en el
      // `aria-label` de un marcador del mapa (revisión del 2026-12-19).
      mask_all_text: true,
      mask_all_element_attributes: true,
      capture_pageview: "history_change",
      capture_pageleave: true,
      rageclick: true,
      capture_heatmaps: true,
      // Los «clics muertos» necesitan código que se baja de PostHog.
      capture_dead_clicks: false,
      // Tiempos de los pedidos de red para la grabación; web vitals no (suma
      // eventos sin valor para esto).
      capture_performance: { network_timing: true, web_vitals: false },
      // Los errores van a Sentry.
      capture_exceptions: false,
      // Arranca apagada: la prende `alDia` cuando la sesión es medible.
      disable_session_recording: true,
      session_recording: {
        maskAllInputs: true,
        // De la red, sólo dirección (saneada), método, estado y duración.
        recordHeaders: false,
        recordBody: false,
        maskCapturedNetworkRequestFn: sanearPedidoDeRed,
      },
      disable_surveys: true,
      disable_surveys_automatic_display: true,
      disable_product_tours: true,
      disable_conversations: true,
      disable_web_experiments: true,
      // Sin feature flags: no se evalúa ninguno. No va `advanced_disable_flags`
      // porque ése apaga también el pedido de la configuración del proyecto
      // (si la grabación está prendida en el panel), y sin ella el grabador
      // no arranca.
      advanced_disable_feature_flags: true,
      disable_external_dependency_loading: true,
      mask_personal_data_properties: true,
      before_send: antesDeEnviar,
    });
    cliente = posthog;
    alDia();
    const cola = pendientes;
    pendientes = [];
    if (audiencia === "medible") for (const p of cola) posthog.capture(p.evento, p.props);
  } catch {
    // Si el paquete no carga, la app sigue igual y no se mide.
    apagada = true;
    pendientes = [];
  }
}

function puedeMedirse(): boolean {
  return (
    analiticaActiva() &&
    !apagada &&
    typeof window !== "undefined" &&
    audiencia === "medible" &&
    !pidioNoSeguir() &&
    !esDeAdmin(rutaActual())
  );
}

function asegurarCarga(): void {
  if (cliente || cargando) return;
  cargando = true;
  cuandoEsteOciosa(() => void cargar());
}

/**
 * Lo decide `components/Analitica.tsx` con la sesión a la vista: a quién se
 * mide y, si tiene sesión, su id interno y su rol. Con «excluida» corta la
 * grabación y deja de mandar.
 */
export function fijarAudiencia(nueva: Audiencia, quien: Persona | null = null): void {
  try {
    audiencia = nueva;
    persona = nueva === "medible" ? quien : null;
    if (nueva !== "medible") pendientes = [];
    if (cliente) alDia();
    else if (puedeMedirse()) asegurarCarga();
  } catch {
    // Sin medición, sin ruido.
  }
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
    if (!limpias || !puedeMedirse()) return;
    if (UNA_VEZ.has(evento) && yaMedidos.has(evento)) return;
    // Se marca recién cuando sale: si todavía no se sabía a quién se mide, el
    // próximo intento vale.
    if (UNA_VEZ.has(evento)) yaMedidos.add(evento);
    if (cliente) {
      cliente.capture(evento, limpias);
      return;
    }
    pendientes.push({ evento, props: limpias });
    asegurarCarga();
  } catch {
    // Sin medición, sin ruido.
  }
}
