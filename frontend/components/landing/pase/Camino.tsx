"use client";

import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import { cn } from "@/lib/cn";
import Reveal from "../Reveal";
import { ALTA_LOCAL, PERFILES, distancia } from "./datos";
import { Cubiertos, Escudo, Pasos, Tilde } from "./iconos";

// El plano mide 400 × 300. Las calles van en una grilla: columna c, fila r.
const XS = [28, 77, 126, 175, 224, 273, 322, 371];
const YS = [30, 78, 126, 174, 222, 270];
type P = { x: number; y: number };
const en = (c: number, r: number): P => ({ x: XS[c], y: YS[r] });
const BAR = en(1, 4);
// La plaza ocupa dos manzanas: de la columna 3 a la 5, entre las filas 2 y 3.
const PLAZA = { x: XS[3] + 5, y: YS[2] + 5, w: XS[5] - XS[3] - 10, h: YS[3] - YS[2] - 10 };
// Por dónde viene cada quien (en el orden de PERFILES): sale de su esquina y camina por las calles hasta el bar.
const RUTAS: P[][] = [
  [en(5, 2), en(5, 4), BAR], // Lucía bordea la plaza
  [en(6, 0), en(6, 4), BAR],
  [en(2, 1), en(1, 1), BAR],
  [en(7, 2), en(7, 4), BAR],
];

const largo = (ruta: P[]) => ruta.slice(1).reduce((s, p, i) => s + Math.hypot(p.x - ruta[i].x, p.y - ruta[i].y), 0);

/** Dónde está quien recorrió la fracción `t` de la ruta, y los puntos que ya caminó. */
export function tramo(ruta: P[], t: number) {
  let falta = largo(ruta) * t;
  const hecho: P[] = [ruta[0]];
  for (let i = 1; i < ruta.length; i++) {
    const d = Math.hypot(ruta[i].x - ruta[i - 1].x, ruta[i].y - ruta[i - 1].y);
    if (falta <= d) {
      const f = d ? falta / d : 0;
      const p = { x: ruta[i - 1].x + (ruta[i].x - ruta[i - 1].x) * f, y: ruta[i - 1].y + (ruta[i].y - ruta[i - 1].y) * f };
      hecho.push(p);
      return { p, hecho };
    }
    falta -= d;
    hecho.push(ruta[i]);
  }
  return { p: ruta[ruta.length - 1], hecho };
}
const puntos = (ps: P[]) => ps.map((p) => `${p.x},${p.y}`).join(" ");
const pos = (p: P) => ({ left: `${p.x / 4}%`, top: `${p.y / 3}%` });

/** Una manzana porteña: con las esquinas cortadas (ochavas). */
function Manzana({ x, y, w, h, fill }: { x: number; y: number; w: number; h: number; fill: string }) {
  const o = 4;
  return <polygon fill={fill} points={`${x + o},${y} ${x + w - o},${y} ${x + w},${y + o} ${x + w},${y + h - o} ${x + w - o},${y + h} ${x + o},${y + h} ${x},${y + h - o} ${x},${y + o}`} />;
}

const BORDES_X = [-21, ...XS, 420];
const BORDES_Y = [-18, ...YS, 318];
const ARBOLES = [
  [12, 9], [30, 7], [50, 10], [68, 7], [84, 10], [9, 26], [86, 28], [14, 31], [33, 33], [56, 31], [74, 33], [42, 6],
];
const MANZANA = "var(--color-pase-manzana)";
const CALLE = "var(--color-pase-papel)";
const nombre = (i: number) => PERFILES[i].nombre.split(" ")[0];

/**
 * «Alguien libre, a pocas cuadras», con el barrio dibujado: manzanas con
 * ochava, la plaza y tu bar en la esquina. Se postulan cuatro, elegís a
 * quien quieras, la persona contesta «¡Oído!» y viene caminando por las
 * calles mientras bajan las cuadras que le faltan. Es lo que la app muestra
 * de verdad cuando alguien va en camino (Julieta, 2026-12-13).
 *
 * Cuando el plano entra en pantalla la primera persona se elige sola, así
 * se cuenta sin que nadie toque nada; quien toca un «Elegir» toma el mando.
 * Con «reducir movimiento» queda a mitad de camino, quieta. Las personas son
 * de ejemplo y la lista lo dice.
 */
