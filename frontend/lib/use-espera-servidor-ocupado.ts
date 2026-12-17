"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { isServerBusy } from "@/lib/api";

/**
 * La espera tras un 503 `server_busy` (el servidor está saturado de altas o
 * ingresos). `esperar(err)` devuelve `true` si el error era ése y arranca la
 * cuenta de los segundos que pidió el servidor (`Retry-After`); mientras
 * dura, `esperando` es `true` y la pantalla deja el botón de enviar
 * deshabilitado. Pasado ese tiempo se habilita solo. NO reintenta nada: la
 * persona vuelve a tocar el botón.
 */
export function useEsperaServidorOcupado() {
  const [esperando, setEsperando] = useState(false);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(
    () => () => {
      if (timer.current) clearTimeout(timer.current);
    },
    []
  );

  const esperar = useCallback((err: unknown): boolean => {
    if (!isServerBusy(err)) return false;
    if (timer.current) clearTimeout(timer.current);
    setEsperando(true);
    timer.current = setTimeout(() => {
      timer.current = null;
      setEsperando(false);
    }, (err.retryAfterSeconds ?? 5) * 1000);
    return true;
  }, []);

  return { esperando, esperar };
}
