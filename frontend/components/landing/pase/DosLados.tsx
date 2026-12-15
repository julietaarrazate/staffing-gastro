"use client";

import { useEffect, useRef, useState } from "react";
import { cn } from "@/lib/cn";
import Camino from "./Camino";
import Turnos from "./Turnos";

export type Lado = "local" | "trabajo";
/** El aviso con el que el menú de arriba le pide a este módulo que muestre un lado. */
export const PEDIR_LADO = "pase:lado";
const DE_ANCLA: Record<string, Lado> = { "#como": "local", "#trabajar": "trabajo" };

/**
 * El corazón de la landing (prueba del 2026-12-15, a pedido del diseñador):
 * las dos cosas que hace Oído, juntas y con la misma jerarquía. Arriba, un
 * interruptor «Necesito personal ⟷ Quiero trabajar»; al cambiarlo cambian el
 * color de fondo (papel o tomate) y lo que se ve: el plano con las personas
 * que vienen a tu local (`Camino`) o el plano con los locales adonde podés ir
 * (`Turnos`).
 *
 * Los dos lados salen en el HTML del servidor, uno debajo del otro, así se
 * leen sin JavaScript y los ve un buscador. Con JavaScript ocupan el mismo
 * lugar y se ve uno solo. Las anclas de siempre siguen andando: `/#como` y
 * `/#trabajar` abren cada una su lado, también desde el menú (`PEDIR_LADO`).
 */
export default function DosLados() {
  const [listo, setListo] = useState(false);
  const [lado, setLado] = useState<Lado>("local");

  useEffect(() => {
    const deLaDireccion = DE_ANCLA[window.location.hash];
    if (deLaDireccion) setLado(deLaDireccion);
    setListo(true);
    const pedido = (ev: Event) => {
      const cual = DE_ANCLA[(ev as CustomEvent<string>).detail];
      if (cual) setLado(cual);
    };
    window.addEventListener(PEDIR_LADO, pedido);
    return () => window.removeEventListener(PEDIR_LADO, pedido);
  }, []);

  // El encabezado toma el color de la sección que tiene debajo cuando la página se mueve: al cambiar de lado se le avisa.
  useEffect(() => {
    if (listo) window.dispatchEvent(new Event("scroll"));
  }, [lado, listo]);

  const trabajo = lado === "trabajo";

  // Los dos lados ocupan el mismo lugar, pero el bloque mide lo que mide el que se ve: si no, debajo del más corto queda un hueco.
  const caja = useRef<HTMLDivElement>(null);
  const [alto, setAlto] = useState<number | null>(null);
  useEffect(() => {
    if (!listo || !caja.current) return;
    const visto = caja.current.querySelector<HTMLElement>(trabajo ? "#trabajar" : "#como");
    if (!visto) return;
    const medir = () => setAlto(visto.offsetHeight);
    medir();
    const ro = new ResizeObserver(medir);
    ro.observe(visto);
    return () => ro.disconnect();
  }, [listo, trabajo]);
  const sobre = trabajo ? "text-white" : "text-pase-boton";
  const apagado = trabajo ? "text-white/75" : "text-black/60";
  const rotulo = "inline-flex min-h-11 cursor-pointer items-center px-1 text-base font-bold leading-tight transition-colors duration-300 sm:text-lg";

  return (
    <div
      data-pase-lados={lado}
      data-nav={listo ? (trabajo ? "tomate" : "claro") : undefined}
      className={cn("relative z-10 w-full transition-colors duration-500 motion-reduce:transition-none", trabajo ? "bg-pase-tomate" : "bg-pase-claro")}
    >
      <div className={cn("justify-center px-4 pt-16 sm:pt-20", listo ? "flex" : "hidden")}>
        <div role="group" aria-label="¿Qué querés ver?" className="flex items-center gap-3 sm:gap-4">
          <button type="button" aria-pressed={!trabajo} onClick={() => setLado("local")} className={cn(rotulo, "text-right", trabajo ? apagado : sobre)}>
            Necesito personal
          </button>
          <button
            type="button"
            role="switch"
            aria-checked={trabajo}
            aria-label="Ver el lado de quien quiere trabajar"
            onClick={() => setLado(trabajo ? "local" : "trabajo")}
            className={cn(
              "relative h-11 w-[4.75rem] shrink-0 cursor-pointer rounded-full transition-colors duration-300",
              trabajo ? "bg-white/25 shadow-[inset_0_0_0_2px_#fff]" : "bg-pase-boton/15 shadow-[inset_0_0_0_2px_var(--color-pase-boton)]"
            )}
          >
            <span
              aria-hidden
              className={cn(
                "absolute left-1.5 top-1.5 size-8 rounded-full transition-[translate,background-color] duration-300 ease-[cubic-bezier(0.16,1,0.3,1)] motion-reduce:transition-none",
                trabajo ? "translate-x-8 bg-white" : "bg-pase-boton"
              )}
            />
          </button>
          <button type="button" aria-pressed={trabajo} onClick={() => setLado("trabajo")} className={cn(rotulo, trabajo ? sobre : apagado)}>
            Quiero trabajar
          </button>
        </div>
      </div>
      <div
        ref={caja}
        style={alto === null ? undefined : { height: alto }}
        className={cn(
          listo && "grid grid-cols-[minmax(0,1fr)] items-start overflow-clip transition-[height] duration-500 ease-[cubic-bezier(0.16,1,0.3,1)] motion-reduce:transition-none [&>section]:col-start-1 [&>section]:row-start-1"
        )}
      >
        <Camino activo={!listo || !trabajo} oculto={listo && trabajo} />
        <Turnos activo={!listo || trabajo} oculto={listo && !trabajo} />
      </div>
    </div>
  );
}
