import Reveal from "../Reveal";
import { NecesitoPersonal, QuieroTrabajar } from "./Botones";

/**
 * El último empujón: el título en tiza y los dos caminos, sobre negro pleno
 * (desde el 2026-12-21 ya no vuelve a verse acá la foto del fondo).
 */
export default function Cierre() {
  return (
    <section
      id="cierre"
      aria-labelledby="cierre-titulo"
      data-nav="oscuro"
      data-pase-detras
      className="relative z-10 flex min-h-[80vh] w-full flex-col items-center justify-center bg-pase-fondo px-4 py-24 text-center"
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
    </section>
  );
}
