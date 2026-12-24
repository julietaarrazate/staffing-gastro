"use client";

import PrecargaIngreso from "../PrecargaIngreso";
import Apertura from "./Apertura";
import Cierre from "./Cierre";
import DosLados from "./DosLados";
import Encabezado from "./Encabezado";
import Fondo from "./Fondo";
import Inicio, { ComandaAparte } from "./Inicio";
import { LETRAS_PASE } from "./letras";
import Pie from "./Pie";
import Preguntas from "./Preguntas";
import { useBarraDelCelular } from "./useBarraDelCelular";

/**
 * La landing «Pase» (2026-12-13, ADR-0037): negra, con el título en tiza, la
 * foto del riel de comandas de fondo y el tomate como único acento. Salió de
 * quince pruebas sobre una plantilla (Julieta eligió la 15, «Pase
 * revisada») y reemplaza en «/» a la azul «tinta», que queda entera en
 * `../LandingCorta.tsx`; cuál se ve lo dice `../vigente.ts`.
 *
 * El recorrido: la apertura, el inicio con la comanda que se imprime (en el
 * celular va aparte, antes de las preguntas), el problema y cómo funciona Oído
 * contados en una sola escena (`Problema`, dentro de `Inicio`, que termina en
 * `MapaEnVivo`), los dos lados con las tarjetas que pasan (`DosLados`: quienes se
 * postulan a tu turno y los turnos publicados cerca tuyo), las preguntas, el
 * cierre y el pie. Los precios no tienen sección
 * (2026-12-21): hasta que haya planes, lo que se sabe va en la pregunta
 * «¿Cuánto cuesta?» y en la página `/precios`.
 *
 * El contenido sale entero en el HTML del servidor y se ve sin JavaScript;
 * las animaciones arrancan en el navegador y se apagan con «reducir
 * movimiento». Quedan fijos mientras se baja la escena del problema y los dos
 * lados; con «reducir movimiento», nada. Los estilos propios están en el
 * bloque «Landing "Pase"» de `app/globals.css`.
 */
export default function LandingPase() {
  // La barra del celular toma el negro de la página mientras se la ve.
  useBarraDelCelular();

  return (
    // `data-theme="light"`: la landing no cambia con el tema de la app (las
    // piezas que comparte con ella, como los pasos para instalar, van sobre
    // una sección clara). `overflow-x-clip` y no `hidden`, que rompería lo
    // que queda fijo.
    <div data-landing data-theme="light" data-palette="pase" className={`${LETRAS_PASE} pase-margenes relative overflow-x-clip`}>
      <a
        href="#contenido"
        className="sr-only focus:not-sr-only focus:fixed focus:left-3 focus:top-3 focus:z-[60] focus:rounded-lg focus:bg-white focus:px-4 focus:py-3 focus:text-black"
      >
        Saltar al contenido
      </a>
      <PrecargaIngreso />
      {/* Antes que el fondo: la foto de la portada sale de la pila y pasa por encima. */}
      <Apertura />
      <Fondo />
      <Encabezado />
      <div id="contenido" data-pase-detras>
        <Inicio />
        <DosLados />
        <ComandaAparte />
        <Preguntas />
      </div>
      <Cierre />
      <Pie />
    </div>
  );
}
