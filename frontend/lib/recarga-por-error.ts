// Cuando una pantalla se rompe porque no llegó su código (no porque el código
// falle), `reset()` no alcanza: el navegador recuerda la carga fallida y la
// pantalla vuelve a romperse igual. Pasa con señal floja en el celular o con
// la app abierta de antes de un deploy, que pide un archivo que ya no existe.
// Lo que sirve es una recarga completa. La usan `app/error.tsx` y
// `app/global-error.tsx`. Aparte de `version-app.ts` a propósito: ese frena
// una recarga por versión; ésta, una cada tanto (el error se puede repetir
// sin que cambie la versión).

export const CLAVE_RECARGA_POR_ERROR = "oido:recarga-por-error";

/** Una recarga sola cada tanto: si tras recargar el código sigue sin llegar
 * (sin conexión), se muestra la pantalla de error en vez de recargar en loop. */
const ENTRE_RECARGAS_MS = 30_000;

const MENSAJES_DE_CARGA = [
  /^loading (css )?chunk \S+ failed/i, // webpack
  /failed to load chunk/i, // Turbopack
  /failed to fetch dynamically imported module/i, // Chrome
  /importing a module script failed/i, // Safari
  /error loading dynamically imported module/i, // Firefox
  // Turbopack: la app abierta de antes de un deploy mezcla código viejo y nuevo.
  /module factory is not available/i,
  // Lo mismo, cuando el módulo viejo sí está pero le falta lo que la pantalla
  // nueva le pide: `(0 , l.D) is not a function`. Esa forma, `(0 , x.y)`, es
  // sólo la de una función importada de otro archivo; `algo.map is not a
  // function` (un dato mal armado) no entra. Se reporta igual que los demás.
  /^\(0 ?, ?[\w$]+\.[\w$]+\) is not a function/,
];

/** ¿El error es que no llegó el código de la pantalla, o llegó mezclado con el
 * de otra versión? */
export function esErrorDeCarga(error: unknown): boolean {
  if (!error || typeof error !== "object") return false;
  const { name, message } = error as { name?: unknown; message?: unknown };
  if (name === "ChunkLoadError") return true;
  return typeof message === "string" && MENSAJES_DE_CARGA.some((re) => re.test(message));
}

/** Marca la recarga y dice si corresponde hacerla: `false` si ya se recargó
 * hace menos de `ENTRE_RECARGAS_MS` o si no se puede guardar la marca (sin
 * ella no hay freno contra el loop). */
export function puedeRecargarPorError(ahora: number = Date.now()): boolean {
  try {
    const antes = Number(sessionStorage.getItem(CLAVE_RECARGA_POR_ERROR));
    if (Number.isFinite(antes) && antes > 0 && ahora - antes < ENTRE_RECARGAS_MS) return false;
    sessionStorage.setItem(CLAVE_RECARGA_POR_ERROR, String(ahora));
    return sessionStorage.getItem(CLAVE_RECARGA_POR_ERROR) === String(ahora);
  } catch {
    return false;
  }
}

/** ¿Hay una versión de la app más nueva que la que está corriendo? Ambas
 * tienen que existir y ser distintas. */
export function hayVersionDistinta(local: string, remota: string | null): boolean {
  return Boolean(local) && Boolean(remota) && local !== remota;
}

/** ¿Se manda el error a Sentry? Sí, salvo cuando ya se sabe que viene de una
 * versión vieja (la servida no es la del bundle: la app quedó abierta de antes
 * de un deploy) y la app se va a recargar sola: eso es ruido, no un bug, y la
 * recarga lo arregla. Si es de la versión actual, o si es de una vieja pero no
 * se puede recargar (ya se recargó hace poco y sigue igual), se reporta. */
export function debeReportarError(opts: { versionVieja: boolean; vaARecargar: boolean }): boolean {
  return !(opts.versionVieja && opts.vaARecargar);
}
