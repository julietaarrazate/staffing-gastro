"use client";

import { useEffect, useRef, useState } from "react";

/**
 * ¿El elemento ya entró en pantalla? Queda en verdadero la primera vez y no
 * vuelve atrás. Lo que está escondido con `display: none` (la pieza que es
 * sólo para otra medida de pantalla) no entra nunca, así no arranca.
 *
 * `margen` achica la pantalla que cuenta (como `rootMargin`). Con `cuanto` en 0
 * sirve para bloques que pueden ser más altos que la pantalla, que nunca
 * llegan a verse en una proporción fija.
 */
export function useEnVista<T extends HTMLElement = HTMLElement>(cuanto = 0.35, margen = "0px") {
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
      { threshold: cuanto, rootMargin: margen }
    );
    io.observe(el);
    return () => io.disconnect();
  }, [cuanto, margen]);

  return { ref, enVista };
}
