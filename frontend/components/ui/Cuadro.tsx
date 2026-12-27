import type { ReactNode } from "react";
import { cn } from "@/lib/cn";
import { SKILL_ACCENT, tonoOficio } from "@/lib/skill-style";
import type { WorkerSkill } from "@/lib/types";
import estilos from "./piezas.module.css";

const ICONO = { xs: 15, sm: 19, md: 22, lg: 24, xl: 24 } as const;
type Medida = keyof typeof ICONO;

/** Cuadradito del oficio: su ícono sobre su tono. Donde se nombra un puesto. */
export function CuadroOficio({ position, size = "sm", className }: { position: WorkerSkill; size?: Medida; className?: string }) {
  const { Icon } = SKILL_ACCENT[position];
  return (
    <span aria-hidden="true" data-oficio={position} className={cn(estilos.cuadro, estilos[size], tonoOficio(position), className)}>
      <Icon size={ICONO[size]} />
    </span>
  );
}

/** El mismo cuadradito para lo que no es un oficio (zona, CV, vestimenta): negro. */
export function CuadroNegro({ size = "sm", className, children }: { size?: Medida; className?: string; children: ReactNode }) {
  return (
    <span aria-hidden="true" className={cn(estilos.cuadro, estilos[size], estilos.neutro, className)}>
      {children}
    </span>
  );
}

/** Claro y con volumen: donde la pantalla ya tiene su bloque negro. */
export function CuadroPapel({ size = "sm", className, children }: { size?: Medida; className?: string; children: ReactNode }) {
  return (
    <span aria-hidden="true" className={cn(estilos.cuadro, estilos[size], estilos.papel, className)}>
      {children}
    </span>
  );
}

/** Para lo que no tiene color propio (la hora, el lugar): gris apenas, sin relieve. */
export function CuadroSuave({ children }: { children: ReactNode }) {
  return (
    <span aria-hidden="true" className={cn(estilos.cuadro, estilos.sm, estilos.suave)}>
      {children}
    </span>
  );
}
