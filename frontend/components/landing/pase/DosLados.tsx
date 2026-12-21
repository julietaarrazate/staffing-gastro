"use client";

import { useEffect, useState } from "react";
import { cn } from "@/lib/cn";
import { NecesitoPersonal, QuieroTrabajar } from "./Botones";
import { PERFILES, TURNOS, distancia } from "./datos";
import Pasada from "./Pasada";

export type Lado = "local" | "trabajo";
/** El aviso con el que el menú de arriba le pide a este módulo que muestre un lado. */
export const PEDIR_LADO = "pase:lado";
const DE_ANCLA: Record<string, Lado> = { "#como": "local", "#trabajar": "trabajo" };

/**
 * El corazón de la landing: las dos cosas que hace Oído, juntas y con la
 * misma jerarquía. En el centro, una frase y la pastilla de dos mitades,
 * «Necesito personal | Quiero trabajar»; por detrás pasa la fila de tarjetas
 * de `Pasada`, que se abre alrededor de la frase. Al cambiar de lado cambia
 * la frase y cada tarjeta se da vuelta: quienes se postulan a tu turno, o los
 * turnos publicados cerca tuyo.
 *
 * Desde el 2026-12-21 (pedido de Abril) esto reemplaza a los dos planos del
 * barrio (`Camino` y `Turnos`), que contaban lo mismo dos veces. Es la única
 * sección de la landing que queda fija mientras se baja: dura lo que tarda en
 * pasar la fila, y con «reducir movimiento» no se fija.
 *
 * Los dos lados salen en el HTML del servidor, uno debajo del otro y con sus
 * ejemplos escritos como lista, así se leen sin JavaScript y los ve un
 * buscador. Con JavaScript ocupan el mismo lugar y se ve uno solo. Las anclas
 * de siempre siguen andando: `/#como` y `/#trabajar` abren cada una su lado,
 * también desde el menú (`PEDIR_LADO`).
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

  const trabajo = lado === "trabajo";
  // Las dos frases ocupan el mismo lugar; la que no se ve tampoco se lee ni recibe el foco.
  const frase = (oculta: boolean) =>
    cn(
      "pase-pasada-frase motion-reduce:transition-none",
      listo && "col-start-1 row-start-1 self-center duration-500",
      listo && (oculta ? "invisible opacity-0 transition-[opacity,visibility]" : "transition-opacity")
    );
  // Sin JavaScript los ejemplos se leen como lista; con JavaScript los muestran las tarjetas y la lista queda para el lector de pantalla.
  const lista = listo ? "sr-only" : "pase-pasada-lista";
  const mitad = "relative z-10 flex min-h-11 cursor-pointer items-center justify-center rounded-full px-3 text-center text-sm font-bold leading-tight transition-colors duration-300 sm:px-6 sm:text-base";

  return (
    <div data-pase-lados={lado} className="relative z-10 w-full bg-pase-fondo text-white">
      <div className="pase-pasada" data-listo={listo ? "" : undefined}>
        <div className="pase-pasada-fijo">
          {listo && <Pasada />}
          <div className="pase-pasada-centro">
            <div className={cn(listo && "grid grid-cols-[minmax(0,1fr)]")}>
              <section id="como" aria-labelledby="como-titulo" inert={listo && trabajo} className={frase(listo && trabajo)}>
                <h2 id="como-titulo">Alguien libre, a pocas cuadras</h2>
                <p>Se postulan, elegís a quien quieras y viene para tu bar.</p>
                <ul className={lista}>
                  {PERFILES.map((p) => (
                    <li key={p.nombre}>
                      {p.nombre}, {p.puesto.toLowerCase()}, {distancia(p.metros)}
                      {p.nota ? `, ${p.nota} en ${p.turnos} turnos` : ", primer turno"}
                    </li>
                  ))}
                  <li>Identidad verificada en cada perfil</li>
                </ul>
              </section>
              <section id="trabajar" aria-labelledby="trabajar-titulo" inert={listo && !trabajo} className={frase(listo && !trabajo)}>
                <h2 id="trabajar-titulo">Turnos cerca tuyo, cuando quieras</h2>
                <p>Te paga el local, directo y sin comisión.</p>
                <ul className={lista}>
                  {TURNOS.map((x, i) => (
                    <li key={i}>
                      {x.puesto} en {x.local}. {x.cuando}, {x.pago}, {distancia(x.metros)}
                    </li>
                  ))}
                </ul>
              </section>
            </div>
            <div
              role="group"
              aria-label="¿Qué querés ver?"
              data-pase-pastilla
              className={cn("relative mx-auto mt-6 w-full max-w-sm grid-cols-2 rounded-full bg-white/10 p-1 shadow-[inset_0_0_0_1px_rgb(255_255_255/0.22)]", listo ? "grid" : "hidden")}
            >
              <span
                aria-hidden
                className={cn(
                  "absolute bottom-1 left-1 top-1 w-[calc(50%-0.25rem)] rounded-full bg-white transition-[translate] duration-300 ease-[cubic-bezier(0.16,1,0.3,1)] motion-reduce:transition-none",
                  trabajo && "translate-x-full"
                )}
              />
              <button type="button" aria-pressed={!trabajo} onClick={() => setLado("local")} className={cn(mitad, trabajo ? "text-white" : "text-black")}>
                Necesito personal
              </button>
              <button type="button" aria-pressed={trabajo} onClick={() => setLado("trabajo")} className={cn(mitad, trabajo ? "text-black" : "text-white")}>
                Quiero trabajar
              </button>
            </div>
          </div>
        </div>
      </div>
      <div className="relative flex flex-col items-center gap-4 px-4 pb-16 pt-2 text-center sm:pb-24">
        {listo && (trabajo ? <QuieroTrabajar cta="trabajar" /> : <NecesitoPersonal cta="como" />)}
        <p className="max-w-md text-sm text-white/75">Las personas, los locales y los pagos de las tarjetas son de ejemplo.</p>
      </div>
    </div>
  );
}
