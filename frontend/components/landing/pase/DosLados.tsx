"use client";

import { useEffect, useState } from "react";
import { cn } from "@/lib/cn";
import { CAMBIO_DE_ZONA } from "./barra";
import { NecesitoPersonal, QuieroTrabajar } from "./Botones";
import { PEDIDO, PERFILES, TURNOS, distancia } from "./datos";
import Pasada from "./Pasada";

export type Lado = "local" | "trabajo";
/** El aviso con el que el menú de arriba le pide a este módulo que muestre un lado. */
export const PEDIR_LADO = "pase:lado";
const DE_ANCLA: Record<string, Lado> = { "#como": "local", "#trabajar": "trabajo" };

/**
 * El corazón de la landing: las dos cosas que hace Oído, juntas y con la
 * misma jerarquía. En el centro, una frase sola (sin renglón debajo) y la pastilla de dos mitades,
 * «Necesito personal | Quiero trabajar»; por detrás pasa la fila de tarjetas
 * de `Pasada`, que se abre alrededor de la frase. Al cambiar de lado cambia
 * la frase y vuelven a pasar las tarjetas, ahora con quienes se postulan a tu
 * turno o con los turnos publicados cerca tuyo.
 *
 * El lado del local va en negro y el de quien trabaja, en blanco (2026-12-22,
 * pedido de Julieta). El color lo cambia la pastilla y nunca el scroll: la
 * frase queda donde estaba y las tarjetas del otro lado pasan desde la primera.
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
  /** Cuántas veces se cambió de lado con la pastilla: cada una hace pasar las tarjetas desde la primera. */
  const [vuelta, setVuelta] = useState(0);
  const elegir = (cual: Lado) => {
    if (cual === lado) return;
    setLado(cual);
    setVuelta((v) => v + 1);
  };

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
  // El encabezado va sobre esta sección: que tome el color nuevo sin esperar a que alguien baje.
  useEffect(() => {
    window.dispatchEvent(new Event(CAMBIO_DE_ZONA));
  }, [lado]);
  // Las dos frases ocupan el mismo lugar; la que no se ve tampoco se lee ni recibe el foco.
  const frase = (oculta: boolean) =>
    cn(
      "pase-pasada-frase motion-reduce:transition-none",
      listo && "col-start-1 row-start-1 self-center",
      listo && (oculta ? "invisible opacity-0 transition-[opacity,visibility] duration-150" : "transition-opacity delay-100 duration-500")
    );
  // Sin JavaScript los ejemplos se leen como lista; con JavaScript los muestran las tarjetas y la lista queda para el lector de pantalla.
  const lista = listo ? "sr-only" : "pase-pasada-lista";
  const mitad = "relative z-10 flex min-h-11 cursor-pointer items-center justify-center rounded-full px-2 text-center text-sm font-semibold leading-tight transition-colors duration-300";

  return (
    <div data-pase-lados={lado} data-nav={trabajo ? "blanco" : "oscuro"} className="relative z-10 w-full">
      <div className="pase-pasada" data-listo={listo ? "" : undefined}>
        <div className="pase-pasada-fijo">
          {listo && <Pasada lado={lado} vuelta={vuelta} />}
          <div className="pase-pasada-centro">
            <div className={cn(listo && "grid grid-cols-[minmax(0,1fr)]")}>
              <section id="como" aria-labelledby="como-titulo" inert={listo && trabajo} className={frase(listo && trabajo)}>
                <h2 id="como-titulo">Personal gastronómico verificado, <span>cerca de tu local</span></h2>
                <ul className={lista}>
                  <li>
                    Pedís «{PEDIDO.split(",")[0]}» y se postulan {PERFILES.length} personas
                  </li>
                  {PERFILES.map((p) => (
                    <li key={p.nombre}>
                      {p.nombre}, {p.puesto.toLowerCase()}, {distancia(p.metros)}
                      {p.nota ? `, ${p.nota} en ${p.turnos} turnos` : ", primer turno"}
                    </li>
                  ))}
                  <li>Identidad verificada en cada perfil</li>
                  <li>Elegís vos, Lucía confirma y el turno queda cubierto</li>
                </ul>
              </section>
              <section id="trabajar" aria-labelledby="trabajar-titulo" inert={listo && !trabajo} className={frase(listo && !trabajo)}>
                <h2 id="trabajar-titulo">Encontrá trabajo en gastronomía, <span>por turno y cerca tuyo</span></h2>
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
              className={cn("relative mx-auto mt-6 w-full max-w-[21rem] grid-cols-2 rounded-full bg-[color-mix(in_srgb,currentColor_10%,transparent)] p-1 shadow-[inset_0_0_0_1px_color-mix(in_srgb,currentColor_22%,transparent)]", listo ? "grid" : "hidden")}
            >
              <span
                aria-hidden
                className={cn(
                  "absolute bottom-1 left-1 top-1 w-[calc(50%-0.25rem)] rounded-full bg-current transition-[translate] duration-300 ease-[cubic-bezier(0.16,1,0.3,1)] motion-reduce:transition-none",
                  trabajo && "translate-x-full"
                )}
              />
              <button type="button" aria-pressed={!trabajo} onClick={() => elegir("local")} className={cn(mitad, "text-black")}>
                Necesito personal
              </button>
              <button type="button" aria-pressed={trabajo} onClick={() => elegir("trabajo")} className={cn(mitad, "text-white")}>
                Quiero trabajar
              </button>
            </div>
          </div>
        </div>
        {/* Sube con el scroll y se acomoda debajo de la pastilla cuando ya pasaron todas las tarjetas. */}
        <div className="pase-pasada-boton">{listo && (trabajo ? <QuieroTrabajar cta="trabajar" tono="oscuro" /> : <NecesitoPersonal cta="como" />)}</div>
      </div>
    </div>
  );
}