export default function Camino() {
  const plano = useRef<HTMLDivElement>(null);
  const [elegida, setElegida] = useState<number | null>(null);
  const [mirada, setMirada] = useState<number | null>(null);
  const [t, setT] = useState(0);
  const toco = useRef(false);

  useEffect(() => {
    const el = plano.current;
    if (!el || typeof IntersectionObserver === "undefined") return;
    let espera: ReturnType<typeof setTimeout> | undefined;
    const io = new IntersectionObserver(
      ([entrada]) => {
        if (!entrada.isIntersecting) return;
        io.disconnect();
        espera = setTimeout(() => {
          if (!toco.current) setElegida(0);
        }, 900);
      },
      { threshold: 0.5 }
    );
    io.observe(el);
    return () => {
      io.disconnect();
      clearTimeout(espera);
    };
  }, []);

  // El camino: una vez por persona elegida, a paso parejo (cada cuadra tarda lo mismo).
  useEffect(() => {
    if (elegida === null) return;
    if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) {
      setT(0.5);
      return;
    }
    setT(0);
    const dura = (PERFILES[elegida].metros / 100) * 1300;
    let raf = 0;
    let inicio = 0;
    const paso = (ahora: number) => {
      if (!inicio) inicio = ahora + 700; // un respiro después del «¡Oído!» antes de salir
      const f = Math.min(Math.max((ahora - inicio) / dura, 0), 1);
      setT(f);
      if (f < 1) raf = requestAnimationFrame(paso);
    };
    raf = requestAnimationFrame(paso);
    return () => cancelAnimationFrame(raf);
  }, [elegida]);

  const elegir = (i: number) => {
    toco.current = true;
    setElegida((antes) => (antes === i ? null : i));
  };

  const viaja = elegida !== null ? tramo(RUTAS[elegida], t) : null;
  const llego = t >= 1;
  const cuadras = elegida !== null ? Math.max(1, Math.ceil((PERFILES[elegida].metros / 100) * (1 - t))) : 0;
  const cuanto = llego ? "llegó a tu bar" : `a ${cuadras} ${cuadras === 1 ? "cuadra" : "cuadras"}`;
  const vista = mirada !== null && mirada !== elegida ? mirada : null;
  // Un solo relato, dicho fuera del plano: se postulan, elegís, la persona contesta «¡Oído!» y viene.
  const estado =
    elegida === null
      ? `Se postularon ${PERFILES.length}. Elegí a quien quieras.`
      : llego
        ? `${nombre(elegida)} llegó a tu bar.`
        : `${nombre(elegida)} dijo «¡Oído!» y viene para tu bar.`;

  return (
    <section id="como" aria-labelledby="como-titulo" data-nav="claro" className="relative z-10 w-full bg-pase-claro px-4 py-20 sm:px-6 sm:py-28 lg:px-10">
      <div className="mx-auto max-w-7xl">
        <Reveal>
          <h2 id="como-titulo" className="pase-titulo text-black">
            Alguien libre,
            <br />a pocas cuadras
          </h2>
        </Reveal>

        <Reveal delay={200} className="mt-10 grid gap-2 sm:mt-12 sm:gap-3 lg:grid-cols-[1.25fr_1fr]">
          <div
            ref={plano}
            className="pase-plano relative aspect-[4/3] min-w-0 overflow-hidden rounded-2xl"
            role="img"
            aria-label={
              elegida === null
                ? "Plano del barrio con tu bar, la plaza y las personas que se postularon"
                : `Plano del barrio: ${nombre(elegida)} confirmó y viene caminando a tu bar`
            }
          >
            <svg className="absolute inset-0 size-full" viewBox="0 0 400 300" aria-hidden>
              <rect width="400" height="300" fill={CALLE} />
              {BORDES_X.slice(0, -1).map((x, c) =>
                BORDES_Y.slice(0, -1).map((y, r) => {
                  // Las dos manzanas de la plaza se dibujan aparte, juntas.
                  if ((c === 4 || c === 5) && r === 3) return null;
                  return <Manzana key={`${c}-${r}`} x={x + 5} y={y + 5} w={BORDES_X[c + 1] - x - 10} h={BORDES_Y[r + 1] - y - 10} fill={MANZANA} />;
                })
              )}
              {/* La plaza: senderos en cruz, la fuente al medio y los árboles alrededor. */}
              <g transform={`translate(${PLAZA.x} ${PLAZA.y})`}>
                <Manzana x={0} y={0} w={PLAZA.w} h={PLAZA.h} fill="#c9d3bd" />
                <path d={`M3 3 L${PLAZA.w - 3} ${PLAZA.h - 3} M${PLAZA.w - 3} 3 L3 ${PLAZA.h - 3}`} stroke={CALLE} strokeWidth="3.5" strokeLinecap="round" />
                <circle cx={PLAZA.w / 2} cy={PLAZA.h / 2} r="6.5" fill={CALLE} />
                <circle cx={PLAZA.w / 2} cy={PLAZA.h / 2} r="3" fill="#aebfcf" />
                {ARBOLES.map(([x, y]) => (
                  <circle key={`${x}-${y}`} cx={(x / 96) * PLAZA.w} cy={(y / 40) * PLAZA.h} r="3.4" fill="#93a585" />
                ))}
              </g>

              {/* El camino de quien estás mirando en la lista. */}
              {vista !== null && (
                <polyline points={puntos(RUTAS[vista])} fill="none" stroke="#000" strokeOpacity="0.45" strokeWidth="2.2" strokeDasharray="1 6" strokeLinecap="round" strokeLinejoin="round" />
              )}
              {/* El camino de quien viene: lo que falta, punteado; lo que ya caminó, en tomate. */}
              {elegida !== null && viaja && (
                <>
                  <polyline points={puntos(RUTAS[elegida])} fill="none" stroke="#000" strokeWidth="2.2" strokeDasharray="1 6" strokeLinecap="round" strokeLinejoin="round" />
                  <polyline points={puntos(viaja.hecho)} fill="none" stroke="var(--color-pase-tomate)" strokeWidth="3.6" strokeLinecap="round" strokeLinejoin="round" />
                </>
              )}
            </svg>

            <span
              aria-hidden
              className="absolute -translate-x-1/2 text-xs font-semibold text-black/70"
              style={{ left: `${(PLAZA.x + PLAZA.w / 2) / 4}%`, top: `${(PLAZA.y + PLAZA.h + 6) / 3}%` }}
            >
              la plaza
            </span>

            {/* Quienes se postularon y siguen libres: un punto en su esquina. */}
            {PERFILES.map((p, i) =>
              i === elegida ? null : (
                <span
                  key={p.nombre}
                  aria-hidden
                  className={cn(
                    "absolute -translate-x-1/2 -translate-y-1/2 rounded-full bg-white text-black transition-all duration-500 ease-[cubic-bezier(0.16,1,0.3,1)]",
                    vista === i ? "pase-late size-5 ring-[5px] ring-black" : "size-3.5 ring-[3.5px] ring-black/80"
                  )}
                  style={pos(RUTAS[i][0])}
                />
              )
            )}
            {vista !== null && (
              <span aria-hidden className="absolute z-10 -translate-x-1/2 translate-y-3 whitespace-nowrap rounded-md bg-white px-2 py-1 text-xs font-semibold text-black shadow-xs" style={pos(RUTAS[vista][0])}>
                {nombre(vista)} · {distancia(PERFILES[vista].metros)}
              </span>
            )}

            {/* Tu bar, en la esquina. */}
            <span
              aria-hidden
              className={cn(
                "absolute flex size-9 -translate-x-1/2 -translate-y-1/2 items-center justify-center rounded-lg bg-black text-white ring-4 ring-white transition-[scale] duration-500 sm:size-11",
                llego && elegida !== null && "scale-110"
              )}
              style={pos(BAR)}
            >
              <Cubiertos className="size-4 sm:size-5" />
            </span>
            <span aria-hidden className="pase-letra-comanda absolute -translate-x-1/2 translate-y-6 whitespace-nowrap rounded-md bg-black px-2.5 py-1 text-xs uppercase tracking-[0.2em] text-white sm:translate-y-8" style={pos(BAR)}>
              Tu bar
            </span>

            {/* Quien viene, caminando. */}
            {elegida !== null && viaja && !llego && (
              <>
                <span aria-hidden className="pase-late absolute z-20 flex size-9 -translate-x-1/2 -translate-y-1/2 items-center justify-center rounded-full bg-pase-boton text-white shadow-md ring-4 ring-white sm:size-10" style={pos(viaja.p)}>
                  <Pasos className="size-4 sm:size-5" />
                </span>
                <span
                  aria-hidden
                  className={cn(
                    "absolute z-20 -translate-x-1/2 whitespace-nowrap rounded-md bg-white px-2.5 py-1 text-xs font-semibold tabular-nums text-black shadow-md sm:text-sm",
                    viaja.p.y < 70 ? "translate-y-6 sm:translate-y-7" : "-translate-y-[2.9rem] sm:-translate-y-[3.4rem]"
                  )}
                  style={pos({ x: Math.min(Math.max(viaja.p.x, 62), 338), y: viaja.p.y })}
                >
                  {nombre(elegida)} · {cuanto}
                </span>
              </>
            )}
          </div>

          {/* `role="list"` explícito: sin viñetas, Safari le saca a la lista su rol. */}
          {/* eslint-disable-next-line jsx-a11y/no-redundant-roles */}
          <ul role="list" className="pase-postulados flex min-w-0 flex-col gap-2 rounded-2xl bg-white p-2">
            <li className="flex flex-wrap items-baseline gap-x-3 gap-y-1 px-2 pb-0.5 pt-1.5">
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
                  className={cn("flex flex-1 items-center gap-3 rounded-xl px-4 py-3 transition-colors duration-300", si ? "bg-black text-white" : "bg-pase-ficha text-black")}
                >
                  <div className="min-w-0 flex-1">
                    <p className="text-base font-semibold leading-snug">
                      {p.nombre} · {p.puesto}
                    </p>
                    <p className={cn("text-sm tabular-nums", si ? "text-white/80" : "text-black/70")}>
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
                      "inline-flex h-11 min-w-[5.75rem] shrink-0 cursor-pointer items-center justify-center gap-1.5 rounded-lg px-3 text-sm font-semibold transition-colors duration-300",
                      si ? "bg-pase-boton text-white" : "bg-white text-black"
                    )}
                  >
                    {si && <Tilde className="size-4" />}
                    {si ? (p.puesto.endsWith("a") ? "Elegida" : "Elegido") : "Elegir"}
                  </button>
                </li>
              );
            })}
            {/* La garantía va donde se elige; al elegir, aparece el paso que sigue. */}
            <li className="flex min-h-[3.25rem] flex-wrap items-center justify-between gap-x-4 gap-y-2 px-2 pb-1 pt-1">
              <span className="inline-flex items-center gap-2 text-sm text-black/75">
                <Escudo className="size-4 shrink-0" />
                Identidad verificada en cada perfil
              </span>
              <Link
                href={ALTA_LOCAL}
                data-cta="como"
                tabIndex={elegida === null ? -1 : undefined}
                aria-hidden={elegida === null ? true : undefined}
                className={cn(
                  "inline-flex h-11 items-center rounded-lg bg-pase-boton px-4 text-sm font-semibold text-white transition-opacity duration-500",
                  elegida === null ? "pointer-events-none opacity-0" : "opacity-100"
                )}
              >
                Necesito personal
              </Link>
            </li>
          </ul>
        </Reveal>
      </div>
    </section>
  );
}
