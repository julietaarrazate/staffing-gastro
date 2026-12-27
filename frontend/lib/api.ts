import { RANGOS_NUMERICOS } from "@/lib/limites";
import { turnstileHeaders } from "@/lib/turnstile";
import { plural } from "@/lib/format";

// El backend siempre es el servicio remoto en Render. NEXT_PUBLIC_API_URL
// (inyectado en next.config.ts) permite sobrescribirlo si algún día hiciera
// falta apuntar a otro entorno, pero por defecto no hay localhost.
export const API_URL = process.env.NEXT_PUBLIC_API_URL ?? "https://staffya-backend.onrender.com/api/v1";

export class ApiError extends Error {
  status: number;
  /** Código estable que manda el backend junto al mensaje (`detail.code`),
   * para los errores que la pantalla tiene que distinguir, como los de la
   * verificación en dos pasos (ADR-0023). */
  code?: string;
  /** Segundos que pidió esperar el servidor (`Retry-After`) en un 503
   * `server_busy`; en el resto de los errores no viene. */
  retryAfterSeconds?: number;
  constructor(status: number, message: string, code?: string, retryAfterSeconds?: number) {
    super(message);
    this.status = status;
    this.code = code;
    this.retryAfterSeconds = retryAfterSeconds;
  }
}

/** Tipos de error de validación (422) que el backend define con mensaje propio
 * en castellano: se muestran tal cual. */
const OWN_VALIDATION_TYPES = ["zona_requerida", "evento_demasiado_grande"];

/** Nombre en castellano de los campos que de verdad tiene la API (último
 * segmento de `loc`). Si el campo no está acá, el mensaje va sin nombre. */
const FIELD_NAMES: Record<string, string> = {
  email: "Mail",
  password: "Contraseña",
  new_password: "Contraseña",
  full_name: "Nombre",
  name: "Nombre",
  body: "Mensaje",
  text: "Texto",
  subject: "Asunto",
  title: "Título",
  description: "Descripción",
  notes: "Notas",
  comment: "Comentario",
  reason: "Motivo",
  bio: "Presentación",
  city: "Ciudad",
  address: "Dirección",
  dress_code: "Código de vestimenta",
  opening_hours: "Horario",
  barrio: "Barrio",
  count: "Cantidad",
  roles: "Roles",
  pay_amount: "Pago",
  years_experience: "Años de experiencia",
  rating: "Puntaje",
  capacity: "Capacidad",
  start_at: "Inicio",
  end_at: "Fin",
  birth_date: "Fecha de nacimiento",
  photo_url: "Foto",
  cv_url: "CV",
  cv_file: "CV",
};

const num = (v: unknown): number | undefined => {
  const n = typeof v === "string" ? Number(v) : v;
  return typeof n === "number" && Number.isFinite(n) ? n : undefined;
};

/** Texto en castellano de un error de validación de Pydantic v2, por su
 * `type` (y `ctx`, del que el backend sólo deja pasar las cotas numéricas
 * del esquema: `backend/app/main.py`, `_CTX_PERMITIDO`). Nunca usa el `msg`
 * en inglés ni el valor que mandó la persona. `null` si no se reconoce el
 * tipo. */
