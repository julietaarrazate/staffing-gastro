import Reveal from "../Reveal";
import { NecesitoPersonal, QuieroTrabajar } from "./Botones";

/**
 * El último empujón, igual que el inicio: el título en tiza y los dos
 * caminos sobre la foto fija del fondo, que acá es la de cocina (`Fondo`).
 */
export default function Cierre() {
  return (
    <section
      id="cierre"
      aria-labelledby="cierre-titulo"
      data-nav="oscuro"
      data-pase-detras
      className="relative z-10 flex min-h-[100svh] w-full flex-col items-center justify-center px-4 py-24 text-center [@media(max-height:500px)]:py-16"
    >
      {/* Velo sobre la foto, para que el título se lea. */}
      <div aria-hidden className="absolute inset-0 bg-black/35" />
      <Reveal className="relative">
        <h2 id="cierre-titulo" className="pase-tiza text-5xl tracking-tight text-white sm:text-7xl lg:text-8xl">
          ¿Te falta
          <br />
          alguien hoy?
        </h2>
      </Reveal>
      <Reveal delay={200} className="relative mt-10 flex flex-col gap-2 sm:flex-row [@media(max-height:500px)]:mt-6">
        <NecesitoPersonal cta="cierre" />
        <QuieroTrabajar cta="cierre-trabajo" />
      </Reveal>
    </section>
  );
}
