"use client";

import { useEffect } from "react";
import PrecargaIngreso from "../PrecargaIngreso";
import Apertura from "./Apertura";
import { BARRA } from "./barra";
import Camino from "./Camino";
import Cierre from "./Cierre";
import Encabezado from "./Encabezado";
import Fondo from "./Fondo";
import Inicio from "./Inicio";
import { LETRAS_PASE } from "./letras";
import Pie from "./Pie";
import Precios from "./Precios";
import Preguntas from "./Preguntas";
import Turnos from "./Turnos";

/** El negro del inicio: el color de la barra del celular mientras se ve la landing. */

/**
 * La landing «Pase» (2026-12-13, ADR-0037): negra, con el título en tiza, la
 * foto del riel de comandas de fondo y el tomate como único acento. Salió de
 * quince pruebas sobre una plantilla (Julieta eligió la 15, «Pase
 * revisada») y reemplaza en «/» a la azul «tinta», que queda entera en
 * `../LandingCorta.tsx`; cuál se ve lo dice `../vigente.ts`.
 *
 * El recorrido: la apertura, el inicio con la comanda que se imprime, el
 * plano del barrio donde se elige entre quienes se postularon, los turnos
 * para quien trabaja, los precios, las preguntas, el cierre y el pie.
 *
 * El contenido sale entero en el HTML del servidor y se ve sin JavaScript;
 * las animaciones arrancan en el navegador y se apagan con «reducir
 * movimiento». Nada se fija al scroll. Los estilos propios están en el
 * bloque «Landing "Pase"» de `app/globals.css`.
 */
export default function LandingPase() {
  // La barra del celular toma el negro de la página. `lib/theme.tsx` la
  // vuelve a pintar cuando resuelve el tema, así que se sostiene mientras la
  // landing está a la vista y se devuelve al salir.
  useEffect(() => {
    const meta = document.querySelector<HTMLMetaElement>('meta[name="theme-color"]');
    if (!meta) return;
    const antes = meta.content;
    const fijar = () => {
      if (meta.content !== BARRA) meta.content = BARRA;
    };
    fijar();
    const vigia = new MutationObserver(fijar);
    vigia.observe(meta, { attributes: true, attributeFilter: ["content"] });
    return () => {
      vigia.disconnect();
      meta.content = antes;
    };
  }, []);

  return (
    // `data-theme="light"`: la landing no cambia con el tema de la app (las
    // piezas que comparte con ella, como los pasos para instalar, van sobre
    // una sección clara). `overflow-x-clip` y no `hidden`, que rompería lo
    // que queda fijo.
    <div data-landing data-theme="light" data-palette="pase" className={`${LETRAS_PASE} relative overflow-x-clip`}>
      <a
        href="#contenido"
        className="sr-only focus:not-sr-only focus:fixed focus:left-3 focus:top-3 focus:z-[60] focus:rounded-lg focus:bg-white focus:px-4 focus:py-3 focus:text-black"
      >
        Saltar al contenido
      </a>
      <PrecargaIngreso />
      <Fondo />
      <Apertura />
      <Encabezado />
      <div id="contenido" data-pase-detras>
        <Inicio />
        <Camino />
        <Turnos />
        <Precios />
        <Preguntas />
      </div>
      <Cierre />
      <Pie />
    </div>
  );
}
