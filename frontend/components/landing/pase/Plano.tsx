"use client";

import { useEffect, useRef, useState, type ReactNode, type RefObject } from "react";
import { cn } from "@/lib/cn";
import { PUESTOS } from "./datos";
import { Local, Persona } from "./iconos";

/**
 * El plano del barrio que comparten los dos lados de la landing: el de quien
 * busca personal (`Camino`) y el de quien busca turno (`Turnos`). Acá viven
 * la grilla de calles, el dibujo de las manzanas y la plaza, las dos marcas
 * (el local, cuadrada; la persona, redonda) y la caminata.
 */

// El plano mide 400 × 300. Las calles van en una grilla: columna c, fila r.
const XS = [28, 77, 126, 175, 224, 273, 322, 371];
const YS = [30, 78, 126, 174, 222, 270];
export type P = { x: number; y: number };
export const en = (c: number, r: number): P => ({ x: XS[c], y: YS[r] });
// La plaza ocupa dos manzanas: de la columna 3 a la 5, entre las filas 2 y 3.
const PLAZA = { x: XS[3] + 5, y: YS[2] + 5, w: XS[5] - XS[3] - 10, h: YS[3] - YS[2] - 10 };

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
export const pos = (p: P) => ({ left: `${p.x / 4}%`, top: `${p.y / 3}%` });
/** Para un rótulo: la misma posición, sin que se salga por los costados. */
export const posRotulo = (p: P) => pos({ x: Math.min(Math.max(p.x, 62), 338), y: p.y });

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

/**
 * El barrio dibujado, con los caminos encima: `vista` es el de quien se está
 * mirando en la lista (punteado y gris); `ruta`, el de quien camina (lo que
 * falta, punteado; lo que ya caminó, `hecho`, en tomate). Las marcas y los
 * rótulos van como hijos, puestos con `pos`.
 */
