"use client";

import { useEffect, useState } from "react";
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
 * Devuelve `true` cuando «Probar de nuevo» tiene que recargar completo en vez
 * de volver a dibujar (`reset` no arregla ni una carga fallida ni un bundle viejo).
 */
export function useRecargaPorError(error: unknown): boolean {
  const deCarga = esErrorDeCarga(error);
  const [versionNueva, setVersionNueva] = useState(false);

  useEffect(() => {
    let vivo = true;
    void (async () => {
      const versionVieja = hayVersionDistinta(VERSION_LOCAL, await pedirVersionRemota());
      if (!vivo) return;
      if (versionVieja) setVersionNueva(true);
      const vaARecargar = (deCarga || versionVieja) && puedeRecargarPorError();
      if (debeReportarError({ versionVieja, vaARecargar })) await reportar(error);
      if (vaARecargar) window.location.reload();
    })();
    return () => {
      vivo = false;
    };
  }, [error, deCarga]);

  return deCarga || versionNueva;
}
