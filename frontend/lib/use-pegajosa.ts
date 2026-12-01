import { useEffect, useRef, useState } from "react";

/**
 * Para una columna que se queda pegada arriba mientras se recorre la de al
 * lado (ADR-0033, la ficha de Candidatos en la compu): sólo si entra entera
 * en la ventana. Si es más alta, pegada se cortaría (su pie quedaría fuera de
 * alcance), así que `cabe` es `false` y la columna corre con la página.
 * `presente`: la columna está en pantalla (se mide cuando aparece). `arriba` es lo que ocupan la barra y el aire de arriba, `abajo` el de abajo.
 */
export function usePegajosa<T extends HTMLElement>(presente: boolean, arriba = 84, abajo = 20) {
  const ref = useRef<T>(null);
  const [cabe, setCabe] = useState(true);
  useEffect(() => {
    const el = ref.current;
    if (!presente || !el) return;
    const medir = () => setCabe(el.offsetHeight <= window.innerHeight - arriba - abajo);
    medir();
    const ro = typeof ResizeObserver === "function" ? new ResizeObserver(medir) : null;
    ro?.observe(el);
    window.addEventListener("resize", medir);
    return () => {
      ro?.disconnect();
      window.removeEventListener("resize", medir);
    };
  }, [presente, arriba, abajo]);
  return { ref, cabe };
}
