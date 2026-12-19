"use client";

import { useState } from "react";
import { cn } from "@/lib/cn";
import Reveal from "../Reveal";
import { NecesitoPersonal } from "./Botones";
import { PERFILES, distancia } from "./datos";
import { Escudo, Tilde } from "./iconos";
import { Cinta, Foto, MarcaLocal, MarcaPersona, Plano, PuntoVivo, SelloOido, acercar, claseLado, enCuadras, pos, posRotulo, px, tramo, useCaminata, type P } from "./Plano";

const BAR = px(521, 509);
// Por dónde viene cada quien (en el orden de PERFILES): sale de su esquina y camina por las calles de verdad hasta el bar, una cuadra por tramo.
const RUTAS: P[][] = [
  [px(931, 342), px(824, 426), px(721, 506), px(622, 429), BAR],
  [px(835, 98), px(733, 179), px(626, 266), px(522, 351), px(622, 429), BAR],
  [px(425, 273), px(522, 351), px(427, 426), BAR],
  [px(1053, 605), px(932, 510), px(829, 594), px(720, 682), px(615, 590), BAR],
];
const METROS = PERFILES.map((p) => p.metros);
const nombre = (i: number) => PERFILES[i].nombre.split(" ")[0];

/**
 * El lado de quien busca personal: «Alguien libre, a pocas cuadras», con el
 * barrio dibujado, tu local en la esquina y las personas que se postularon.
 * Elegís a quien quieras, la persona contesta «¡Oído!» y viene caminando por
 * las calles mientras bajan las cuadras que le faltan. Es lo que la app
 * muestra de verdad cuando alguien va en camino (Julieta, 2026-12-13).
 *
 * Es uno de los dos lados de `DosLados`; el otro, con el mismo plano y los
 * mismos íconos, es `Turnos`. La elección sola y la caminata, en
 * `useCaminata`. Las personas son de ejemplo y la lista lo dice.
 */
