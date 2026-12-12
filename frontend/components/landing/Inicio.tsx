"use client";

import Link from "next/link";
import { useState } from "react";
import AvisoApertura from "./AvisoApertura";
import Comanda, { PUESTOS_COMANDA } from "./Comanda";
import BancoDeNubes from "./Nubes";

export const HERO_CTA_ID = "hero-ctas";

/**
 * Primera pantalla. Desde la tanda 2 de la crítica (2026-12-12) es «Encontrá
 * tu ___», la línea de qué es Oído y dónde, los dos caminos al alta y la
 * impresora de comanda (Comanda.tsx): elegís un puesto y sale su comanda, y
 * la palabra del título es la del puesto elegido. Hay un solo movimiento: la
 * rueda de fotos que giraba alrededor del título y la palabra que cambiaba
 * sola se fueron (las fotos siguen en «Para trabajar»). Mientras dure la
 * captación, el botón fuerte es «Quiero trabajar» (decisión de Julieta).
 *
 * En el celular va todo en una columna, con la impresora al final; de
 * 1024 px para arriba, el texto a la izquierda y la impresora a la derecha.
 * La línea bajo el título y el aviso de la apertura son del 2026-12-12 (F1 y
 * F3 de la crítica): sin tiempos, decisión del 2026-11-18.
 */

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

export default function Inicio() {
  const [palabra, setPalabra] = useState(PUESTOS_COMANDA[0].palabra);
  return (
    <section aria-labelledby="hero-titulo" data-tone="light" className="landing-hero relative overflow-hidden px-4 sm:px-6">
      <Nubes />
      <div className="landing-inicio">
        <div className="landing-inicio-texto">
          <h1 id="hero-titulo" className="landing-entra landing-cartel landing-cartel-inicio">
            <span className="block">Encontrá tu</span>
            <span className="sr-only">mozo, bartender, bachero, cocinero o barista</span>
            {/* La palabra la elige la persona en la impresora. */}
            <span aria-hidden className="landing-palabra block text-primary-strong">
              {palabra}
            </span>
          </h1>
          <p className="landing-bajada landing-entra">Personal gastronómico por turno en Buenos Aires.</p>
          <div id={HERO_CTA_ID} className="landing-par landing-entra landing-entra-2 mt-7">
            <Link href="/register?rol=trabajador" data-cta="hero-trabajo" className="landing-btn landing-btn-primario">
              Quiero trabajar <span aria-hidden className="landing-btn-flecha">→</span>
            </Link>
            <Link href="/register?rol=comercio" data-cta="hero" className="landing-btn landing-btn-borde">
              Necesito personal <span aria-hidden className="landing-btn-flecha">→</span>
            </Link>
          </div>
          <AvisoApertura className="landing-entra landing-entra-2" />
        </div>
        <Comanda onPalabra={setPalabra} />
      </div>
    </section>
  );
}
