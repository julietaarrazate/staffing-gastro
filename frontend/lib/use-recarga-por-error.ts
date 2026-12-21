"use client";

import { useEffect } from "react";
import {
  debeReportarError,
  esErrorDeCarga,
  hayVersionDistinta,
  puedeRecargarPorError,
} from "@/lib/recarga-por-error";
import { VERSION_LOCAL, pedirVersionRemota } from "@/lib/version-app";

/** Manda el error a Sentry (sólo si hay DSN) y espera a que salga, así una
 * recarga que viene justo después no lo corta. */
async function reportar(error: unknown): Promise<void> {
  const dsn = process.env.NEXT_PUBLIC_SENTRY_DSN;
  if (!dsn) return;
  try {
    const { captureException, flush, startSentry } = await import("@/lib/sentry-client");
    startSentry(dsn); // no hace nada si ya arrancó
    captureException(error);
    await flush(2000);
  } catch {
    // Sin Sentry no hay a quién avisar; la pantalla de error sigue igual.
  }
}

/**
 * Lo que hacen `app/error.tsx` y `app/global-error.tsx` con el error que
 * atajan. Pregunta qué versión se está sirviendo (`/version.json`):
 * - si no es la del bundle (la app quedó abierta de antes de un deploy), el
 *   error es de código viejo mezclado con nuevo: recarga sola, con freno
 *   anti-loop, y NO lo reporta (es ruido; la recarga lo arregla);
 * - si no llegó el código de la pantalla, también recarga;
 * - todo error de la versión actual se reporta, recargue o no.
 * «Probar de nuevo» recarga la página entera siempre (`recargarPagina`): el
 * `reset` de Next vuelve a dibujar con lo que el navegador ya tiene en memoria,
 * y si eso es lo que está mal (una pantalla de una versión anterior, una carga
 * fallida) se rompe igual; pasó tres veces seguidas en producción (2026-12-20).
 */
export function useRecargaPorError(error: unknown): void {
  const deCarga = esErrorDeCarga(error);

  useEffect(() => {
    let vivo = true;
    void (async () => {
      const versionVieja = hayVersionDistinta(VERSION_LOCAL, await pedirVersionRemota());
      if (!vivo) return;
      const vaARecargar = (deCarga || versionVieja) && puedeRecargarPorError();
      if (debeReportarError({ versionVieja, vaARecargar })) await reportar(error);
      if (vaARecargar) window.location.reload();
    })();
    return () => {
      vivo = false;
    };
  }, [error, deCarga]);
}

/** Lo que hace «Probar de nuevo» en las dos pantallas de error. */
export function recargarPagina(): void {
  window.location.reload();
}
