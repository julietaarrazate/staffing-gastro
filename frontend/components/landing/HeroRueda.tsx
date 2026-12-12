"use client";

import Image, { getImageProps } from "next/image";
import Link from "next/link";
import AvisoApertura from "./AvisoApertura";
import BancoDeNubes from "./Nubes";
import { useEffect, useRef, useState } from "react";
import { preload } from "react-dom";

export const HERO_CTA_ID = "hero-ctas";

/**
 * Primera pantalla (2026-10-18): "Encontrá tu ___" con la palabra que cambia
 * y una rueda de fotos de gente de gastronomía que gira despacio alrededor
 * del título, a la manera de coofounder.app. Julieta: "es clara con lo que
 * comunica, se entiende de inmediato qué hace Oído". Sin subtítulo: sólo el
 * título y los dos caminos. Desde el 2026-12-12 lleva una sola línea debajo
 * del título, que dice qué es Oído y dónde (sin tiempos: decisión del
 * 2026-11-18), y el aviso de la apertura debajo de los botones: quien
 * llegaba de un link no sabía si era bolsa de trabajo, agencia o mapa, ni
 * que todavía no hay turnos (crítica de la landing, F1 y F3).
 *
 * El HTML del servidor trae el título y los botones; la rueda se arma en el
 * navegador porque depende del ancho, entra con un fundido y deja de girar
 * cuando el inicio sale de pantalla. La palabra cambia como un cartel de
 * estación (2026-10-23). Con "reducir movimiento" queda quieta y la palabra
 * no cambia.
 *
 * Las fotos son de prueba, en dominio público o CC0 (Openverse); autores en
 * docs/historial/2026-10-18-landing-cielo.md. Hay que reemplazarlas por
 * fotos propias de locales porteños.
 */
const FOTOS = [
  "mozo2", "barista1", "bar3", "cocinera", "mozo1", "cocina2",
  "bar2", "barista2", "mozo3", "cocina3", "bar1", "cocina1",
];

const PUESTOS = ["mozo", "bartender", "bachero", "barista", "cocinero", "runner", "cajera", "moza"];

function PalabraQueCambia() {
  // `antes` es la palabra que sale (sube y se apaga) mientras entra la nueva:
  // un cartel de estación, sin que cambie el alto del título.
  const [par, setPar] = useState<{ i: number; antes: number | null }>({ i: 0, antes: null });
  const ref = useRef<HTMLSpanElement>(null);
  useEffect(() => {
    if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;
    let id: ReturnType<typeof setInterval> | undefined;
    const correr = () => {
      clearInterval(id);
      id = setInterval(() => setPar((p) => ({ i: (p.i + 1) % PUESTOS.length, antes: p.i })), 2400);
    };
    // Sólo cambia mientras el inicio está en pantalla.
    const seccion = ref.current?.closest("section");
    const io =
      seccion && typeof IntersectionObserver !== "undefined"
        ? new IntersectionObserver(([e]) => (e.isIntersecting ? correr() : clearInterval(id)), { threshold: 0 })
        : null;
    if (io && seccion) io.observe(seccion);
    else correr();
    return () => {
      clearInterval(id);
      io?.disconnect();
    };
  }, []);
  return (
    <span ref={ref} aria-hidden className="landing-palabra block text-primary-strong">
      {par.antes !== null && (
        <b key={`s${par.antes}-${par.i}`} className="landing-palabra-sale font-normal">
          {PUESTOS[par.antes]}
        </b>
      )}
      <b key={`e${par.i}`} className="font-normal">
        {PUESTOS[par.i]}
      </b>
    </span>
  );
}

/** Lo que `next/image` pide para cada ficha (mismo `sizes`, mismo srcset). */
const fichaProps = (k: number) =>
  getImageProps({ src: `/landing/${FOTOS[k % FOTOS.length]}.webp`, alt: "", fill: true, sizes: "180px" }).props;