function validationText(type: string, field: string | undefined, ctx: Record<string, unknown>): string | null {
  const rango = field ? RANGOS_NUMERICOS[field] : undefined;
  const entre = rango && rango.min !== undefined && rango.max !== undefined ? `Entre ${rango.min} y ${rango.max}` : null;
  switch (type) {
    case "string_too_long": {
      const n = num(ctx.max_length);
      return n === undefined ? "Es demasiado largo" : `Máximo ${plural(n, "caracter", "caracteres")}`;
    }
    case "string_too_short": {
      const n = num(ctx.min_length);
      if (n === undefined) return "Es demasiado corto";
      return n <= 1 ? "No puede estar vacío" : `Mínimo ${n} caracteres`;
    }
    case "too_long": {
      const n = num(ctx.max_length);
      return n === undefined ? "Hay demasiados elementos" : `Máximo ${n} elementos`;
    }
    case "too_short": {
      const n = num(ctx.min_length);
      return n === undefined || n <= 1 ? "Falta elegir al menos uno" : `Al menos ${n} elementos`;
    }
    case "less_than_equal":
    case "less_than": {
      if (entre) return entre;
      const n = num(ctx.le ?? ctx.lt);
      return n === undefined ? "El número es demasiado grande" : `Máximo ${n}`;
    }
    case "greater_than_equal":
    case "greater_than": {
      if (entre) return entre;
      const n = num(ctx.ge ?? ctx.gt);
      return n === undefined ? "El número es demasiado chico" : `Mínimo ${n}`;
    }
    case "missing":
      return "Falta completarlo";
    case "value_error":
      // El texto de un validador nunca viaja (puede repetir lo que se mandó):
      // sólo se reconoce el del mail, por el campo. El resto, «Revisá los
      // datos.».
      if (field === "email") return "Tiene que ser un mail válido";
      return null;
    case "int_parsing":
    case "float_parsing":
    case "decimal_parsing":
    case "decimal_type":
    case "int_type":
    case "float_type":
      return "Tiene que ser un número";
    case "decimal_max_digits":
    case "decimal_whole_digits":
      return "El número es demasiado grande";
    case "decimal_max_places":
      return "Con menos decimales";
    case "date_from_datetime_parsing":
    case "date_parsing":
    case "date_type":
    case "datetime_from_date_parsing":
    case "datetime_parsing":
    case "datetime_type":
      return "Tiene que ser una fecha válida";
    case "string_pattern_mismatch":
    case "string_type":
    case "enum":
    case "literal_error":
      return "No es un valor válido";
    default:
      return null;
  }
}

function lowerFirst(s: string) {
  return s.charAt(0).toLowerCase() + s.slice(1);
}

/** Traduce el `detail` en forma de lista de un 422 de Pydantic. */
function validationListMessage(items: unknown[]): string {
  const partes: string[] = [];
  for (const item of items) {
    const { type, msg, loc, ctx } = (item ?? {}) as {
      type?: unknown;
      msg?: unknown;
      loc?: unknown;
      ctx?: unknown;
    };
    if (typeof type !== "string") continue;
    // Mensaje propio del backend, ya en castellano: tal cual.
    if (OWN_VALIDATION_TYPES.includes(type) && typeof msg === "string") return msg;
    const strings = Array.isArray(loc) ? loc.filter((l): l is string => typeof l === "string") : [];
    const field = strings[strings.length - 1];
    const texto = validationText(type, field, ctx && typeof ctx === "object" ? (ctx as Record<string, unknown>) : {});
    if (!texto) continue;
    const nombre = field ? FIELD_NAMES[field] : undefined;
    const parte = nombre ? `${nombre}: ${lowerFirst(texto)}` : texto;
    if (!partes.includes(parte)) partes.push(parte);
  }
  return partes.length ? partes.slice(0, 3).join(" · ") : "Revisá los datos.";
}

/** `detail` del backend: un texto, o `{code, message}` cuando el error trae
 * un código, o la lista de un 422 de validación (se traduce por tipo). */
export function parseErrorDetail(detail: unknown): { message: string; code?: string } {
  if (typeof detail === "string") return { message: detail };
  if (Array.isArray(detail)) return { message: validationListMessage(detail) };
  if (detail && typeof detail === "object") {
    const { message, code } = detail as { message?: unknown; code?: unknown };
    if (typeof message === "string") {
      return { message, code: typeof code === "string" ? code : undefined };
    }
  }
  return { message: "Error inesperado" };
}

// --- Verificación en dos pasos de la admin (ADR-0023) ----------------------
// Una sesión admin sin la verificación recibe 403 con uno de estos códigos en
// cualquier endpoint. `AuthProvider` registra qué hacer (llevar al alta, o
// cerrar la sesión vieja); acá sólo se avisa, venga de la pantalla que venga.
export const TWO_FACTOR_GATE_CODES = ["two_factor_setup_required", "two_factor_required"] as const;
export type TwoFactorGateCode = (typeof TWO_FACTOR_GATE_CODES)[number];
let onTwoFactorGate: ((code: TwoFactorGateCode) => void) | null = null;

export function setTwoFactorGateHandler(handler: ((code: TwoFactorGateCode) => void) | null) {
  onTwoFactorGate = handler;
}

function isGateCode(code: string | undefined): code is TwoFactorGateCode {
  return (TWO_FACTOR_GATE_CODES as readonly string[]).includes(code ?? "");
}

/** Error de red/timeout: el backend no respondió (dormido, caído, sin
 * conexión) — distinto de un ApiError con status HTTP. Se usa para NO
 * cerrar la sesión cuando el problema es que el server no está, no que el
 * token sea inválido. */
