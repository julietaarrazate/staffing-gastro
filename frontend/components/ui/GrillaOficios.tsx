"use client";

import { useState } from "react";
import { cn } from "@/lib/cn";
import { SKILL_LABELS, WORKER_SKILLS, type WorkerSkill } from "@/lib/types";
import { CuadroOficio } from "./Cuadro";

/** Los más pedidos primero; con «Ver más», dos filas en el teléfono. */
const A_LA_VISTA: readonly WorkerSkill[] = ["mozo", "bartender", "cocinero", "bachero", "runner", "cajero", "barista"];
const ORDEN: WorkerSkill[] = [...A_LA_VISTA, ...WORKER_SKILLS.filter((s) => !A_LA_VISTA.includes(s))];

/**
 * Los oficios por su ícono, como los servicios de «Cargar vencimiento»: el
 * elegido lleva aro, tilde y el nombre en una etiqueta llena.
 */
export default function GrillaOficios({
  elegidos,
  onTocar,
  etiqueta,
  todos = false,
  tarjetas = false,
  apagada = false,
}: {
  elegidos: readonly WorkerSkill[];
  onTocar: (puesto: WorkerSkill) => void;
  /** Nombre del grupo para los lectores de pantalla. */
  etiqueta: string;
  /** Mostrar la lista entera desde el principio. */
  todos?: boolean;
  /** Cada puesto en su tarjeta, de a tres por fila, con el ícono claro (y en
   *  tomate el elegido). La lista va siempre entera. */
  tarjetas?: boolean;
  apagada?: boolean;
}) {
  const [abierta, setAbierta] = useState(todos);
  // Lo que venía elegido no se esconde al destildarlo: si no, desaparece bajo el dedo.
  const [alAbrir] = useState(elegidos);
  const visibles = abierta
    ? ORDEN
    : ORDEN.filter((s) => A_LA_VISTA.includes(s) || elegidos.includes(s) || alAbrir.includes(s));
  if (tarjetas) {
    return (
      <div role="group" aria-label={etiqueta} className="grid grid-cols-3 gap-2 lg:grid-cols-5">
        {/* Acá van en el orden de la lista (salón, barra y cocina). */}
        {WORKER_SKILLS.map((puesto) => {
          const elegido = elegidos.includes(puesto);
          return (
            <button
              key={puesto}
              type="button"
              aria-pressed={elegido}
              disabled={apagada}
              onClick={() => onTocar(puesto)}
              className={cn(
                "flex min-w-0 flex-col items-center gap-2 rounded-2xl bg-card px-1.5 py-3 transition-transform active:scale-95 disabled:opacity-60 motion-reduce:transition-none",
                elegido ? "ring-2 ring-ink" : "ring-1 ring-line",
              )}
            >
              <CuadroOficio position={puesto} size="lg" tono={elegido ? "tomate" : "papel"} />
              <span className="max-w-full break-words text-center text-xs font-bold leading-tight text-ink">{SKILL_LABELS[puesto]}</span>
            </button>
          );
        })}
      </div>
    );
  }
  return (
    <div role="group" aria-label={etiqueta} className="grid grid-cols-[repeat(auto-fill,minmax(4.75rem,1fr))] gap-y-2.5">
      {visibles.map((puesto) => {
        const elegido = elegidos.includes(puesto);
        return (
          <button
            key={puesto}
            type="button"
            aria-pressed={elegido}
            onClick={() => onTocar(puesto)}
            className="group flex min-w-0 flex-col items-center gap-1 rounded-lg"
          >
            <span className={cn("relative rounded-2xl p-[3px] ring-2 transition-transform group-active:scale-95", elegido ? "ring-ink" : "ring-transparent")}>
              <CuadroOficio position={puesto} size="lg" />
              {elegido && (
                <span aria-hidden="true" className="absolute -right-1 -top-1 z-10 flex h-5 w-5 items-center justify-center rounded-full bg-ink text-card ring-2 ring-card">
                  <svg viewBox="0 0 24 24" className="h-3 w-3" fill="none" stroke="currentColor" strokeWidth="4" strokeLinecap="round" strokeLinejoin="round">
                    <path d="M5 12.5l4.5 4.5L19 7.5" />
                  </svg>
                </span>
              )}
            </span>
            <span className={cn("max-w-full break-words rounded-md px-1 text-center text-xs font-semibold leading-tight", elegido ? "bg-ink text-card" : "text-ink")}>
              {SKILL_LABELS[puesto]}
            </span>
          </button>
        );
      })}
      {!abierta && (
        <button type="button" onClick={() => setAbierta(true)} aria-label="Ver más puestos" className="flex min-w-0 flex-col items-center gap-1 rounded-lg">
          <span className="p-[3px]">
            <span aria-hidden="true" className="flex h-11 w-11 items-center justify-center rounded-xl bg-surface text-h2 font-bold text-ink ring-1 ring-line">+</span>
          </span>
          <span className="text-xs font-semibold leading-tight text-ink">Ver más</span>
        </button>
      )}
    </div>
  );
}