export function Plano({
  refPlano,
  etiqueta,
  vista,
  ruta,
  hecho,
  children,
}: {
  refPlano: RefObject<HTMLDivElement | null>;
  etiqueta: string;
  vista?: P[] | null;
  ruta?: P[] | null;
  hecho?: P[] | null;
  children: ReactNode;
}) {
  return (
    <div ref={refPlano} className="pase-plano relative aspect-[4/3] min-w-0 overflow-hidden rounded-2xl" role="img" aria-label={etiqueta}>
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

        {vista && <polyline points={puntos(vista)} fill="none" stroke="#000" strokeOpacity="0.45" strokeWidth="2.2" strokeDasharray="1 6" strokeLinecap="round" strokeLinejoin="round" />}
        {ruta && (
          <>
            <polyline points={puntos(ruta)} fill="none" stroke="#000" strokeWidth="2.2" strokeDasharray="1 6" strokeLinecap="round" strokeLinejoin="round" />
            {hecho && <polyline points={puntos(hecho)} fill="none" stroke="var(--color-pase-tomate)" strokeWidth="3.6" strokeLinecap="round" strokeLinejoin="round" />}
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
      {children}
    </div>
  );
}

/**
 * Un local en el plano: siempre cuadrado y con el ícono del local, en los dos
 * lados de la landing. `fuerte` es el propio o el elegido (negro lleno).
 */
export function MarcaLocal({ en: donde, fuerte = true, crece = false, late = false }: { en: P; fuerte?: boolean; crece?: boolean; late?: boolean }) {
  return (
    <span
      aria-hidden
      data-marca="local"
      className={cn(
        "absolute flex -translate-x-1/2 -translate-y-1/2 items-center justify-center rounded-lg ring-white transition-[scale,background-color,color] duration-500",
        fuerte ? "size-9 bg-black text-white ring-4 sm:size-11" : "size-7 bg-white text-black shadow-xs ring-2 ring-black/80 sm:size-8",
        crece && "scale-110",
        late && "pase-late"
      )}
      style={pos(donde)}
    >
      <Local className={fuerte ? "size-4 sm:size-5" : "size-3.5 sm:size-4"} />
    </span>
  );
}

/**
 * Una persona en el plano: siempre redonda y con el ícono de la persona.
 * `tono`: «libre» (blanca, quieta en su esquina), «mirada» (la que se mira en
 * la lista), «camina» (en tomate, latiendo) o «fija» (negra: vos, antes de salir).
 */
export function MarcaPersona({ en: donde, tono = "libre" }: { en: P; tono?: "libre" | "mirada" | "camina" | "fija" }) {
  return (
    <span
      aria-hidden
      data-marca="persona"
      className={cn(
        "absolute flex -translate-x-1/2 -translate-y-1/2 items-center justify-center rounded-full ring-white transition-[scale,background-color] duration-500 ease-[cubic-bezier(0.16,1,0.3,1)]",
        tono === "libre" && "size-6 bg-white text-black shadow-xs ring-2 ring-black/80 sm:size-7",
        tono === "mirada" && "pase-late size-8 bg-white text-black ring-[3px] ring-black sm:size-9",
        tono === "fija" && "size-9 bg-black text-white ring-4 sm:size-10",
        tono === "camina" && "pase-late z-20 size-9 bg-pase-boton text-white shadow-md ring-4 sm:size-10"
      )}
      style={pos(donde)}
    >
      <Persona className={tono === "libre" ? "size-3.5 sm:size-4" : "size-4 sm:size-5"} />
    </span>
  );
}

/**
 * La elección y la caminata, iguales en los dos lados. Cuando el plano entra
 * en pantalla (y su lado es el que se ve) la primera opción se elige sola,
 * así se cuenta sin que nadie toque nada; quien toca toma el mando. `t` va de
 * 0 a 1 a paso parejo (cada cuadra tarda lo mismo); con «reducir movimiento»
 * queda a mitad de camino, quieta.
 */
export function useCaminata(activo: boolean, metros: number[]) {
  const plano = useRef<HTMLDivElement>(null);
  const [elegida, setElegida] = useState<number | null>(null);
  const [t, setT] = useState(0);
  const toco = useRef(false);

  useEffect(() => {
    const el = plano.current;
    if (!activo || !el || typeof IntersectionObserver === "undefined") return;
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
  }, [activo]);

  const cuanto = elegida === null ? 0 : metros[elegida];
  useEffect(() => {
    if (elegida === null) return;
    if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) {
      setT(0.5);
      return;
    }
    setT(0);
    const dura = (cuanto / 100) * 1300;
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
  }, [elegida, cuanto]);

  const elegir = (i: number) => {
    toco.current = true;
    setElegida((antes) => (antes === i ? null : i));
  };
  const llego = t >= 1;
  const cuadras = elegida !== null ? Math.max(1, Math.ceil((cuanto / 100) * (1 - t))) : 0;
  return { plano, elegida, elegir, t, llego, cuadras };
}

export const enCuadras = (n: number) => `a ${n} ${n === 1 ? "cuadra" : "cuadras"}`;

/**
 * La caja de cada lado. Con JavaScript los dos lados ocupan el mismo lugar y
 * el que no se eligió queda transparente y fuera del teclado y del lector de
 * pantalla (`oculto`); sin JavaScript van uno debajo del otro.
 */
/** La cinta de puestos que pasa de costado, de adorno, arriba de cada lado: la misma en los dos, para que se parezcan. */
export function Cinta({ tono }: { tono: "claro" | "tomate" }) {
  return (
    <div aria-hidden className="-mx-4 mb-8 overflow-hidden sm:-mx-6 sm:mb-10 lg:-mx-10">
      <div className={cn("pase-cinta pase-tiza flex w-max select-none text-6xl leading-none sm:text-8xl", tono === "tomate" ? "text-black/15" : "text-black/10")}>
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
  );
}

export const claseLado = (oculto: boolean) =>
  cn(
    "relative z-10 w-full px-4 pb-20 pt-10 duration-500 motion-reduce:transition-none sm:px-6 sm:pb-28 sm:pt-12 lg:px-10",
    // Al irse, la visibilidad espera a que termine de apagarse; al volver, cambia en el acto (si no, el foco del teclado no puede entrar).
    oculto ? "invisible opacity-0 transition-[opacity,visibility]" : "transition-opacity"
  );