export class NetworkError extends Error {
  /** true si fue por el timeout (el server tardó), no por falta de conexión. */
  timeout: boolean;
  constructor(message: string, opts?: { timeout?: boolean }) {
    super(message);
    this.timeout = opts?.timeout ?? message.includes("tardó");
  }
}

/** Los tres avisos de red, UNO solo cada uno: sin conexión, el servidor tardó
 * y el límite de intentos (429). Las pantallas y `auth-context` los importan
 * en vez de escribir su propia versión. */
export const NO_CONNECTION_MESSAGE =
  "No hay conexión con el servidor. Revisá tu internet e intentá de nuevo.";
export const TIMEOUT_MESSAGE = "El servidor tardó demasiado en responder.";
export const RATE_LIMITED_MESSAGE = "Demasiados intentos. Esperá un momento y volvé a probar.";
/** El 503 con código `server_busy`: el servidor está saturado de altas o
 * ingresos y rechaza lo que excede su capacidad. No es el 429 (el límite de
 * intentos de la persona) ni el 503 de Render al arrancar (sin código). */
export const SERVER_BUSY_CODE = "server_busy";
export const SERVER_BUSY_MESSAGE = "Está entrando mucha gente. Probá de nuevo en unos segundos.";
/** Espera por defecto si `Retry-After` falta o no es un número válido. */
export const SERVER_BUSY_DEFAULT_WAIT_SECONDS = 5;
/** Tope de la espera: un `Retry-After` enorme no deja el botón trabado ni
 * desborda el temporizador del navegador. */
export const SERVER_BUSY_MAX_WAIT_SECONDS = 60;

const ENGLISH_HTTP_TEXT =
  /^(internal server error|bad gateway|service unavailable|gateway time-?out|server error|bad request|not found|unauthorized|forbidden)\.?$/i;

/** Mensaje para una respuesta con error SIN `detail` propio (o con el
 * `statusText` en inglés del servidor/proxy: «Bad Gateway»). Nunca se muestra
 * el statusText crudo. */
export function statusFallbackMessage(status: number): string {
  if (status === 502 || status === 503 || status === 504) {
    return "El servidor no está disponible en este momento. Probá de nuevo en unos minutos.";
  }
  if (status >= 500) return "Algo falló de nuestro lado. Probá de nuevo en unos minutos.";
  if (status === 429) return RATE_LIMITED_MESSAGE;
  if (status === 408) return `${TIMEOUT_MESSAGE} Probá de nuevo.`;
  if (status === 401) return "Tu sesión no es válida. Volvé a ingresar.";
  if (status === 403) return "No tenés permiso para hacer esto.";
  if (status === 404) return "No encontramos lo que buscás.";
  return "No pudimos completar la acción. Probá de nuevo.";
}

/** «30 segundos», «1 minuto», «15 minutos», «2 horas» (redondea para arriba). */
export function waitText(seconds: number): string {
  const s = Math.max(1, Math.ceil(seconds));
  if (s < 60) return plural(s, "segundo", "segundos");
  const m = Math.ceil(s / 60);
  if (m < 60) return plural(m, "minuto", "minutos");
  const h = Math.ceil(m / 60);
  return plural(h, "hora", "horas");
}

/** Si el 429 no dice cuánto esperar, lo agrega desde `Retry-After`. */
export function withRetryAfter(message: string, retryAfter: string | null): string {
  const secs = retryAfter == null ? NaN : Number(retryAfter);
  if (!Number.isFinite(secs) || secs <= 0) return message;
  if (/\d+\s*(segundo|minuto|hora)/i.test(message)) return message;
  return `${message.replace(/\s*[.]?\s*$/, "")}. Esperá ${waitText(secs)} y volvé a probar.`;
}

/** Segundos de `Retry-After` de un `server_busy` (5 si falta o es inválido; tope 60). */
export function serverBusyWaitSeconds(retryAfter: string | null): number {
  const secs = retryAfter == null || retryAfter.trim() === "" ? NaN : Number(retryAfter);
  return Number.isFinite(secs) && secs > 0
    ? Math.min(Math.ceil(secs), SERVER_BUSY_MAX_WAIT_SECONDS)
    : SERVER_BUSY_DEFAULT_WAIT_SECONDS;
}

/** El servidor rechazó el pedido por saturación (503 `server_busy`). La
 * pantalla muestra el mensaje y espera `err.retryAfterSeconds` antes de
 * dejar reintentar; la app no reintenta sola. */
