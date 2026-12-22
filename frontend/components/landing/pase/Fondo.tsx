import type { CSSProperties } from "react";
import { FOTOS_DE_OFICIO } from "./datos";

/**
 * El fondo fijo del inicio de la landing «Pase»: una foto por oficio, a
 * pantalla completa, que cambia junto con la palabra del título («Encontrá
 * tu mozo», «…bartender»). El cambio lo pide `PuestoQueCambia`, que escribe
 * el oficio en `data-oficio`; acá sólo se funde una foto con la otra. Sin
 * JavaScript y con «reducir movimiento» queda la primera, quieta. Las
 * secciones de abajo lo tapan (el cierre también, desde el 2026-12-22, que es
 * negro con sus propias tarjetas).
 *
 * Reemplaza desde el 2026-12-21 (pedido de Abril) a la foto del riel de
 * comandas, que era generada y se notaba por el tono naranja.
 *
 * Desde el 2026-12-22 las fotos son propias (Julieta las generó con IA, con el
 * mismo pedido para que parezcan de un solo fotógrafo) y hay dos por oficio:
 * vertical para el celular y horizontal desde 640 px. Dónde va la cara en cada
 * pantalla lo calcula `.pase-fondo img` (`globals.css`).
 */
export default function Fondo() {
  return (
    <div aria-hidden data-pase-fondo data-oficio={FOTOS_DE_OFICIO[0].foto} className="pase-fondo pointer-events-none fixed inset-x-0 top-0 z-0 h-[100lvh] overflow-hidden bg-pase-fondo">
      <div className="pase-fondo-respira absolute inset-0">
        {FOTOS_DE_OFICIO.map(({ foto, brillo, alta, ancha }, i) => (
          <picture key={foto}>
            <source media="(min-width: 640px)" srcSet={`/landing/pase/oficios/${foto}-ancha.webp`} />
            <img
              data-foto={foto}
              src={`/landing/pase/oficios/${foto}-alta.webp`}
              alt=""
              decoding="async"
              fetchPriority={i === 0 ? "high" : "low"}
              style={{ filter: `brightness(${brillo})`, "--alta-x": alta.x, "--alta-y": alta.y, "--ancha-x": ancha.x } as CSSProperties}
            />
          </picture>
        ))}
      </div>
    </div>
  );
}
