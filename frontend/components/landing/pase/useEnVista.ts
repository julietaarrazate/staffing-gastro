"use client";

import { useEffect, useRef, useState } from "react";

/**
 * ¿El elemento ya entró en pantalla? Queda en verdadero la primera vez y no
 * vuelve atrás. Lo que está escondido con `display: none` (la pieza que es
 * sólo para otra medida de pantalla) no entra nunca, así no arranca.
 */
export function useEnVista<T extends HTMLElement = HTMLElement>(cuanto = 0.35) {
  const ref = useRef<T>(null);
  const [enVista, setEnVista] = useState(false);

  useEffect(() => {
    const el = ref.current;
    if (!el || typeof IntersectionObserver === "undefined") return;
    const io = new IntersectionObserver(
      ([entrada]) => {
        if (!entrada.isIntersecting) return;
        setEnVista(true);
        io.disconnect();
      },
      { threshold: cuanto }
    );
    io.observe(el);
    return () => io.disconnect();
  }, [cuanto]);

  return { ref, enVista };
}
