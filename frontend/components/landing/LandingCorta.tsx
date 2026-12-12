import LandingHeader from "./LandingHeader";
import Inicio, { HERO_CTA_ID } from "./Inicio";
import MapaCamino from "./MapaCamino";
import Planes from "./Planes";
import ParaTrabajar from "./ParaTrabajar";
import Preguntas from "./Preguntas";
import Cierre from "./Cierre";
import LandingFooter from "./LandingFooter";
import { LETRAS_LANDING } from "./letras";
import PrecargaIngreso from "./PrecargaIngreso";

/**
 * La landing corta (2026-10-12). Reemplaza a la historia fijada al scroll
 * (2026-10-06): se entendía tarde qué hace Oído, el trabajador casi no tenía
 * lugar, las animaciones iban rápido y reemplazaban texto, y había títulos
 * que no decían nada. Diagnóstico y estructura: docs/historial/
 * 2026-10-12-landing-corta.md.
 *
 * Desde el 2026-10-18 ("cielo"): celeste y blanco con el ámbar de siempre,
 * cada sección como el inicio (un título y una sola cosa para mirar), sin
 * subtítulos ni textos grises que repitan. Inicio con rueda de fotos, la
 * comanda que se escribe en lenguaje natural, el mapa de "va en camino",
 * la ficha, precios (hoy «Los planes se anuncian pronto»), para trabajar,
 * preguntas, cierre y "oído" grande.
 * Recorrido y decisiones: docs/historial/2026-10-18-landing-cielo.md.
 *
 * Desde el 2026-11-18 ("híbrido", docs/design-system/direccion-relieve.md):
 * la misma landing con letra mixta (brocha en el inicio, el cierre y la
 * carta; Abril Fatface en los títulos de sección; `letras.ts`), los botones
 * con el relieve del filete, los planes como carta de bodegón, el mapa sin
 * reloj y un final de cielo con el «oído» entero sobre las nubes y sólo lo
 * legal debajo, sin el Sol de Mayo.
 *
 * Desde la tanda 2 de la crítica (2026-12-12): el inicio es la impresora
 * de comanda (la sección «Pedilo como lo dirías» quedó fundida en él y la
 * rueda de fotos se fue), y «Para trabajar» sube antes de los planes
 * mientras dure la captación. Orden: inicio, mapa, para trabajar, planes,
 * preguntas, cierre. Los precios no se muestran hasta anunciar los planes
 * (`Planes.tsx`, 2026-12-12).
 *
 * El contenido sale entero en el HTML del servidor; las animaciones
 * (impresora, mapa) arrancan en el navegador y se apagan con "reducir
 * movimiento". Nada se fija al scroll.
 */
export default function LandingCorta() {
  return (
    // `data-theme="light"`: la landing es siempre clara (la noche y el ámbar
    // son tramos, no un tema). globals.css redeclara los tokens claros para
    // este subárbol. `overflow-x-clip` y no `hidden`: `hidden` rompería el
    // encabezado `sticky`.
    <div data-landing data-theme="light" data-palette="celeste" className={`${LETRAS_LANDING} estilo-relieve overflow-x-clip bg-card text-ink`}>
      <PrecargaIngreso />
      <LandingHeader heroCtaId={HERO_CTA_ID} />
      <Inicio />
      <MapaCamino />
      <ParaTrabajar />
      <Planes />
      <Preguntas />
      <Cierre />
      <LandingFooter />
    </div>
  );
}
