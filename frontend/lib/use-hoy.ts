"use client";

import { useEffect, useState } from "react";
import { hoyEnArgentina } from "@/lib/cuando";

const CADA_MS = 30_000;

/**
 * El día de hoy en Argentina; "" hasta estar en el navegador. Si la pantalla
 * queda abierta pasada la medianoche, «Hoy» cambia solo: se mira cada medio
 * minuto y al volver a la pantalla (en segundo plano los relojes se frenan).
 */
export function useHoy(): string {
  const [hoy, setHoy] = useState("");
  useEffect(() => {
    const mirar = () => setHoy(hoyEnArgentina());
    mirar();
    const reloj = setInterval(mirar, CADA_MS);
    document.addEventListener("visibilitychange", mirar);
    return () => {
      clearInterval(reloj);
      document.removeEventListener("visibilitychange", mirar);
    };
  }, []);
  return hoy;
}
