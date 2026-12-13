import Reveal from "../Reveal";
import { NecesitoPersonal, QuieroTrabajar } from "./Botones";
import { AVISO } from "./datos";

/**
 * El último empujón, igual que el inicio: el título en tiza, los dos caminos
 * y el aviso de la apertura. Acá vuelve a verse la foto fija del fondo.
 */
export default function Cierre() {
  return (
    <section
      id="cierre"
      aria-labelledby="cierre-titulo"
      data-nav="oscuro"
      data-pase-detras
      className="relative z-10 flex min-h-[80vh] w-full flex-col items-center justify-center px-4 py-24 text-center"
    >
      <Reveal>
        <h2 id="cierre-titulo" className="pase-tiza text-5xl tracking-tight text-white sm:text-7xl lg:text-8xl">
          ¿Te falta
          <br />
          alguien hoy?
        </h2>
      </Reveal>
      <Reveal delay={200} className="mt-10 flex flex-col gap-2 sm:flex-row">
        <NecesitoPersonal cta="cierre" />
        <QuieroTrabajar cta="cierre-trabajo" />
      </Reveal>
      <Reveal delay={300}>
        <p className="pase-aviso mt-5 max-w-xs text-sm leading-snug text-white/90 sm:max-w-sm sm:text-base">{AVISO}</p>
      </Reveal>
    </section>
  );
}