export default function Camino({ activo = true, oculto = false }: { activo?: boolean; oculto?: boolean }) {
  const { plano, elegida, elegir, t, llego, cuadras } = useCaminata(activo, METROS);
  const [mirada, setMirada] = useState<number | null>(null);

  const viaja = elegida !== null ? tramo(RUTAS[elegida], t) : null;
  const cuanto = llego ? "llegó a tu bar" : enCuadras(cuadras);
  const vista = mirada !== null && mirada !== elegida ? mirada : null;
  // Un solo relato, dicho fuera del plano: se postulan, elegís, la persona contesta «¡Oído!» y viene.
  const estado =
    elegida === null
      ? `Se postularon ${PERFILES.length}. Elegí a quien quieras.`
      : llego
        ? `${nombre(elegida)} llegó a tu bar.`
        : `${nombre(elegida)} dijo «¡Oído!» y viene para tu bar.`;

  return (
    <section
      id="como"
      aria-labelledby="como-titulo"
      data-nav={oculto ? undefined : "claro"}
      inert={oculto}
      className={cn(claseLado(oculto), "bg-pase-claro")}
    >
      <Cinta tono="claro" />

      <div className="mx-auto max-w-7xl">
        <Reveal className="flex flex-col gap-7 lg:flex-row lg:items-end lg:justify-between">
          <h2 id="como-titulo" className="pase-titulo text-black">
            Alguien libre,
            <br />a pocas cuadras
          </h2>
          <div className="max-lg:hidden">
            <NecesitoPersonal cta="como" />
          </div>
        </Reveal>

        <Reveal delay={200} className="mt-3 grid gap-2 sm:mt-12 sm:gap-3 lg:grid-cols-[1.25fr_1fr]">
          <Plano
            refPlano={plano}
            etiqueta={
              elegida === null
                ? "Plano del barrio con tu bar, la plaza y las personas que se postularon"
                : `Plano del barrio: ${nombre(elegida)} confirmó y viene caminando a tu bar`
            }
            cartel={elegida === null ? `${PERFILES.length} personas cerca` : llego ? `${nombre(elegida)} llegó` : `${nombre(elegida)} viene en camino`}
            foco={viaja?.p}
            acerca={acercar(t)}
            vista={vista !== null ? RUTAS[vista] : null}
            ruta={elegida !== null ? RUTAS[elegida] : null}
            hecho={viaja?.hecho}
          >
            {/* Quienes se postularon y siguen libres: cada quien en su esquina. */}
            {PERFILES.map((p, i) => (i === elegida ? null : <MarcaPersona key={p.nombre} en={RUTAS[i][0]} foto={p} tono={vista === i ? "mirada" : "libre"} />))}
            {vista !== null && (
              <span aria-hidden className="absolute z-10 -translate-x-1/2 translate-y-7 whitespace-nowrap rounded-md bg-white px-2 py-1 text-xs font-semibold text-black shadow-xs" style={posRotulo(RUTAS[vista][0])}>
                {nombre(vista)} · {distancia(PERFILES[vista].metros)}
              </span>
            )}

            {/* Tu bar, en la esquina. */}
            <MarcaLocal en={BAR} crece={llego && elegida !== null} />
            <span aria-hidden className="pase-letra-comanda absolute z-10 -translate-x-1/2 translate-y-1.5 whitespace-nowrap rounded-md bg-black px-2.5 py-1 text-xs uppercase tracking-[0.2em] text-white sm:translate-y-2" style={pos(BAR)}>
              Tu bar
            </span>

            {llego && elegida !== null && <SelloOido en={BAR} />}

            {/* Quien viene, caminando. */}
            {elegida !== null && viaja && !llego && (
              <>
                <PuntoVivo en={viaja.p} rumbo={viaja.rumbo} foto={PERFILES[elegida]} />
                <span
                  aria-hidden
                  className={cn(
                    "absolute z-20 -translate-x-1/2 whitespace-nowrap rounded-md bg-white px-2.5 py-1 text-xs font-semibold tabular-nums text-black shadow-md sm:text-sm",
                    viaja.p.y < 70 ? "translate-y-7 sm:translate-y-8" : "-translate-y-[3.3rem] sm:-translate-y-[3.6rem]"
                  )}
                  style={posRotulo(viaja.p)}
                >
                  {nombre(elegida)} · {cuanto}
                </span>
              </>
            )}
          </Plano>

          {/* `role="list"` explícito: sin viñetas, Safari le saca a la lista su rol. */}
          {/* eslint-disable-next-line jsx-a11y/no-redundant-roles */}
          <ul role="list" className="pase-postulados grid min-w-0 grid-cols-4 gap-1.5 rounded-2xl bg-white p-2 lg:flex lg:flex-col lg:gap-2">
            <li className="col-span-full flex flex-wrap items-baseline gap-x-3 gap-y-1 px-2 pb-0.5 pt-1.5">
              <span className="pase-letra-comanda text-xs uppercase tracking-[0.2em] text-black/75">Ejemplo</span>
              <p role="status" className="text-sm font-semibold text-black">
                {estado}
              </p>
            </li>
            {PERFILES.map((p, i) => {
              const si = elegida === i;
              return (
                <li
                  key={p.nombre}
                  onPointerEnter={() => setMirada(i)}
                  onPointerLeave={() => setMirada(null)}
                  className={cn("relative flex min-w-0 flex-1 items-center gap-3 rounded-xl px-4 py-3 transition-colors duration-300 max-lg:flex-col max-lg:gap-1 max-lg:px-1 max-lg:py-2.5 max-lg:text-center", si ? "bg-black text-white" : "bg-pase-ficha text-black")}
                >
                  <Foto de={p} className={cn("size-11 shrink-0 rounded-full ring-2", si ? "ring-pase-tomate" : "ring-white")} />
                  {/* En el celular, la ficha corta: nombre y cuadras; el resto se lee al elegir. */}
                  <div className="min-w-0 max-lg:w-full lg:hidden">
                    <p className="truncate text-sm font-semibold leading-snug">{nombre(i)}</p>
                    <p className={cn("text-xs tabular-nums", si ? "text-white" : "text-black/70")}>{si ? (llego ? "Llegó" : cuanto) : distancia(p.metros)}</p>
                  </div>
                  <div className="min-w-0 flex-1 max-lg:hidden">
                    <p className="text-base font-semibold leading-snug">
                      {p.nombre} · {p.puesto}
                    </p>
                    <p className={cn("text-sm tabular-nums", si ? "text-white" : "text-black/70")}>
                      {si
                        ? llego
                          ? "Llegó a tu bar"
                          : `En camino · ${cuanto}`
                        : `${distancia(p.metros)}${p.nota ? ` · ${p.nota} en ${p.turnos} turnos` : " · primer turno"}`}
                    </p>
                  </div>
                  <button
                    type="button"
                    aria-pressed={si}
                    aria-label={si ? `Elegiste a ${p.nombre}` : `Elegir a ${p.nombre}`}
                    onClick={() => elegir(i)}
                    className={cn(
                      "inline-flex h-11 min-w-[5.75rem] shrink-0 cursor-pointer items-center justify-center gap-1.5 rounded-lg px-3 text-sm font-semibold transition-colors duration-300 max-lg:absolute max-lg:inset-0 max-lg:size-full max-lg:min-w-0 max-lg:rounded-xl max-lg:border-transparent! max-lg:bg-transparent! max-lg:text-transparent!",
                      si ? "bg-pase-boton text-white" : "bg-white text-black"
                    )}
                  >
                    {si && <Tilde className="size-4" />}
                    {si ? (p.ella ? "Elegida" : "Elegido") : "Elegir"}
                  </button>
                </li>
              );
            })}
            <li className="col-span-full flex min-h-11 items-center px-2 pb-1 pt-1">
              <span className="inline-flex items-center gap-2 text-sm text-black/75">
                <Escudo className="size-4 shrink-0" />
                Identidad verificada en cada perfil
              </span>
            </li>
          </ul>
        </Reveal>
        <div className="mt-5 lg:hidden">
          <NecesitoPersonal cta="como" />
        </div>
      </div>
    </section>
  );
}
