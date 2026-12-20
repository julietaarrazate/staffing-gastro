"use client";

import { useEffect } from "react";

/**
 * Registra `/sw.js` apenas carga la app (antes recién al activar los avisos),
 * para que la página «Sin conexión» ya esté lista cuando haga falta. Es el
 * mismo archivo, URL y scope que usa el push (`lib/push.ts`), así que las
 * suscripciones existentes no cambian. Si falla, no pasa nada.
 */
export default function RegistroServiceWorker() {
  useEffect(() => {
    if (!("serviceWorker" in navigator)) return;
    navigator.serviceWorker.register("/sw.js", { updateViaCache: "none" }).catch(() => {});
  }, []);
  return null;
}
