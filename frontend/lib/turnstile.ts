/**
 * Cloudflare Turnstile (anti-robots) en login, registro, recuperar contraseña
 * y el reenvío de la confirmación sin sesión.
 *
 * El widget (`components/TurnstileWidget.tsx`) deja acá el token que le da
 * Cloudflare, y `lib/api.ts` lo manda en `X-Turnstile-Token` sólo a
 * `/auth/login`, `/auth/register`, `/auth/forgot-password` y
 * `/auth/resend-verification` (los dos últimos mandan un mail, y el cupo
 * diario de mails es de todos). Quien ya entró pide el reenvío por
 * `/auth/me/resend-verification`, con su sesión y sin este control. El
 * backend lo valida contra Cloudflare
 * (`backend/app/core/turnstile.py`): el navegador no decide nada.
 *
 * Sin `NEXT_PUBLIC_TURNSTILE_SITE_KEY` no hay widget ni header (local, tests
 * E2E y hasta que se configure en Cloudflare).
 */
export const TURNSTILE_SITE_KEY = process.env.NEXT_PUBLIC_TURNSTILE_SITE_KEY ?? "";

/**
 * Por qué está apagado el botón que espera el control. Vale mientras el
 * control trabaja y también si falló: en los dos casos lo que hay que mirar
 * está arriba del botón (el tilde, o el aviso con «Reintentar»).
 */
export const FALTA_CONTROL = "Falta el control de seguridad, arriba.";

const PROTECTED_PATHS = new Set([
  "/auth/login",
  "/auth/register",
  "/auth/forgot-password",
  "/auth/resend-verification",
]);
let currentToken: string | null = null;

export function setTurnstileToken(token: string | null) {
  currentToken = token;
}

export function turnstileHeaders(path: string): Record<string, string> {
  return currentToken && PROTECTED_PATHS.has(path)
    ? { "X-Turnstile-Token": currentToken }
    : {};
}

export type TurnstileApi = {
  render: (el: HTMLElement, options: Record<string, unknown>) => string;
  reset: (id: string) => void;
  remove: (id: string) => void;
};

declare global {
  interface Window {
    turnstile?: TurnstileApi;
  }
}

export const TURNSTILE_ORIGIN = "https://challenges.cloudflare.com";
export const TURNSTILE_SCRIPT_SRC = `${TURNSTILE_ORIGIN}/turnstile/v0/api.js?render=explicit`;
let scriptPromise: Promise<TurnstileApi> | null = null;

/**
 * Cuánto se espera al script antes de darlo por fallado. Una red que se queda
 * colgada (un filtro que descarta el pedido sin contestar) no dispara
 * `onerror`: sin este tope la promesa quedaba pendiente para siempre y el
 * botón de entrar, apagado sin salida.
 */
export const ESPERA_CARGA_MS = 20_000;

/** Baja el script de Turnstile una sola vez (lo comparten la precarga y el widget). */
export function cargarTurnstile(): Promise<TurnstileApi> {
  if (window.turnstile) return Promise.resolve(window.turnstile);
  scriptPromise ??= new Promise((resolve, reject) => {
    const script = document.createElement("script");
    script.src = TURNSTILE_SCRIPT_SRC;
    script.async = true;
    // Si falla (no baja, tarda demasiado o carga sin dejar
    // `window.turnstile`), se olvida: el próximo intento (el widget al
    // montarse, o «Reintentar») baja el script de nuevo.
    const fallar = () => {
      clearTimeout(reloj);
      script.onload = null;
      script.onerror = null;
      script.remove();
      scriptPromise = null;
      reject(new Error("turnstile"));
    };
    const reloj = setTimeout(fallar, ESPERA_CARGA_MS);
    script.onload = () => {
      clearTimeout(reloj);
      if (window.turnstile) resolve(window.turnstile);
      else fallar();
    };
    script.onerror = fallar;
    document.head.appendChild(script);
  });
  return scriptPromise;
}

/**
 * Adelanta la descarga del script para que el tilde salga antes al entrar o
 * registrarse (medido el 2026-11-19: el botón «Ingresar» espera el token, y
 * el script empezaba a bajar recién con el formulario a la vista; ver
 * docs/reference/RENDIMIENTO.md). Sólo baja `api.js`: sin `render` no corre
 * ninguna verificación ni deja cookies. Sin clave, no hace nada.
 */
export function precargarTurnstile() {
  if (!TURNSTILE_SITE_KEY || typeof window === "undefined") return;
  cargarTurnstile().catch(() => {
    // El widget lo vuelve a intentar al montarse.
  });
}
