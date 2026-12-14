"use client";

import { useEffect } from "react";
import { BARRA } from "./barra";

/**
 * Pinta la barra del celular (`theme-color`) del negro de «Pase» mientras la
 * pantalla que lo usa está a la vista, y la devuelve al salir. `lib/theme.tsx`
 * la vuelve a pintar cuando resuelve el tema: por eso se la vigila.
 * `activa: false` no toca nada (la pantalla que a veces no es negra).
 */
export function useBarraDelCelular(activa = true) {
  useEffect(() => {
    if (!activa) return;
    const meta = document.querySelector<HTMLMetaElement>('meta[name="theme-color"]');
    if (!meta) return;
    const antes = meta.content;
    const fijar = () => {
      if (meta.content !== BARRA) meta.content = BARRA;
    };
    fijar();
    const vigia = new MutationObserver(fijar);
    vigia.observe(meta, { attributes: true, attributeFilter: ["content"] });
    return () => {
      vigia.disconnect();
      meta.content = antes;
    };
  }, [activa]);
}
