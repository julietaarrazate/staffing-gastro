import type { ReactNode } from "react";
import { cn } from "@/lib/cn";
import { SKILL_ACCENT } from "@/lib/skill-style";
import type { WorkerSkill } from "@/lib/types";
import estilos from "./piezas.module.css";

const ICONO = { xs: 15, sm: 19, md: 22, lg: 24, xl: 24 } as const;
type Medida = keyof typeof ICONO;

/** Cuadradito del oficio: su ícono. Donde se nombra un puesto. */
export function CuadroOficio({
  position,
  size = "sm",
  className,
  elegido = false,
}: {
  position: WorkerSkill;
  size?: Medida;
  className?: string;
  /** En tomate: el color dice cuál está elegido. */
  elegido?: boolean;
}) {
  const { Icon } = SKILL_ACCENT[position];
  return (
    <span aria-hidden="true" data-oficio={position} className={cn(estilos.cuadro, estilos[size], elegido && estilos.tomate, className)}>
      <Icon size={ICONO[size]} />
    </span>
  );
}

/** El mismo cuadradito para lo que no es un oficio (zona, CV, vestimenta). */
export function CuadroPapel({ size = "sm", className, children }: { size?: Medida; className?: string; children: ReactNode }) {
  return (
    <span aria-hidden="true" className={cn(estilos.cuadro, estilos[size], className)}>
      {children}
    </span>
  );
}