export function isServerBusy(err: unknown): err is ApiError {
  return err instanceof ApiError && err.status === 503 && err.code === SERVER_BUSY_CODE;
}

/** El backend frenó el pedido por el límite de intentos (HTTP 429, ver
 * `core/rate_limit.py`). */
export function isRateLimited(err: unknown): boolean {
  return err instanceof ApiError && err.status === 429;
}

/** El backend no está disponible por un rato: sin conexión, timeout, o un
 * 5xx/408/429 (Render responde 502-504 mientras arranca en frío). Eso no dice
 * nada de la validez del token, así que nunca debe cerrar la sesión: sólo
 * una respuesta de auth (401/403) la invalida. */
export function isTransientFailure(err: unknown): boolean {
  if (err instanceof NetworkError) return true;
  if (!(err instanceof ApiError)) return false;
  return err.status >= 500 || err.status === 408 || err.status === 429;
}

// --- La sesión: lo que ven las pantallas y lo que se manda -----------------
//
// La sesión vive en dos cookies `HttpOnly` que la página no puede leer
// (ADR-0035): el navegador las adjunta solo. Acá no hay ningún token que
// guardar ni que mandar. Lo que el contexto expone como `token` es un
// **identificador de la sesión** sin valor fuera de esta pestaña
// (`nuevaSesionEnCookie`): las pantallas lo siguen pasando a `api.get(path,
// token)` y lo usan de dependencia en sus efectos, como antes, y cambia sólo
// cuando la sesión cambia de manos (ingreso, salida, «Ver como»), nunca al
// renovarse.
//
// Qué sale en cada pedido, según lo que trae:
// - **el identificador de la sesión en curso**: sin `Authorization`, con la
//   marca de la app (`X-Oido-App`, sin ella el servidor no mira la cookie) y
//   la cuenta que la pestaña cree ser (`X-Oido-Cuenta`);
// - **el identificador de una sesión que ya no es la de la pestaña** (un
//   pedido que quedó de la cuenta anterior): no sale. La cookie ya es de
//   otra sesión, y saldría a nombre de quien entró después;
// - **un token de verdad** (el de «Ver como», que vive en la memoria de la
//   pestaña de la admin): en `Authorization`, tal cual;
// - **nada**: un pedido sin sesión (ingresar, lo público).
const PREFIJO_SESION_EN_COOKIE = "sesion-en-cookie:";
let sesiones = 0;
let sessionToken: string | null = null;
/** De qué cuenta es cada sesión en cookie de esta pestaña (su id, que no es
 * un secreto). */
const cuentaDeLaSesion = new Map<string, string>();
let renewOnUnauthorized: (() => Promise<boolean>) | null = null;

/** Identificador nuevo para una sesión que vive en las cookies. No es un
 * secreto ni sirve fuera de esta pestaña: nunca viaja. */
export function nuevaSesionEnCookie(): string {
  sesiones += 1;
  return `${PREFIJO_SESION_EN_COOKIE}${sesiones}`;
}

export function esSesionEnCookie(token: string | null | undefined): boolean {
  return typeof token === "string" && token.startsWith(PREFIJO_SESION_EN_COOKIE);
}

/** La marca de la app y el header de la cuenta (`backend/app/core/origin.py`
 * e `identity/api/dependencies.py`). */
export const APP_HEADER = "X-Oido-App";
export const ACCOUNT_HEADER = "X-Oido-Cuenta";
/** Pedidos sin sesión de la pestaña que igual usan una cookie (la de
 * renovación): llevan la marca de la app. */
const CON_MARCA_SIN_SESION = ["/auth/refresh", "/auth/logout"];

/** Cómo terminó el intento de renovar: renovada; sin poder saberlo
 * (el servidor no contestó); con un error propio de quien renueva (viendo
 * como otra persona); o rechazado, que es una sesión que ya no existe. */
type RenewOutcome =
  | { kind: "renewed" }
  | { kind: "transient" }
  | { kind: "error"; error: ApiError }
  | { kind: "ended" };
let renewing: Promise<RenewOutcome> | null = null;

/** Código de un 401 con la sesión terminada: nunca se muestra «No
 * autorizado» (U112). `AuthProvider` ya dejó el contexto sin sesión y la
 * pantalla protegida lleva al ingreso; este texto es lo que alcanza a verse
 * mientras tanto. */
