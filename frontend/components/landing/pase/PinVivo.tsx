"use client";

import { useEffect, useRef, type ReactNode } from "react";

/**
 * Le da vida al pin del «oido» gigante del pie (prueba del 2026-12-16, pedido
 * de Abril): cuando entra en pantalla el pin cae, rebota una vez y de su
 * punta salen dos ondas; después queda quieto. Si se toca el pin, salta de
 * nuevo en el lugar. Acá sólo se avisa cuándo se ve y cuándo se toca
 * (`data-pin`); el movimiento es CSS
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
      (entradas) => {
        if (!entradas.some((e) => e.isIntersecting)) return;
        el.dataset.pin = "visto";
        mira.disconnect();
      },
      { threshold: 0.6 }
    );
    mira.observe(el);
    const tocar = (e: MouseEvent) => {
      if (el.dataset.pin === "espera") return;
      if (!(e.target instanceof Element) || !e.target.closest(".pase-pin, .pase-pin-toque")) return;
      // Sacar y volver a poner el estado reinicia la animación.
      el.dataset.pin = "quieto";
      void el.offsetWidth;
      el.dataset.pin = "toque";
    };
    el.addEventListener("click", tocar);
    return () => {
      mira.disconnect();
      el.removeEventListener("click", tocar);
    };
  }, []);
  return (
    <div ref={caja} className={className}>
      {children}
    </div>
  );
}
