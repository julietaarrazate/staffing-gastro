"use client";

import { useState } from "react";
import { cn } from "@/lib/cn";
import Reveal from "../Reveal";
import { QuieroTrabajar } from "./Botones";
import { PUESTOS, TURNOS, distancia } from "./datos";
import { Tilde } from "./iconos";
import { MarcaLocal, MarcaPersona, Plano, claseLado, en, enCuadras, pos, posRotulo, tramo, useCaminata, type P } from "./Plano";

const VOS = en(2, 4);
// Por dónde vas a cada local (en el orden de TURNOS): salís de tu esquina y caminás por las calles.
const RUTAS: P[][] = [
  [VOS, en(6, 4), en(6, 2)],
  [VOS, en(2, 1), en(1, 1)],
  [VOS, en(2, 0), en(4, 0)],
];
const METROS = TURNOS.map((x) => x.metros);
const destino = (i: number) => RUTAS[i][RUTAS[i].length - 1];

/**
 * El lado de quien trabaja: «Turnos cerca tuyo, cuando quieras», sobre el
 * tomate y con su ancla de siempre (`#trabajar`). Es el espejo de `Camino`
 * (2026-12-15, a pedido del diseñador: los dos lados con la misma jerarquía):
 * el mismo plano, ahora con vos en tu esquina y los locales que publicaron un
 * turno; te postulás, el local te elige, decís «¡Oído!» y vas caminando
 * mientras bajan las cuadras. Los locales son de ejemplo y la lista lo dice.
 */