export const SESSION_EXPIRED_CODE = "session_expired";
export const SESSION_EXPIRED_MESSAGE = "Tu sesión venció. Volvé a ingresar.";
/** El backend lo manda en el 403 de una cuenta suspendida, al ingresar (con
 * la contraseña correcta, o con Google) y al renovar la sesión (ADR-0024). */
export const ACCOUNT_SUSPENDED_CODE = "account_suspended";

/** ¿El servidor rechazó porque la cuenta está suspendida? */
export function isAccountSuspended(err: unknown): boolean {
  return err instanceof ApiError && err.status === 403 && err.code === ACCOUNT_SUSPENDED_CODE;
}

/** Arranca (o termina, con `null`) una sesión: login, logout, impersonar. */
export function bindSessionToken(token: string | null) {
  sessionToken = token;
  // Sin sesión no queda ninguna cuenta que recordar. Con «Ver como» sí: al
  // volver, la sesión de la admin es la misma de antes.
  if (token === null) cuentaDeLaSesion.clear();
  frenadaPorTerminos = false;
  // La renovación que estuviera en curso era de la sesión anterior: la
  // nueva no la comparte (si no, su resultado se leería como propio).
  renewing = null;
}

export function hasBoundSession(): boolean {
  return sessionToken !== null;
}

/** La sesión en curso en esta pestaña (su identificador, o el token de «Ver
 * como»), o `null`. */
export function boundSessionToken(): string | null {
  return sessionToken;
}

/** De qué cuenta es la sesión en cookie en curso: desde acá sus pedidos lo
 * dicen (`X-Oido-Cuenta`), y si la cookie pasó a ser de otra cuenta (otra
 * pestaña ingresó con otra) el servidor contesta 409 en vez de operar a
 * nombre de la otra. Con «Ver como» en curso no cambia nada: la cuenta
 * mirada no tiene cookie. */
export function setSessionAccount(accountId: string) {
  if (sessionToken !== null && esSesionEnCookie(sessionToken)) {
    cuentaDeLaSesion.set(sessionToken, accountId);
  }
}

/** El servidor rechazó un pedido de la sesión en curso porque la cookie es
 * de otra cuenta (`session_account_mismatch`). `AuthProvider` registra qué
 * hacer: arrancar la pestaña de nuevo. */
export const SESSION_ACCOUNT_MISMATCH_CODE = "session_account_mismatch";
let onAccountMismatch: (() => void) | null = null;

export function setAccountMismatchHandler(handler: (() => void) | null) {
  onAccountMismatch = handler;
}

/** El servidor frenó un pedido porque falta aceptar los Términos vigentes
 * (`terms_acceptance_required`, ADR-0035 punto 6). Lo escucha el cartel
 * (`components/TerminosNuevos.tsx`). */
export const TERMS_REQUIRED_CODE = "terms_acceptance_required";
let onTermsRequired: (() => void) | null = null;
let frenadaPorTerminos = false;

export function setTermsRequiredHandler(handler: (() => void) | null) {
  onTermsRequired = handler;
}

/** ¿El servidor le frenó algún pedido a la sesión en curso por los Términos?
 * Si pasó, lo que las pantallas pidieron no llegó: después de aceptar hay que
 * pedirlo de nuevo. Se anota aunque todavía no haya nadie escuchando (el
 * primer pedido tras ingresar sale antes de que el cartel se monte). */
export function sesionFrenadaPorTerminos(): boolean {
  return frenadaPorTerminos;
}

/** El servidor frenó publicar o postularse porque falta confirmar el email
 * (403 `email_not_confirmed`). Lo escucha `components/EmailSinConfirmar.tsx`,
 * que muestra el aviso con «Reenviar mail»; las pantallas no muestran además
 * su error de siempre (`isEmailNotConfirmed`). */
export const EMAIL_NOT_CONFIRMED_CODE = "email_not_confirmed";
let onEmailNotConfirmed: (() => void) | null = null;

export function setEmailNotConfirmedHandler(handler: (() => void) | null) {
  onEmailNotConfirmed = handler;
}

/** ¿El servidor rechazó porque falta confirmar el email? */
export function isEmailNotConfirmed(err: unknown): boolean {
  return err instanceof ApiError && err.status === 403 && err.code === EMAIL_NOT_CONFIRMED_CODE;
}

/** Cómo renovar ante un 401 (lo registra `AuthProvider`). Devuelve `true` si
 * la sesión quedó renovada (el servidor emitió las cookies nuevas), o `false`
 * si ya no existe (renovación vencida o revocada). Si el servidor no
 * contestó, tira ese error (no se sabe nada de la sesión); si tira un
 * `ApiError`, es el que recibe la pantalla. */
