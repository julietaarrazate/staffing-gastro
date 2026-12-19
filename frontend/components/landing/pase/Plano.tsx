"use client";

import { useEffect, useRef, useState, type ReactNode, type RefObject } from "react";
import Image from "next/image";
import { cn } from "@/lib/cn";
import { PUESTOS } from "./datos";
import { Persona } from "./iconos";

/**
 * El plano del barrio que comparten los dos lados de la landing: el de quien
 * busca personal (`Camino`) y el de quien busca turno (`Turnos`). Acá viven
 * el mapa real del barrio con su cámara, las esquinas, las dos marcas (el
 * local, cuadrada; la persona, redonda), el punto de quien camina y la caminata.
 */

// El plano mide 400 × 300 y por debajo lleva la imagen real de Palermo Soho
// (`public/landing/pase/mapa-palermo.webp`, 1120 × 840). Las esquinas se dan en
// píxeles de esa imagen, medidas sobre sus calles, y `px` las pasa al plano.
export type P = { x: number; y: number };
export const px = (x: number, y: number): P => ({ x: x / 2.8, y: y / 2.8 });

/** Hacia dónde mira quien va de `a` a `b`, en grados desde el norte. */
const rumbo = (a: P, b: P) => (Math.atan2(b.x - a.x, a.y - b.y) * 180) / Math.PI;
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
      return { p, hecho, rumbo: rumbo(ruta[i - 1], ruta[i]) };
    }
    falta -= d;
    hecho.push(ruta[i]);
  }
  return { p: ruta[ruta.length - 1], hecho, rumbo: rumbo(ruta[ruta.length - 2], ruta[ruta.length - 1]) };
}
const puntos = (ps: P[]) => ps.map((p) => `${p.x},${p.y}`).join(" ");
export const pos = (p: P) => ({ left: `${p.x / 4}%`, top: `${p.y / 3}%` });
/** Para un rótulo: la misma posición, sin que se salga por los costados. */
export const posRotulo = (p: P) => pos({ x: Math.min(Math.max(p.x, 62), 338), y: p.y });

const suave = (x: number) => {
  const v = Math.min(Math.max(x, 0), 1);
  return v * v * (3 - 2 * v);
};
/** Cuánto se acerca la cámara según la fracción `t` del camino: entra al salir, afloja al llegar. */
export const acercar = (t: number) => suave(t / 0.14) * (1 - suave((t - 0.86) / 0.14));
const ZOOM = 0.55;

/**
 * El barrio de verdad (la imagen de Palermo Soho, en grises para que el único
 * color sea el tomate), mirado como en la app: la cámara se acerca y sigue a
 * quien camina (`foco`, `acerca` de 0 a 1), la ruta va entera en tomate con su
 * borde blanco y lo ya caminado (`hecho`) se apaga en gris; `vista` es el
 * camino de quien se mira en la lista (punteado). Las marcas y los rótulos
 * van como hijos, puestos con `pos`, y se mueven con el mapa. `cartel` es la
 * pastilla de arriba, que no se mueve.
 */