function Rueda() {
  const ref = useRef<HTMLDivElement>(null);
  const [n, setN] = useState(0);
  // La rueda se arma en el navegador (depende del ancho), así que sus fotos no
  // están en el HTML del servidor. Este preload sí sale en el <head>: el
  // navegador las empieza a bajar antes de hidratar. Van la 0 y la 1 porque
  // en 390 px el LCP es la 1 (la 0 queda recortada arriba y pinta menos
  // área); precargar sólo la 0 no movió el LCP (medido 2026-10-23).
  for (const k of [0, 1]) {
    const f = fichaProps(k);
    preload(f.src, { as: "image", imageSrcSet: f.srcSet, imageSizes: f.sizes, fetchPriority: "high" });
  }

  useEffect(() => {
    const rueda = ref.current;
    if (!rueda) return;
    const reducir = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    let radio = 0;
    let fase = 0;
    let raf = 0;
    let antes = performance.now();

    const pintar = () => {
      const fichas = rueda.querySelectorAll<HTMLElement>("[data-ficha]");
      const cw = fichas[0]?.offsetWidth ?? 0;
      const ch = fichas[0]?.offsetHeight ?? 0;
      fichas.forEach((f, k) => {
        const a = fase + (k / fichas.length) * Math.PI * 2;
        f.style.transform = `translate(${Math.sin(a) * radio - cw / 2}px, ${-Math.cos(a) * radio - ch / 2}px) rotate(${a}rad)`;
      });
    };
    const medir = () => {
      const w = window.innerWidth;
      const ancho = w < 600 ? 104 : w < 1000 ? 140 : 170;
      radio = w < 600 ? 560 : w < 1000 ? 640 : Math.min(860, w * 0.53);
      // El inicio sube debajo del encabezado transparente (`--lht`).
      rueda.style.top = `calc(var(--lht) + ${24 + (ancho * 1.3) / 2 + radio}px)`;
      setN(Math.max(14, Math.round((2 * Math.PI * radio) / (ancho * 1.55))));
    };
    // Fuera de pantalla no gira (no gasta cuadros).
    let visible = true;
    const girar = (ahora: number) => {
      fase -= Math.min(50, ahora - antes) * 0.000045;
      antes = ahora;
      pintar();
      raf = visible ? requestAnimationFrame(girar) : 0;
    };

    medir();
    const alCambiar = () => medir();
    window.addEventListener("resize", alCambiar);
    const seccion = rueda.closest("section");
    const io =
      seccion && typeof IntersectionObserver !== "undefined"
        ? new IntersectionObserver(
            ([e]) => {
              visible = e.isIntersecting;
              if (!visible) {
                cancelAnimationFrame(raf);
                raf = 0;
              } else if (!reducir && !raf) {
                antes = performance.now();
                raf = requestAnimationFrame(girar);
              }
            },
            { threshold: 0 }
          )
        : null;
    if (io && seccion) io.observe(seccion);
    // Primer cuadro después de que React pinte las fichas; entra con un fundido.
    raf = requestAnimationFrame(() => {
      pintar();
      rueda.dataset.listo = "";
      raf = !reducir && visible ? requestAnimationFrame(girar) : 0;
    });
    return () => {
      window.removeEventListener("resize", alCambiar);
      io?.disconnect();
      cancelAnimationFrame(raf);
    };
  }, [n]);

  return (
    <div ref={ref} aria-hidden className="landing-rueda">
      {Array.from({ length: n }, (_, k) => {
        // La ficha 0 arranca arriba al centro; la 1 y la última son sus
        // vecinas. Las tres se ven en 390 px de entrada. Con el `lazy` por
        // defecto el navegador esperaba al layout para pedirlas (Lighthouse:
        // ~0,5 s de "resource load delay" en el LCP). El resto, fuera de
        // pantalla hasta que la rueda gira, sigue en lazy.
        const aLaVista = k === 0 || k === 1 || k === n - 1;
        return (
          <div key={k} data-ficha className="landing-ficha">
            <Image
              src={`/landing/${FOTOS[k % FOTOS.length]}.webp`}
              alt=""
              fill
              sizes="180px"
              className="object-cover"
              loading={aLaVista ? "eager" : "lazy"}
              fetchPriority={k <= 1 ? "high" : undefined}
            />
          </div>
        );
      })}
    </div>
  );
}

/** El cielo del inicio (2026-11-13): un banco de nubes abajo, quieto, y dos
 *  cirros arriba que derivan muy despacio (CSS, `.landing-cirro-*`). Van
 *  dibujadas con un filtro de ruido para que el borde no sea un óvalo
 *  borroso; cada una es un SVG aparte, así el navegador las mueve como capas
 *  sin recalcular el filtro en cada cuadro. Salen en el HTML del servidor. */
function Nubes() {
  return (
    <>
      <BancoDeNubes id="landing" className="landing-nubes-banco" />
      {(["a", "b"] as const).map((k) => (
        <svg key={k} aria-hidden className={`landing-cirro landing-cirro-${k}`} viewBox="0 0 520 120">
          <defs>
            <filter id={`landing-cirro-${k}`} x="-30%" y="-80%" width="160%" height="260%">
              <feTurbulence
                type="fractalNoise"
                baseFrequency={k === "a" ? "0.02 0.05" : "0.018 0.05"}
                numOctaves={3}
                seed={k === "a" ? 23 : 41}
                result="ruido"
              />
              <feDisplacementMap in="SourceGraphic" in2="ruido" scale={46} xChannelSelector="R" yChannelSelector="G" />
              <feGaussianBlur stdDeviation={7} />
            </filter>
          </defs>
          <ellipse cx={260} cy={60} rx={k === "a" ? 190 : 170} ry={22} fill="#ffffff" opacity={0.72} filter={`url(#landing-cirro-${k})`} />
        </svg>
      ))}
    </>
  );
}

export default function HeroRueda() {
  return (
    <section aria-labelledby="hero-titulo" data-tone="light" className="landing-hero relative overflow-hidden px-4 text-center sm:px-6">
      <Nubes />
      {/* El marco funde la rueda hacia abajo: sin él, en pantallas anchas las
          fichas de los costados se cortaban en seco contra el borde. */}
      <div aria-hidden className="landing-rueda-marco">
        <Rueda />
      </div>
      <div className="relative z-[2]">
        <h1
          id="hero-titulo"
          className="landing-entra landing-cartel landing-cartel-inicio"
        >
          <span className="block">Encontrá tu</span>
          <span className="sr-only">mozo, bartender, bachero o cocinero</span>
          <PalabraQueCambia />
        </h1>
        <p className="landing-bajada landing-entra">Personal gastronómico por turno en Buenos Aires.</p>
        <div id={HERO_CTA_ID} className="landing-par landing-entra landing-entra-2 mt-7">
          <Link href="/register?rol=comercio" data-cta="hero" className="landing-btn landing-btn-primario">
            Necesito personal <span aria-hidden className="landing-btn-flecha">→</span>
          </Link>
          <Link href="/register?rol=trabajador" data-cta="hero-trabajo" className="landing-btn landing-btn-borde">
            Quiero trabajar <span aria-hidden className="landing-btn-flecha">→</span>
          </Link>
        </div>
        <AvisoApertura className="landing-entra landing-entra-2" />
      </div>
    </section>
  );
}