export function setUnauthorizedHandler(handler: (() => Promise<boolean>) | null) {
  renewOnUnauthorized = handler;
}

/** Una sola renovación a la vez: diez requests que reciben 401 juntas (la
 * PWA que vuelve de estar suspendida) comparten el mismo refresh. */
function renewOnce(handler: () => Promise<boolean>): Promise<RenewOutcome> {
  if (!renewing) {
    const mine: Promise<RenewOutcome> = handler()
      .then(
        (fresh): RenewOutcome => (fresh ? { kind: "renewed" } : { kind: "ended" }),
        (err): RenewOutcome => {
          if (isTransientFailure(err)) return { kind: "transient" };
          if (err instanceof ApiError) return { kind: "error", error: err };
          return { kind: "ended" };
        }
      )
      .finally(() => {
        if (renewing === mine) renewing = null;
      });
    renewing = mine;
  }
  return renewing;
}

type RequestOptions = RequestInit & {
  token?: string | null;
  timeoutMs?: number;
  idempotencyKey?: string;
  /** Interno: ya se reintentó una vez tras un 401. */
  retried?: boolean;
  /** No avisar a `onTwoFactorGate` (ver `backgroundApi`). */
  skipTwoFactorGate?: boolean;
};

/**
 * Cuenta las mutaciones (POST/PUT/PATCH/DELETE) al empezar Y al terminar.
 * Un GET en vuelo sólo se comparte si no cambió desde que salió
 * (ver `getDeduplicado`): así ningún GET pedido después de una mutación, ni
 * durante ella, se cuelga de una lectura que el servidor hizo antes.
 */
let epocaMutaciones = 0;

async function request<T>(path: string, options: RequestOptions = {}): Promise<T> {
  if (!options.method || options.method === "GET") return pedir<T>(path, options);
  epocaMutaciones++;
  try {
    return await pedir<T>(path, options);
  } finally {
    epocaMutaciones++;
  }
}

