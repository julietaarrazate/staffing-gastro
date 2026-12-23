/**
 * De qué enlace llegó la persona (fase 0 del plan de crecimiento, aprobado
 * por Julieta el 2026-11-18). El enlace con el que alguien entra puede traer
 * `?ref=` (los que arma Julieta: un grupo de WhatsApp, la bio de Instagram,
 * un volante) o `utm_source` / `utm_campaign` (los que agregan solos
 * Instagram, Linktree o un anuncio). `CapturaOrigen` los guarda al entrar y
 * el alta (`register` y `loginWithGoogle` en `lib/auth-context.tsx`) los
 * manda; el backend arma la etiqueta que se guarda con la cuenta
 * (`backend/app/modules/identity/domain/origen_alta.py`) y, sin nada, queda
 * «directo».
 *
 * Si el enlace no trae código, se reconoce la red o el buscador desde el que
 * entró (pedido de Julieta, 2026-12-23) con lo que avisa el navegador
 * (`document.referrer`), y se guarda SÓLO su nombre («x», «google»), nunca la
 * dirección. Viaja como `utm_source`, así cuenta junto con un `?ref=x`.
 * WhatsApp, Telegram y el mail casi nunca avisan: para ésos hace falta el
 * código. Un origen ya guardado no se pisa: el código dice más, y entre dos
 * redes vale la primera (la que hizo conocer Oído). El de «Compartir»
 * (`REF_COMPARTIR`) no dice por dónde se mandó: si se reconoce la red, van los
 * dos («x/compartir»).
 *
 * `localStorage` y no `sessionStorage`: mucha gente ve el enlace en el
 * celular y se da de alta otro día. Vale 30 días; gana el último enlace con
 * origen (un enlace sin parámetros no borra el anterior) y se borra apenas se
 * crea la cuenta. Cada acceso va con try/catch: en modo privado o con el
 * almacenamiento bloqueado puede tirar, y sin él el alta sigue igual (queda
 * «directo»).
 */

export interface OrigenAlta {
  ref?: string;
  utm_source?: string;
  utm_campaign?: string;
}

const CLAVE = "oido_origen_alta";
export const VIGENCIA_MS = 30 * 24 * 60 * 60 * 1000;
// El backend recorta a 40 por parte; acá sólo se evita guardar textos enormes.
const LARGO_MAXIMO = 200;
const PARAMETROS = ["ref", "utm_source", "utm_campaign"] as const;

/** Los parámetros de origen de una URL (`location.search`), o `null` si no trae ninguno. */
export function origenDeUrl(search: string): OrigenAlta | null {
  let params: URLSearchParams;
  try {
    params = new URLSearchParams(search);
  } catch {
    return null;
  }
  const origen: OrigenAlta = {};
  for (const clave of PARAMETROS) {
    const valor = params.get(clave)?.trim();
    if (valor) origen[clave] = valor.slice(0, LARGO_MAXIMO);
  }
  return Object.keys(origen).length > 0 ? origen : null;
}

/** El `?ref=` del botón «Compartir» de la landing (`lib/landing-share.ts`). */
export const REF_COMPARTIR = "compartir";

/**
 * Guarda de dónde entró: el código del enlace (`location.search`) o, si no
 * trae, la red que avisa el navegador (`document.referrer`).
 */
export function capturarOrigen(search: string, referrer: string, ahora: number = Date.now()): void {
  const delEnlace = origenDeUrl(search);
  const red = redDeReferrer(referrer);
  let origen = delEnlace;
  if (red && delEnlace?.ref === REF_COMPARTIR) {
    origen = { utm_source: red, utm_campaign: REF_COMPARTIR };
  } else if (red && !delEnlace && !origenGuardado(ahora)) {
    origen = { utm_source: red };
  }
  if (!origen) return;
  try {
    window.localStorage.setItem(CLAVE, JSON.stringify({ ...origen, guardado: ahora }));
  } catch {
    // Sin almacenamiento: el alta queda «directo».
  }
}

/** Los sitios de cada red o buscador: vale el dominio y sus subdominios. */
const REDES: Record<string, readonly string[]> = {
  x: ["t.co", "x.com", "twitter.com", "com.twitter.android"],
  instagram: ["instagram.com", "com.instagram.android"],
  facebook: ["facebook.com", "fb.com", "com.facebook.katana", "com.facebook.lite", "com.facebook.orca"],
  threads: ["threads.net", "threads.com", "com.instagram.barcelona"],
  linkedin: ["linkedin.com", "lnkd.in", "com.linkedin.android"],
  tiktok: ["tiktok.com", "com.zhiliaoapp.musically"],
  youtube: ["youtube.com", "youtu.be", "com.google.android.youtube"],
  whatsapp: ["whatsapp.com", "wa.me", "com.whatsapp", "com.whatsapp.w4b"],
  telegram: ["telegram.org", "t.me", "org.telegram.messenger"],
  google: ["com.google.android.googlequicksearchbox"],
  bing: ["bing.com"],
  duckduckgo: ["duckduckgo.com"],
};
// Sólo el buscador (google.com, google.com.ar): `accounts.google.com` es la
// vuelta de «Continuar con Google» y `mail.google.com`, un mail.
const BUSCADOR_DE_GOOGLE = /^(www\.)?google\.[a-z]{2,3}(\.[a-z]{2})?$/;

/** El nombre de la red o el buscador de donde viene (`document.referrer`), o `null`. */
export function redDeReferrer(referrer: string): string | null {
  let host: string;
  try {
    // Las apps de Android avisan `android-app://com.twitter.android/`.
    host = new URL(referrer).hostname.toLowerCase();
  } catch {
    return null;
  }
  if (BUSCADOR_DE_GOOGLE.test(host)) return "google";
  for (const [red, sitios] of Object.entries(REDES)) {
    if (sitios.some((sitio) => host === sitio || host.endsWith(`.${sitio}`))) return red;
  }
  return null;
}

/** El origen guardado si sigue vigente; si venció o está roto, se borra. */
export function origenGuardado(ahora: number = Date.now()): OrigenAlta | null {
  let crudo: string | null;
  try {
    crudo = window.localStorage.getItem(CLAVE);
  } catch {
    return null;
  }
  if (!crudo) return null;
  try {
    const leido = JSON.parse(crudo) as Record<string, unknown>;
    const guardado = typeof leido.guardado === "number" ? leido.guardado : NaN;
    if (!(ahora - guardado >= 0 && ahora - guardado <= VIGENCIA_MS)) {
      borrarOrigen();
      return null;
    }
    const origen: OrigenAlta = {};
    for (const clave of PARAMETROS) {
      const valor = leido[clave];
      if (typeof valor === "string" && valor) origen[clave] = valor.slice(0, LARGO_MAXIMO);
    }
    return Object.keys(origen).length > 0 ? origen : null;
  } catch {
    borrarOrigen();
    return null;
  }
}

/** Ya se creó la cuenta: el origen no vuelve a viajar. */
export function borrarOrigen(): void {
  try {
    window.localStorage.removeItem(CLAVE);
  } catch {
    // No hay nada que borrar.
  }
}
