"use client";

// Piezas de la Administración en tarjetas (ADR-0033, 2026-12-08). Sólo se
// dibujan desde `lg` (las pantallas eligen con `useEsCompu`); el celular y la
// tablet siguen con las tarjetas suaves de siempre.

import type { ReactNode } from "react";
import { Skeleton } from "@/components/ui";

/** Una tarjeta de la grilla con su encabezado (título a la izquierda, dato o acción a la derecha). */
export function TarjetaAdmin({
  titulo,
  cola,
  className = "",
  protagonista = false,
  testId,
  children,
  ...aria
}: {
  titulo?: ReactNode;
  cola?: ReactNode;
  className?: string;
  protagonista?: boolean;
  testId?: string;
  children: ReactNode;
  "aria-label"?: string;
}) {
  return (
    <section
      data-testid={testId}
      className={`tarjeta-compu ${protagonista ? "tarjeta-protagonista" : ""} ${className}`}
      {...aria}
    >
      {(titulo || cola) && (
        <div className="tarjeta-compu-cabeza">
          {titulo ? <h2 className="tarjeta-compu-titulo">{titulo}</h2> : <span />}
          {cola}
        </div>
      )}
      {children}
    </section>
  );
}

/** Una caja con borde dentro de una tarjeta: número, etiqueta y, si lleva a otra pantalla, la acción. */
export function RecAdmin({
  numero,
  etiqueta,
  detalle,
  accion,
  grande = false,
  className = "",
}: {
  numero: ReactNode;
  etiqueta: ReactNode;
  detalle?: ReactNode;
  accion?: ReactNode;
  grande?: boolean;
  className?: string;
}) {
  return (
    <div className={`rec-compu ${grande ? "rec-compu-grande" : ""} ${className}`}>
      <p className="rec-compu-n">{numero}</p>
      <p className="rec-compu-l">{etiqueta}</p>
      {detalle}
      {accion && <p className="rec-compu-a">{accion}</p>}
    </div>
  );
}

export function RecAdminSkeleton() {
  return (
    <div className="rec-compu" aria-hidden>
      <Skeleton className="h-7 w-10" />
      <Skeleton className="mt-2 h-3 w-24" />
    </div>
  );
}