async function pedir<T>(path: string, options: RequestOptions = {}): Promise<T> {
  const {
    token: requested,
    headers,
    timeoutMs,
    idempotencyKey,
    retried,
    skipTwoFactorGate,
    ...rest
  } = options;
  const enCookie = esSesionEnCookie(requested);
  // Un pedido que quedó de una sesión anterior de esta pestaña: la cookie ya
  // es de otra sesión (o no hay ninguna). No sale.
  if (enCookie && requested !== sessionToken) {
    throw new ApiError(401, SESSION_EXPIRED_MESSAGE, SESSION_EXPIRED_CODE);
  }
  const cuenta = enCookie ? cuentaDeLaSesion.get(requested!) : undefined;
  const conMarca = enCookie || (!requested && CON_MARCA_SIN_SESION.includes(path));

  // Timeout opcional vía AbortController: sin esto, un backend dormido
  // (cold start de Render) cuelga el fetch indefinidamente. Sólo se aplica
  // cuando el caller pide `timeoutMs` (p. ej. el chequeo de sesión al abrir).
  const controller = timeoutMs != null ? new AbortController() : undefined;
  const timer =
    controller != null ? setTimeout(() => controller.abort(), timeoutMs) : undefined;

  let res: Response;
  try {
    res = await fetch(`${API_URL}${path}`, {
      ...rest,
      signal: controller?.signal,
      // Las cookies de la sesión son `HttpOnly` (ADR-0035): sin esto el
      // navegador no las manda ni las guarda (la app y la API son orígenes
      // distintos del mismo sitio).
      credentials: "include",
      headers: {
        "Content-Type": "application/json",
        ...(conMarca ? { [APP_HEADER]: "1" } : {}),
        ...(cuenta ? { [ACCOUNT_HEADER]: cuenta } : {}),
        ...(requested && !enCookie ? { Authorization: `Bearer ${requested}` } : {}),
        // Idempotencia (product/IDEMPOTENCIA_SPEC.md): el llamador genera un
        // UUID por intento de mutación y lo reusa al reintentar (mismo
        // intento = misma key), para que un doble-tap o un reintento de red
        // no dupliquen la acción del lado del backend.
        ...(idempotencyKey ? { "Idempotency-Key": idempotencyKey } : {}),
        // Turnstile (anti-robots) sólo en login, registro y recuperar; ver lib/turnstile.ts.
        ...turnstileHeaders(path),
        ...headers,
      },
    });
  } catch (err) {
    throw new NetworkError(
      err instanceof Error && err.name === "AbortError"
        ? TIMEOUT_MESSAGE
        : NO_CONNECTION_MESSAGE
    );
  } finally {
    if (timer != null) clearTimeout(timer);
  }

  // La cookie de acceso venció (la app estuvo suspendida más de 15 minutos,
  // o el timer de renovación no llegó a correr): se renueva una vez y se
  // reintenta, en vez de mostrar "Not authenticated" hasta el próximo tick.
  // Sólo para la sesión en curso: un token ajeno no se renueva desde acá.
  if (
    res.status === 401 &&
    !retried &&
    requested &&
    requested === sessionToken &&
    renewOnUnauthorized
  ) {
    const outcome = await renewOnce(renewOnUnauthorized);
    if (outcome.kind === "renewed") {
      return request<T>(path, { ...options, retried: true });
    }
    // No se pudo renovar. Lo que nunca sale es el «No autorizado» del
    // servidor: o no hay conexión (y la sesión sigue), o la sesión terminó.
    if (outcome.kind === "transient") {
      throw new NetworkError(NO_CONNECTION_MESSAGE);
    }
    if (outcome.kind === "error") throw outcome.error;
    throw new ApiError(401, SESSION_EXPIRED_MESSAGE, SESSION_EXPIRED_CODE);
  }

  if (!res.ok) {
    const body = await res.json().catch(() => null);
    const parsed = body?.detail == null ? null : parseErrorDetail(body.detail);
    let message = parsed?.message ?? statusFallbackMessage(res.status);
    const code = parsed?.code;
    // Un 5xx sin JSON propio puede traer el texto en inglés del proxy.
    if (res.status >= 500 && parsed && !parsed.code && ENGLISH_HTTP_TEXT.test(message.trim())) {
      message = statusFallbackMessage(res.status);
    }
    if (res.status === 429) message = withRetryAfter(message, res.headers?.get?.("Retry-After") ?? null);
    // Saturación: el texto es uno solo (el del servidor puede cambiar) y no
    // se le agrega «Esperá N segundos…»: la espera la muestra el botón.
    let retryAfterSeconds: number | undefined;
    if (res.status === 503 && code === SERVER_BUSY_CODE) {
      message = SERVER_BUSY_MESSAGE;
      retryAfterSeconds = serverBusyWaitSeconds(res.headers?.get?.("Retry-After") ?? null);
    }
    if (res.status === 403 && isGateCode(code) && !skipTwoFactorGate) onTwoFactorGate?.(code);
    // Las dos que siguen valen sólo si la sesión sigue siendo la que hizo el
    // pedido: la respuesta tardía de una que ya cambió de manos no le muestra
    // el cartel de Términos, ni reinicia, a la que entró después.
    if (res.status === 403 && code === TERMS_REQUIRED_CODE && requested === sessionToken) {
      frenadaPorTerminos = true;
      onTermsRequired?.();
    }
    if (res.status === 403 && code === EMAIL_NOT_CONFIRMED_CODE && requested === sessionToken) {
      onEmailNotConfirmed?.();
    }
    if (
      res.status === 409 &&
      code === SESSION_ACCOUNT_MISMATCH_CODE &&
      enCookie &&
      requested === sessionToken
    ) {
      onAccountMismatch?.();
    }
    throw new ApiError(res.status, message, code, retryAfterSeconds);
  }

  if (res.status === 204) return undefined as T;
  return res.json() as Promise<T>;
}

/**
 * GET idénticos EN VUELO (mismo path, misma cuenta, mismo tope) comparten un
 * solo pedido: dos componentes que piden `/workers/me/profile` a la vez (o una
 * pantalla y la campanita) bajan una sola respuesta. Nada se guarda después de
 * que el pedido termina, así que no hay caché ni dato viejo: el pedido
 * siguiente va siempre al servidor. Si empezó o terminó una mutación desde que
 * el GET salió, no se comparte (`epocaMutaciones`). Con más de un interesado,
 * cada uno recibe su propia copia (si una pantalla la muta, no pisa a la otra);
 * con uno solo, no se copia nada.
 */
type EnVuelo = { promesa: Promise<unknown>; epoca: number; interesados: number };
const inflightGets = new Map<string, EnVuelo>();

const copiar = <T,>(data: T): T =>
  data !== null && typeof data === "object" ? structuredClone(data) : data;

