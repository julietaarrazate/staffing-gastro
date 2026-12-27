import type { ReactNode } from "react";
import { cn } from "@/lib/cn";
import estilos from "./piezas.module.css";

type Medida = "sm" | "lg" | "xl";

/** Un cuadradito claro con volumen, para el ícono de un renglón o de una sección:
 *  donde la pantalla ya tiene su bloque negro. */
export function CuadroPapel({ size = "sm", className, children }: { size?: Medida; className?: string; children: ReactNode }) {
  return (
    <span aria-hidden="true" className={cn(estilos.cuadro, estilos[size], className)}>
      {children}
    </span>
  );
}
