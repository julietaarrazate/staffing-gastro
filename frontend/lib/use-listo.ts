"use client";

import { useCallback, useEffect, useRef, useState } from "react";

/** Cuánto queda a la vista la palabra: alcanza para leerla sin tener que esperarla. */
export const LISTO_MS = 2200;

/**
 * «Listo» que se apaga solo, para el `listo` de `Button`:
 * `const [copiado, avisarCopiado] = useListo("Copiado")`.
 */
export function useListo(palabra: string, ms: number = LISTO_MS): [string | null, () => void] {
  const [visible, setVisible] = useState(false);
  const reloj = useRef<ReturnType<typeof setTimeout>>(undefined);
  useEffect(() => () => clearTimeout(reloj.current), []);
  const avisar = useCallback(() => {
    clearTimeout(reloj.current);
    setVisible(true);
    reloj.current = setTimeout(() => setVisible(false), ms);
  }, [ms]);
  return [visible ? palabra : null, avisar];
}