export function Plano({
  refPlano,
  etiqueta,
  cartel,
  vista,
  ruta,
  hecho,
  foco,
  acerca = 0,
  children,
}: {
  refPlano: RefObject<HTMLDivElement | null>;
  etiqueta: string;
  cartel: string;
  vista?: P[] | null;
  ruta?: P[] | null;
  hecho?: P[] | null;
  foco?: P | null;
  acerca?: number;
  children: ReactNode;
}) {
  const z = 1 + ZOOM * (foco ? acerca : 0);
  const corre = (centro: number) => Math.min(0, Math.max((1 - z) * 100, 50 - centro * z));
  return (
    <div ref={refPlano} className="pase-plano relative aspect-[4/3] min-w-0 overflow-hidden rounded-2xl bg-pase-manzana" role="img" aria-label={etiqueta}>
      {/* El mapa crece y se corre (no se escala), así las marcas y los rótulos conservan su tamaño. */}
      <div
        className={cn("absolute", z === 1 && "transition-[width,height,left,top] duration-700 ease-out motion-reduce:transition-none")}
        style={{ width: `${z * 100}%`, height: `${z * 100}%`, left: `${foco ? corre(foco.x / 4) : 0}%`, top: `${foco ? corre(foco.y / 3) : 0}%` }}
      >
        <Image src="/landing/pase/mapa-palermo.webp" alt="" fill sizes="(min-width: 1024px) 1100px, 150vw" className="object-cover" />
        <svg className="absolute inset-0 size-full [&_polyline]:[vector-effect:non-scaling-stroke]" viewBox="0 0 400 300" aria-hidden>
          {vista && <polyline points={puntos(vista)} fill="none" stroke="#000" strokeOpacity="0.55" strokeWidth="3" strokeDasharray="1 8" strokeLinecap="round" strokeLinejoin="round" />}
          {ruta && (
            <>
              <polyline points={puntos(ruta)} fill="none" stroke="#fff" strokeWidth="10" strokeLinecap="round" strokeLinejoin="round" />
              <polyline points={puntos(ruta)} fill="none" stroke="var(--color-pase-tomate)" strokeWidth="5.5" strokeLinecap="round" strokeLinejoin="round" />
              {hecho && <polyline points={puntos(hecho)} fill="none" stroke="#a9a3ac" strokeWidth="5.5" strokeLinecap="round" strokeLinejoin="round" />}
            </>
          )}
        </svg>
        {children}
      </div>

      <span aria-hidden className="absolute left-2.5 top-2.5 z-30 inline-flex items-center gap-2 rounded-full bg-black/90 py-1.5 pl-2.5 pr-3 text-xs font-semibold tabular-nums text-white shadow-md sm:left-3 sm:top-3 sm:text-sm">
        <span className="pase-late relative block size-2 rounded-full bg-pase-tomate text-pase-tomate" />
        {cartel}
      </span>
      <small aria-hidden className="absolute bottom-1 right-2 z-30 text-xs text-black/60">
        © OpenStreetMap · © CARTO
      </small>
    </div>
  );
}

/** Una foto de `public/landing/`: qué archivo, dónde está lo que importa (la cara) y cuánto acercarlo. */
export type Retrato = { foto: string; cara?: string; zoom?: number };
export function Foto({ de, className }: { de: Retrato; className?: string }) {
  return (
    <span className={cn("relative block overflow-hidden", className)}>
      <Image
        src={`/landing/${de.foto}.webp`}
        alt=""
        fill
        sizes="120px"
        className="object-cover"
        style={{ objectPosition: de.cara, transformOrigin: de.cara, transform: de.zoom ? `scale(${de.zoom})` : undefined }}
      />
    </span>
  );
}

/**
 * Un local en el plano: un pin como el de cualquier mapa, con la punta en la
 * esquina del local. `fuerte` es el propio o el elegido (negro); los demás,
 * blancos con el borde negro.
 */
export function MarcaLocal({ en: donde, fuerte = true, crece = false, late = false }: { en: P; fuerte?: boolean; crece?: boolean; late?: boolean }) {
  return (
    <span aria-hidden data-marca="local" className={cn("absolute size-0", fuerte && "z-10")} style={pos(donde)}>
      <svg
        viewBox="0 0 28 36"
        className={cn(
          "absolute left-0 top-0 origin-bottom -translate-x-1/2 -translate-y-full drop-shadow-md transition-[scale] duration-500",
          fuerte ? "h-10 w-8 sm:h-12 sm:w-[2.3rem]" : "h-8 w-6 sm:h-9 sm:w-7",
          (crece || late) && "scale-125"
        )}
      >
        <path d="M14 35S26 22.5 26 13.5C26 6.6 20.6 1 14 1S2 6.6 2 13.5C2 22.5 14 35 14 35Z" fill={fuerte ? "#000" : "#fff"} stroke={fuerte ? "#fff" : "#000"} strokeWidth="2" strokeLinejoin="round" />
        <circle cx="14" cy="13.5" r="4.5" fill={fuerte ? "#fff" : "#000"} />
      </svg>
    </span>
  );
}

/** El sello «¡Oído!» que aparece sobre el local cuando la persona llega. */
export function SelloOido({ en: donde }: { en: P }) {
  return (
    <span aria-hidden className="absolute z-30 size-0" style={pos(donde)}>
      <span
        className={cn(
          "pase-oido absolute left-0 top-0 block -rotate-6 whitespace-nowrap rounded-sm bg-pase-boton px-3 py-1 text-lg font-extrabold italic leading-tight text-white shadow-lg sm:text-xl",
          // Cerca del borde de arriba no entra encima del pin: va debajo de su rótulo.
          donde.y < 110
            ? "-translate-x-1/2 translate-y-[2.1rem] sm:translate-y-[2.4rem]"
            : "-translate-x-1/2 -translate-y-[5.4rem] sm:-translate-y-[6.2rem]",
        )}
      >
        ¡Oído!
      </span>
    </span>
  );
}

