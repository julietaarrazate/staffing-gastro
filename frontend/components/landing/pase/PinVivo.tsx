"use client";

import { useEffect, useRef, type ReactNode } from "react";

/**
 * Le da vida al pin del «oido» gigante del pie (prueba del 2026-12-16, pedido
 * de Abril): cuando entra en pantalla el pin cae, rebota una vez y de su
 * punta salen dos ondas; después queda quieto, con una onda suave cada tanto.
 * Acá sólo se avisa cuándo se ve (`data-visto`); el movimiento es CSS
 * (`.pase-pin*` en `globals.css`) y con «reducir movimiento» no hay ninguno.
 * Sin JavaScript el pin se ve quieto en su lugar.
 */
export default function PinVivo({ className, children }: { className?: string; children: ReactNode }) {
  const caja = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const el = caja.current;
    if (!el) return;
    el.dataset.pin = "espera";
    const mira = new IntersectionObserver(
      ([e]) => {
        if (!e.isIntersecting) return;
        el.dataset.pin = "visto";
        mira.disconnect();
      },
      { threshold: 0.6 }
    );
    mira.observe(el);
    return () => mira.disconnect();
  }, []);
  return (
    <div ref={caja} className={className}>
      {children}
    </div>
  );
}