function getDeduplicado<T>(path: string, token: string | null | undefined, timeoutMs?: number): Promise<T> {
  const key = `${token ?? ""}\n${timeoutMs ?? ""}\n${path}`;
  const enVuelo = inflightGets.get(key);
  if (enVuelo && enVuelo.epoca === epocaMutaciones) {
    enVuelo.interesados++;
    return (enVuelo.promesa as Promise<T>).then(copiar);
  }
  const salir = () => {
    if (inflightGets.get(key) === entrada) inflightGets.delete(key);
  };
  // Lo primero que corre al resolver es sacarlo del mapa: nadie se suma a un
  // pedido que ya terminó.
  const promesa = pedir<T>(path, { method: "GET", token, timeoutMs }).then(
    (data) => {
      salir();
      return data;
    },
    (err: unknown) => {
      salir();
      throw err;
    }
  );
  const entrada: EnVuelo = { promesa, epoca: epocaMutaciones, interesados: 1 };
  inflightGets.set(key, entrada);
  return promesa.then((data) => (entrada.interesados > 1 ? copiar(data) : data));
}

export const api = {
  get: <T>(path: string, token?: string | null, timeoutMs?: number) =>
    getDeduplicado<T>(path, token, timeoutMs),
  /** GET que nunca se suma a otro en vuelo: para leer justo antes de escribir. */
  getFresco: <T>(path: string, token?: string | null, timeoutMs?: number) =>
    request<T>(path, { method: "GET", token, timeoutMs }),
  post: <T>(
    path: string,
    body?: unknown,
    token?: string | null,
    timeoutMs?: number,
    idempotencyKey?: string
  ) =>
    request<T>(path, {
      method: "POST",
      body: body ? JSON.stringify(body) : undefined,
      token,
      timeoutMs,
      idempotencyKey,
    }),
  put: <T>(path: string, body?: unknown, token?: string | null, timeoutMs?: number) =>
    request<T>(path, { method: "PUT", body: body ? JSON.stringify(body) : undefined, token, timeoutMs }),
  patch: <T>(path: string, body?: unknown, token?: string | null) =>
    request<T>(path, { method: "PATCH", body: body ? JSON.stringify(body) : undefined, token }),
  del: <T>(path: string, body?: unknown, token?: string | null, timeoutMs?: number) =>
    request<T>(path, { method: "DELETE", body: body ? JSON.stringify(body) : undefined, token, timeoutMs }),
};

const PASE_DE_SOCKET_TIMEOUT_MS = 12_000;

/** Pase de un solo uso para abrir un WebSocket (`POST /auth/ws-ticket`,
 * ADR-0035 punto 4): vence en segundos y se gasta al usarlo, así que se pide
 * justo antes de cada conexión. No cuenta como una mutación (no cambia nada
 * de la cuenta) y, como lo pide la app por su cuenta, no avisa al candado de
 * los dos pasos (ver `backgroundApi`). */
export async function pedirPaseDeSocket(token: string): Promise<string> {
  const { ticket } = await pedir<{ ticket: string }>("/auth/ws-ticket", {
    method: "POST",
    token,
    skipTwoFactorGate: true,
    // Con tope: un pedido colgado (el celular que vuelve de estar suspendido)
    // dejaba el socket en «conectando» sin reintentar.
    timeoutMs: PASE_DE_SOCKET_TIMEOUT_MS,
  });
  return ticket;
}

/** Pedidos que la app hace por su cuenta, sin que una pantalla los pida. Hoy
 * son dos: registrar y dar de baja el push al abrir y cerrar la sesión
 * (`lib/push.ts`). Salen igual que cualquier otro, con una diferencia: si el
 * backend los frena con el candado de dos pasos de la admin, el error le
 * llega a quien llamó pero NO se avisa a `onTwoFactorGate`. Un pedido que la
 * persona no hizo no puede llevarla al alta ni cerrarle la sesión antes de
 * que una pantalla pida algo, y el de la baja contesta cuando la sesión ya se
 * cerró (mandaba al alta, o al login, a alguien que acababa de salir).
 *
 * `token: null` = sin sesión: la baja del dispositivo (`POST /push/release`)
 * no lleva token, se prueba con la clave de la suscripción. */
export const backgroundApi = {
  post: <T>(path: string, body: unknown, token: string | null, timeoutMs?: number) =>
    request<T>(path, {
      method: "POST",
      body: JSON.stringify(body),
      token,
      timeoutMs,
      skipTwoFactorGate: true,
    }),
};
