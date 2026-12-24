"use client";

import { useCallback, useEffect, useState } from "react";
import { NecesitoPersonal, QuieroTrabajar } from "./Botones";
import Comandera from "./Comandera";
import Isotipo from "./Isotipo";
import PuestoQueCambia from "./PuestoQueCambia";
import { PUESTOS } from "./datos";
import Problema from "./Problema";
import { useAbierta } from "./estadoApertura";
import { useEnVista } from "./useEnVista";

/** Desde que la página se ve, cuánto esperan el título y la comanda a entrar: recién ahí empieza a escribirse el pedido. */
const TRAS_LA_APERTURA = 1200;

const entra = (segundos: number) => ({ "--t": `${segundos}s` }) as React.CSSProperties;

/**
 * El inicio: qué es, los dos caminos y la comanda imprimiéndose, que es el
 * producto en uso.
 *
 * En la compu (de 1024 para arriba) lo que hay que leer va contra el margen
 * izquierdo y la comanda contra el derecho, los mismos del encabezado
 * (`.pase-margenes`; Julieta, 2026-12-24), con la persona en el medio; entra en
 * una notebook baja. En tablet, uno bajo el otro. En el celular la primera pantalla es sólo el
 * título, la línea y los dos botones, y la comanda va aparte, más abajo, con
 * su propio título (`ComandaAparte`). El cambio es de CSS: el HTML del
 * servidor es el mismo para todas las pantallas.
 */
export default function Inicio() {
  const seVe = useAbierta();
  const [entro, setEntro] = useState(false);
  const [sellada, setSellada] = useState(false);
  /** El puesto que dice el título: la comanda de al lado lo acompaña. */
  const [puesto, setPuesto] = useState(PUESTOS[0]);
  const alSellar = useCallback(() => setSellada(true), []);
  const { ref, enVista } = useEnVista<HTMLElement>(0.2);

  useEffect(() => {
    if (!seVe) return;
    const quieto = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    const espera = setTimeout(() => setEntro(true), quieto ? 0 : TRAS_LA_APERTURA);
    return () => clearTimeout(espera);
  }, [seVe]);

  return (
    <>
      <section
        id="inicio"
        aria-labelledby="inicio-titulo"
        data-nav="oscuro"
        className="relative z-10 flex min-h-[100svh] w-full flex-col px-(--pase-margen) pb-10 pt-28 text-center sm:flex-row sm:items-center sm:pb-12 sm:pt-24 lg:text-left"
      >
        {/* Velos sobre la foto del oficio: arriba para el título, abajo para la línea y los botones y, desde 640 px, uno detrás del texto. */}
        <div aria-hidden style={entra(0.1)} className="pase-aparece absolute inset-x-0 top-0 h-[45%] bg-linear-to-b from-black/70 to-transparent" />
        <div aria-hidden style={entra(0.1)} className="pase-aparece absolute inset-x-0 bottom-0 h-80 bg-linear-to-t from-black/85 via-black/60 via-60% to-transparent sm:h-[30%] sm:from-black/75 sm:via-black/38 sm:via-50%" />

        <div className="relative flex w-full flex-1 flex-col sm:mx-auto sm:grid sm:max-w-5xl sm:flex-none sm:items-center sm:gap-10 lg:max-w-none lg:grid-cols-[minmax(0,1fr)_24rem]">
          <div className="relative flex flex-1 flex-col items-center sm:flex-none lg:items-start">
            <div aria-hidden style={entra(0.1)} className="pase-velo-texto pase-aparece absolute inset-x-[14%] -inset-y-14 hidden sm:block" />
            {/* La marca, en tomate, arriba del título (2026-12-15). Mientras se ve, el encabezado guarda la suya (`data-pase-logo`). */}
            <div data-pase-logo className="pase-entra relative mb-9" style={entra(0.25)}>
              <Isotipo color="var(--color-pase-tomate)" className="h-12 sm:h-14 lg:h-16" />
            </div>
            <h1 id="inicio-titulo" className="pase-tiza pase-inicio-titulo pase-entra relative text-[14vw] tracking-tight text-white sm:text-6xl" style={entra(0.4)}>
              Encontrá tu{" "}
              <br />
              <span className="sr-only">{PUESTOS.slice(0, 4).join(", ")} o {PUESTOS[4]}</span>
              <PuestoQueCambia seVe={seVe} comandaALaVista={enVista} comandaSellada={sellada} alCambiar={setPuesto} />
            </h1>
            <div className="relative mt-auto flex w-full flex-col items-center gap-7 pt-9 sm:mt-0 sm:pt-7 lg:items-start">
              <p className="pase-bajada pase-entra max-w-[17rem] text-xl leading-snug text-white sm:max-w-xs" style={entra(0.7)}>
                Personal gastronómico por turno en Buenos Aires.
              </p>
              <div className="pase-entra flex w-full flex-col items-center gap-4 lg:items-start" style={entra(0.9)}>
                <div id="hero-ctas" className="flex w-full flex-col gap-2 max-sm:[&>a]:w-full sm:w-auto sm:flex-row">
                  <NecesitoPersonal cta="hero" />
                  <QuieroTrabajar cta="hero-trabajo" />
                </div>
              </div>
            </div>
          </div>

          {/* La comanda es la figura del inicio y la frase, su epígrafe. */}
          <figure ref={ref} className="pase-aparece mx-auto hidden w-full max-w-sm sm:block lg:mr-0" style={entra(1)}>
            <figcaption className="mb-4 text-left text-xl font-medium tracking-tight text-white">Pedilo como lo dirías</figcaption>
            <Comandera activa={entro && enVista} puesto={puesto} alSellar={alSellar} />
          </figure>
        </div>
      </section>
      <Problema />
    </>
  );
}

/**
 * En el celular, la comanda en su propia pantalla: se imprime cuando llegás a ella. Tapa la foto de fondo. Va después de
 * los dos lados (2026-12-23): `Problema` termina en blanco y sigue de largo con las tarjetas.
 */
export function ComandaAparte() {
  const { ref, enVista } = useEnVista<HTMLElement>(0.35);
  return (
    <section ref={ref} aria-labelledby="pedilo-titulo" data-nav="oscuro" className="relative z-10 flex min-h-[100svh] w-full flex-col justify-center bg-pase-fondo px-4 py-18 sm:hidden">
      <h2 id="pedilo-titulo" className="pase-titulo text-center text-white">
        Pedilo como
        <br />
        lo dirías
      </h2>
      <div className="mt-9 flex justify-center">
        <Comandera activa={enVista} />
      </div>
    </section>
  );
}
