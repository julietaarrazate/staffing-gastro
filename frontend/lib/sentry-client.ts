// Lo único de "@sentry/nextjs" que usa el browser. Se importa con `import()`
// desde instrumentation-client.ts: al nombrar sólo estas funciones, el
// bundler deja afuera lo que no se usa (Replay, Feedback, tracing). Antes se
// importaba el paquete entero: ~534 KB sin comprimir en todas las rutas
// (medido 2026-10-22).
import { captureException, captureRouterTransitionStart, flush, init } from "@sentry/nextjs";

import { SENTRY_DATA_COLLECTION } from "@/lib/sentry";

export { captureException, captureRouterTransitionStart, flush };

let iniciado = false;

/** Arranca Sentry una sola vez. La llaman el arranque diferido
 * (instrumentation-client.ts) y la pantalla de error, por si el error pasa
 * antes de que el arranque diferido haya corrido: sin esto, ese reporte se
 * perdía en silencio (y la recarga lo volvía definitivo). */
export function startSentry(dsn: string) {
  if (iniciado) return;
  iniciado = true;
  init({
    dsn,
    environment: process.env.NODE_ENV,
    // Versión del build (el commit, `next.config.ts`), la misma de
    // `/version.json`: cada error dice de qué deploy viene, y uno de una
    // versión vieja se distingue de uno de la actual
    // (docs/reference/INCIDENTES.md).
    release: process.env.NEXT_PUBLIC_BUILD_ID || undefined,
    // Sólo captura de errores; sin tracing de performance por ahora.
    tracesSampleRate: 0,
    // v11: `sendDefaultPii` ya no existe; ver lib/sentry.ts.
    dataCollection: SENTRY_DATA_COLLECTION,
  });
}
