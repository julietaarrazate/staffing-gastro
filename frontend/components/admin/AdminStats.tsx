"use client";

// Tarjetas de números del panel de admin. Salieron de `app/admin/page.tsx`
// cuando el panel se separó en secciones (2026-10-20): las usan "Hoy" y
// "Métricas".

import type { ReactNode } from "react";
import { Skeleton } from "@/components/ui";
import { Etiqueta, TARJETA_PAPEL } from "@/components/admin/BloqueAdmin";
import { useTituloAdmin } from "@/components/admin/PantallaAdmin";
import { formatDelta } from "@/components/admin/live";
import type { Delta } from "@/components/admin/live";
import { useEsCompu } from "@/lib/use-es-compu";

// ADR-0033: desde `lg` los números van en tarjetas de la compu (`variante`
// «tarjeta», con su celda de la grilla en `span`) o en cajas con borde dentro de
// una tarjeta (`rec`). Los mismos números y textos que en el celular.
type Variante = "tarjeta" | "rec";
function CajaCompu({
  variante = "tarjeta",
  span = "",
  numero,
  etiqueta,
  children,
}: {
  variante?: Variante;
  span?: string;
  numero: ReactNode;
  etiqueta: ReactNode;
  children?: ReactNode;
}) {
  return (
    <div className={`${variante === "rec" ? "rec-compu rec-compu-grande" : "tarjeta-compu indicador-compu"} ${span}`}>
      <p className={variante === "rec" ? "rec-compu-n" : "indicador-compu-numero"}>{numero}</p>
      <p className={variante === "rec" ? "rec-compu-l" : "indicador-compu-etiqueta"}>{etiqueta}</p>
      {children}
    </div>
  );
}

export function StatCard({
  label,
  value,
  variante,
  span,
}: {
  label: string;
  value: string | number;
  variante?: Variante;
  span?: string;
}) {
  const compu = useEsCompu();
  if (compu) return <CajaCompu variante={variante} span={span} numero={value} etiqueta={label} />;
  return (
    <div className={`${TARJETA_PAPEL} p-4`}>
      <p className="text-2xl font-black tabular-nums text-ink">{value}</p>
      <p className="mt-0.5 break-words text-sm font-bold leading-snug text-ink">{label}</p>
    </div>
  );
}

/**
 * Número del período con la comparación contra el anterior ("Métricas" con
 * período). La flecha va en verde si el cambio es bueno para el negocio y en
 * rojo si es malo (en el tiempo hasta cubrir, bajar es bueno), y en gris si
 * no cambió o no hay con qué comparar.
 */
export function DeltaStatCard({
  label,
  value,
  previous,
  delta,
  caption,
  span,
}: {
  label: string;
  value: string;
  previous: string;
  delta: Delta;
  caption?: string;
  span?: string;
}) {
  const compu = useEsCompu();
  const tone =
    delta.good === true ? "text-success-text" : delta.good === false ? "text-danger-text" : "text-ink-soft";
  if (compu) {
    return (
      <CajaCompu span={span} numero={value} etiqueta={label}>
        <p className="indicador-compu-delta">
          <span className={`font-bold ${tone}`}>{formatDelta(delta)}</span>
          <span> antes {previous}</span>
        </p>
        {caption && <p className="indicador-compu-nota">{caption}</p>}
      </CajaCompu>
    );
  }
  return (
    <div className={`${TARJETA_PAPEL} p-4`}>
      <p className="text-2xl font-black tabular-nums text-ink">{value}</p>
      <p className="mt-0.5 break-words text-sm font-bold leading-snug text-ink">{label}</p>
      <p className="mt-2 flex flex-wrap items-center gap-x-1.5 gap-y-1 text-xs">
        <Etiqueta>
          <span className={delta.good === null ? undefined : tone}>{formatDelta(delta)}</span>
        </Etiqueta>
        <span className="text-ink-soft">antes {previous}</span>
      </p>
      {caption && <p className="mt-1.5 text-xs leading-snug text-ink-soft">{caption}</p>}
    </div>
  );
}

export function StatCardSkeleton({ span }: { span?: string } = {}) {
  const compu = useEsCompu();
  if (compu) {
    return (
      <div className={`tarjeta-compu indicador-compu ${span ?? ""}`} aria-hidden>
        <Skeleton className="h-10 w-16" />
        <Skeleton className="mt-3 h-3 w-24" />
      </div>
    );
  }
  return (
    <div className={`${TARJETA_PAPEL} p-4`} aria-hidden>
      <Skeleton className="h-7 w-10" />
      <Skeleton className="mt-2 h-3 w-16" />
    </div>
  );
}

export function RateCard({
  label,
  pct,
  caption,
  variante,
  span,
}: {
  label: string;
  pct: number | null;
  caption: string;
  variante?: Variante;
  span?: string;
}) {
  const compu = useEsCompu();
  if (compu) {
    return (
      <CajaCompu
        variante={variante}
        span={span}
        numero={pct === null ? "—" : `${pct.toFixed(0)}%`}
        etiqueta={label}
      >
        <p className="indicador-compu-nota">{caption}</p>
      </CajaCompu>
    );
  }
  return (
    <div className={`${TARJETA_PAPEL} p-4`}>
      <p className="text-2xl font-black tabular-nums text-ink">{pct === null ? "—" : `${pct.toFixed(0)}%`}</p>
      <p className="mt-0.5 break-words text-sm font-bold leading-snug text-ink">{label}</p>
      <p className="mt-1.5 text-xs leading-snug text-ink-soft">{caption}</p>
    </div>
  );
}

/** "Sobre 3 turnos publicados" / "Sobre 1 turno publicado" — evita el plural
 * mal puesto sobre una muestra chica, que en el panel de admin es común. */
export function sampleCaption(n: number, singular: string, plural: string): string {
  return `Sobre ${n} ${n === 1 ? singular : plural}`;
}

/** Rótulo de un bloque dentro de una sección del panel. */
export function SectionLabel({ children }: { children: ReactNode }) {
  return (
    <p className="px-1 text-xs font-extrabold uppercase tracking-[0.09em] text-ink-soft">
      {children}
    </p>
  );
}

/** Título de cada sección del panel (una pregunta por pantalla). No dibuja
 * nada acá: va en el cielo de la cáscara (`PantallaAdmin`). */
export function AdminHeading({
  title,
  subtitle,
  volver,
}: {
  title: string;
  subtitle?: string;
  volver?: { href: string; label: string };
}) {
  useTituloAdmin({ title, subtitle, volver });
  return null;
}