/**
 * Una persona en el plano: siempre redonda. Con `foto` es su cara; sin foto,
 * el ícono de la persona. `tono`: «libre» (quieta en su esquina), «mirada»
 * (la que se mira en la lista) o «fija» (negra: vos, antes de salir).
 */
export function MarcaPersona({ en: donde, foto, tono = "libre" }: { en: P; foto?: Retrato; tono?: "libre" | "mirada" | "fija" }) {
  if (foto) {
    return (
      <span
        aria-hidden
        data-marca="persona"
        className={cn(
          "absolute -translate-x-1/2 -translate-y-1/2 rounded-full bg-white text-black shadow-md transition-[width,height,box-shadow] duration-300",
          tono === "mirada" ? "pase-late z-10 size-10 ring-[3px] ring-black sm:size-12" : "size-6 ring-2 ring-white sm:size-8"
        )}
        style={pos(donde)}
      >
        <Foto de={foto} className="size-full rounded-full" />
      </span>
    );
  }
  return (
    <span
      aria-hidden
      data-marca="persona"
      className={cn(
        "absolute flex -translate-x-1/2 -translate-y-1/2 items-center justify-center rounded-full ring-white transition-[scale,background-color] duration-500 ease-[cubic-bezier(0.16,1,0.3,1)]",
        tono === "libre" && "size-6 bg-white text-black shadow-xs ring-2 ring-black/80 sm:size-7",
        tono === "mirada" && "pase-late size-8 bg-white text-black ring-[3px] ring-black sm:size-9",
        tono === "fija" && "size-9 bg-black text-white ring-4 sm:size-10"
      )}
      style={pos(donde)}
    >
      <Persona className={tono === "libre" ? "size-3.5 sm:size-4" : "size-4 sm:size-5"} />
    </span>
  );
}

/**
 * Quien camina, como la posición en un mapa de celular: el aro que late y el
 * haz que dice hacia dónde va. Con `foto`, su cara con el borde tomate; sin
 * foto (vos), el punto tomate con borde blanco.
 */
export function PuntoVivo({ en: donde, rumbo: grados, foto }: { en: P; rumbo: number; foto?: Retrato }) {
  return (
    <span aria-hidden data-marca="persona" className="absolute z-20 size-0" style={pos(donde)}>
      <span
        className={cn("absolute block rounded-full opacity-70", foto ? "-left-10 -top-10 size-20" : "-left-9 -top-9 size-[4.5rem]")}
        style={{
          rotate: `${grados}deg`,
          background: "conic-gradient(from -32deg, var(--color-pase-tomate) 0 64deg, transparent 64deg)",
          maskImage: "radial-gradient(circle, #000 0, transparent 68%)",
          WebkitMaskImage: "radial-gradient(circle, #000 0, transparent 68%)",
        }}
      />
      {foto ? (
        <span className="pase-late absolute -left-[1.125rem] -top-[1.125rem] block size-9 rounded-full bg-white text-pase-boton shadow-lg ring-[3px] ring-pase-boton sm:-left-5 sm:-top-5 sm:size-10">
          <Foto de={foto} className="size-full rounded-full" />
        </span>
      ) : (
        <span className="pase-late absolute -left-2.5 -top-2.5 block size-5 rounded-full bg-pase-boton text-pase-boton shadow-md ring-[3px] ring-white" />
      )}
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
    <div aria-hidden className="-mx-4 mb-8 overflow-hidden max-sm:hidden sm:-mx-6 sm:mb-10 lg:-mx-10">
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
    "relative z-10 w-full px-4 pb-14 pt-4 duration-500 motion-reduce:transition-none sm:px-6 sm:pb-28 sm:pt-12 lg:px-10",
    // Al irse, la visibilidad espera a que termine de apagarse; al volver, cambia en el acto (si no, el foco del teclado no puede entrar).
    oculto ? "invisible opacity-0 transition-[opacity,visibility]" : "transition-opacity"
  );
