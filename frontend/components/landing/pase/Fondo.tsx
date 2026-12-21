"use client";

import { useEffect, useRef } from "react";
import { FOTOS_DE_OFICIO } from "./datos";

/**
 * El fondo fijo del inicio de la landing «Pase»: una foto por oficio, a
 * pantalla completa, que cambia junto con la palabra del título («Encontrá
 * tu mozo», «…bartender»). El cambio lo pide `PuestoQueCambia`, que escribe
 * el oficio en `data-oficio`; acá sólo se funde una foto con la otra. Sin
 * JavaScript y con «reducir movimiento» queda la primera, quieta. Las
 * secciones del medio lo tapan y vuelve a verse en el cierre: mientras el
 * cierre está en pantalla (`data-cierre`) se ve la foto de cocina, la única
 * donde hay alguien trabajando.
 *
 * Reemplaza desde el 2026-12-21 (pedido de Abril) a la foto del riel de
 * comandas, que era generada y se notaba por el tono naranja.
 *
 * OJO, antes de producción: las cuatro fotos se tomaron de squareup.com
 * (fondos de su página de inicio, © Block, Inc.) por indicación de Abril,
 * para ver cómo queda. No hay licencia confirmada: hay que reemplazarlas por
 * fotos propias o de banco libre, con el mismo nombre, antes de publicar.
 */
export default function Fondo() {
  const ref = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const fondo = ref.current;
    const cierre = document.getElementById("cierre");
    if (!fondo || !cierre || typeof IntersectionObserver === "undefined") return;
    const io = new IntersectionObserver(([entrada]) => fondo.toggleAttribute("data-cierre", entrada.isIntersecting));
    io.observe(cierre);
    return () => io.disconnect();
  }, []);

  return (
    <div ref={ref} aria-hidden data-pase-fondo data-oficio={FOTOS_DE_OFICIO[0].foto} className="pase-fondo pointer-events-none fixed inset-x-0 top-0 z-0 h-[100lvh] overflow-hidden bg-pase-fondo">
      <div className="pase-fondo-respira absolute inset-0">
        {FOTOS_DE_OFICIO.map(({ foto, brillo, encuadre }, i) => (
          // eslint-disable-next-line @next/next/no-img-element
          <img
            key={foto}
            data-foto={foto}
            src={`/landing/pase/oficios/${foto}.webp`}
            alt=""
            decoding="async"
            fetchPriority={i === 0 ? "high" : "low"}
            className="absolute inset-0 size-full object-cover"
            style={{ filter: `brightness(${brillo})`, objectPosition: encuadre }}
          />
        ))}
      </div>
    </div>
  );
}
