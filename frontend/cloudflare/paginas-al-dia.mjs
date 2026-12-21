// Las pantallas y sus datos de navegación salen del Worker con «consultá
// siempre al servidor», no con el permiso de usar una copia vieja.
//
// OpenNext manda lo prerenderizado (el HTML de cada pantalla y las respuestas
// RSC de la navegación interna de Next) con
// `Cache-Control: s-maxage=31536000, stale-while-revalidate=2592000`. El
// `s-maxage` es para una caché compartida que acá no existe (Cloudflare no
// guarda las respuestas del Worker); lo que sí lee el navegador es el
// `stale-while-revalidate`: durante 30 días puede mostrar la copia que tenía
// guardada mientras pide la nueva por detrás. Después de publicar, esa copia es
// de la versión anterior y nombra archivos de código de esa versión (que el
// navegador también tiene guardados, por un año): la app nueva termina
// dibujando una pantalla vieja, y si el código cambió entre las dos se rompe
// con «Algo salió mal» (`(0 , r.f) is not a function`, Sentry STAFFYA-BACKEND-W,
// 2026-12-20). La recarga por versión no lo ataja: la app SÍ es la nueva.
// Medido con dos versiones seguidas detrás de un mismo servidor:
// docs/historial/2026-12-21-pantallas-sin-copia-vieja.md.
//
// Con `private, no-cache` el navegador puede guardar la respuesta pero tiene
// que preguntar antes de usarla (`no-store` no: sacaría las pantallas de la
// caché de «atrás/adelante»). Lo que no se toca: los archivos de
// `/_next/static` y demás assets (no pasan por acá, `scripts/cf-headers.mjs`),
// lo que no es HTML ni RSC (imágenes, `robots.txt`, el mapa del sitio) y las
// respuestas que ya traen su propia regla para el navegador (la caché corta de
// `/turno/[id]`, lo dinámico con `no-store`).

export const SIEMPRE_AL_DIA = "private, no-cache";

const TIPOS = ["text/html", "text/x-component"];

/** ¿Es una pantalla (HTML) o un dato de navegación de Next (RSC) que OpenNext
 * mandó con la regla de lo prerenderizado?
 * @param {Response} respuesta */
export function esPantallaConCopiaVieja(respuesta) {
  const tipo = (respuesta.headers.get("Content-Type") ?? "").toLowerCase();
  if (!TIPOS.some((t) => tipo.startsWith(t))) return false;
  const cache = (respuesta.headers.get("Cache-Control") ?? "").toLowerCase();
  return cache.includes("s-maxage") || cache.includes("stale-while-revalidate");
}

/**
 * Envuelve el `fetch` del Worker de OpenNext.
 * @param {{ fetch: (request: Request, env: unknown, ctx: unknown) => Promise<Response> }} handler
 */
export function conPaginasAlDia(handler) {
  return {
    async fetch(request, env, ctx) {
      const respuesta = await handler.fetch(request, env, ctx);
      // Un upgrade a WebSocket (101) lleva `webSocket`: rearmar la respuesta lo
      // perdería. Se devuelve tal cual.
      if (respuesta.status === 101 || /** @type {any} */ (respuesta).webSocket) return respuesta;
      if (!esPantallaConCopiaVieja(respuesta)) return respuesta;
      // Copia con cabeceras propias: la original puede ser inmutable.
      const r = new Response(respuesta.body, respuesta);
      r.headers.set("Cache-Control", SIEMPRE_AL_DIA);
      return r;
    },
  };
}
