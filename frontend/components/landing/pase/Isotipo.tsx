import { cn } from "@/lib/cn";

/**
 * El isotipo escrito a mano de Oído en un solo color: la forma sale de
 * `public/landing/isotipo-crema.webp` (se usa sólo su silueta) y el color lo
 * da quien lo pone. `className` le da el alto o el ancho.
 */
const FORMA = "url(/landing/isotipo-crema.webp) center / contain no-repeat";

export default function Isotipo({ color, className = "h-10" }: { color: string; className?: string }) {
  return (
    <span
      role="img"
      aria-label="Oído"
      className={cn("block aspect-[600/393] transition-colors duration-300", className)}
      style={{ backgroundColor: color, mask: FORMA, WebkitMask: FORMA }}
    />
  );
}
