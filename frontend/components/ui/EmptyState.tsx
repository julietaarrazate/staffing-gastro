"use client";

import { motion, useReducedMotion } from "motion/react";
import type { ReactNode } from "react";
import Button from "./Button";
import { LogoGlyph } from "@/components/Logo";
import { MOTION_UI } from "@/lib/motion";

/**
 * Estado vacío con ilustración (ícono grande), título, subtítulo y hasta dos
 * acciones. Nunca dejar una pantalla en blanco. Sin `icon`, cae al glifo de
 * marca (`LogoGlyph`). Desde el 2026-11-28 (Julieta: el vacío gris «no
 * combina colores») el ícono va sobre una tecla celeste, con los trazos ámbar
 * del dibujo de «Nada en esta semana» (`DibujoAlmanaque`) a los costados;
 * nunca gradiente decorativo (Ley de marca, docs/planning/PULIDO_ROADMAP.md
 * batch C1 #1).
 */
export default function EmptyState({
  icon,
  title,
  subtitle,
  primaryAction,
  secondaryAction,
  className = "",
}: {
  icon?: ReactNode;
  title: string;
  subtitle?: string;
  primaryAction?: { label: string; onClick: () => void };
  secondaryAction?: { label: string; onClick: () => void };
  /** Clases de más para el contenedor (p. ej. el ancho en la compu). */
  className?: string;
}) {
  const reducedMotion = useReducedMotion();
  return (
    <motion.div
      initial={reducedMotion ? false : { opacity: 0, y: 12 }}
      animate={{ opacity: 1, y: 0 }}
      transition={reducedMotion ? { duration: 0 } : MOTION_UI}
      className={`mx-auto mt-10 flex max-w-xs flex-col items-center px-6 text-center ${className}`}
    >
      <div className="relative">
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
      {subtitle && <p className="mt-1.5 text-sm leading-relaxed text-ink-mute">{subtitle}</p>}
      {(primaryAction || secondaryAction) && (
        <div className="mt-6 flex w-full flex-col gap-2.5">
          {primaryAction && (
            <Button fullWidth onClick={primaryAction.onClick}>
              {primaryAction.label}
            </Button>
          )}
          {secondaryAction && (
            <Button fullWidth variant="surface" onClick={secondaryAction.onClick}>
              {secondaryAction.label}
            </Button>
          )}
        </div>
      )}
    </motion.div>
  );
}
