"use client";

import { useEffect, useRef } from "react";
import Reveal from "../Reveal";
import { NecesitoPersonal, QuieroTrabajar } from "./Botones";
import { montarRastro } from "./rastroDelCierre";

/**
 * Las catorce tarjetas del cierre, en el orden en que salen: la gente, las manos
 * y los objetos de las fotos del inicio, y cuatro dibujos en tiza. Son
 * decorativas. Están en `public/landing/pase/cierre/`, cuadradas de 480 px.
 */
const TARJETAS = [
  "mozo",
  "comandas",
  "dibujo-campana",
  "lucia-moza",
  "parrilla",
  "barista",
  "dibujo-copa",
  "bachero",
  "brindis",
  "dibujo-comanda",
  "bartender",
  "pizza",
  "cocinero",
  "dibujo-delantal",
];

/**
 * El último empujón: el título en tiza y los dos caminos, sobre negro. Desde
 * el 2026-12-22 (Julieta, sobre el final de Square) las tarjetas se mueven
 * detrás: en la compu siguen al mouse y en el celular giran alrededor del
 * título al bajar. El movimiento está en `rastroDelCierre.ts`; sin JavaScript
 * quedan escondidas y el cierre se lee igual.
 */
export default function Cierre() {
  const seccion = useRef<HTMLElement>(null);
  const tarjetas = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!seccion.current || !tarjetas.current) return;
    return montarRastro(seccion.current, [...tarjetas.current.querySelectorAll<HTMLElement>("img")]);
  }, []);

  return (
    <section
      ref={seccion}
      id="cierre"
      aria-labelledby="cierre-titulo"
      data-nav="oscuro"
      data-pase-detras
      className="pase-cierre relative isolate z-10 flex min-h-[100svh] w-full flex-col items-center justify-center overflow-hidden bg-pase-fondo px-4 py-24 text-center [@media(max-height:500px)]:py-16"
    >
      <div ref={tarjetas} aria-hidden className="pase-cierre-tarjetas pointer-events-none absolute inset-0 isolate z-0">
        {TARJETAS.map((nombre) => (
          // eslint-disable-next-line @next/next/no-img-element
          <img key={nombre} loading="lazy" decoding="async" src={`/landing/pase/cierre/${nombre}.webp`} alt="" width={480} height={480} draggable={false} />
        ))}
      </div>
      <Reveal className="pase-cierre-titulo relative z-10">
        <h2
          id="cierre-titulo"
          data-cierre-titulo
          className="pase-tiza text-5xl tracking-tight text-white sm:text-7xl lg:text-8xl [@media(max-height:500px)]:text-5xl"
        >
          <span>¿Te</span> <span>falta</span> <br />
          <span>alguien</span> <span>hoy?</span>
        </h2>
      </Reveal>
      <Reveal delay={200} className="relative z-10 mt-10 [@media(max-height:500px)]:mt-6">
        <div data-cierre-botones className="flex flex-col gap-2 sm:flex-row">
          <NecesitoPersonal cta="cierre" />
          <QuieroTrabajar cta="cierre-trabajo" />
        </div>
      </Reveal>
    </section>
  );
}