export default function Turnos({ activo = true, oculto = false }: { activo?: boolean; oculto?: boolean }) {
  const { plano, elegida, elegir, t, llego, cuadras } = useCaminata(activo, METROS);
  const [mirada, setMirada] = useState<number | null>(null);

  const viaja = elegida !== null ? tramo(RUTAS[elegida], t) : null;
  const vista = mirada !== null && mirada !== elegida ? mirada : null;
  const local = (i: number) => TURNOS[i].local;
  const estado =
    elegida === null
      ? `Hay ${TURNOS.length} turnos cerca. Postulate al que quieras.`
      : llego
        ? `Llegaste a ${local(elegida)}.`
        : `${local(elegida)} te eligió: dijiste «¡Oído!» y vas para allá.`;

  return (
    <section
      id="trabajar"
      aria-labelledby="trabajar-titulo"
      data-nav={oculto ? undefined : "tomate"}
      inert={oculto}
      className={cn(claseLado(oculto), "bg-pase-tomate")}
    >
      {/* La cinta de puestos que pasa de costado, de adorno, como en la sección original. */}
      <div aria-hidden className="-mx-4 mb-8 overflow-hidden sm:-mx-6 sm:mb-10 lg:-mx-10">
        <div className="pase-cinta pase-tiza flex w-max select-none text-6xl leading-none text-black/15 sm:text-8xl">
          {[0, 1].map((k) => (
            <span key={k} className="flex shrink-0">
              {PUESTOS.map((x) => (
                <span key={x} className="px-6">
                  {x} /
                </span>
              ))}
            </span>
          ))}
        </div>
      </div>

      <div className="mx-auto max-w-7xl">
        <Reveal className="flex flex-col gap-7 lg:flex-row lg:items-end lg:justify-between">
          <h2 id="trabajar-titulo" className="pase-titulo text-white">
            Turnos cerca tuyo,
            <br />
            cuando quieras
          </h2>
          <div>
            <QuieroTrabajar cta="trabajar" />
          </div>
        </Reveal>

        <Reveal delay={200} className="mt-10 grid gap-2 sm:mt-12 sm:gap-3 lg:grid-cols-[1.25fr_1fr]">
          <Plano
            refPlano={plano}
            etiqueta={
              elegida === null
                ? "Plano del barrio con vos, la plaza y los locales que publicaron un turno"
                : `Plano del barrio: te eligieron en ${local(elegida)} y vas caminando`
            }
            vista={vista !== null ? RUTAS[vista] : null}
            ruta={elegida !== null ? RUTAS[elegida] : null}
            hecho={viaja?.hecho}
          >
            {/* Los locales con un turno publicado, cada uno con su nombre. */}
            {TURNOS.map((x, i) => (
              <span key={x.local} aria-hidden>
                <MarcaLocal en={destino(i)} fuerte={elegida === i} crece={elegida === i && llego} late={vista === i} />
                <span
                  className={cn(
                    "absolute -translate-x-1/2 translate-y-5 whitespace-nowrap rounded-md px-2 py-0.5 text-xs font-semibold shadow-xs sm:translate-y-6",
                    elegida === i ? "bg-black text-white" : "bg-white text-black"
                  )}
                  style={posRotulo(destino(i))}
                >
                  {x.local}
                </span>
              </span>
            ))}

            {/* Vos: en tu esquina hasta que te eligen; después, caminando. */}
            {elegida !== null && viaja && !llego ? (
              <>
                <MarcaPersona en={viaja.p} tono="camina" />
                <span
                  aria-hidden
                  className="absolute z-20 -translate-x-1/2 -translate-y-[2.9rem] whitespace-nowrap rounded-md bg-white px-2.5 py-1 text-xs font-semibold tabular-nums text-black shadow-md sm:-translate-y-[3.4rem] sm:text-sm"
                  style={posRotulo(viaja.p)}
                >
                  Vos · {enCuadras(cuadras)}
                </span>
              </>
            ) : (
              !llego && (
                <>
                  <MarcaPersona en={VOS} tono="fija" />
                  <span aria-hidden className="pase-letra-comanda absolute -translate-x-1/2 translate-y-6 whitespace-nowrap rounded-md bg-black px-2.5 py-1 text-xs uppercase tracking-[0.2em] text-white sm:translate-y-7" style={pos(VOS)}>
                    Vos
                  </span>
                </>
              )
            )}
          </Plano>

          {/* `role="list"` explícito: sin viñetas, Safari le saca a la lista su rol. */}
          {/* eslint-disable-next-line jsx-a11y/no-redundant-roles */}
          <ul role="list" className="pase-turnos flex min-w-0 flex-col gap-2 rounded-2xl bg-pase-papel p-2">
            <li className="flex flex-wrap items-baseline gap-x-3 gap-y-1 px-2 pb-0.5 pt-1.5">
              <span className="pase-letra-comanda text-xs uppercase tracking-[0.2em] text-black/75">Ejemplo</span>
              <p role="status" className="text-sm font-semibold text-black">
                {estado}
              </p>
            </li>
            {TURNOS.map((x, i) => {
              const si = elegida === i;
              return (
                <li
                  key={x.puesto}
                  data-turno
                  onPointerEnter={() => setMirada(i)}
                  onPointerLeave={() => setMirada(null)}
                  className={cn("flex flex-1 flex-wrap items-center gap-x-3 gap-y-2 rounded-xl px-4 py-3 transition-colors duration-300", si ? "bg-black text-white" : "bg-white text-black")}
                >
                  <div className="min-w-0 flex-1 basis-40">
                    <p className="flex items-baseline justify-between gap-3 text-base font-semibold leading-snug">
                      <span>{x.puesto}</span>
                      <span data-pago className="pase-letra-comanda font-bold tabular-nums">
                        {x.pago}
                      </span>
                    </p>
                    <p className={cn("text-sm", si ? "text-white/80" : "text-black/70")}>{x.donde}</p>
                    <p className={cn("text-sm tabular-nums", si ? "text-white/80" : "text-black/70")}>
                      {si ? (llego ? "Llegaste" : `Vas en camino · ${enCuadras(cuadras)}`) : distancia(x.metros)}
                    </p>
                  </div>
                  <button
                    type="button"
                    aria-pressed={si}
                    aria-label={si ? `Te eligieron en ${x.local}` : `Postularme al turno de ${x.puesto} en ${x.local}`}
                    onClick={() => elegir(i)}
                    className={cn(
                      "inline-flex h-11 min-w-[7.25rem] shrink-0 cursor-pointer items-center justify-center gap-1.5 rounded-lg px-3 text-sm font-semibold transition-colors duration-300 max-sm:w-full",
                      si ? "bg-pase-boton text-white" : "bg-pase-ficha text-black"
                    )}
                  >
                    {si && <Tilde className="size-4" />}
                    {si ? "Te eligieron" : "Postularme"}
                  </button>
                </li>
              );
            })}
            <li className="flex min-h-11 items-center px-2 pb-1 pt-1 text-sm text-black/75">Te paga el local, directo y sin comisión.</li>
          </ul>
        </Reveal>
      </div>
    </section>
  );
}
