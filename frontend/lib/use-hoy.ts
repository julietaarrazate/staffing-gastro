"use client";

import { useEffect, useState } from "react";
import { hoyEnArgentina } from "@/lib/cuando";

/**
 * El día de hoy en Argentina; "" hasta estar en el navegador. Se vuelve a mirar
 * al volver a la pantalla: si quedó abierta pasada la medianoche, «Hoy» cambió.
 */
export function useHoy(): string {
  const [hoy, setHoy] = useState("");
  useEffect(() => {
    const mirar = () => {
      if (document.visibilityState === "visible") setHoy(hoyEnArgentina());
    };
    setHoy(hoyEnArgentina());
    document.addEventListener("visibilitychange", mirar);
    return () => document.removeEventListener("visibilitychange", mirar);
  }, []);
  return hoy;
}
