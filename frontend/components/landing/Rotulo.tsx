import { cn } from "@/lib/cn";

/**
 * El rótulo de las escenas de ejemplo (2026-12-12): el mapa de «va en camino»
 * y la oferta de «Para trabajar» muestran la app, no un turno real, y la
 * página se leía como un servicio ya en marcha (crítica de la landing, F3 y
 * F4). Va fuera de la pieza, como epígrafe: adentro falsearía cómo se ve la
 * app. En azul hondo (celeste sobre la noche), nunca en ámbar.
 */
export default function Rotulo({ className }: { className?: string }) {
  return <p className={cn("landing-rotulo", className)}>Así se ve en la app</p>;
}
