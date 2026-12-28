"use client";

import { motion, useReducedMotion } from "motion/react";
import type { ReactNode } from "react";
import Button from "./Button";
import { LogoGlyph } from "@/components/Logo";
import { MOTION_UI } from "@/lib/motion";

/** Una acción del estado vacío. `liso: true` la pinta como secundaria (blanca con
 *  filete) aunque vaya primero: para pantallas que ya tienen su acción en
 *  tomate (regla «una sola acción en tomate por pantalla»). */
export type AccionVacio = { label: string; onClick: () => void; liso?: boolean };

type Base = {
  icon?: ReactNode;
  /** Qué pasa: por qué no hay nada («Todavía no hay turno a tu nombre»). */
  title: string;
  /** Clases de más para el contenedor (p. ej. el ancho en la compu). */
  className?: string;
  /** Sin ícono, alineado a la izquierda y con letra chica: para el vacío de
   *  una sección dentro de una tarjeta (reseñas, una lista del admin). */
  compacto?: boolean;
};

/**
 * Las tres formas válidas (recorrida previa a la beta, 2026-12-20): un vacío
 * siempre dice qué hacer. O trae una acción (botón), o trae `queHacer`, el
 * texto con el siguiente paso o con cuándo se va a llenar. Un vacío que sólo
 * dice «no hay nada» no compila.
 */
export type EmptyStateProps = Base &
  (
    | { primaryAction: AccionVacio; secondaryAction?: AccionVacio; subtitle?: string; queHacer?: never }
    | { primaryAction?: undefined; secondaryAction: AccionVacio; subtitle?: string; queHacer?: never }
    | { primaryAction?: undefined; secondaryAction?: undefined; subtitle?: never; queHacer: string }
  );

/**
 * Estado vacío con ilustración (ícono grande), título, subtítulo y hasta dos
 * acciones. Nunca dejar una pantalla en blanco. Sin `icon`, cae al glifo de
 * marca (`LogoGlyph`). Desde el 2026-11-28 (Julieta: el vacío gris «no
 * combina colores») el ícono va sobre una tecla celeste, con los trazos ámbar
 * del dibujo de «Nada en esta semana» (`DibujoAlmanaque`) a los costados;
 * nunca gradiente decorativo (Ley de marca, docs/planning/PULIDO_ROADMAP.md
 * batch C1 #1).
 *
 * La acción principal va en tomate salvo `liso: true`: si la pantalla ya
 * tiene su tomate, el vacío no suma otro.
 */
export default function EmptyState(props: EmptyStateProps) {
  const { icon, title, primaryAction, secondaryAction, className = "", compacto = false } = props;
  const texto = props.queHacer ?? props.subtitle;
  const reducedMotion = useReducedMotion();
  const acciones = (primaryAction || secondaryAction) && (
    <div className={compacto ? "mt-3 flex flex-wrap gap-2" : "mt-6 flex w-full flex-col gap-2.5"}>
      {primaryAction && (
        <Button
          fullWidth={!compacto}
          size={compacto ? "sm" : "md"}
          variant={primaryAction.liso ? "surface" : "primary"}
          onClick={primaryAction.onClick}
        >
          {primaryAction.label}
        </Button>
      )}
      {secondaryAction && (
        <Button fullWidth={!compacto} size={compacto ? "sm" : "md"} variant="surface" onClick={secondaryAction.onClick}>
          {secondaryAction.label}
        </Button>
      )}
    </div>
  );
  if (compacto) {
    return (
      <div data-estado-vacio="" className={`text-sm ${className}`}>
        <p className="font-semibold text-ink">{title}</p>
        {texto && <p className="mt-0.5 leading-relaxed text-ink-soft">{texto}</p>}
        {acciones}
      </div>
    );
  }
  return (
    <motion.div
      initial={reducedMotion ? false : { opacity: 0, y: 12 }}
      animate={{ opacity: 1, y: 0 }}
      transition={reducedMotion ? { duration: 0 } : MOTION_UI}
      data-estado-vacio=""
      className={`mx-auto mt-10 flex max-w-xs flex-col items-center px-6 text-center ${className}`}
    >
      <div className="empty-state-dibujo relative">
        <div className="empty-state-icono flex h-24 w-24 items-center justify-center rounded-[28px] bg-[var(--dibujo-cielo)] text-primary-text">
          {icon ?? <LogoGlyph size={36} color="var(--color-primary-text)" />}
        </div>
        <svg aria-hidden focusable="false" viewBox="0 0 24 24" fill="none" className="absolute -right-4 -top-3 h-7 w-7">
          <g stroke="var(--dibujo-ambar)" strokeWidth="2.5" strokeLinecap="round">
            <path d="M8 10 L12 3" />
            <path d="M12 16 L20 13" />
            <path d="M3 6 L3.5 1" />
          </g>
        </svg>
        <svg aria-hidden focusable="false" viewBox="0 0 24 24" fill="none" className="absolute -bottom-1 -left-5 h-6 w-6">
          <g stroke="var(--dibujo-ambar)" strokeWidth="2.5" strokeLinecap="round">
            <path d="M3 9 L12 7" />
            <path d="M6 19 L13 14" />
          </g>
        </svg>
      </div>
      <h2 className="mt-5 text-lg font-bold text-ink">{title}</h2>
      {texto && <p className="mt-1.5 text-sm leading-relaxed text-ink-mute">{texto}</p>}
      {acciones}
    </motion.div>
  );
}
